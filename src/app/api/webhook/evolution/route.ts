import { interpretarCorrecaoContextual } from './correcaoContextual';
import { credencialTransporteEvolution, fetchEvolution } from '@/lib/whatsapp/transporteEvolution';
import { auditarN8n } from '@/lib/whatsapp/auditoriaN8n';
import { consultarEstoquePeloN8n, equipeAutorizadaParaConsulta, pareceConsultaEstoque } from '@/lib/whatsapp/consultaEstoqueN8n';
import { tratarPosVenda } from '@/lib/whatsapp/atendimentoPosVenda';
import { ajudaGrupo, lerConfig, numeroParticipante, respostaConfig } from '@/lib/whatsapp/configGrupo';
import { grupoDaLoja, vinculoGrupo } from '@/lib/whatsapp/gruposLoja';
import { NextResponse, after } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { buildWhatsAppText, parseGeminiPlan, gerarPlanoComGemini, responderConversaNaturalComGemini, MensagemHistorico, GeminiCommandAction, parseRespostaSimples } from './commandExecutor';
import { buscarFiadoConsolidadoLoja, buscarExtratoLojista } from './fiadoHelper';
import { buscarResumoVendasLoja, ResumoVendasAgregado } from './vendasAnalyticsHelper';
import { processImageVision, PROMPT_VISION_SAIDA_ATACADO, VisionEtiquetaResult } from '../../../../lib/image-vision-ocr';
import { transcreverAudioWhatsApp } from '@/lib/audio-transcription';
import { verificarPermissaoRecursoPlano, obterPlanoPorTipo, TipoPlano, WHATSAPP_SUPORTE_URL } from '@/lib/planos-config';
import { sanitizarTextoWhatsApp } from '@/lib/whatsappFormatting';
import { autenticarWebhook, registrarMensagemComoProcessada } from './security';
import { exigirConfirmacaoPorValor, montarDadosLojaParaPrompt } from './contextoLoja';
import { avaliarRuidoDeGrupo } from './ruido';
import {
  chavePendencia,
  interpretarConfirmacao,
  limparPendencia,
  mesclarParams,
  obterPendencia,
  salvarPendencia,
} from './pendencias';
import {
  bloquearAtalhoForaDoPlano,
  capabilitiesDisponiveis,
  executarCapability,
  montarMenuAjuda,
  montarSecaoAcoesPrompt,
  obterCapability,
  type ContextoCapability,
  type PapelUsuario,
} from './capabilities';
import { estaNoEstoque, patchSaida, patchRestauracao } from '@/lib/estoque/ciclo';
import { detectarComandoListaEstoque, gerarListaEstoqueWhatsApp } from '@/lib/estoque/listaWhatsapp';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { aplicarMudancaEstoque, gerarLoteId, registrarEntradaEstoque } from '@/lib/estoque/movimentacoes';
import { ErroVenda, registrarVendaAtomica } from '@/lib/vendas/vendaAtomica';
import { vendedorDaVendaBot } from '@/lib/whatsapp/vendedorBot';
import { ehMensagemDeEntradaEstoque, ehRelatorioOuConferencia } from './entradaInteligente';
import { formatarTelefoneWhatsApp } from '@/lib/whatsappService';
import { espelharWebhookEvolutionParaCrm } from '@/lib/crm-bridge/lojaConfig';
import { gerarRelatorioFechamentoDia } from './handlers/fechamentoDiaHandler';
import {
  detectarSaidaDiretaEstoque,
  executarSaidaDiretaEstoque,
  parseValorEdicaoRapida,
  salvarVendaAtacadoRecente,
  tentarEditarValorVendaAtacado,
} from './handlers/estoqueSaidaRapidaHandler';
import {
  aplicarImeiEmAtacadoPendente,
  buscarEntradaFotoPendente,
  buscarVendaAtacadoPendente,
  construirDadosEntradaDeVision,
  ehLegendaEntradaFotoDireta,
  executarEntradaEstoquePorFoto,
  extrairImeiCorrecaoRapida,
  formatarMensagemAtacadoPendente,
  formatarResumoDadosEntradaFoto,
  limparEntradaFotoPendente,
  limparVendaAtacadoPendente,
  salvarEntradaFotoPendente,
  salvarVendaAtacadoPendente,
  type DadosVendaAtacadoPendente,
} from './handlers/fotoOperacoesHandler';
import { gerarMensagemTabelaPlanos, gerarMensagemVencimentoPlano } from './handlers/planosHandler';
import {
  detectarComandoAparelhoEmprestado,
  ehComandoListarEmprestados,
  listarAparelhosEmprestados,
  registrarAparelhoEmprestado,
  registrarDevolucaoEmprestado,
} from './handlers/aparelhosEmprestadosHandler';
import {
  detectarFormularioOuPedidoVenda,
  ehFormularioDeNotinhaNoGrupo,
  detectarVendaAtacadoComFoto,
  detectarVendaAtacadoMultiploComFoto,
  detectarVendaAtacadoPorTextoOuAudio,
  temFotoRecenteOuProcessando,
  avaliarEstoqueVendaAtacadoComFoto,
  emitirVendaAtacadoComFoto,
  cruzarAparelhoComEstoque,
  construirPropostaNotinha,
  vincularFotoEmPropostaNotinha,
  sincronizarResumoPropostaMultiItens,
  formatarMensagemPreviaNotinha,
  interpretarReacaoNotinha,
  interpretarConfirmacaoTextoNotinha,
  interpretarTextoCorrecaoVenda,
  interpretarCorrecaoDiretaDeModelo,
  salvarPropostaNotinha,
  buscarPropostaNotinhaRecente,
  listarPropostasNotinhaPendentes,
  resolverPropostaAlvoNotinha,
  removerPropostaNotinhaPendente,
  limparTodasPropostasNotinhaPendentes,
  formatarListaPropostasPendentes,
  emitirNotinhaVenda,
  limparNomeModelo,
  registrarFotoProcessando,
  limparFotoProcessando,
  salvarFotoRecente,
  buscarFotoRecente,
  aguardarEBuscarFotoRecente,
  aguardarEBuscarFotosRecentes,
  aguardarOuVerificarFotoConsumida,
  propostaJaContemImei,
  limparFotoRecente,
  limparMencoesBot,
  extrairMensagemMarcadaParaBot,
  extrairVendaDeMensagemReagidaComRecibo,
  salvarSnapshotMensagemWebhook,
  buscarSnapshotMensagemWebhook,
  type OrigemReacaoNotinha,
  type PropostaNotinha,
  type FotoRecenteCache,
  type VendaAtacadoDetectada,
} from './notinhaAutomatica';
import { custoEfetivo } from '@/lib/estoque/precificacao';
import { numeroDaSaida } from '@/lib/atacado/saidas';
import { BUCKET_FOTOS_SAIDA } from '@/lib/atacado/saidasServidor';
import {
  lerFotoDaSaida,
  mensagemNumeroForaDaEquipe,
  mensagemSaidaResolvida,
  type LeituraFotoSaida,
} from '@/lib/atacado/saidaPeloGrupo';
import { registrarSaidaPelaFotoDoGrupo, type ResultadoSaidaPeloGrupo } from './handlers/saidaAtacadoGrupoHandler';
import {
  executarDuplaChecagemVendaAuto,
  obterDataBrasiliaDeTimestamp,
  interpretarComandoProcessarAuto,
  extrairTimestampMsEvolution,
  extrairTextoMensagemEvolution,
  ehRegistroApenasEdicaoEvolution,
  mapearEdicoesDoHistoricoEvolution,
  escolherLojaPorTexto,
  ehReacaoBloqueioAuto,
  mapearReacoesDoHistoricoEvolution,
  formatarMensagemPendenciaGarantiaGrupo,
  interpretarRespostaEnvioPendenciasPv,
  type ResultadoAuditoriaVendaAuto,
} from './auditoriaVendaAuto';

export const maxDuration = 300; // Permite até 5 minutos para ciclo de vida do PIX no Vercel

// ── MEMÓRIA DE CONVERSA RECENTE DO COPILOTO (JANELA DE 3 MINUTOS) ──
// Persistida no banco: em ambiente serverless cada requisição pode cair numa
// instância diferente, então um cache em memória fazia o bot esquecer o
// contexto de forma aleatória no meio da conversa.
const TEMPO_EXPIRACAO_CONVERSA_MS = 3 * 60 * 1000; // 3 minutos (180.000 ms)
const MAX_TURNOS_HISTORICO = 10;

async function obterHistoricoConversaRecente(chave: string): Promise<MensagemHistorico[]> {
  try {
    const { data } = await supabase
      .from('whatsapp_conversa_historico')
      .select('mensagens, atualizado_em')
      .eq('chave', chave)
      .maybeSingle();

    if (!data?.atualizado_em) return [];

    const idade = Date.now() - new Date(data.atualizado_em).getTime();
    if (idade > TEMPO_EXPIRACAO_CONVERSA_MS) return [];

    return Array.isArray(data.mensagens) ? (data.mensagens as MensagemHistorico[]) : [];
  } catch (err) {
    console.warn('[Histórico] Falha ao ler conversa recente:', err);
    return [];
  }
}

async function registrarTurnosHistoricoConversa(
  chave: string,
  novosTurnos: MensagemHistorico[]
): Promise<void> {
  try {
    const anteriores = await obterHistoricoConversaRecente(chave);
    const mensagens = [...anteriores, ...novosTurnos].slice(-MAX_TURNOS_HISTORICO);

    await supabase
      .from('whatsapp_conversa_historico')
      .upsert({ chave, mensagens, atualizado_em: new Date().toISOString() }, { onConflict: 'chave' });
  } catch (err) {
    console.warn('[Histórico] Falha ao gravar conversa recente:', err);
  }
}

// Instancia cliente do Supabase com Service Role Key para bypass de RLS no backend
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseServiceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';

const supabase = createClient(supabaseUrl, supabaseServiceKey);

// Configurações do Evolution API
function getCleanEvolutionUrl(): string {
  let url = (process.env.EVOLUTION_API_URL || 'http://13.140.36.50:8080').trim().replace(/\/+$/, '');
  if (!url) return 'http://13.140.36.50:8080';
  
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    url = `http://${url}`;
  }
  
  // Se informou o IP da VPS mas esqueceu da porta 8080, anexa a porta 8080
  if (url === 'http://13.140.36.50' || url === 'https://13.140.36.50') {
    url = 'http://13.140.36.50:8080';
  }
  
  return url;
}

const EVOLUTION_URL = getCleanEvolutionUrl();
const EVOLUTION_API_KEY = credencialTransporteEvolution();
const DEFAULT_INSTANCE = (process.env.EVOLUTION_INSTANCE_NAME || 'lucasimports').trim();

// ── AUXILIAR: Formatar Data com Segurança ──
function formatarDataSegura(dataIso?: string | null): string {
  if (!dataIso) return 'Não definida';
  try {
    const d = new Date(dataIso);
    if (isNaN(d.getTime())) return String(dataIso);
    return d.toLocaleDateString('pt-BR');
  } catch {
    return String(dataIso);
  }
}

// ── GET: Endpoint de Validação & Healthcheck do Webhook ──
export async function GET() {
  return NextResponse.json(
    {
      status: 'online',
      service: 'Phone Center Evolution Webhook Engine + IA Vision OCR',
      timestamp: new Date().toISOString(),
      evolution_url: EVOLUTION_URL ? 'Configurado' : 'Pendente',
      instance: DEFAULT_INSTANCE,
    },
    { status: 200 }
  );
}

// ── AUXILIAR: Gravação não-bloqueante em whatsapp_logs ──
function registrarLogWhatsappAsync(registro: {
  loja_id: string;
  contato: string;
  mensagem: string;
  created_at?: string;
}) {
  const tarefa = async () => {
    try {
      await supabase.from('whatsapp_logs').insert({
        ...registro,
        created_at: registro.created_at || new Date().toISOString(),
      });
    } catch (err) {
      console.warn('[whatsapp_logs] Falha silenciosa ao gravar log:', err);
    }
  };
  try {
    after(tarefa);
  } catch {
    void tarefa();
  }
}

// ── AUXILIAR: Enviar Mensagem via Evolution API com Retorno de MessageId ──
async function despacharMensagemWhatsAppComRetorno(
  instanceName: string,
  destination: string,
  text: string
): Promise<{ ok: boolean; messageId?: string }> {
  if (!EVOLUTION_URL || !EVOLUTION_API_KEY) {
    console.warn('⚠️ EVOLUTION_API_URL ou EVOLUTION_API_KEY não configurados no .env.local');
    return { ok: false };
  }

  const isGroup = destination.endsWith('@g.us');
  const normDest = normalizarTelefoneOuLid(destination);
  const cleanDestination = isGroup ? destination : normDest.replace(/\D/g, '');
  if (!cleanDestination) return { ok: false };

  const cleanText = sanitizarTextoWhatsApp(text);
  const targetInstance = instanceName || DEFAULT_INSTANCE;
  const endpoint = `${EVOLUTION_URL}/message/sendText/${targetInstance}`;

  try {
    const response = await fetchEvolution(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        'Content-Type': 'application/json',
        apikey: EVOLUTION_API_KEY,
      },
      body: JSON.stringify({
        number: cleanDestination,
        text: cleanText,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`❌ Erro ao enviar mensagem via Evolution API (${response.status}):`, errText);
      return { ok: false };
    }

    const resJson = await response.json().catch(() => ({}));
    const messageId = resJson?.key?.id || resJson?.id || undefined;
    console.log(`✅ Mensagem ${messageId || ''} enviada com sucesso para ${cleanDestination} via "${targetInstance}"`);
    return { ok: true, messageId };
  } catch (err: any) {
    console.error('❌ Falha na requisição para Evolution API:', err?.message || err);
    return { ok: false };
  }
}

// ── AUXILIAR: Enviar Mensagem via Evolution API (Retrocompatibilidade) ──
async function despacharMensagemWhatsApp(instanceName: string, destination: string, text: string): Promise<boolean> {
  const res = await despacharMensagemWhatsAppComRetorno(instanceName, destination, text);
  return res.ok;
}

// ── AUXILIAR: Enviar Mensagem Respondendo (Reply/Quote) a uma Mensagem Específica via Evolution API ──
async function despacharMensagemWhatsAppComReply(
  instanceName: string,
  destination: string,
  text: string,
  origem: OrigemReacaoNotinha
): Promise<{ ok: boolean; messageId?: string }> {
  if (!EVOLUTION_URL || !EVOLUTION_API_KEY) return { ok: false };
  if (!origem?.messageId || !origem?.remoteJid) {
    return despacharMensagemWhatsAppComRetorno(instanceName, destination, text);
  }

  const isGroup = destination.endsWith('@g.us');
  const normDest = normalizarTelefoneOuLid(destination);
  const cleanDestination = isGroup ? destination : normDest.replace(/\D/g, '');
  if (!cleanDestination) return { ok: false };

  const cleanText = sanitizarTextoWhatsApp(text);
  const targetInstance = instanceName || DEFAULT_INSTANCE;
  const endpoint = `${EVOLUTION_URL}/message/sendText/${targetInstance}`;
  const quotedKey = {
    remoteJid: origem.remoteJid,
    fromMe: Boolean(origem.fromMe),
    id: origem.messageId,
    ...(origem.participant ? { participant: origem.participant } : {}),
  };

  try {
    const response = await fetchEvolution(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        'Content-Type': 'application/json',
        apikey: EVOLUTION_API_KEY,
      },
      body: JSON.stringify({
        number: cleanDestination,
        text: cleanText,
        quoted: { key: quotedKey },
      }),
    });

    if (response.ok) {
      const resJson = await response.json().catch(() => ({}));
      const messageId = resJson?.key?.id || resJson?.id || undefined;
      console.log(`✅ Reply ${messageId || ''} enviado citando ${origem.messageId} em ${cleanDestination}`);
      return { ok: true, messageId };
    }

    const errText = await response.text().catch(() => response.statusText);
    console.warn(`⚠️ [Reply Evolution] Falha ao citar ${origem.messageId} (${response.status}), tentando envio simples:`, errText.slice(0, 180));
  } catch (err: any) {
    console.warn(`⚠️ [Reply Evolution] Exceção ao citar ${origem.messageId}:`, err?.message || err);
  }

  return despacharMensagemWhatsAppComRetorno(instanceName, destination, text);
}

// ── AUXILIAR: Enviar Documento/PDF via Evolution API (com retry 12/13 dígitos e timeout) ──
async function enviarDocumentoWhatsAppDestino(
  instanceName: string,
  destination: string,
  base64: string,
  fileName: string,
  caption?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!EVOLUTION_URL || !EVOLUTION_API_KEY) {
    console.warn('⚠️ EVOLUTION_API_URL ou EVOLUTION_API_KEY não configurados no .env.local');
    return { ok: false, error: 'Evolution API não configurada' };
  }

  const isGroup = destination.endsWith('@g.us');
  const normDest = normalizarTelefoneOuLid(destination);
  const cleanDestination = isGroup ? destination : normDest.replace(/\D/g, '');
  if (!cleanDestination) return { ok: false, error: 'Destino inválido' };

  const mediaLimpa = String(base64 || '')
    .trim()
    .replace(/^data:application\/pdf;base64,/i, '')
    .replace(/\s+/g, '');
  if (!mediaLimpa) return { ok: false, error: 'PDF vazio' };

  const targetInstance = instanceName || DEFAULT_INSTANCE;
  const endpoint = `${EVOLUTION_URL}/message/sendMedia/${targetInstance}`;
  const captionLimpa = caption ? sanitizarTextoWhatsApp(caption) : '';
  const nomeArqFinal = fileName || 'Recibo.pdf';

  const destinos = [cleanDestination];
  if (!isGroup && cleanDestination.startsWith('55') && cleanDestination.length === 13) {
    destinos.push(cleanDestination.slice(0, 4) + cleanDestination.slice(5));
  } else if (!isGroup && cleanDestination.startsWith('55') && cleanDestination.length === 12) {
    destinos.push(cleanDestination.slice(0, 4) + '9' + cleanDestination.slice(4));
  }

  let ultimoErro = '';
  for (const numeroDestino of destinos) {
    try {
      const response = await fetchEvolution(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(25000),
        headers: {
          'Content-Type': 'application/json',
          apikey: EVOLUTION_API_KEY,
        },
        body: JSON.stringify({
          number: numeroDestino,
          mediatype: 'document',
          mimetype: 'application/pdf',
          fileName: nomeArqFinal,
          caption: captionLimpa,
          media: mediaLimpa,
        }),
      });

      if (response.ok) {
        console.log(`✅ Documento PDF "${nomeArqFinal}" enviado com sucesso para ${numeroDestino} via "${targetInstance}"`);
        return { ok: true };
      }

      const errText = await response.text();
      ultimoErro = `Evolution API (${response.status}): ${errText.slice(0, 200)}`;
      console.warn(`[Evolution API] Falha ao enviar documento para ${numeroDestino}:`, ultimoErro);
    } catch (err: any) {
      ultimoErro = err?.message || 'Erro de conexão com Evolution API';
      console.error('❌ Falha ao enviar documento via Evolution API:', ultimoErro);
    }
  }

  return { ok: false, error: ultimoErro || 'Falha ao enviar documento' };
}

// Cache de suporte a edição de mensagem por instância (evita 2 roundtrips falhos a cada confirmação)
const cacheSuporteEdicaoEvolution = new Map<string, { endpoint: string | null; exp: number }>();

// ── AUXILIAR: Editar Mensagem Original ou Enviar como Resposta ──
async function editarOuResponderMensagemWhatsApp(
  instanceName: string,
  destination: string,
  messageId: string,
  text: string
): Promise<boolean> {
  if (!EVOLUTION_URL || !EVOLUTION_API_KEY) return false;

  const targetInstance = instanceName || DEFAULT_INSTANCE;
  const cleanText = sanitizarTextoWhatsApp(text);
  const isGroup = destination.endsWith('@g.us');
  const normDest = normalizarTelefoneOuLid(destination);
  const cleanDestination = isGroup ? destination : normDest.replace(/\D/g, '');

  if (messageId) {
    const agora = Date.now();
    const cached = cacheSuporteEdicaoEvolution.get(targetInstance);
    const endpointsParaTestar =
      cached && agora < cached.exp
        ? cached.endpoint
          ? [cached.endpoint]
          : []
        : [
            `${EVOLUTION_URL}/chat/updateMessage/${targetInstance}`,
            `${EVOLUTION_URL}/message/updateMessage/${targetInstance}`,
          ];

    for (const ep of endpointsParaTestar) {
      try {
        const res = await fetchEvolution(ep, {
          method: 'POST',
          signal: AbortSignal.timeout(3500),
          headers: {
            'Content-Type': 'application/json',
            apikey: EVOLUTION_API_KEY,
          },
          body: JSON.stringify({
            key: {
              id: messageId,
              remoteJid: cleanDestination,
              fromMe: true,
            },
            text: cleanText,
          }),
        });

        if (res.ok) {
          cacheSuporteEdicaoEvolution.set(targetInstance, { endpoint: ep, exp: agora + 300_000 });
          console.log(`✅ Mensagem ${messageId} editada com sucesso no chat ${cleanDestination}`);
          return true;
        }
      } catch {
        // Tenta o próximo ou cai no fallback
      }
    }

    if (endpointsParaTestar.length > 0) {
      cacheSuporteEdicaoEvolution.set(targetInstance, { endpoint: null, exp: agora + 300_000 });
    }
  }

  // Fallback: se não for possível editar, envia mensagem no chat
  return await despacharMensagemWhatsApp(instanceName, destination, cleanText);
}

// ── AUXILIAR: Enviar Imagem / QR Code via Evolution API ──
async function enviarImagemWhatsApp(
  instanceName: string,
  destination: string,
  mediaUrlOrBase64: string,
  caption?: string
) {
  if (!EVOLUTION_URL || !EVOLUTION_API_KEY) {
    console.warn('⚠️ EVOLUTION_API_URL ou EVOLUTION_API_KEY não configurados no .env.local');
    return false;
  }

  const isGroup = destination.endsWith('@g.us');
  const normDest = normalizarTelefoneOuLid(destination);
  const cleanDestination = isGroup ? destination : normDest.replace(/\D/g, '');
  if (!cleanDestination) return false;

  const targetInstance = instanceName || DEFAULT_INSTANCE;
  const endpoint = `${EVOLUTION_URL}/message/sendMedia/${targetInstance}`;

  // Se for string base64 pura sem o prefixo data URI, inclui o prefixo
  let mediaPayload = mediaUrlOrBase64;
  if (!mediaPayload.startsWith('http://') && !mediaPayload.startsWith('https://') && !mediaPayload.startsWith('data:')) {
    mediaPayload = `data:image/png;base64,${mediaPayload}`;
  }

  try {
    const response = await fetchEvolution(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: EVOLUTION_API_KEY,
      },
      body: JSON.stringify({
        number: cleanDestination,
        mediatype: 'image',
        mimetype: 'image/png',
        caption: caption || '',
        media: mediaPayload,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`❌ Erro ao enviar imagem via Evolution API (${response.status}):`, errText);
      return false;
    }

    console.log(`✅ Imagem enviada com sucesso para ${cleanDestination} via instância "${targetInstance}"`);
    return true;
  } catch (err: any) {
    console.error('❌ Falha na requisição sendMedia para Evolution API:', err?.message || err);
    return false;
  }
}

// ── AUXILIAR: Aprovar Renovação de Loja e Notificar no WhatsApp ──
async function aprovarRenovacaoLoja(
  lojaId: string,
  diasAdicionar: number,
  paymentId: string,
  valor: number,
  instanceName?: string,
  destination?: string
) {
  const { data: loja } = await supabase
    .from('lojas')
    .select('*')
    .eq('id', lojaId)
    .maybeSingle();

  if (!loja) return;

  // Calcula nova data de vencimento
  let baseDate = new Date();
  if (loja.data_vencimento) {
    const parts = String(loja.data_vencimento).split('T')[0].split('-');
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      const day = parseInt(parts[2], 10);
      const vencAtual = new Date(year, month, day);
      if (vencAtual.getTime() > baseDate.getTime()) {
        baseDate = vencAtual;
      }
    }
  }

  const novaDataMs = baseDate.getTime() + diasAdicionar * 24 * 60 * 60 * 1000;
  const novoVencimento = new Date(novaDataMs).toISOString().split('T')[0];
  const [ny, nm, nd] = novoVencimento.split('-');
  const novoVencimentoFmt = `${nd}/${nm}/${ny}`;

  // 1. Atualizar a loja para ativo
  await supabase
    .from('lojas')
    .update({
      plano_status: 'ativo',
      data_vencimento: novoVencimento,
      solicitacao_liberacao_status: 'aprovado',
      ativo: true,
    })
    .eq('id', lojaId);

  // 2. Atualizar histórico
  await supabase
    .from('historico_pagamentos_planos')
    .update({
      status: 'aprovado',
      observacao: `Aprovado (ID: ${paymentId}) | Renovado +${diasAdicionar} dias até ${novoVencimentoFmt}`,
    })
    .eq('mp_payment_id', paymentId);

  // 3. Notificar no WhatsApp
  if (destination) {
    const msgAprovado = `🎉 *PAGAMENTO CONFIRMADO COM SUCESSO!*\n\n` +
      `Recebemos seu PIX de *R$ ${valor.toFixed(2).replace('.', ',')}*!\n` +
      `Sua assinatura foi estendida em *+${diasAdicionar} dias*.\n\n` +
      `📅 *Novo Vencimento*: *${novoVencimentoFmt}*\n` +
      `✅ O sistema está 100% liberado. Boas vendas! 🚀`;
    await despacharMensagemWhatsApp(instanceName || DEFAULT_INSTANCE, destination, msgAprovado);
  }
}

// ── AUXILIAR: Monitorar Ciclo de Vida do PIX (5 minutos com aviso a 1 min de expirar) ──
async function monitorarCicloVidaPix(params: {
  paymentId: string;
  lojaId: string;
  diasAdicionar: number;
  valorFinal: number;
  instanceName: string;
  targetDestination: string;
  tokenMercadoPago: string;
}) {
  const { paymentId, lojaId, diasAdicionar, valorFinal, instanceName, targetDestination, tokenMercadoPago } = params;

  const verificarSeAprovado = async () => {
    // 1. Verifica no banco se já foi aprovado pelo Webhook
    const { data: hist } = await supabase
      .from('historico_pagamentos_planos')
      .select('status')
      .eq('mp_payment_id', paymentId)
      .maybeSingle();

    if (hist?.status === 'aprovado') return true;

    // 2. Consulta API do Mercado Pago
    try {
      const res = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
        headers: { Authorization: `Bearer ${tokenMercadoPago}` },
      });
      if (res.ok) {
        const mpData = await res.json();
        if (mpData.status === 'approved') {
          await aprovarRenovacaoLoja(lojaId, diasAdicionar, paymentId, valorFinal, instanceName, targetDestination);
          return true;
        }
      }
    } catch (e) {
      console.error('Erro ao consultar Mercado Pago no monitoramento:', e);
    }
    return false;
  };

  // Aguarda 4 minutos (240 segundos)
  await new Promise((resolve) => setTimeout(resolve, 240 * 1000));

  if (await verificarSeAprovado()) {
    return;
  }

  // Avisa no WhatsApp que falta 1 minuto para expirar
  await despacharMensagemWhatsApp(
    instanceName,
    targetDestination,
    `⚠️ *Aviso de Expiração do PIX*\n\nResta apenas *1 minuto* para o código PIX de *R$ ${valorFinal.toFixed(2).replace('.', ',')}* expirar!\n\nCaso já tenha efetuado o pagamento, aguarde alguns instantes pela confirmação automática. ✅`
  );

  // Aguarda o minuto final (60 segundos)
  await new Promise((resolve) => setTimeout(resolve, 60 * 1000));

  if (await verificarSeAprovado()) {
    return;
  }

  // Marca como expirado e avisa
  await supabase
    .from('historico_pagamentos_planos')
    .update({
      status: 'expirado',
      observacao: `Expirado após 5 minutos sem pagamento (ID: ${paymentId})`,
    })
    .eq('mp_payment_id', paymentId);

  await despacharMensagemWhatsApp(
    instanceName,
    targetDestination,
    `⌛ *Código PIX Expirado*\n\nO prazo de 5 minutos encerrou e o código PIX foi cancelado para sua segurança.\n\nPara gerar um novo quando quiser, basta enviar:\n👉 *!plano pagar*`
  );
}

// ── AUXILIAR: Resolver ID da Loja ──

// ── AUXILIAR: Gerar Variantes de Telefone (Brasileiro e Internacional) ──
function obterVariantesTelefone(rawPhone: string): string[] {
  const rawTrimmed = String(rawPhone || '').trim();
  const comMais = rawTrimmed.startsWith('+');
  const digits = rawTrimmed.replace(/\D/g, '');
  if (!digits) return [];
  const variants = new Set<string>();
  variants.add(digits);
  variants.add(`+${digits}`);

  // Se explicitamente começa com '+' e não é Brasil (55), é internacional: não adiciona 55
  if (comMais && !digits.startsWith('55')) {
    return Array.from(variants);
  }

  // Se começa com 55 e tem comprimento típico brasileiro (12 ou 13 dígitos)
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    const local = digits.substring(2);
    variants.add(local);
    const ddd = local.substring(0, 2);
    const num = local.substring(2);
    if (num.length === 9 && num.startsWith('9')) {
      variants.add(`55${ddd}${num.substring(1)}`);
      variants.add(`${ddd}${num.substring(1)}`);
    } else if (num.length === 8) {
      variants.add(`55${ddd}9${num}`);
      variants.add(`${ddd}9${num}`);
    }
  } else if (digits.length >= 10 && digits.length <= 11) {
    const ddd = digits.substring(0, 2);
    const dddNum = parseInt(ddd, 10);
    const eDddBrasil = dddNum >= 11 && dddNum <= 99;
    const eCelularBrasil = digits.length === 11 && digits.charAt(2) === '9';
    const eFixoBrasil = digits.length === 10;

    // Só aplica regras brasileiras se parecer DDD válido do Brasil e nono dígito/fixo
    if (eDddBrasil && (eCelularBrasil || eFixoBrasil)) {
      variants.add(`55${digits}`);
      const num = digits.substring(2);
      if (num.length === 9 && num.startsWith('9')) {
        variants.add(`55${ddd}${num.substring(1)}`);
        variants.add(`${ddd}${num.substring(1)}`);
      } else if (num.length === 8) {
        variants.add(`55${ddd}9${num}`);
        variants.add(`${ddd}9${num}`);
      }
    }
  }

  return Array.from(variants);
}

interface UsuarioResolvido {
  id?: string;
  usuarioId?: string;
  lojaId: string;
  lojaNome: string;
  usuarioNome: string;
  papel: 'owner' | 'staff' | 'motoboy' | 'nenhum';
  planoTipo?: string;
  planoStatus?: string;
  dataVencimento?: string;
  diasRestantes?: number;
  isTrial?: boolean;
}

// ── MAPA DE LIDs DO WHATSAPP (Linked Device Identifiers) PARA NÚMEROS REAIS ──
const MAPA_LID_PARA_TELEFONE: Record<string, string> = {
  '105278892703905': '5531993586377',
};

function normalizarTelefoneOuLid(jidOuPhone?: string | null): string {
  if (!jidOuPhone) return '';
  const limpo = String(jidOuPhone).replace(/@.*$/, '').replace(/\D/g, '');
  return MAPA_LID_PARA_TELEFONE[limpo] || limpo;
}

// ── AUXILIAR: Verificar se o Telefone Pertence ao Moderador Geral / Dono do Bot ──
function verificarSeModeradorOuDonoGeral(telefone?: string | null): boolean {
  if (!telefone) return false;
  const clean = String(telefone).replace(/\D/g, '');
  if (!clean) return false;
  return (
    clean === '5531993586377' ||
    clean === '553193586377' ||
    clean === '31993586377' ||
    clean === '3193586377' ||
    clean === '105278892703905' ||
    clean.includes('105278892703905') ||
    clean.endsWith('31993586377') ||
    clean.endsWith('3193586377')
  );
}

// ── AUXILIAR: Restrição de Comandos por Áudio ao Chat Privado Pessoal do Dono ──
function verificarPermissaoAudioPrivado(params: {
  isGroup: boolean;
  ehModeradorMaster: boolean;
  authorPhone: string;
  senderPhone: string;
  remoteJid: string;
}): boolean {
  if (params.isGroup) return false;
  if (
    params.ehModeradorMaster ||
    verificarSeModeradorOuDonoGeral(params.senderPhone) ||
    verificarSeModeradorOuDonoGeral(params.remoteJid)
  ) {
    return true;
  }

  const allowlistEnv = (process.env.WHATSAPP_AUDIO_PRIVADO_PHONES || '').trim();
  if (!allowlistEnv) return false;

  const extras = allowlistEnv
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  return extras.some(
    (tel) =>
      telefonesConferem(tel, params.authorPhone) ||
      telefonesConferem(tel, params.senderPhone) ||
      telefonesConferem(tel, params.remoteJid)
  );
}

// ── AUXILIAR: Comparação Robusta de Telefones (DDI 55, DDD e 9º Dígito) ──
function telefonesConferem(telA?: string | null, telB?: string | null): boolean {
  if (!telA || !telB) return false;
  const normA = normalizarTelefoneOuLid(telA);
  const normB = normalizarTelefoneOuLid(telB);
  const a = String(normA).replace(/@.*$/, '').replace(/\D/g, '');
  const b = String(normB).replace(/@.*$/, '').replace(/\D/g, '');
  if (!a || !b) return false;

  // 1. Igualdade exata
  if (a === b) return true;

  // 2. Um termina com o outro (desde que ambos tenham ao menos 10 dígitos)
  if (a.length >= 10 && b.length >= 10 && (a.endsWith(b) || b.endsWith(a))) {
    return true;
  }

  // 3. Compara variantes de ambos
  const varsA = obterVariantesTelefone(a);
  const varsB = obterVariantesTelefone(b);
  if (varsA.includes(b) || varsB.includes(a)) return true;
  for (const va of varsA) {
    if (varsB.includes(va)) return true;
  }

  // 4. Comparação pelos últimos 8 dígitos + DDD
  if (a.length >= 8 && b.length >= 8) {
    const last8A = a.slice(-8);
    const last8B = b.slice(-8);
    if (last8A === last8B) {
      if (a.length >= 10 && b.length >= 10) {
        const dddA = a.length >= 11 ? a.slice(-11, -9) : a.slice(-10, -8);
        const dddB = b.length >= 11 ? b.slice(-11, -9) : b.slice(-10, -8);
        return dddA === dddB;
      }
      return true;
    }
  }

  return false;
}

/**
 * Primeiro JID de telefone ("...@s.whatsapp.net") da lista; sem nenhum, o primeiro não vazio
 * (pode ser um LID, que só é convertido pelo MAPA_LID_PARA_TELEFONE).
 */
function escolherJidDeTelefone(candidatos: unknown[]): string {
  const lista = candidatos.map((c) => String(c ?? '').trim()).filter(Boolean);
  return lista.find((j) => j.endsWith('@s.whatsapp.net') || j.endsWith('@c.us')) || lista[0] || '';
}

// ── AUXILIAR: Números de WhatsApp de um colaborador da equipe ──
// O vendedor pode chamar o bot pelo número pessoal ou pelo da loja (whatsapp_2).
function numerosDoColaborador(t: { whatsapp?: unknown; telefone?: unknown; whatsapp_2?: unknown }): string[] {
  return [t.whatsapp, t.telefone, t.whatsapp_2].map((n) => String(n ?? '').trim()).filter(Boolean);
}

function colaboradorTemNumero(
  t: { whatsapp?: unknown; telefone?: unknown; whatsapp_2?: unknown },
  telefone: string
): boolean {
  return numerosDoColaborador(t).some((n) => telefonesConferem(n, telefone));
}

// ── CACHE E PERSISTÊNCIA DE MODO DO CHAT (Auto / Vendas / Estoque / Múltiplo / Teste / Completo / Padrão / Off) ──
export type ModoChat = 'teste' | 'padrao' | 'off' | 'vendas' | 'estoque' | 'completo' | 'multiplo' | 'auto';
const cacheModosChat = new Map<string, { modo: ModoChat; exp: number }>();

async function obterModoChat(remoteJid: string): Promise<ModoChat> {
  if (!remoteJid) return 'padrao';
  const agora = Date.now();
  const cached = cacheModosChat.get(remoteJid);
  if (cached && agora < cached.exp) {
    return cached.modo;
  }
  try {
    const { data } = await supabase
      .from('whatsapp_antiflood_cache')
      .select('chave')
      .ilike('chave', `chat_mode:${remoteJid}:%`)
      .limit(1)
      .maybeSingle();

    if (data?.chave) {
      const partes = data.chave.split(':');
      const modoSalvo = partes[partes.length - 1];
      if (
        modoSalvo === 'teste' ||
        modoSalvo === 'off' ||
        modoSalvo === 'padrao' ||
        modoSalvo === 'vendas' ||
        modoSalvo === 'estoque' ||
        modoSalvo === 'completo' ||
        modoSalvo === 'multiplo' ||
        modoSalvo === 'auto'
      ) {
        cacheModosChat.set(remoteJid, { modo: modoSalvo, exp: agora + 300000 });
        return modoSalvo;
      }
      if (modoSalvo === 'automatico' || modoSalvo === 'automático' || modoSalvo === 'piloto' || modoSalvo === 'autovendas') {
        cacheModosChat.set(remoteJid, { modo: 'auto', exp: agora + 300000 });
        return 'auto';
      }
      if (modoSalvo === 'múltiplo' || modoSalvo === 'lote') {
        cacheModosChat.set(remoteJid, { modo: 'multiplo', exp: agora + 300000 });
        return 'multiplo';
      }
      if (modoSalvo === 'venda' || modoSalvo === 'notinhas' || modoSalvo === 'notinha') {
        cacheModosChat.set(remoteJid, { modo: 'vendas', exp: agora + 300000 });
        return 'vendas';
      }
      if (modoSalvo === 'full' || modoSalvo === 'tudo') {
        cacheModosChat.set(remoteJid, { modo: 'completo', exp: agora + 300000 });
        return 'completo';
      }
      // Retrocompatibilidade com modos legados
      if (modoSalvo === 'comandos' || modoSalvo === 'normal') {
        cacheModosChat.set(remoteJid, { modo: 'padrao', exp: agora + 300000 });
        return 'padrao';
      }
    }
  } catch (err) {
    console.warn('Erro ao obter modo do chat:', err);
  }
  cacheModosChat.set(remoteJid, { modo: 'padrao', exp: agora + 300000 });
  return 'padrao';
}

async function definirModoChat(remoteJid: string, modo: ModoChat): Promise<boolean> {
  if (!remoteJid) return false;
  const agora = Date.now();
  cacheModosChat.set(remoteJid, { modo, exp: agora + 300000 });
  try {
    await supabase
      .from('whatsapp_antiflood_cache')
      .delete()
      .ilike('chave', `chat_mode:${remoteJid}:%`);

    await supabase
      .from('whatsapp_antiflood_cache')
      .upsert({
        chave: `chat_mode:${remoteJid}:${modo}`,
        timestamp: agora,
      });
    return true;
  } catch (err) {
    console.error('Erro ao salvar modo do chat:', err);
    return false;
  }
}

// ── CACHES DE CURTO PRAZO PARA REDUZIR LATÊNCIA DE CONSULTAS REPETIDAS NO SUPABASE ──
const cacheLojaIdPorInstancia = new Map<string, { lojaId: string | null; exp: number }>();
const cacheUsuarioResolvido = new Map<string, { usuario: UsuarioResolvido | null; exp: number }>();
const cachePlanoLoja = new Map<string, { plano: TipoPlano; exp: number }>();
const TTL_CACHE_LOJA_MS = 2 * 60 * 1000; // 2 minutos
const TTL_CACHE_USUARIO_MS = 60 * 1000; // 1 minuto

// ── AUXILIAR: Resolver Loja e Usuário a partir do Telefone de Quem Enviou ──
async function resolverLojaEUsuarioPorTelefone(
  authorPhone: string,
  instanceName?: string,
  isGroup: boolean = false,
  lojaIdConhecida?: string | null
): Promise<UsuarioResolvido | null> {
  const normPhone = normalizarTelefoneOuLid(authorPhone);
  const variants = obterVariantesTelefone(normPhone);
  if (variants.length === 0) return null;

  const chaveCache = `${normPhone}|${instanceName || ''}|${isGroup ? 'g' : 'p'}|${lojaIdConhecida || ''}`;
  const agoraCache = Date.now();
  const cachedUser = cacheUsuarioResolvido.get(chaveCache);
  if (cachedUser && agoraCache < cachedUser.exp) {
    return cachedUser.usuario;
  }

  const salvarECachear = (res: UsuarioResolvido | null): UsuarioResolvido | null => {
    if (cacheUsuarioResolvido.size > 300) cacheUsuarioResolvido.clear();
    cacheUsuarioResolvido.set(chaveCache, { usuario: res, exp: Date.now() + TTL_CACHE_USUARIO_MS });
    return res;
  };

  // Resolve loja vinculada à instância da Evolution API (reaproveita se já resolvida antes)
  const lojaIdInstancia =
    lojaIdConhecida !== undefined
      ? lojaIdConhecida
      : instanceName
        ? await resolverLojaId(instanceName)
        : null;

  if (!lojaIdInstancia) return null;
  // 0. Caso seja o Moderador Master / Dono do Bot (Lucas), concede acesso irrestrito
  if (!isGroup && verificarSeModeradorOuDonoGeral(normPhone)) {
    let lojaAlvo: any = null;
    if (lojaIdInstancia) {
      const { data: l } = await supabase.from('lojas').select('id, nome, plano_tipo, plano_status, data_vencimento').eq('ativo',true).eq('id', lojaIdInstancia).maybeSingle();
      lojaAlvo = l;
    }
    if (!lojaAlvo) return null;
    return salvarECachear({
      lojaId: lojaAlvo.id,
      lojaNome: lojaAlvo.nome || 'Phone Center',
      usuarioNome: 'Lucas',
      papel: 'owner',
      planoTipo: lojaAlvo.plano_tipo,
      planoStatus: lojaAlvo.plano_status,
      dataVencimento: lojaAlvo.data_vencimento,
    });
  }

  // 1-3. Busca em paralelo nas tabelas tecnicos, whatsapp_permissoes e perfis (filtrando pela loja da instância primeiro quando disponível)
  try {
    // '*' e não a lista de colunas: whatsapp_2 só existe depois da migration, e a lista
    // fixa derrubaria a busca inteira da equipe antes dela.
    const qTecs = supabase.from('tecnicos').select('*');
    const qPerms = supabase.from('whatsapp_permissoes').select('loja_id, telefone, nome, papel, ativo').eq('ativo', true);

    const [resTecs, resPerms] = await Promise.all([
      lojaIdInstancia ? qTecs.eq('loja_id', lojaIdInstancia) : qTecs,
      lojaIdInstancia ? qPerms.eq('loja_id', lojaIdInstancia) : qPerms,
    ]);

    let tecs = resTecs.data || [];
    let perms = resPerms.data || [];

    const acharTec = (lista: typeof tecs) => {
      const matchingTecs = lista.filter((t) => {
        if (t.ativo === false) return false;
        return colaboradorTemNumero(t, normPhone);
      });
      return (lojaIdInstancia ? matchingTecs.find((t) => t.loja_id === lojaIdInstancia) : null) || matchingTecs[0];
    };

    const acharPerm = (lista: typeof perms) => {
      const matchingPerms = lista.filter((p) => telefonesConferem(p.telefone, normPhone));
      return (lojaIdInstancia ? matchingPerms.find((x) => x.loja_id === lojaIdInstancia) : null) || matchingPerms[0];
    };

    let matchTec = acharTec(tecs);
    let matchPerm = !matchTec ? acharPerm(perms) : undefined;

    if (matchTec && matchTec.loja_id) {
      const { data: loja } = await supabase
        .from('lojas')
        .select('id, nome, plano_tipo, plano_status, data_vencimento').eq('ativo',true)
        .eq('id', matchTec.loja_id)
        .maybeSingle();

      if (loja) {
        let diasRestantes = 0;
        if (loja.data_vencimento) {
          const vDate = new Date(loja.data_vencimento);
          diasRestantes = Math.ceil((vDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
        }

        const cargoStr = String(matchTec.cargo || matchTec.tipo || '').toLowerCase();
        const papel: 'owner' | 'staff' | 'motoboy' =
          ['owner', 'dono', 'admin', 'gerente', 'administrador', 'proprietario'].some((c) => cargoStr.includes(c))
            ? 'owner'
            : ['motoboy', 'entregador'].some((c) => cargoStr.includes(c))
            ? 'motoboy'
            : 'staff';

        return salvarECachear({
          lojaId: loja.id,
          lojaNome: loja.nome || 'Phone Center',
          usuarioNome: matchTec.nome || 'Vendedor',
          usuarioId: matchTec.id,
          papel,
          planoTipo: loja.plano_tipo,
          planoStatus: loja.plano_status || 'ativo',
          dataVencimento: loja.data_vencimento || undefined,
          diasRestantes,
        });
      }
    }

    if (matchPerm) {
      const { data: loja } = await supabase
        .from('lojas')
        .select('id, nome, plano_tipo, plano_status, data_vencimento').eq('ativo',true)
        .eq('id', matchPerm.loja_id)
        .maybeSingle();

      if (loja) {
        let diasRestantes = 0;
        if (loja.data_vencimento) {
          const vDate = new Date(loja.data_vencimento);
          diasRestantes = Math.ceil((vDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
        }

        return salvarECachear({
          lojaId: loja.id,
          lojaNome: loja.nome || 'Phone Center',
          usuarioNome: matchPerm.nome || 'Colaborador',
          papel: (matchPerm.papel as any) || 'staff',
          planoTipo: loja.plano_tipo,
          planoStatus: loja.plano_status || 'ativo',
          dataVencimento: loja.data_vencimento || undefined,
          diasRestantes,
        });
      }
    }

  } catch (err) {
    console.warn('Erro ao consultar equipe/permissoes:', err);
  }

  // 4. Busca na tabela lojas (dono da loja)
  try {
    const qLojas = supabase
      .from('lojas')
      .select('id, nome, telefone, dono_whatsapp, plano_tipo, plano_status, data_vencimento')
      .eq('ativo', true);
    const { data: lojas } = lojaIdInstancia ? await qLojas.eq('id', lojaIdInstancia) : await qLojas;

    if (lojas && lojas.length > 0) {
      const lojasFiltradas = (lojaIdInstancia ? lojas.filter((l) => l.id === lojaIdInstancia) : lojas);
      const matchLoja = (lojasFiltradas.length > 0 ? lojasFiltradas : lojas).find((l) =>
        telefonesConferem(l.telefone, normPhone) || telefonesConferem(l.dono_whatsapp, normPhone)
      );

      if (matchLoja) {
        let diasRestantes = 0;
        if (matchLoja.data_vencimento) {
          const vDate = new Date(matchLoja.data_vencimento);
          diasRestantes = Math.ceil((vDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
        }

        return salvarECachear({
          lojaId: matchLoja.id,
          lojaNome: matchLoja.nome || 'Phone Center',
          usuarioNome: 'Proprietário',
          papel: 'owner',
          planoTipo: matchLoja.plano_tipo,
          planoStatus: matchLoja.plano_status || 'ativo',
          dataVencimento: matchLoja.data_vencimento || undefined,
          diasRestantes,
        });
      }
    }
  } catch (err) {
    console.warn('Erro ao consultar lojas:', err);
  }

  return salvarECachear(null);
}

async function resolverLojaId(instanceName?: string): Promise<string | null> {
  if (!instanceName) return null;

  const agora = Date.now();
  const cached = cacheLojaIdPorInstancia.get(instanceName);
  if (cached && agora < cached.exp) {
    return cached.lojaId;
  }

  if (instanceName.startsWith('loja-')) {
    const extractedId = instanceName.replace('loja-', '').trim();
    if (extractedId.length >= 30) {
      cacheLojaIdPorInstancia.set(instanceName, { lojaId: extractedId, exp: agora + TTL_CACHE_LOJA_MS });
      return extractedId;
    }
  }

  // Busca na tabela whatsapp_sessions pelo session_name
  try {
    const { data: session } = await supabase
      .from('whatsapp_sessions')
      .select('loja_id')
      .eq('session_name', instanceName)
      .maybeSingle();

    if (session?.loja_id) {
      cacheLojaIdPorInstancia.set(instanceName, { lojaId: session.loja_id, exp: agora + TTL_CACHE_LOJA_MS });
      return session.loja_id;
    }
  } catch (eSess) {
    console.warn('Aviso busca session por instanceName:', eSess);
  }

  cacheLojaIdPorInstancia.set(instanceName, { lojaId: null, exp: agora + 30_000 });
  return null;
}

interface PermissaoWhatsAppResult {
  autorizado: boolean;
  papel: 'owner' | 'staff' | 'motoboy' | 'nenhum' | 'nao_configurado';
  motivo?: string;
}

// ── AUXILIAR: Verificar Permissão de Usuário por WhatsApp ──
async function verificarPermissaoWhatsApp(
  lojaId: string,
  telefone: string,
  papeisPermitidos: ('owner' | 'staff' | 'motoboy')[] = ['owner', 'staff']
): Promise<PermissaoWhatsAppResult> {
  const normPhone = normalizarTelefoneOuLid(telefone);

  // 1. Super Admin / Dono Geral (Lucas) tem acesso irrestrito em todas as lojas
  if (verificarSeModeradorOuDonoGeral(normPhone)) {
    return { autorizado: true, papel: 'owner' };
  }

  if (!lojaId) {
    return { autorizado: false, papel: 'nenhum', motivo: 'Loja não identificada' };
  }

  const cleanPhone = (normPhone || '').replace(/\D/g, '');
  if (!cleanPhone) {
    return { autorizado: false, papel: 'nenhum', motivo: 'Telefone inválido' };
  }

  try {
    // 2. Verifica se é o dono da loja na tabela 'lojas'
    const { data: loja } = await supabase
      .from('lojas')
      .select('telefone, dono_whatsapp')
      .eq('id', lojaId)
      .maybeSingle();

    if (loja && (telefonesConferem(loja.dono_whatsapp, cleanPhone) || telefonesConferem(loja.telefone, cleanPhone))) {
      return { autorizado: true, papel: 'owner' };
    }

    // 3. Verifica na tabela 'tecnicos' (Vendedores, Gerentes e Equipe cadastrados no sistema para esta loja)
    const { data: tecnicos } = await supabase
      .from('tecnicos')
      .select('*')
      .eq('loja_id', lojaId);

    if (tecnicos && tecnicos.length > 0) {
      const tecEncontrado = tecnicos.find((t) => {
        if (t.ativo === false) return false;
        return colaboradorTemNumero(t, cleanPhone);
      });

      if (tecEncontrado) {
        const cargoStr = String(tecEncontrado.cargo || tecEncontrado.tipo || '').toLowerCase();
        const papel: 'owner' | 'staff' | 'motoboy' =
          ['owner', 'dono', 'admin', 'gerente', 'administrador', 'proprietario'].some((c) => cargoStr.includes(c))
            ? 'owner'
            : ['motoboy', 'entregador'].some((c) => cargoStr.includes(c))
            ? 'motoboy'
            : 'staff';

        if (papeisPermitidos.includes(papel)) {
          return { autorizado: true, papel };
        }
        return { autorizado: false, papel, motivo: `Cargo/Papel '${papel}' não autorizado para esta ação` };
      }
    }

    // 4. Verifica na tabela 'perfis' (Usuários cadastrados no painel web vinculados a esta loja)
    const { data: perfis } = await supabase
      .from('perfis')
      .select('id, nome, telefone, role')
      .eq('loja_id', lojaId);

    if (perfis && perfis.length > 0) {
      const perfilEncontrado = perfis.find((p) => telefonesConferem(p.telefone, cleanPhone));
      if (perfilEncontrado) {
        const roleStr = String(perfilEncontrado.role || '').toLowerCase();
        const papel: 'owner' | 'staff' | 'motoboy' =
          roleStr === 'admin' || roleStr === 'super_admin' ? 'owner' : 'staff';

        if (papeisPermitidos.includes(papel)) {
          return { autorizado: true, papel };
        }
        return { autorizado: false, papel, motivo: `Papel '${papel}' não autorizado para esta ação` };
      }
    }

    // 5. Verifica na tabela 'whatsapp_permissoes' da loja
    const { data: permissoes } = await supabase
      .from('whatsapp_permissoes')
      .select('*')
      .eq('loja_id', lojaId)
      .eq('ativo', true);

    if (permissoes && permissoes.length > 0) {
      const permissaoEncontrada = permissoes.find((p) => telefonesConferem(p.telefone, cleanPhone));
      if (permissaoEncontrada) {
        const papel = (permissaoEncontrada.papel || 'staff') as 'owner' | 'staff' | 'motoboy';
        if (papeisPermitidos.includes(papel)) {
          return { autorizado: true, papel };
        }
        return { autorizado: false, papel, motivo: `Papel '${papel}' não autorizado para esta ação` };
      }
    }

    // 6. Rollout seguro: se não há equipe ou permissões configuradas na loja
    const temEquipeCadastrada =
      (tecnicos && tecnicos.some((t) => t.ativo !== false && numerosDoColaborador(t).length > 0)) ||
      (perfis && perfis.some((p) => p.telefone)) ||
      (permissoes && permissoes.length > 0);

    if (!temEquipeCadastrada) {
      return { autorizado: true, papel: 'nao_configurado' };
    }

    return { autorizado: false, papel: 'nenhum', motivo: 'Número não cadastrado na equipe desta loja' };
  } catch (err: any) {
    console.error('❌ Falha inesperada ao verificar permissão:', err);
    return { autorizado: true, papel: 'nao_configurado' };
  }
}

// ── AUXILIAR: Verificar se a loja é a Lucas Imports ──
async function verificarSeLojaLucasImports(lojaId: string | null, instanceName: string): Promise<boolean> {


  if (lojaId) {
    const { data: loja } = await supabase
      .from('lojas')
      .select('nome')
      .eq('id', lojaId)
      .maybeSingle();

    const cleanNome = (loja?.nome || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cleanNome.includes('lucasimports')) return true;
  }

  return false;
}

// Cache do endpoint de mídia funcional por instância (evita 1 chamada 404 a cada foto/áudio)
const cacheEndpointMidiaEvolution = new Map<string, 'find' | 'get'>();

// ── AUXILIAR: Buscar Base64 de Mídia na Evolution API caso não venha no webhook ──
async function buscarMidiaBase64Evolution(
  instanceName: string,
  messageId: string,
  messageObj: any,
  remoteJid?: string,
  defaultMimeType: string = 'image/jpeg'
): Promise<{ base64: string; mimetype: string } | null> {
  if (!EVOLUTION_URL || !EVOLUTION_API_KEY) return null;
  const targetInstance = instanceName || DEFAULT_INSTANCE;

  const tentarFind = async () => {
    try {
      const res = await fetchEvolution(`${EVOLUTION_URL}/chat/findMediaBase64/${targetInstance}`, {
        method: 'POST',
        signal: AbortSignal.timeout(12000),
        headers: {
          'Content-Type': 'application/json',
          apikey: EVOLUTION_API_KEY,
        },
        body: JSON.stringify({
          message: {
            key: {
              id: messageId,
              ...(remoteJid ? { remoteJid } : {}),
            },
          },
          convertToMp4: false,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const b64 = data.base64 || data.data?.base64 || data.media;
        if (b64 && typeof b64 === 'string') {
          cacheEndpointMidiaEvolution.set(targetInstance, 'find');
          return {
            base64: b64,
            mimetype: data.mimetype || defaultMimeType,
          };
        }
      }
    } catch (err) {
      console.warn('⚠️ Falha ao buscar media via /chat/findMediaBase64:', err);
    }
    return null;
  };

  const tentarGet = async () => {
    try {
      const res2 = await fetchEvolution(`${EVOLUTION_URL}/chat/getBase64FromMediaMessage/${targetInstance}`, {
        method: 'POST',
        signal: AbortSignal.timeout(12000),
        headers: {
          'Content-Type': 'application/json',
          apikey: EVOLUTION_API_KEY,
        },
        body: JSON.stringify({
          message: messageObj,
          convertToMp4: false,
        }),
      });

      if (res2.ok) {
        const data2 = await res2.json();
        const b64_2 = data2.base64 || data2.data?.base64 || data2.media;
        if (b64_2 && typeof b64_2 === 'string') {
          cacheEndpointMidiaEvolution.set(targetInstance, 'get');
          return {
            base64: b64_2,
            mimetype: data2.mimetype || defaultMimeType,
          };
        }
      }
    } catch (err2) {
      console.warn('⚠️ Falha ao buscar media via /chat/getBase64FromMediaMessage:', err2);
    }
    return null;
  };

  const preferido = cacheEndpointMidiaEvolution.get(targetInstance);
  if (preferido === 'get') {
    return (await tentarGet()) || (await tentarFind());
  }
  return (await tentarFind()) || (await tentarGet());
}

// ── AUXILIAR: Enviar Reação (Emoji) em uma Mensagem via Evolution API ──
async function enviarReacaoWhatsApp(
  instanceName: string,
  origem: OrigemReacaoNotinha,
  emoji: string
): Promise<boolean> {
  if (!EVOLUTION_URL || !EVOLUTION_API_KEY || !origem?.messageId || !origem?.remoteJid) {
    return false;
  }

  const targetInstance = instanceName || DEFAULT_INSTANCE;
  const endpoint = `${EVOLUTION_URL}/message/sendReaction/${targetInstance}`;
  const keyPayload = {
    remoteJid: origem.remoteJid,
    fromMe: Boolean(origem.fromMe),
    id: origem.messageId,
    ...(origem.participant ? { participant: origem.participant } : {}),
  };

  try {
    const res = await fetchEvolution(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        'Content-Type': 'application/json',
        apikey: EVOLUTION_API_KEY,
      },
      body: JSON.stringify({
        key: keyPayload,
        reaction: emoji,
      }),
    });

    if (res.ok) {
      console.log(`✅ [Reação] Emoji "${emoji}" aplicado na mensagem ${origem.messageId} em ${origem.remoteJid}`);
      return true;
    }

    const resFallback = await fetchEvolution(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        'Content-Type': 'application/json',
        apikey: EVOLUTION_API_KEY,
      },
      body: JSON.stringify({
        reactionMessage: {
          key: keyPayload,
          text: emoji,
        },
      }),
    });

    if (resFallback.ok) {
      console.log(`✅ [Reação] Emoji "${emoji}" aplicado (fallback) na mensagem ${origem.messageId}`);
      return true;
    }

    const errText = await resFallback.text().catch(() => res.statusText);
    console.warn(`⚠️ [Reação] Falha ao enviar reação "${emoji}" para ${origem.messageId}:`, errText);
    return false;
  } catch (err: any) {
    console.warn('⚠️ [Reação] Exceção ao enviar reação via Evolution API:', err?.message || err);
    return false;
  }
}

// ── GRUPO DE ATACADO: FOTO + NOME DO LOJISTA VIRA SAÍDA DE ATACADO ──
// Regras em src/lib/atacado/saidaPeloGrupo.ts; banco em handlers/saidaAtacadoGrupoHandler.ts.
// Combinado com o dono: no grupo o bot só reage ✅ e escreve quando algo não bate.

interface PostComFoto {
  remoteJid: string;
  messageId: string;
  participant?: string;
}

/** Responde no grupo citando o post da foto (cai no envio simples se a Evolution recusar a citação). */
async function responderCitandoWhatsApp(
  instanceName: string,
  destination: string,
  text: string,
  citada?: PostComFoto | null
): Promise<{ ok: boolean; messageId?: string }> {
  if (citada?.messageId && destination.endsWith('@g.us') && EVOLUTION_URL && EVOLUTION_API_KEY) {
    try {
      const res = await fetchEvolution(`${EVOLUTION_URL}/message/sendText/${instanceName || DEFAULT_INSTANCE}`, {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', apikey: EVOLUTION_API_KEY },
        body: JSON.stringify({
          number: destination,
          text: sanitizarTextoWhatsApp(text),
          quoted: {
            key: {
              id: citada.messageId,
              remoteJid: citada.remoteJid,
              fromMe: false,
              ...(citada.participant ? { participant: citada.participant } : {}),
            },
            message: { conversation: '' },
          },
        }),
      });
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        return { ok: true, messageId: json?.key?.id || json?.id || undefined };
      }
    } catch {
      // envio simples abaixo
    }
  }
  return despacharMensagemWhatsAppComRetorno(instanceName, destination, text);
}

async function ehGrupoDeAtacado(lojaId: string | null, grupoJid: string): Promise<boolean> {
  return Boolean(lojaId && (await vinculoGrupo(grupoJid, { loja: lojaId }))?.finalidade === 'atacado');
}

/** true na primeira vez dentro da janela; evita repetir o mesmo aviso a cada foto. */
async function avisarSoUmaVez(chave: string, janelaMs: number): Promise<boolean> {
  try {
    const { data } = await supabase.from('whatsapp_antiflood_cache').select('timestamp').eq('chave', chave).maybeSingle();
    if (data && Date.now() - Number(data.timestamp || 0) < janelaMs) return false;
    await supabase.from('whatsapp_antiflood_cache').upsert({ chave, timestamp: Date.now() });
  } catch {
    // na dúvida, avisa
  }
  return true;
}

function reagirNoPost(instanceName: string, post: PostComFoto | undefined, emoji: string) {
  if (!post?.messageId) return Promise.resolve(false);
  return enviarReacaoWhatsApp(
    instanceName,
    { remoteJid: post.remoteJid, messageId: post.messageId, fromMe: false, ...(post.participant ? { participant: post.participant } : {}) },
    emoji
  );
}

/** Primeira leitura do post: reage ✅, ou explica o problema e deixa a pendência esperando resposta. */
async function responderSaidaDoGrupo(p: {
  instanceName: string;
  grupo: string;
  lojaId: string;
  post: PostComFoto;
  resultado: ResultadoSaidaPeloGrupo;
  vendaAtacado: VendaAtacadoDetectada;
  leitura: LeituraFotoSaida;
  quem: string;
  jids: string[];
}): Promise<string> {
  const r = p.resultado;
  if (r.tipo === 'registrada' || r.tipo === 'foto_na_saida') {
    await reagirNoPost(p.instanceName, p.post, '✅');
    if (r.tipo === 'foto_na_saida' && r.aviso) await responderCitandoWhatsApp(p.instanceName, p.grupo, r.aviso, p.post);
    return r.tipo === 'registrada' ? `Saída #${numeroDaSaida(r.saida.id)} registrada.` : `Foto juntada à saída #${numeroDaSaida(r.saida.id)}.`;
  }

  const envio = await responderCitandoWhatsApp(p.instanceName, p.grupo, r.mensagem, p.post);
  if (r.tipo === 'pendente') {
    const dados: DadosVendaAtacadoPendente = {
      id: `saida-pend-${Date.now()}`,
      lojaId: p.lojaId,
      vendaAtacado: p.vendaAtacado,
      fotos: [
        {
          imei: p.leitura.imei,
          modelo: p.leitura.modelo,
          capacidade: p.leitura.capacidade,
          cor: p.leitura.cor,
          pushName: p.quem,
          timestamp: Date.now(),
        },
      ],
      usuarioNome: p.quem,
      motivoEstoque: r.motivo,
      criadoEm: Date.now(),
      destino: 'saida',
      leituraSaida: p.leitura,
      fotoCaminho: r.fotoCaminho,
      origemFoto: p.post,
    };
    await salvarVendaAtacadoPendente(supabase, p.lojaId, p.jids, envio.messageId || dados.id, dados);
    return 'Saída do grupo aguardando IMEI ou confirmação.';
  }
  return 'Saída do grupo recusada.';
}

/**
 * Quem postou no grupo de atacado não está na equipe: todo post ignorado ganha ⚠️ (para ninguém
 * achar que foi registrado) e a explicação vai no máximo uma vez a cada 6 horas por pessoa.
 */
async function avisarAutorForaDaEquipe(p: {
  instanceName: string;
  grupo: string;
  post: PostComFoto;
  lojista?: string | null;
  nome: string;
  telefone: string;
}): Promise<void> {
  await reagirNoPost(p.instanceName, p.post, '⚠️');
  if (!(await avisarSoUmaVez(`aviso_sem_cadastro:${p.post.remoteJid}:${p.telefone}`, 6 * 60 * 60 * 1000))) return;
  await responderCitandoWhatsApp(
    p.instanceName,
    p.grupo,
    mensagemNumeroForaDaEquipe({ lojista: p.lojista, nome: p.nome, telefone: p.telefone }),
    p.post
  );
}

/**
 * Grupo de atacado sem a foto na mesma mensagem: a foto veio antes e o nome do lojista agora
 * (3.3b), ou o aparelho e o IMEI vieram escritos junto com o lojista (3.3b-2). Cada item vira
 * uma saída; o ✅ (ou o aviso de problema) vai na mensagem do nome.
 */
async function registrarSaidasDoGrupoPorTexto(p: {
  instanceName: string;
  grupo: string;
  lojaId: string;
  post: PostComFoto;
  itens: FotoRecenteCache[];
  vendaAtacado: VendaAtacadoDetectada;
  quem: string;
  /** Nome que aparece no WhatsApp de quem postou, para o aviso de número fora da equipe. */
  nomeNoWhatsApp: string;
  telefone: string;
  jids: string[];
  contato: string;
  rotulo: string;
}): Promise<NextResponse> {
  const perm = await verificarPermissaoWhatsApp(p.lojaId, p.telefone, ['owner', 'staff']);
  if (!perm.autorizado) {
    await avisarAutorForaDaEquipe({
      instanceName: p.instanceName,
      grupo: p.grupo,
      post: p.post,
      lojista: p.vendaAtacado.clienteNome,
      nome: p.nomeNoWhatsApp,
      telefone: p.telefone,
    });
    return NextResponse.json({ status: 'error', message: 'Autor fora da equipe no grupo de atacado.' }, { status: 200 });
  }
  const resumos: string[] = [];
  for (const item of p.itens) {
    const leitura = lerFotoDaSaida({
      imei: item.imei,
      modelo: item.modelo,
      capacidade: item.capacidade,
      cor: item.cor,
      categoria_item: item.categoriaItem,
      descricao_item: item.descricaoItem,
      itens_foto: item.itensFoto || undefined,
    });
    const resultado = await registrarSaidaPelaFotoDoGrupo({
      supabase,
      lojaId: p.lojaId,
      lojista: p.vendaAtacado.clienteNome,
      // Um valor só para vários itens não dá para dividir: fica para acertar no painel.
      preco: p.itens.length === 1 ? p.vendaAtacado.valor : 0,
      leitura,
      quem: p.quem,
    });
    resumos.push(
      await responderSaidaDoGrupo({
        instanceName: p.instanceName,
        grupo: p.grupo,
        lojaId: p.lojaId,
        post: p.post,
        resultado,
        vendaAtacado: p.vendaAtacado,
        leitura,
        quem: p.quem,
        jids: p.jids,
      })
    );
  }
  await supabase.from('whatsapp_logs').insert({
    loja_id: p.lojaId,
    contato: p.contato,
    mensagem: `[${p.rotulo}] ${p.vendaAtacado.clienteNome} (${p.itens.length} item(ns)): ${resumos.join(' | ')}`,
    created_at: new Date().toISOString(),
  });
  return NextResponse.json({ status: 'ok', message: resumos.join(' | ') }, { status: 200 });
}

/**
 * Pendência de saída do grupo resolvida: alguém respondeu com o IMEI, reagiu ✅ (anota sem
 * mexer no estoque) ou ❌ (descarta). Só a equipe resolve.
 */
async function resolverSaidaAtacadoPendente(p: {
  instanceName: string;
  grupo: string;
  lojaId: string;
  pendente: DadosVendaAtacadoPendente;
  jids: string[];
  acao: 'imei' | 'anotar' | 'descartar';
  imei?: string | null;
  porQuem: string;
  telefone: string;
  /** Mensagem do bot reagida (é editada com o resultado); sem ela, responde no grupo. */
  mensagemDoBot?: string | null;
}): Promise<NextResponse> {
  const perm = await verificarPermissaoWhatsApp(p.lojaId, p.telefone, ['owner', 'staff']);
  if (!perm.autorizado || perm.papel === 'nao_configurado') {
    return NextResponse.json({ status: 'ignored', message: 'Só a equipe resolve a saída pendente.' }, { status: 200 });
  }

  const pend = p.pendente;
  const lojista = pend.vendaAtacado.clienteNome;
  const responder = (texto: string) =>
    p.mensagemDoBot
      ? editarOuResponderMensagemWhatsApp(p.instanceName, p.grupo, p.mensagemDoBot, texto)
      : despacharMensagemWhatsApp(p.instanceName, p.grupo, texto);

  if (p.acao === 'descartar') {
    await limparVendaAtacadoPendente(supabase, pend, p.jids);
    if (pend.fotoCaminho) await supabase.storage.from(BUCKET_FOTOS_SAIDA).remove([pend.fotoCaminho]).catch(() => null);
    await responder(`❌ *Saída para ${lojista} descartada por ${p.porQuem}.*`);
    return NextResponse.json({ status: 'ok', message: 'Saída pendente do grupo descartada.' }, { status: 200 });
  }

  const base = pend.leituraSaida || {
    categoria: 'aparelho' as const,
    descricao: [pend.fotos[0]?.modelo, pend.fotos[0]?.capacidade, pend.fotos[0]?.cor].filter(Boolean).join(' '),
    imei: pend.fotos[0]?.imei || null,
    modelo: pend.fotos[0]?.modelo || null,
    capacidade: pend.fotos[0]?.capacidade || null,
    cor: pend.fotos[0]?.cor || null,
  };
  const leitura: LeituraFotoSaida = p.acao === 'imei' ? { ...base, categoria: 'aparelho', imei: p.imei || null } : base;

  const resultado = await registrarSaidaPelaFotoDoGrupo({
    supabase,
    lojaId: p.lojaId,
    lojista,
    preco: pend.vendaAtacado.valor,
    leitura,
    fotoCaminho: pend.fotoCaminho || null,
    quem: pend.usuarioNome || p.porQuem,
    anotarSemEstoque: p.acao === 'anotar',
  });

  if (resultado.tipo === 'pendente') {
    await limparVendaAtacadoPendente(supabase, pend, p.jids);
    const envio = await responderCitandoWhatsApp(p.instanceName, p.grupo, resultado.mensagem, pend.origemFoto);
    await salvarVendaAtacadoPendente(supabase, p.lojaId, p.jids, envio.messageId || pend.id, {
      ...pend,
      leituraSaida: leitura,
      fotos: [{ ...(pend.fotos[0] || { pushName: pend.usuarioNome, timestamp: Date.now() }), imei: leitura.imei }],
      motivoEstoque: resultado.motivo,
      mensagensVinculadas: [],
    });
    return NextResponse.json({ status: 'pending', message: 'Saída do grupo ainda pendente.' }, { status: 200 });
  }

  await limparVendaAtacadoPendente(supabase, pend, p.jids);
  if (resultado.tipo === 'recusada') {
    await responder(resultado.mensagem);
    return NextResponse.json({ status: 'ok', message: 'Saída do grupo recusada.' }, { status: 200 });
  }

  await reagirNoPost(p.instanceName, pend.origemFoto, '✅');
  const numero = numeroDaSaida(resultado.saida.id);
  await responder(
    resultado.tipo === 'registrada'
      ? mensagemSaidaResolvida({
          numero,
          lojista: resultado.saida.lojista_nome,
          descricao: resultado.descricao,
          preco: pend.vendaAtacado.valor,
          semEstoque: resultado.semEstoque,
        })
      : resultado.aviso || `✅ *Foto juntada à saída #${numero} de ${resultado.saida.lojista_nome}.*`
  );
  return NextResponse.json({ status: 'ok', message: `Saída #${numero} do grupo resolvida.` }, { status: 200 });
}

interface MensagemHistoricoEvolution {
  id: string;
  remoteJid: string;
  texto: string;
  hasImage: boolean;
  imageMimeType: string;
  base64?: string;
  pushName?: string;
  participant?: string;
  fromMe: boolean;
  rawMessage: any;
}

// ── AUXILIAR: Buscar Mensagem Antiga no Histórico da Evolution API (/chat/findMessages) ──
async function buscarFotosVizinhasHistoricoEvolution(
  instanceName: string,
  remoteJid: string,
  messageIdAlvo: string,
  timestampRefMs?: number,
  janelaSegundos = 300,
  recordsPreCarregados?: any[]
): Promise<Array<{ id: string; rawMessage: any; mimeType: string; diffSeg: number }>> {
  if (!remoteJid) return [];

  try {
    let records: any[] = Array.isArray(recordsPreCarregados) ? recordsPreCarregados : [];
    if (records.length === 0) {
      if (!EVOLUTION_URL || !EVOLUTION_API_KEY) return [];
      const targetInstance = instanceName || DEFAULT_INSTANCE;
      const endpoint = `${EVOLUTION_URL}/chat/findMessages/${targetInstance}`;
      const res = await fetchEvolution(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(12000),
        headers: {
          'Content-Type': 'application/json',
          apikey: EVOLUTION_API_KEY,
        },
        body: JSON.stringify({ where: { key: { remoteJid } }, page: 1, offset: 100, limit: 100 }),
      });
      if (!res.ok) return [];
      const data = await res.json().catch(() => null);
      const recordsRaw =
        data?.messages?.records || data?.messages || data?.records || data?.data || data;
      records = Array.isArray(recordsRaw) ? recordsRaw : [];
    }
    if (records.length === 0) return [];

    const extrairTsSeg = (r: any): number => {
      const ms = extrairTimestampMsEvolution(r);
      return ms ? Math.floor(ms / 1000) : 0;
    };

    const alvo = records.find((r) => r?.key?.id === messageIdAlvo || r?.id === messageIdAlvo);
    const tsAlvoSeg =
      (alvo ? extrairTsSeg(alvo) : 0) ||
      (timestampRefMs ? Math.floor(timestampRefMs / 1000) : 0);
    if (!tsAlvoSeg) return [];

    const candidatas: Array<{ id: string; rawMessage: any; mimeType: string; diffSeg: number }> = [];
    for (const r of records) {
      const rid = String(r?.key?.id || r?.id || '').trim();
      if (!rid || rid === messageIdAlvo) continue;
      const msg = r?.message || {};
      const unwrapped =
        msg.ephemeralMessage?.message ||
        msg.viewOnceMessage?.message ||
        msg.viewOnceMessageV2?.message ||
        msg;
      const imgObj =
        unwrapped?.imageMessage ||
        r?.imageMessage ||
        (String(unwrapped?.documentMessage?.mimetype || '').startsWith('image/')
          ? unwrapped.documentMessage
          : null);
      const ehImagem = Boolean(imgObj || /^imageMessage$/i.test(String(r?.messageType || '')));
      if (!ehImagem) continue;

      // Não rouba foto que já é a imagem+legenda de outro formulário de pedido diferente
      const legendaFoto = String(imgObj?.caption || '').trim();
      if (legendaFoto.length >= 40 && detectarFormularioOuPedidoVenda(legendaFoto)) {
        continue;
      }

      const tsSeg = extrairTsSeg(r);
      if (!tsSeg) continue;
      const diffSeg = Math.abs(tsSeg - tsAlvoSeg);
      if (diffSeg <= janelaSegundos) {
        candidatas.push({
          id: rid,
          rawMessage: r,
          mimeType: String(imgObj?.mimetype || 'image/jpeg'),
          diffSeg,
        });
      }
    }

    candidatas.sort((a, b) => a.diffSeg - b.diffSeg);
    return candidatas.slice(0, 4);
  } catch (err) {
    console.warn('⚠️ [Reação 🧾] Falha ao buscar fotos vizinhas no histórico:', err);
    return [];
  }
}

async function buscarMensagemHistoricoEvolution(
  instanceName: string,
  remoteJid: string,
  messageId: string
): Promise<MensagemHistoricoEvolution | null> {
  if (!EVOLUTION_URL || !EVOLUTION_API_KEY || !messageId) return null;
  const targetInstance = instanceName || DEFAULT_INSTANCE;
  const endpoint = `${EVOLUTION_URL}/chat/findMessages/${targetInstance}`;

  const consultas = [
    ...(remoteJid ? [{ where: { key: { id: messageId, remoteJid } }, limit: 10 }] : []),
    { where: { key: { id: messageId } }, limit: 10 },
  ];

  for (const bodyPayload of consultas) {
    try {
      const res = await fetchEvolution(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(12000),
        headers: {
          'Content-Type': 'application/json',
          apikey: EVOLUTION_API_KEY,
        },
        body: JSON.stringify(bodyPayload),
      });

      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const recordsRaw =
        data?.messages?.records ||
        data?.messages ||
        data?.records ||
        data?.data ||
        data;

      const records: any[] = Array.isArray(recordsRaw) ? recordsRaw : [];
      if (records.length === 0) continue;

      const alvo =
        records.find(
          (r) =>
            (r?.key?.id === messageId || r?.id === messageId) &&
            (!remoteJid || !r?.key?.remoteJid || r.key.remoteJid === remoteJid)
        ) ||
        records.find((r) => r?.key?.id === messageId || r?.id === messageId) ||
        records[0];

      if (!alvo) continue;

      const rawRoot = alvo.message || {};
      const unwrapped =
        rawRoot.ephemeralMessage?.message ||
        rawRoot.viewOnceMessage?.message ||
        rawRoot.viewOnceMessageV2?.message ||
        rawRoot.viewOnceMessageV2Extension?.message ||
        rawRoot.documentWithCaptionMessage?.message ||
        rawRoot;

      const imageMsg = unwrapped?.imageMessage || alvo.imageMessage || null;
      const hasImage = Boolean(
        imageMsg || alvo.messageType === 'imageMessage'
      );

      const texto = String(
        unwrapped?.conversation ||
          unwrapped?.extendedTextMessage?.text ||
          imageMsg?.caption ||
          unwrapped?.documentMessage?.caption ||
          alvo.caption ||
          ''
      ).trim();

      return {
        id: String(alvo?.key?.id || alvo?.id || messageId),
        remoteJid: String(alvo?.key?.remoteJid || remoteJid),
        texto,
        hasImage,
        imageMimeType: String(imageMsg?.mimetype || 'image/jpeg'),
        base64: String(alvo.base64 || rawRoot.base64 || imageMsg?.base64 || ''),
        pushName: alvo.pushName ? String(alvo.pushName) : undefined,
        participant: String(
          alvo?.key?.participantPn ||
            alvo?.participantPn ||
            alvo?.key?.participant ||
            alvo?.participant ||
            ''
        ) || undefined,
        fromMe: Boolean(alvo?.key?.fromMe),
        rawMessage: alvo,
      };
    } catch (err: any) {
      console.warn('⚠️ [findMessages Evolution] Erro ao buscar mensagem no histórico:', err?.message || err);
    }
  }

  return null;
}

// ── AUTOMAÇÃO DE VENDAS NO GRUPO (MODO AUTO + VARREDURA !processar) ──
async function registrarReacaoMensagemCache(
  remoteJid: string,
  messageId: string,
  tipo: 'done' | 'urgencia'
): Promise<void> {
  if (!remoteJid || !messageId) return;
  try {
    await supabase.from('whatsapp_antiflood_cache').upsert({
      chave: `msg_react:${remoteJid}:${messageId}:${tipo}`,
      timestamp: Date.now(),
    });
  } catch (err) {
    console.warn('⚠️ [Auto Vendas] Erro ao gravar reação em cache:', err);
  }
}

async function buscarReacoesCacheDoChat(remoteJid: string): Promise<Map<string, Set<'done' | 'urgencia'>>> {
  const mapa = new Map<string, Set<'done' | 'urgencia'>>();
  if (!remoteJid) return mapa;
  try {
    const prefixo = `msg_react:${remoteJid}:`;
    const { data } = await supabase
      .from('whatsapp_antiflood_cache')
      .select('chave')
      .ilike('chave', `${prefixo}%`)
      .limit(1000);

    for (const row of data || []) {
      const chave = String(row?.chave || '');
      if (!chave.startsWith(prefixo)) continue;
      const resto = chave.slice(prefixo.length);
      const ultDoisPontos = resto.lastIndexOf(':');
      if (ultDoisPontos <= 0) continue;
      const msgId = resto.slice(0, ultDoisPontos);
      const tipo = resto.slice(ultDoisPontos + 1);
      if (tipo === 'done' || tipo === 'urgencia') {
        if (!mapa.has(msgId)) mapa.set(msgId, new Set());
        mapa.get(msgId)!.add(tipo);
      }
    }
  } catch (err) {
    console.warn('⚠️ [Auto Vendas] Erro ao carregar reações em cache:', err);
  }
  return mapa;
}

async function buscarMensagensRecentesChatEvolution(
  instanceName: string,
  remoteJid: string,
  opcoes?: { maxPaginas?: number; porPagina?: number; dataAlvoIso?: string }
): Promise<any[]> {
  if (!EVOLUTION_URL || !EVOLUTION_API_KEY || !remoteJid) return [];
  const targetInstance = instanceName || DEFAULT_INSTANCE;
  const endpoint = `${EVOLUTION_URL}/chat/findMessages/${targetInstance}`;
  const maxPaginas = opcoes?.maxPaginas ?? 8;
  const porPagina = opcoes?.porPagina ?? 100;
  const dataAlvoIso = opcoes?.dataAlvoIso;

  const vistos = new Set<string>();
  const acumulado: any[] = [];

  for (let page = 1; page <= maxPaginas; page++) {
    try {
      const res = await fetchEvolution(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          'Content-Type': 'application/json',
          apikey: EVOLUTION_API_KEY,
        },
        body: JSON.stringify({
          where: { key: { remoteJid } },
          page,
          offset: porPagina,
          limit: porPagina,
        }),
      });
      if (!res.ok) break;
      const data = await res.json().catch(() => null);
      const recordsRaw =
        data?.messages?.records || data?.messages || data?.records || data?.data || data;
      const records: any[] = Array.isArray(recordsRaw) ? recordsRaw : [];
      if (records.length === 0) break;

      let novosNestaPagina = 0;
      let maxDataPagina = '';
      for (const r of records) {
        const rid = String(r?.key?.id || r?.id || '').trim();
        const chaveUnica = rid || `${extrairTimestampMsEvolution(r)}:${acumulado.length}`;
        if (vistos.has(chaveUnica)) continue;
        vistos.add(chaveUnica);
        acumulado.push(r);
        novosNestaPagina += 1;

        const ts = extrairTimestampMsEvolution(r);
        if (ts) {
          const dt = obterDataBrasiliaDeTimestamp(ts);
          if (dt && (!maxDataPagina || dt > maxDataPagina)) {
            maxDataPagina = dt;
          }
        }
      }

      if (novosNestaPagina === 0) break;

      const totalPages = Number(data?.messages?.pages || data?.pages || 0);
      if (totalPages > 0 && page >= totalPages) break;
      if (records.length < Math.min(porPagina, 20)) break;
      if (dataAlvoIso && maxDataPagina && maxDataPagina < dataAlvoIso) break;
    } catch (err: any) {
      console.warn(`⚠️ [Auto Vendas] Erro ao listar página ${page} do chat na Evolution API:`, err?.message || err);
      break;
    }
  }

  return acumulado;
}

async function coletarFotosVizinhasComOcr(params: {
  instanceName: string;
  remoteJid: string;
  messageId: string;
  lojaId: string;
  timestampRefMs?: number;
  pushName?: string;
  authorPhone?: string;
  participant?: string;
  janelaSegundos?: number;
  recordsPreCarregados?: any[];
}): Promise<FotoRecenteCache[]> {
  const {
    instanceName,
    remoteJid,
    messageId,
    lojaId,
    timestampRefMs,
    pushName,
    authorPhone,
    participant,
    janelaSegundos = 300,
    recordsPreCarregados,
  } = params;
  const fotos: FotoRecenteCache[] = [];
  const vizinhas = await buscarFotosVizinhasHistoricoEvolution(
    instanceName,
    remoteJid,
    messageId,
    timestampRefMs,
    janelaSegundos,
    recordsPreCarregados
  );
  for (const fv of vizinhas) {
    const snapFoto = await buscarSnapshotMensagemWebhook(supabase, remoteJid, fv.id);
    if (snapFoto?.foto && (snapFoto.foto.imei || snapFoto.foto.modelo)) {
      fotos.push(snapFoto.foto);
      continue;
    }
    try {
      const mediaViz = await buscarMidiaBase64Evolution(
        instanceName,
        fv.id,
        fv.rawMessage,
        remoteJid,
        fv.mimeType
      );
      if (!mediaViz?.base64) continue;
      const visionViz = await processImageVision(
        mediaViz.base64,
        mediaViz.mimetype || fv.mimeType
      );
      if (!visionViz) continue;
      const imeiViz = visionViz.imei ? String(visionViz.imei).replace(/\D/g, '') : null;
      const modeloViz = visionViz.modelo ? String(visionViz.modelo).trim() : null;
      if (imeiViz || modeloViz) {
        const fotoObj: FotoRecenteCache = {
          imei: imeiViz,
          modelo: modeloViz,
          capacidade: visionViz.capacidade ? String(visionViz.capacidade).trim() : null,
          cor: visionViz.cor ? String(visionViz.cor).trim() : null,
          bateria: visionViz.saude_bateria ? Number(visionViz.saude_bateria) : null,
          pushName,
          timestamp: Date.now(),
        };
        fotos.push(fotoObj);
        void salvarSnapshotMensagemWebhook(
          supabase,
          remoteJid,
          fv.id,
          {
            texto: '',
            hasImage: true,
            foto: fotoObj,
            pushName,
            authorPhone,
            participant,
            fromMe: Boolean(fv.rawMessage?.key?.fromMe),
            timestamp: Date.now(),
          },
          lojaId
        );
      }
    } catch (err) {
      console.warn('⚠️ [Auto Vendas] Erro no OCR de foto vizinha:', err);
    }
  }
  return fotos;
}

interface ResultadoProcessamentoAutoVenda {
  status: 'emitida' | 'reprovada' | 'erro_emissao' | 'simulada_ok' | 'simulada_erro';
  cliente: string;
  modelo: string;
  valorTotal: number;
  vendaId?: string;
  motivos: string[];
  origemReacao: OrigemReacaoNotinha;
  auditoria: ResultadoAuditoriaVendaAuto;
}

async function processarVendaAutomaticaComAuditoria(params: {
  instanceName: string;
  remoteJid: string;
  targetDestination: string;
  lojaId: string;
  nomeLojaFallback: string;
  textoOriginal: string;
  vendaDetectada: NonNullable<ReturnType<typeof detectarFormularioOuPedidoVenda>>;
  origemReacao: OrigemReacaoNotinha;
  fotosParaProposta: FotoRecenteCache[];
  pushName?: string;
  vendedorFallback?: string;
  simular?: boolean;
  silenciosoNoGrupo?: boolean;
}): Promise<ResultadoProcessamentoAutoVenda> {
  const {
    instanceName,
    remoteJid,
    targetDestination,
    lojaId,
    nomeLojaFallback,
    textoOriginal,
    vendaDetectada,
    origemReacao,
    fotosParaProposta,
    pushName,
    vendedorFallback,
    simular = false,
    silenciosoNoGrupo = false,
  } = params;

  const { data: apsEstoque } = await supabase
    .from('aparelhos')
    .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
    .eq('loja_id', lojaId)
    .order('ativo', { ascending: false })
    .order('dataCadastro', { ascending: false })
    .limit(600);

  const estoqueAtual = apsEstoque || [];
  const proposta = construirPropostaNotinha({
    id: `notinha-auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    lojaId,
    remoteJid,
    origemReacao,
    vendaDetectada,
    estoque: estoqueAtual,
    fotosRecentes: fotosParaProposta,
    pushName,
  });

  const auditoria = await executarDuplaChecagemVendaAuto({
    textoOriginal,
    proposta,
    vendaDetectada,
    estoque: estoqueAtual,
  });

  const clienteResumo = proposta.clienteNome || 'Cliente não identificado';
  const modeloResumo = proposta.modelo || 'Modelo não identificado';
  const valorResumo = Number(proposta.valorTotal || 0);

  if (!auditoria.aprovado) {
    if (simular) {
      return {
        status: 'simulada_erro',
        cliente: clienteResumo,
        modelo: modeloResumo,
        valorTotal: valorResumo,
        motivos: auditoria.motivos,
        origemReacao,
        auditoria,
      };
    }

    await enviarReacaoWhatsApp(instanceName, origemReacao, '🚨');
    await registrarReacaoMensagemCache(remoteJid, origemReacao.messageId, 'urgencia');

    if (!silenciosoNoGrupo) {
      await despacharMensagemWhatsAppComReply(
        instanceName,
        targetDestination,
        formatarMensagemPendenciaGarantiaGrupo({
          cliente: clienteResumo,
          modelo: modeloResumo,
          motivos: auditoria.motivos,
        }),
        origemReacao
      );
      await salvarPendenciasGarantiaNoGrupo(remoteJid, lojaId, [
        {
          messageId: origemReacao.messageId,
          origemReacao,
          cliente: clienteResumo,
          modelo: modeloResumo,
          valorTotal: valorResumo,
          motivos: auditoria.motivos,
          dataIso: obterDataBrasiliaDeTimestamp(Date.now()),
          criadoEm: Date.now(),
          notificadaNoGrupo: true,
        },
      ]);
    }

    return {
      status: 'reprovada',
      cliente: clienteResumo,
      modelo: modeloResumo,
      valorTotal: valorResumo,
      motivos: auditoria.motivos,
      origemReacao,
      auditoria,
    };
  }

  if (simular) {
    return {
      status: 'simulada_ok',
      cliente: clienteResumo,
      modelo: modeloResumo,
      valorTotal: valorResumo,
      motivos: [],
      origemReacao,
      auditoria,
    };
  }

  // Emissão real: enviar upgrades para conferência,
  // mantendo todos os detalhes do upgrade na `descricao` da venda, e travado em estoque ativo (`somenteEstoqueAtivo: true`).
  const resultadoEmissao = await emitirNotinhaVenda(
    supabase,
    lojaId,
    proposta,
    vendedorFallback || pushName || 'Automação WhatsApp',
    {
      pularCadastroTrocaEstoque: false,
      somenteEstoqueAtivo: true,
      descricaoCustomizada: auditoria.descricaoVendaComUpgrade,
    }
  );

  if (!resultadoEmissao.sucesso) {
    await enviarReacaoWhatsApp(instanceName, origemReacao, '🚨');
    await registrarReacaoMensagemCache(remoteJid, origemReacao.messageId, 'urgencia');
    if (!silenciosoNoGrupo) {
      await despacharMensagemWhatsAppComReply(
        instanceName,
        targetDestination,
        formatarMensagemPendenciaGarantiaGrupo({
          cliente: clienteResumo,
          modelo: modeloResumo,
          motivos: [resultadoEmissao.mensagem],
        }),
        origemReacao
      );
    }
    return {
      status: 'erro_emissao',
      cliente: clienteResumo,
      modelo: modeloResumo,
      valorTotal: valorResumo,
      motivos: [resultadoEmissao.mensagem],
      origemReacao,
      auditoria,
    };
  }

  // Somente após confirmação de sucesso da API/banco, aplica reação ✅ na mensagem original!
  await enviarReacaoWhatsApp(instanceName, origemReacao, '✅');
  await registrarReacaoMensagemCache(remoteJid, origemReacao.messageId, 'done');
  await removerPendenciaGarantiaResolvida(remoteJid, origemReacao.messageId);

  // Sempre dispara o recibo/PDF no WhatsApp do cliente (mesmo quando silenciosoNoGrupo=true,
  // mantendo o grupo limpo sem spam de resumo/PDF da equipe e sem duplicar a reação ✅).
  const propostaSemReacaoDuplicada: PropostaNotinha = { ...proposta, origemReacao: undefined };
  await despacharPosEmissaoNotinha({
    instanceName,
    targetDestination,
    lojaEfetivaId: lojaId,
    nomeLojaFallback,
    proposta: propostaSemReacaoDuplicada,
    resultadoEmissao,
    jidsLimpar: [remoteJid],
    enviarTexto: despacharMensagemWhatsApp,
    silenciosoNoGrupo,
  });

  return {
    status: 'emitida',
    cliente: clienteResumo,
    modelo: modeloResumo,
    valorTotal: valorResumo,
    vendaId: resultadoEmissao.vendaId,
    motivos: [],
    origemReacao,
    auditoria,
  };
}

interface PendenciaGarantiaItem {
  messageId: string;
  origemReacao: OrigemReacaoNotinha;
  cliente: string;
  modelo: string;
  valorTotal: number;
  motivos: string[];
  dataIso: string;
  criadoEm: number;
  notificadaNoGrupo: boolean;
}

interface ConfirmacaoEnvioPendenciasPv {
  lojaId: string;
  nomeLoja: string;
  groupJid: string;
  groupName: string;
  instanceNameGrupo: string;
  labelData: string;
  itens: PendenciaGarantiaItem[];
  criadoEm: number;
}

const cacheConfirmacaoPendenciasPv = new Map<string, ConfirmacaoEnvioPendenciasPv>();

function chavesConfirmacaoPendenciasPv(remoteJid: string, destinoResposta?: string): string[] {
  const jids = Array.from(new Set([remoteJid, destinoResposta].filter((x): x is string => Boolean(x))));
  const chaves = new Set<string>();
  for (const j of jids) {
    chaves.add(`pv_pendencias_garantia_confirm:${j}`);
    const dig = j.replace(/@.*$/, '').replace(/\D/g, '');
    if (dig && !j.endsWith('@g.us')) {
      chaves.add(`pv_pendencias_garantia_confirm:${dig}`);
      chaves.add(`pv_pendencias_garantia_confirm:${dig}@s.whatsapp.net`);
    }
  }
  return Array.from(chaves);
}

async function salvarConfirmacaoPendenciasPv(
  destinoResposta: string,
  dados: ConfirmacaoEnvioPendenciasPv
): Promise<void> {
  const chaves = chavesConfirmacaoPendenciasPv(destinoResposta);
  for (const ch of chaves) cacheConfirmacaoPendenciasPv.set(ch, dados);
  try {
    await Promise.all(
      chaves.map((chave) =>
        supabase.from('whatsapp_acoes_pendentes').upsert(
          {
            chave,
            loja_id: dados.lojaId,
            tipo: 'confirmacao',
            action: 'enviar_pendencias_garantia_grupo',
            params: dados as any,
            resumo: `Enviar ${dados.itens.length} pendência(s) de garantia no grupo ${dados.groupName}`,
            criado_em: new Date(dados.criadoEm).toISOString(),
          },
          { onConflict: 'chave' }
        )
      )
    );
  } catch (err) {
    console.warn('⚠️ [Pendências Garantia] Erro ao salvar confirmação no PV:', err);
  }
}

async function buscarConfirmacaoPendenciasPv(
  remoteJid: string,
  destinoResposta?: string
): Promise<ConfirmacaoEnvioPendenciasPv | null> {
  const chaves = chavesConfirmacaoPendenciasPv(remoteJid, destinoResposta);
  const agora = Date.now();
  const TTL_MS = 30 * 60 * 1000;

  for (const ch of chaves) {
    const emMem = cacheConfirmacaoPendenciasPv.get(ch);
    if (emMem) {
      if (agora - emMem.criadoEm <= TTL_MS) return emMem;
      cacheConfirmacaoPendenciasPv.delete(ch);
    }
  }

  try {
    const { data } = await supabase
      .from('whatsapp_acoes_pendentes')
      .select('params, criado_em')
      .in('chave', chaves)
      .order('criado_em', { ascending: false })
      .limit(1);

    const row = data?.[0];
    if (row?.params) {
      const p = row.params as ConfirmacaoEnvioPendenciasPv;
      const criadoEm = Number(p.criadoEm || Date.parse(String(row.criado_em || '')) || 0);
      if (criadoEm && agora - criadoEm <= TTL_MS) {
        for (const ch of chaves) cacheConfirmacaoPendenciasPv.set(ch, p);
        return p;
      }
    }
  } catch (err) {
    console.warn('⚠️ [Pendências Garantia] Erro ao buscar confirmação no PV:', err);
  }
  return null;
}

async function limparConfirmacaoPendenciasPv(remoteJid: string, destinoResposta?: string): Promise<void> {
  const chaves = chavesConfirmacaoPendenciasPv(remoteJid, destinoResposta);
  for (const ch of chaves) cacheConfirmacaoPendenciasPv.delete(ch);
  try {
    await supabase.from('whatsapp_acoes_pendentes').delete().in('chave', chaves);
  } catch {
    // ignore
  }
}

async function listarPendenciasGarantiaDoGrupo(groupJid: string): Promise<PendenciaGarantiaItem[]> {
  if (!groupJid) return [];
  const chave = `garantia_pendencias_grupo:${groupJid}`;
  try {
    const { data } = await supabase
      .from('whatsapp_acoes_pendentes')
      .select('params')
      .eq('chave', chave)
      .maybeSingle();
    const itens = (data?.params as any)?.itens;
    return Array.isArray(itens) ? (itens as PendenciaGarantiaItem[]) : [];
  } catch (err) {
    console.warn('⚠️ [Pendências Garantia] Erro ao listar pendências salvas do grupo:', err);
    return [];
  }
}

async function salvarPendenciasGarantiaNoGrupo(
  groupJid: string,
  lojaId: string,
  novosItens: PendenciaGarantiaItem[]
): Promise<PendenciaGarantiaItem[]> {
  if (!groupJid || novosItens.length === 0) return [];
  const existentes = await listarPendenciasGarantiaDoGrupo(groupJid);
  const mapa = new Map<string, PendenciaGarantiaItem>();
  for (const it of existentes) {
    if (it?.messageId) mapa.set(it.messageId, it);
  }
  for (const it of novosItens) {
    if (it?.messageId) mapa.set(it.messageId, it);
  }
  const listaFinal = Array.from(mapa.values()).sort((a, b) => a.criadoEm - b.criadoEm);
  const chave = `garantia_pendencias_grupo:${groupJid}`;
  try {
    await supabase.from('whatsapp_acoes_pendentes').upsert(
      {
        chave,
        loja_id: lojaId,
        tipo: 'confirmacao',
        action: 'pendencias_garantia_grupo',
        params: { groupJid, lojaId, itens: listaFinal, atualizadoEm: Date.now() } as any,
        resumo: `${listaFinal.length} pendência(s) de garantia em aberto no grupo`,
        criado_em: new Date().toISOString(),
      },
      { onConflict: 'chave' }
    );
  } catch (err) {
    console.warn('⚠️ [Pendências Garantia] Erro ao salvar pendências no grupo:', err);
  }
  return listaFinal;
}

async function removerPendenciaGarantiaResolvida(groupJid: string, messageId: string): Promise<void> {
  if (!groupJid || !messageId) return;
  try {
    const existentes = await listarPendenciasGarantiaDoGrupo(groupJid);
    if (existentes.length === 0) return;
    const restantes = existentes.filter((it) => it.messageId !== messageId);
    if (restantes.length === existentes.length) return;
    const chave = `garantia_pendencias_grupo:${groupJid}`;
    if (restantes.length === 0) {
      await supabase.from('whatsapp_acoes_pendentes').delete().eq('chave', chave);
    } else {
      await supabase
        .from('whatsapp_acoes_pendentes')
        .update({
          params: { groupJid, itens: restantes, atualizadoEm: Date.now() } as any,
          resumo: `${restantes.length} pendência(s) de garantia em aberto no grupo`,
        })
        .eq('chave', chave);
    }
  } catch (err) {
    console.warn('⚠️ [Pendências Garantia] Erro ao remover pendência resolvida:', err);
  }
}

async function limparPendenciasGarantiaDoGrupo(groupJid: string): Promise<void> {
  if (!groupJid) return;
  try {
    await supabase
      .from('whatsapp_acoes_pendentes')
      .delete()
      .eq('chave', `garantia_pendencias_grupo:${groupJid}`);
  } catch {
    // ignore
  }
}

interface PendenciaSelecaoLojaPv {
  tipo: 'processar' | 'fechamento';
  dataIso: string;
  labelData: string;
  simular: boolean;
  reprocessarAlertas?: boolean;
  comandoOriginal: string;
  lojas: Array<{ id: string; nome: string }>;
  criadoEm: number;
}

const cacheSelecaoLojaPv = new Map<string, PendenciaSelecaoLojaPv>();

async function listarLojasAtivasParaSelecao(): Promise<Array<{ id: string; nome: string }>> {
  try {
    const { data } = await supabase
      .from('lojas')
      .select('id, nome, ativo')
      .order('nome', { ascending: true })
      .limit(50);

    return (data || [])
      .filter((l: any) => l?.id && l?.nome && l?.ativo !== false)
      .map((l: any) => ({ id: String(l.id), nome: String(l.nome).trim() }));
  } catch (err) {
    console.warn('⚠️ [Auto Vendas PV] Erro ao listar lojas:', err);
    return [];
  }
}

async function salvarSelecaoLojaPendentePv(
  remoteJid: string,
  lojaIdRef: string | null,
  pendencia: PendenciaSelecaoLojaPv
): Promise<void> {
  if (!remoteJid) return;
  const chave = `pv_selecao_loja_auto:${remoteJid}`;
  cacheSelecaoLojaPv.set(chave, pendencia);
  try {
    await supabase.from('whatsapp_acoes_pendentes').upsert(
      {
        chave,
        loja_id: lojaIdRef || pendencia.lojas[0]?.id,
        tipo: 'clarificacao',
        action: 'selecao_loja_auto',
        params: pendencia as any,
        resumo: `Seleção de loja para ${pendencia.tipo} (${pendencia.labelData})`,
        criado_em: new Date(pendencia.criadoEm).toISOString(),
      },
      { onConflict: 'chave' }
    );
  } catch (err) {
    console.warn('⚠️ [Auto Vendas PV] Erro ao persistir seleção de loja pendente:', err);
  }
}

async function buscarSelecaoLojaPendentePv(remoteJid: string): Promise<PendenciaSelecaoLojaPv | null> {
  if (!remoteJid) return null;
  const chave = `pv_selecao_loja_auto:${remoteJid}`;
  const agora = Date.now();
  const TTL_MS = 10 * 60 * 1000;

  const emMemoria = cacheSelecaoLojaPv.get(chave);
  if (emMemoria) {
    if (agora - emMemoria.criadoEm <= TTL_MS) return emMemoria;
    cacheSelecaoLojaPv.delete(chave);
  }

  try {
    const { data } = await supabase
      .from('whatsapp_acoes_pendentes')
      .select('params, criado_em')
      .eq('chave', chave)
      .maybeSingle();

    if (data?.params) {
      const p = data.params as PendenciaSelecaoLojaPv;
      const criadoEm = Number(p.criadoEm || Date.parse(String(data.criado_em || '')) || 0);
      if (criadoEm && agora - criadoEm <= TTL_MS) {
        cacheSelecaoLojaPv.set(chave, p);
        return p;
      }
    }
  } catch (err) {
    console.warn('⚠️ [Auto Vendas PV] Erro ao buscar seleção de loja pendente:', err);
  }
  return null;
}

async function limparSelecaoLojaPendentePv(remoteJid: string): Promise<void> {
  if (!remoteJid) return;
  const chave = `pv_selecao_loja_auto:${remoteJid}`;
  cacheSelecaoLojaPv.delete(chave);
  try {
    await supabase.from('whatsapp_acoes_pendentes').delete().eq('chave', chave);
  } catch {
    // ignore
  }
}

async function buscarGrupoVendasSaidasDaLoja(
  instanceFallback: string,
  lojaId: string,
  nomeLoja: string
): Promise<{ groupJid: string; groupName: string; instanceUsada: string; gruposDisponiveis: string[] } | null> {
  const grupo = await grupoDaLoja(lojaId, 'vendas');
  return grupo ? { groupJid: grupo.jid, groupName: grupo.nome, instanceUsada: grupo.instancia, gruposDisponiveis: [grupo.nome] } : null;
}

async function executarVarreduraNotasGrupo(params: {
  instanceNameGrupo: string;
  groupJid: string;
  groupName?: string;
  instanceNameResposta: string;
  destinoResposta: string;
  lojaId: string;
  nomeLoja: string;
  dataIso: string;
  labelData: string;
  simular: boolean;
  reprocessarAlertas?: boolean;
  vendedorFallback: string;
}): Promise<{ analisadas: number; aprovadas: number; reprovadas: number }> {
  const {
    instanceNameGrupo,
    groupJid,
    groupName,
    instanceNameResposta,
    destinoResposta,
    lojaId,
    nomeLoja,
    dataIso,
    labelData,
    simular,
    reprocessarAlertas = false,
    vendedorFallback,
  } = params;

  const tituloGrupo = groupName ? ` no grupo *${groupName}*` : '';
  const escopoNotas = reprocessarAlertas ? 'sem ✅ (incluindo reprocessar 🚨)' : 'sem ✅ ou 🚨';
  await despacharMensagemWhatsApp(
    instanceNameResposta,
    destinoResposta,
    simular
      ? `🔎 *Simulação iniciada* — *${nomeLoja}*${tituloGrupo} (*${labelData}*)\nVerificando notas ${escopoNotas} com dupla checagem (Regras + IA Gemini) sem emitir nada...`
      : `🤖 *Fechamento automático iniciado* — *${nomeLoja}*${tituloGrupo} (*${labelData}*)\nLendo notas ${escopoNotas} com dupla checagem (Regras + IA Gemini) e sem dar entrada de upgrade no estoque...`
  );

  const [recordsHist, reacoesCache] = await Promise.all([
    buscarMensagensRecentesChatEvolution(instanceNameGrupo, groupJid, {
      maxPaginas: 8,
      porPagina: 100,
      dataAlvoIso: dataIso,
    }),
    buscarReacoesCacheDoChat(groupJid),
  ]);

  const mapaReacoes = mapearReacoesDoHistoricoEvolution(recordsHist, reacoesCache);
  const mapaEdicoes = mapearEdicoesDoHistoricoEvolution(recordsHist);
  const ordenados = [...recordsHist].sort(
    (a, b) => extrairTimestampMsEvolution(a) - extrairTimestampMsEvolution(b)
  );

  let minDataIso = '';
  let maxDataIso = '';
  let msgsNaDataAlvo = 0;
  let puladasJaReagidas = 0;

  const candidatas: Array<{
    id: string;
    tsMs: number;
    texto: string;
    pushName?: string;
    participant?: string;
    fromMe: boolean;
    rawMessage: any;
    vendaDetectada: NonNullable<ReturnType<typeof detectarFormularioOuPedidoVenda>>;
  }> = [];

  for (const rec of ordenados) {
    if (ehRegistroApenasEdicaoEvolution(rec)) continue;

    const msgId = String(rec?.key?.id || rec?.id || '').trim();
    if (!msgId) continue;

    const tsMs = extrairTimestampMsEvolution(rec);
    if (!tsMs) continue;

    const dataMsgIso = obterDataBrasiliaDeTimestamp(tsMs);
    if (dataMsgIso) {
      if (!minDataIso || dataMsgIso < minDataIso) minDataIso = dataMsgIso;
      if (!maxDataIso || dataMsgIso > maxDataIso) maxDataIso = dataMsgIso;
    }
    if (dataMsgIso !== dataIso) continue;
    msgsNaDataAlvo += 1;

    let textoRec = mapaEdicoes.get(msgId) || extrairTextoMensagemEvolution(rec);
    if (!mapaEdicoes.has(msgId) && textoRec.length >= 15 && /valor\s+total|formul[aá]rio|dados\s+pessoais/i.test(textoRec)) {
      const snapEdit = await buscarSnapshotMensagemWebhook(supabase, groupJid, msgId);
      if (snapEdit?.texto && snapEdit.texto.length > textoRec.length) {
        textoRec = snapEdit.texto;
      }
    }
    if (!textoRec || textoRec.length < 15) continue;

    if (
      /^(?:🧾\s*\*PR[ÉE]VIA|✅\s*\*NOTINHA|⚙️\s*\*Modo|🚨\s*\*Nota|🤖\s*\*(?:Automa[cç][aã]o|Fechamento|Relat[óo]rio)|🔎\s*\*Simula|🛒\s*\*VENDA\s+LAN[CÇ]ADA|📦\s*\*VENDA\s+ATACADO|📤\s*\*SA[ÍI]DA\s+DE\s+ATACADO)/i.test(
        textoRec
      ) ||
      textoRec.includes('_Registrada pelo site · Painel Phone Center_')
    ) {
      continue;
    }

    const vendaRec = detectarFormularioOuPedidoVenda(textoRec);
    const modeloReal = Boolean(
      vendaRec?.aparelho?.modelo && !/^smartphone$/i.test(vendaRec.aparelho.modelo.trim())
    );
    const temDadoConcreto = Boolean(
      modeloReal ||
        vendaRec?.valorTotal ||
        vendaRec?.cliente?.cpf ||
        vendaRec?.cliente?.telefone ||
        vendaRec?.cliente?.email
    );
    if (!vendaRec || !temDadoConcreto) {
      continue;
    }

    const reacoesMsg = mapaReacoes.get(msgId);
    const bloquearPorReacao = Boolean(
      reacoesMsg && (reacoesMsg.has('done') || (!reprocessarAlertas && reacoesMsg.has('urgencia')))
    );
    if (bloquearPorReacao) {
      puladasJaReagidas += 1;
      continue;
    }

    candidatas.push({
      id: msgId,
      tsMs,
      texto: textoRec,
      pushName: rec?.pushName ? String(rec.pushName) : undefined,
      participant:
        String(
          rec?.key?.participantPn || rec?.participantPn || rec?.key?.participant || rec?.participant || ''
        ) || undefined,
      fromMe: Boolean(rec?.key?.fromMe),
      rawMessage: rec,
      vendaDetectada: vendaRec,
    });
  }

  const fmtDataCurta = (iso: string) => {
    if (!iso || iso.length < 10) return '--/--';
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  };
  const diagLinha =
    `📊 _Histórico lido: ${recordsHist.length} msgs (${fmtDataCurta(minDataIso)} → ${fmtDataCurta(maxDataIso)}) · ${msgsNaDataAlvo} msgs em ${fmtDataCurta(dataIso)}_`;

  if (candidatas.length === 0) {
    const msgVazio =
      `🤖 *Relatório ${simular ? '(Simulação)' : 'Automação'} — ${nomeLoja} (${labelData})*\n` +
      (groupName ? `📍 *Grupo:* ${groupName}\n` : '') +
      `──────────────────────────\n` +
      `• Notas pendentes encontradas: *0*\n` +
      (puladasJaReagidas > 0
        ? `• Notas já marcadas com ✅/🚨 ignoradas: *${puladasJaReagidas}*\n`
        : '') +
      `${diagLinha}\n\n` +
      `💡 _Para varrer outro dia, use *!processar ontem* ou *!processar DD/MM*._`;
    await despacharMensagemWhatsApp(instanceNameResposta, destinoResposta, msgVazio);
    return { analisadas: 0, aprovadas: 0, reprovadas: 0 };
  }

  const aprovadas: ResultadoProcessamentoAutoVenda[] = [];
  const reprovadas: ResultadoProcessamentoAutoVenda[] = [];
  let totalFotosImeiLidas = 0;

  for (const item of candidatas) {
    const listaAps =
      Array.isArray(item.vendaDetectada.aparelhos) && item.vendaDetectada.aparelhos.length > 0
        ? item.vendaDetectada.aparelhos
        : [item.vendaDetectada.aparelho];
    const faltaImei = listaAps.some((ap) => !ap?.imei);
    const fotosItem: FotoRecenteCache[] = [];

    if (faltaImei) {
      // 1. Prioridade absoluta: se a PRÓPRIA mensagem do formulário for imagem+legenda, lê o IMEI dela primeiro!
      const rawMsg = item.rawMessage?.message || {};
      const unwrappedItem =
        rawMsg.ephemeralMessage?.message ||
        rawMsg.viewOnceMessage?.message ||
        rawMsg.viewOnceMessageV2?.message ||
        rawMsg;
      const imgPropria =
        unwrappedItem?.imageMessage ||
        item.rawMessage?.imageMessage ||
        (String(unwrappedItem?.documentMessage?.mimetype || '').startsWith('image/')
          ? unwrappedItem.documentMessage
          : null);
      const temFotoPropria = Boolean(
        imgPropria || /^imageMessage$/i.test(String(item.rawMessage?.messageType || ''))
      );

      if (temFotoPropria) {
        const snapPropria = await buscarSnapshotMensagemWebhook(supabase, groupJid, item.id);
        if (snapPropria?.foto && (snapPropria.foto.imei || snapPropria.foto.modelo)) {
          fotosItem.push(snapPropria.foto);
        } else {
          try {
            const mimePropria = String(imgPropria?.mimetype || 'image/jpeg');
            const mediaPropria = await buscarMidiaBase64Evolution(
              instanceNameGrupo,
              item.id,
              item.rawMessage,
              groupJid,
              mimePropria
            );
            if (mediaPropria?.base64) {
              const visionPropria = await processImageVision(
                mediaPropria.base64,
                mediaPropria.mimetype || mimePropria
              );
              const imeiProp = visionPropria?.imei ? String(visionPropria.imei).replace(/\D/g, '') : null;
              const modeloProp = visionPropria?.modelo ? String(visionPropria.modelo).trim() : null;
              if (imeiProp || modeloProp) {
                const fotoObj: FotoRecenteCache = {
                  imei: imeiProp,
                  modelo: modeloProp,
                  capacidade: visionPropria?.capacidade ? String(visionPropria.capacidade).trim() : null,
                  cor: visionPropria?.cor ? String(visionPropria.cor).trim() : null,
                  bateria: visionPropria?.saude_bateria ? Number(visionPropria.saude_bateria) : null,
                  pushName: item.pushName,
                  timestamp: Date.now(),
                };
                fotosItem.push(fotoObj);
                void salvarSnapshotMensagemWebhook(
                  supabase,
                  groupJid,
                  item.id,
                  {
                    texto: item.texto,
                    hasImage: true,
                    foto: fotoObj,
                    pushName: item.pushName,
                    participant: item.participant,
                    fromMe: item.fromMe,
                    timestamp: Date.now(),
                  },
                  lojaId
                );
              }
            }
          } catch (errProp) {
            console.warn('⚠️ [Auto Vendas] Erro no OCR da foto própria do formulário:', errProp);
          }
        }
      }

      // 2. Se ainda faltar foto (ex.: formulário de texto com foto enviada em mensagem separada acima/abaixo), busca fotos vizinhas sem legenda de pedido
      if (fotosItem.length < listaAps.length) {
        const fotosVizinhas = await coletarFotosVizinhasComOcr({
          instanceName: instanceNameGrupo,
          remoteJid: groupJid,
          messageId: item.id,
          lojaId,
          timestampRefMs: item.tsMs,
          pushName: item.pushName,
          participant: item.participant,
          janelaSegundos: 1800,
          recordsPreCarregados: recordsHist,
        });
        for (const fv of fotosVizinhas) {
          if (!fotosItem.some((f) => f.imei && fv.imei && f.imei === fv.imei)) {
            fotosItem.push(fv);
          }
        }
      }
    }
    totalFotosImeiLidas += fotosItem.filter((f) => Boolean(f.imei)).length;

    const origemItem: OrigemReacaoNotinha = {
      remoteJid: groupJid,
      messageId: item.id,
      fromMe: item.fromMe,
      ...(item.participant ? { participant: item.participant } : {}),
    };

    const resItem = await processarVendaAutomaticaComAuditoria({
      instanceName: instanceNameGrupo,
      remoteJid: groupJid,
      targetDestination: destinoResposta,
      lojaId,
      nomeLojaFallback: nomeLoja || 'Phone Center',
      textoOriginal: item.texto,
      vendaDetectada: item.vendaDetectada,
      origemReacao: origemItem,
      fotosParaProposta: fotosItem,
      pushName: item.pushName,
      vendedorFallback: item.pushName || vendedorFallback || 'Automação WhatsApp',
      simular,
      silenciosoNoGrupo: true,
    });

    if (resItem.status === 'emitida' || resItem.status === 'simulada_ok') {
      aprovadas.push(resItem);
    } else {
      reprovadas.push(resItem);
    }
  }

  const linhasRelatorio: string[] = [
    `🤖 *Relatório ${simular ? 'de Simulação' : 'da Automação'} — ${nomeLoja} (${labelData})*`,
  ];
  if (groupName) linhasRelatorio.push(`📍 *Grupo:* ${groupName}`);
  linhasRelatorio.push(`──────────────────────────`);
  linhasRelatorio.push(
    `📋 *Analisadas:* ${candidatas.length} | ✅ *${simular ? 'Aprovadas' : 'Emitidas'}:* ${aprovadas.length} | 🚨 *Pausadas:* ${reprovadas.length}`
  );
  if (puladasJaReagidas > 0) {
    linhasRelatorio.push(`⏭️ *Já marcadas (✅/🚨) ignoradas:* ${puladasJaReagidas}`);
  }
  linhasRelatorio.push(`${diagLinha} · 📸 ${totalFotosImeiLidas} IMEI(s) lido(s) de fotos`);

  if (aprovadas.length > 0) {
    linhasRelatorio.push('');
    linhasRelatorio.push(
      `✅ *${simular ? 'Passariam na auditoria' : 'Emitidas (sem upgrade no estoque)'}:*`
    );
    for (const ok of aprovadas) {
      const valFmt = ok.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
      const idTag = ok.vendaId ? ` (#${ok.vendaId})` : '';
      linhasRelatorio.push(`• ${ok.cliente} — ${ok.modelo} (R$ ${valFmt})${idTag}`);
    }
  }

  if (reprovadas.length > 0) {
    linhasRelatorio.push('');
    linhasRelatorio.push(`🚨 *Pausadas para revisão manual:*`);
    for (const err of reprovadas) {
      const motivoCurto = err.motivos.slice(0, 2).join(' | ') || 'Inconsistência na auditoria';
      linhasRelatorio.push(`• *${err.cliente}* (${err.modelo}): ${motivoCurto}`);
    }

    if (!simular) {
      const itensPendencia: PendenciaGarantiaItem[] = reprovadas.map((err) => ({
        messageId: err.origemReacao.messageId,
        origemReacao: err.origemReacao,
        cliente: err.cliente,
        modelo: err.modelo,
        valorTotal: err.valorTotal,
        motivos: err.motivos,
        dataIso,
        criadoEm: Date.now(),
        notificadaNoGrupo: false,
      }));

      await salvarConfirmacaoPendenciasPv(destinoResposta, {
        lojaId,
        nomeLoja,
        groupJid,
        groupName: groupName || 'VENDAS - SAÍDAS',
        instanceNameGrupo,
        labelData,
        itens: itensPendencia,
        criadoEm: Date.now(),
      });

      linhasRelatorio.push('');
      linhasRelatorio.push(`──────────────────────────`);
      linhasRelatorio.push(
        `📢 *Deseja mandar essas ${reprovadas.length} pendência(s) de garantia no grupo ${groupName || 'VENDAS - SAÍDAS'}?*`
      );
      linhasRelatorio.push(
        `👉 Responda *"MANDAR PENDÊNCIAS"* (ou *"SIM"*) para o bot dar *1 reply em cada notinha pausada* lá no grupo avisando o que falta e salvar no controle.`
      );
      linhasRelatorio.push(`👉 Ou responda *"IGNORAR"* (ou *"NÃO"*) para manter apenas aqui.`);
    }
  }

  await despacharMensagemWhatsApp(instanceNameResposta, destinoResposta, linhasRelatorio.join('\n'));
  return { analisadas: candidatas.length, aprovadas: aprovadas.length, reprovadas: reprovadas.length };
}

// ── AUXILIAR: Checagem de IMEI Roubado / Bloqueio de Segurança ──
interface ChecagemImeiResult {
  bloqueado: boolean;
  motivo?: string;
  /** Só a base do próprio Phone Center: nenhuma base oficial é consultada. */
  origem: 'base_local';
}

async function verificarImeiRoubado(lojaId: string, imei: string): Promise<ChecagemImeiResult> {
  const cleanImei = imei.replace(/\D/g, '');

  // 1. Checagem interna na base de dados do Phone Center
  const { data: aparRestrito } = await supabase
    .from('aparelhos')
    .select('id, modelo, observacoes, status')
    .eq('imei', cleanImei)
    .or('status.eq.bloqueado,observacoes.ilike.%furto%,observacoes.ilike.%roubo%,observacoes.ilike.%bloqueado%')
    .limit(1)
    .maybeSingle();

  if (aparRestrito) {
    return {
      bloqueado: true,
      motivo: `Aparelho consta com alerta de restrição interna no sistema (${aparRestrito.modelo || 'Identificado'})`,
      origem: 'base_local',
    };
  }

  // TODO: Integrar com API oficial de consulta de IMEI (ex: Anatel / GSMA Device Check / Base Nacional SINESP).
  // Atualmente operando em validação de formato e checagem da base local do sistema.
  return {
    bloqueado: false,
    origem: 'base_local',
  };
}

// ── AUXILIAR: Processar e Comparar Resultado do OCR de Etiqueta com Supabase ──
async function processarResultadoVisionEtiqueta(
  vision: VisionEtiquetaResult,
  lojaId: string | null,
  pushName: string
): Promise<string> {
  if (!lojaId) {
    return "❌ Não consegui identificar sua loja para executar este comando, contate o suporte";
  }

  // 1. Se for comprovante de pagamento bancário (Pix/TED)
  if (vision.tipo_documento === 'comprovante_pagamento' || (vision.amount && !vision.imei && !vision.modelo)) {
    const valorFmt = vision.amount ? `R$ ${Number(vision.amount).toFixed(2).replace('.', ',')}` : 'Não identificado';
    const mod = vision.modality || 'Pix / Transferência';
    const tx = vision.machine_serial || 'N/A';
    const pessoa = vision.pagador_ou_recebedor ? `\n👤 *Envolvido:* ${vision.pagador_ou_recebedor}` : '';

    return `🧾 *COMPROVANTE BANCÁRIO IDENTIFICADO COM IA!*

💰 *Valor:* *${valorFmt}*
💳 *Modalidade:* ${mod}${pessoa}
🆔 *Autenticação/TXID:* \`${tx}\`

✅ *Comprovante lido com sucesso!*
💡 *Dica:* Para dar baixa em dívida de lojista, utilize:
\`!abater [Nome do Lojista] ${vision.amount || ''}\``.trim();
  }

  // 2. Se for etiqueta de aparelho celular
  const imei = vision.imei ? String(vision.imei).replace(/\D/g, '') : null;
  const codigoEtiqueta = vision.codigo_etiqueta ? String(vision.codigo_etiqueta).trim() : null;
  const modeloLido = vision.modelo ? String(vision.modelo).trim() : null;
  const capacidadeLida = vision.capacidade ? String(vision.capacidade).trim() : null;
  const corLida = vision.cor ? String(vision.cor).trim() : null;
  const bateriaLida = vision.saude_bateria ? Number(vision.saude_bateria) : null;
  const precoLido = vision.preco ? Number(vision.preco) : null;

  let aparelhoEncontrado: any = null;

  // Busca 1: Por IMEI no Supabase (exato, que contenha os dígitos ou pelos 4 últimos dígitos cadastrados na entrada)
  if (imei && imei.length >= 4) {
    const qImei = supabase.from('aparelhos').select('*').eq('loja_id', lojaId);
    const ultimos4 = imei.slice(-4);
    const filtroImei =
      imei.length > 4
        ? `imei.eq.${imei},imei.ilike.%${imei}%,imei.eq.${ultimos4},imei.ilike.%${ultimos4}`
        : `imei.eq.${imei},imei.ilike.%${imei}%`;

    const { data: porImei } = await qImei.or(filtroImei).limit(10);
    if (porImei && porImei.length > 0) {
      // Prioriza correspondência exata de 15 dígitos ativa, depois final de 4 dígitos ativo
      aparelhoEncontrado =
        porImei.find((a) => estaNoEstoque(a) && String(a.imei || '').replace(/\D/g, '') === imei) ||
        porImei.find((a) => estaNoEstoque(a)) ||
        porImei[0];
    }
  }

  // Busca 2: Por Código da Etiqueta / Código Único
  if (!aparelhoEncontrado && codigoEtiqueta) {
    const qCod = supabase.from('aparelhos').select('*').eq('loja_id', lojaId);

    // `codigoUnico` não existe e `id` é uuid: qualquer um dos dois derrubava a consulta inteira.
    const filtrosCodigo = [`codigo.eq.${codigoEtiqueta}`];
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(codigoEtiqueta)) filtrosCodigo.push(`id.eq.${codigoEtiqueta}`);
    const { data: porCod } = await qCod.or(filtrosCodigo.join(',')).limit(1);
    if (porCod && porCod.length > 0) {
      aparelhoEncontrado = porCod[0];
    }
  }

  // Busca 3: Por Modelo + Capacidade (se houver correspondência única em estoque)
  if (!aparelhoEncontrado && modeloLido) {
    let qMod = supabase.from('aparelhos').select('*').ilike('modelo', `%${modeloLido}%`).eq('loja_id', lojaId);
    if (capacidadeLida) qMod = qMod.ilike('capacidade', `%${capacidadeLida}%`);

    const { data: porMod } = await qMod.eq('ativo', true).not('status', 'in', '(vendido,baixado)').limit(2);
    if (porMod && porMod.length === 1) {
      aparelhoEncontrado = porMod[0];
    }
  }

  // ── CASO A: Aparelho LOCALIZADO no Banco de Dados ──
  if (aparelhoEncontrado) {
    // Vendido ou baixado (inclui o legado com condicao='vendido'): já saiu do estoque.
    const saiuDoEstoque = !estaNoEstoque(aparelhoEncontrado);

    // Se já saiu do estoque, busca histórico na tabela 'vendas'
    if (saiuDoEstoque) {
      const qVenda = supabase.from('vendas').select('*').eq('loja_id', lojaId);

      const { data: vendas } = await qVenda
        // `vendas` não tem aparelho_id, imei nem created_at: o aparelho fica dentro de itens.
        .contains('itens', [{ aparelhoId: aparelhoEncontrado.id }])
        .order('dataPagamento', { ascending: false })
        .limit(1);

      const venda = vendas?.[0];
      const dataVendaFmt = venda?.dataPagamento || venda?.created_at || aparelhoEncontrado.dataVenda || 'Data recente';
      const comprador = venda?.clienteNome || aparelhoEncontrado.comprador || 'Cliente';
      const valorVendaFmt = (venda?.valor || aparelhoEncontrado.precoVenda)
        ? `R$ ${Number(venda?.valor || aparelhoEncontrado.precoVenda).toFixed(2).replace('.', ',')}`
        : 'Valor não informado';

      return `⚠️ *ALERTA DE SEGURANÇA: APARELHO JÁ CONSTA COMO VENDIDO!*

📱 *Aparelho:* ${aparelhoEncontrado.marca || ''} ${aparelhoEncontrado.modelo} (${aparelhoEncontrado.capacidade || 'N/A'})
🎨 *Cor:* ${aparelhoEncontrado.cor || 'Padrão'}
🔢 *IMEI:* \`${aparelhoEncontrado.imei || imei || 'Não registrado'}\`
🏷️ *Código:* \`${aparelhoEncontrado.codigo || aparelhoEncontrado.id.slice(0, 8)}\`

📋 *Histórico da Saída:*
• *Status:* 🔴 *VENDIDO / BAIXADO*
• *Comprador:* ${comprador}
• *Valor da Venda:* ${valorVendaFmt}
• *Data de Venda:* ${dataVendaFmt}

⚠️ *Atenção:* Este aparelho já saiu do estoque oficial. Não o comercialize novamente sem antes reativá-lo!`.trim();
    }

    // Aparelho ATIVO e DISPONÍVEL em estoque!
    // Comparação de dados:
    let comparativoBateria = '';
    const batSistema = parseInt(String(aparelhoEncontrado.saudeBateria || aparelhoEncontrado.saude_bateria || '0').replace(/\D/g, ''), 10);
    if (bateriaLida && batSistema > 0) {
      if (bateriaLida === batSistema) {
        comparativoBateria = `🔋 *Saúde Bateria:* ${batSistema}% ✅ *(confere com sistema)*`;
      } else {
        comparativoBateria = `🔋 *Saúde Bateria:* ${bateriaLida}% na etiqueta *(sistema marca ${batSistema}% ⚠️)*`;
      }
    } else if (batSistema > 0) {
      comparativoBateria = `🔋 *Saúde Bateria:* ${batSistema}% (no sistema)`;
    } else if (bateriaLida) {
      comparativoBateria = `🔋 *Saúde Bateria:* ${bateriaLida}% (lida na etiqueta)`;
    }

    const precoVarejo = aparelhoEncontrado.preco ? `R$ ${Number(aparelhoEncontrado.preco).toFixed(2).replace('.', ',')}` : 'Consulte';
    const precoAtacado = (aparelhoEncontrado.precoAtacado || aparelhoEncontrado.preco_atacado)
      ? `R$ ${Number(aparelhoEncontrado.precoAtacado || aparelhoEncontrado.preco_atacado).toFixed(2).replace('.', ',')}`
      : 'Não definido';

    const identificadorAcao = aparelhoEncontrado.imei || aparelhoEncontrado.codigo || aparelhoEncontrado.id;

    return `🏷️ *ETIQUETA IDENTIFICADA COM SUCESSO!*

📱 *${aparelhoEncontrado.marca || ''} ${aparelhoEncontrado.modelo}* (${aparelhoEncontrado.capacidade || capacidadeLida || 'N/A'})
🎨 *Cor:* ${aparelhoEncontrado.cor || corLida || 'Padrão'}
🔢 *IMEI:* \`${aparelhoEncontrado.imei || imei || 'N/A'}\`
🏷️ *Código Sistema:* \`${aparelhoEncontrado.codigo || aparelhoEncontrado.id.slice(0, 8)}\`
${comparativoBateria ? comparativoBateria + '\n' : ''}
📦 *Status:* 🟢 *DISPONÍVEL EM ESTOQUE*
💵 *Preço Varejo:* ${precoVarejo}
🤝 *Preço Atacado:* ${precoAtacado}

⚡ *Ações Rápidas via WhatsApp:*
• *Vender aparelho:* Digite \`!vender ${identificadorAcao} [valor] [nome]\`
• *Alterar preço:* Digite \`!preco ${identificadorAcao} [novo_valor]\``.trim();
  }

  // ── CASO B: Aparelho NÃO ENCONTRADO no banco de dados ──
  const dadosEntradaPreview = construirDadosEntradaDeVision(vision, lojaId, '', pushName);
  const resumoEstruturado = dadosEntradaPreview
    ? formatarResumoDadosEntradaFoto(dadosEntradaPreview)
    : `📱 *Modelo:* ${modeloLido || 'Smartphone'}\n💾 *Capacidade:* ${capacidadeLida || '128GB'}\n🔋 *Bateria:* ${bateriaLida ? `${bateriaLida}%` : 'Não informada'}\n🔢 *IMEI:* \`${imei || 'Não identificado'}\`\n🎨 *Cor:* ${corLida || 'Padrão'}\n📝 *Observação:* ${vision.observacoes || 'Nenhuma'}`;

  return (
    `🔍 *APARELHO NÃO ENCONTRADO NO ESTOQUE*\n\n` +
    `🤖 *Dados lidos da foto/etiqueta com IA:*\n` +
    `${resumoEstruturado}\n\n` +
    `📥 *Deseja cadastrar este aparelho no estoque?*\n` +
    `• Reaja com ✅ ou responda *cadastrar* / *sim* para dar entrada agora!\n` +
    `• ❌ Reaja com ❌ ou responda *cancelar* para descartar.\n\n` +
    `💡 _Ou envie o nome do comprador (atacado) / formulário de venda em seguida para vincular esta foto._`
  ).trim();
}

// ── AUXILIAR: Processar Lista de Preços de Fornecedor ──
async function processarListaPrecos(lines: string[], senderName: string, lojaId: string) {
  let currentModelName = '';
  let currentCapacity = '';
  let pendingColors: string[] = [];
  const extractedData: Record<string, number[]> = {};

  for (const line of lines) {
    const cleanLine = line.trim();
    if (!cleanLine) continue;

    const modelMatch = cleanLine.match(/^[📲📱]\s*\*?([^*🇺🇸%]+)\*?/iu);
    if (modelMatch) {
      let fullModel = modelMatch[1]
        .replace(/\*/g, '')
        .replace(/IPHONE/gi, 'iPhone')
        .replace(/\p{Extended_Pictographic}/gu, '')
        .trim();

      const capMatch = fullModel.match(/(\d+\s*(?:GB|TB))/i);
      if (capMatch) {
        currentCapacity = capMatch[1].toUpperCase().replace(/\s/g, '');
        currentModelName = fullModel.replace(capMatch[0], '').trim();
      } else {
        currentModelName = fullModel;
        currentCapacity = 'N/A';
      }
      pendingColors = [];
      continue;
    }

    const priceMatch = cleanLine.match(
      /(?:💰|💵|R\$|[\u26aa\u26ab\ud83d\udd35\ud83d\udfe0\ud83c\udf38\ud83d\udfe2\ud83d\udfe1\ud83d\udfe3\ud83d\udc2a\ud83d\udc2d\ud83d\udd18])\s*(?:R\$)?\s*(?:\d+%\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d{3,})/i
    );

    if (priceMatch && currentModelName) {
      const rawPrice = priceMatch[1].replace(/\./g, '').replace(',', '.');
      const price = parseFloat(rawPrice);

      if (!isNaN(price) && price > 0) {
        const colorsToProcess = [...pendingColors];
        if (colorsToProcess.length === 0) {
          let detectedColor = 'Padrão';
          if (cleanLine.includes('⚫')) detectedColor = 'Preto';
          else if (cleanLine.includes('⚪')) detectedColor = 'Branco/Prata';
          else if (cleanLine.includes('🔵')) detectedColor = 'Azul';
          else if (cleanLine.includes('🟡')) detectedColor = 'Dourado/Amarelo';
          else if (cleanLine.includes('🔴')) detectedColor = 'Vermelho';
          else if (cleanLine.includes('🟣')) detectedColor = 'Roxo';
          else if (cleanLine.includes('🟢')) detectedColor = 'Verde';
          else if (cleanLine.includes('🩷')) detectedColor = 'Rosa';
          else if (cleanLine.includes('🩶')) detectedColor = 'Cinza';
          colorsToProcess.push(detectedColor);
        }

        for (const cor of colorsToProcess) {
          const key = `${currentModelName}|${currentCapacity}|${cor}`;
          if (!extractedData[key]) extractedData[key] = [];
          extractedData[key].push(price);
        }
        pendingColors = [];
      }
    }
  }

  const entries = Object.entries(extractedData);
  if (entries.length === 0) return 0;

  let cadastradosOuAtualizados = 0;
  // Todos os cadastros desta lista compartilham o lote na auditoria.
  const loteImportacao = gerarLoteId();

  for (const [modelKey, prices] of entries) {
    if (prices.length === 0) continue;
    const sorted = [...prices].sort((a, b) => b - a);
    let basePrice = sorted[0];
    basePrice += 300; // Margem padrão

    const [modelName, capacity, cor] = modelKey.split('|');

    // Só conta o que está no estoque. Vendidos e baixados agora mantêm a
    // condição física, então o filtro por condicao sozinho passaria a incluí-los.
    let consultaExistentes = supabase
      .from('aparelhos')
      .select('id')
      .ilike('modelo', modelName)
      .eq('loja_id', lojaId)
      .eq('condicao', 'seminovo')
      .eq('ativo', true)
      .not('status', 'in', '(vendido,baixado)');
    // Sem isso, o preço de um 128GB preto sobrescrevia todas as capacidades e cores do modelo.
    if (capacity && capacity !== 'N/A') consultaExistentes = consultaExistentes.ilike('capacidade', capacity);
    if (cor && cor !== 'Padrão') consultaExistentes = consultaExistentes.ilike('cor', cor);
    const { data: existentes } = await consultaExistentes;

    if (existentes && existentes.length > 0) {
      // Só o preço: as observações guardam o ID da etiqueta que a remontagem usa para casar.
      await supabase
        .from('aparelhos') // estoque-guard: sem-ciclo
        .update({ preco: basePrice })
        .in('id', existentes.map((e: { id: string }) => e.id))
        .eq('loja_id', lojaId);
    } else {
      // estoque-guard: auditado
      const { data: inserido, error: erroCadastro } = await supabase.from('aparelhos').insert({
        loja_id: lojaId,
        marca: modelName.toUpperCase().includes('IPHONE') ? 'Apple' : 'Smartphone',
        modelo: modelName,
        capacidade: capacity,
        cor,
        condicao: 'seminovo',
        status: 'disponivel',
        preco: basePrice,
        ativo: true,
        observacoes: null,
      }).select('id, loja_id, ativo, status, condicao').single();

      if (erroCadastro) {
        console.warn(`[Lista de preços] Falha ao cadastrar ${modelName}:`, erroCadastro.message);
      } else if (inserido) {
        const entrada = await registrarEntradaEstoque(supabase, {
          aparelhos: [inserido],
          origem: 'bot_whatsapp',
          loteId: loteImportacao,
          lojaId,
          usuarioNome: senderName,
          observacao: 'Importado de lista de preços via WhatsApp',
        });
        if (!entrada.auditoriaRegistrada) {
          console.warn('[Estoque] Cadastro da lista de preços sem auditoria completa:', entrada.erroAuditoria);
        }
      }
    }

    cadastradosOuAtualizados++;
  }

  return cadastradosOuAtualizados;
}

// ── AUXILIAR: Normalizar Nome de Modelo para Ordenação e Agrupamento ──
function normalizarModelo(mod?: string | null): string {
  return (mod || '').trim().replace(/^iphone\s*/i, 'iPhone ');
}

// ── AUXILIAR: Extrair Emoji da Cor e Nome Limpo ──
function formatarCorEEmoji(corOriginal?: string | null): { emoji: string; nomeCor: string } {
  if (!corOriginal || corOriginal.trim() === '' || corOriginal === 'N/A') {
    return { emoji: '▫️', nomeCor: '' };
  }

  const texto = corOriginal.trim();
  const lower = texto.toLowerCase();

  let emoji = '';
  if (lower.includes('preto') || lower.includes('black') || lower.includes('grafite') || lower.includes('meia-noite') || lower.includes('space gray')) {
    emoji = '⚫';
  } else if (lower.includes('branco') || lower.includes('white') || lower.includes('prata') || lower.includes('silver') || lower.includes('estelar')) {
    emoji = '⚪';
  } else if (lower.includes('azul') || lower.includes('blue') || lower.includes('sierra') || lower.includes('ultramarine') || lower.includes('ultramarino')) {
    emoji = '🔵';
  } else if (lower.includes('roxo') || lower.includes('purple') || lower.includes('lilas') || lower.includes('lilás')) {
    emoji = '🟣';
  } else if (lower.includes('dourado') || lower.includes('gold') || lower.includes('amarelo') || lower.includes('yellow')) {
    emoji = '🟡';
  } else if (lower.includes('verde') || lower.includes('green') || lower.includes('teal')) {
    emoji = '🟢';
  } else if (lower.includes('vermelho') || lower.includes('red')) {
    emoji = '🔴';
  } else if (lower.includes('rosa') || lower.includes('pink') || lower.includes('rose')) {
    emoji = '🌸';
  } else if (lower.includes('desert') || lower.includes('deserto')) {
    emoji = '🏜️';
  } else if (lower.includes('natural') || lower.includes('titanium') || lower.includes('titânio') || lower.includes('cinza') || lower.includes('gray')) {
    emoji = '🔘';
  } else if (lower.includes('laranja') || lower.includes('orange') || lower.includes('coral')) {
    emoji = '🟠';
  }

  if (!emoji) {
    const emojiMatch = texto.match(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic})/u);
    if (emojiMatch) {
      emoji = emojiMatch[0];
    } else {
      emoji = '▫️';
    }
  }

  const nomeCorLimpo = texto
    .replace(/[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|\uFE0F/gu, '')
    .trim();

  return { emoji, nomeCor: nomeCorLimpo };
}

// ── CACHE DE BUFFER E ANTI-FLOOD PARA GRUPOS DE WHATSAPP ──
// Buffer da última mensagem por participante para lidar com mensagens divididas (ex: "15 Pro Max" + "Quem tem?")
const bufferUltimaMensagemParticipante = new Map<string, { texto: string; timestamp: number }>();

// Histórico de respostas enviadas no grupo para evitar flood e repetição desnecessária
const historicoRespostasGrupo = new Map<string, number>();

// Sincronização e leitura com a tabela whatsapp_antiflood_cache para escala horizontal e persistência pós-reinício
async function persistirAntiFloodTimestamp(chave: string, timestamp: number) {
  try {
    await supabase.from('whatsapp_antiflood_cache').upsert({
      chave,
      timestamp,
      created_at: new Date().toISOString(),
    });
  } catch {
    // Falha silenciosa para não onerar o fluxo
  }
}

async function obterAntiFloodTimestamp(chave: string): Promise<number | null> {
  const emMemoria = historicoRespostasGrupo.get(chave);
  if (emMemoria !== undefined) return emMemoria;
  try {
    const { data } = await supabase
      .from('whatsapp_antiflood_cache')
      .select('timestamp')
      .eq('chave', chave)
      .maybeSingle();
    if (data?.timestamp) {
      const ts = Number(data.timestamp);
      historicoRespostasGrupo.set(chave, ts);
      return ts;
    }
  } catch {
    // Falha silenciosa
  }
  return null;
}

// ── AUXILIAR: Obter tipo do plano da loja (com cache curto de 2 min) ──
async function obterPlanoLoja(lojaId: string): Promise<TipoPlano> {
  const agora = Date.now();
  const cached = cachePlanoLoja.get(lojaId);
  if (cached && agora < cached.exp) {
    return cached.plano;
  }
  try {
    const { data: loja } = await supabase
      .from('lojas')
      .select('plano_tipo, plano_status, data_vencimento')
      .eq('id', lojaId)
      .maybeSingle();
    const tipo = String((loja as any)?.plano_tipo || '').toLowerCase();
    const plano: TipoPlano =
      tipo === 'avancado' || tipo === 'intermediario' || tipo === 'entrada'
        ? (tipo as TipoPlano)
        : 'entrada';
    cachePlanoLoja.set(lojaId, { plano, exp: agora + TTL_CACHE_LOJA_MS });
    return plano;
  } catch {
    return 'entrada';
  }
}

// ── AUXILIAR: Obter lojas para consulta de estoque (Grupos: apenas opt-in com plano Avançado | Privado: loja da conversa) ──
async function obterLojasParaConsulta(
  lojaIdContexto: string | null,
  isGroup: boolean
): Promise<Array<{ id: string; nome: string }>> {
  if (lojaIdContexto) {
    const { data: loja } = await supabase
      .from('lojas')
      .select('id, nome')
      .eq('id', lojaIdContexto)
      .eq('ativo', true)
      .maybeSingle();

    if (loja) {
      return [{ id: loja.id, nome: loja.nome || 'Loja' }];
    }
  }

  return [];
}

// ── AUXILIAR: Resposta Natural de Estoque / iPhone para Grupos e Privado ──
async function responderConsultaEstoqueNatural(
  texto: string,
  pushName: string,
  lojaId: string | null,
  instanceName: string,
  isGroup: boolean,
  senderPhone?: string,
  remoteJid?: string
): Promise<string | null> {
  const lojasParaConsulta = await obterLojasParaConsulta(lojaId, isGroup);
  if (lojasParaConsulta.length === 0) {
    return null;
  }

  const cleanSender = (senderPhone || '').replace(/\D/g, '');
  const cleanPushName = (pushName || '').toLowerCase();

  // Em grupos, ignora mensagens da própria equipe / bot
  if (isGroup) {
    if (
      cleanSender.endsWith('94986029') ||
      cleanSender.endsWith('994986029') ||
      cleanPushName.includes('lucas imports') ||
      cleanPushName === 'lucas'
    ) {
      return null;
    }
  }

  const textoLimpo = texto.toLowerCase().trim();

  // Em grupos, ignora textos excessivamente longos (listas longas de terceiros)
  if (isGroup && textoLimpo.length > 180) {
    return null;
  }

  const participantKey = `${remoteJid || 'direct'}:${cleanSender || 'unknown'}`;
  let textoParaAnalise = textoLimpo;

  const IPHONE_REGEX = /(?:iphone\s*|ip\s*)?(1[1-7]|xr|xs|se|16e)\s*(pro\s*max|promax|pmax|pmx|pm|pro|p|plus|\+|mini)?(?:\b|\s|[?!.,]|$)/i;

  const agora = Date.now();
  if (isGroup) {
    const prevMsg = bufferUltimaMensagemParticipante.get(participantKey);
    if (prevMsg && agora - prevMsg.timestamp < 20000) {
      if (!IPHONE_REGEX.test(textoLimpo)) {
        textoParaAnalise = `${prevMsg.texto} ${textoLimpo}`.trim();
      }
    }
    bufferUltimaMensagemParticipante.set(participantKey, { texto: textoLimpo, timestamp: agora });
  }

  // 1. FILTRO DE PRODUTOS EXCLUÍDOS (Não são smartphones/iPhones)
  const EXCLUDED_PRODUCTS = [
    /\bipad\b/i,
    /\bwatch\b/i,
    /\bapple\s*watch\b/i,
    /\bmacbook\b/i,
    /\bmac\b/i,
    /\bairpod[s]?\b/i,
    /\bpencil\b/i,
    /\bcaneta\b/i,
    /\btv\s*box\b/i,
    /\bjbl\b/i,
    /\bboombox\b/i,
    /\bcarregador\b/i,
    /\bfonte\b/i,
    /\baxor\b/i,
    /\bcaminh[aã]o\b/i,
    /\bmotoca\b/i,
    /\broupa\b/i
  ];
  if (EXCLUDED_PRODUCTS.some((p) => p.test(textoParaAnalise))) {
    return null;
  }

  if (/\b(4[0-9]mm|series\s*\d|s[789]\b|s1[0-9]\b|gps|cellular)\b/i.test(textoParaAnalise) && !/iphone\b/i.test(textoParaAnalise)) {
    return null;
  }

  // 1.1. Ignora comandos operacionais e frases de venda/atacado/estoque (mesmo no privado),
  // evitando que um áudio/texto como "venda atacado para GM iPhone 11..." seja confundido com cliente consultando disponibilidade.
  if (
    /\b(?:venda|vendido|vendi|atacado|notinha|nota|faturar|lan[cç]ar|cadastrar|entrada|baixa|manuten[cç][aã]o|emprestad[oa]|devolvid[oa]|devolver)\b/i.test(
      textoParaAnalise
    )
  ) {
    return null;
  }

  // 2. FILTRO DE VENDEDORES ANUNCIANDO OU RESPOSTAS (Apenas em Grupos)
  if (isGroup) {
    const isPergunta = textoParaAnalise.includes('?') || /\b(quem\s+tem|algu[eé]m|tem\s+a[ií]|tem\s+aqui|preciso|procuro)\b/i.test(textoParaAnalise);

    const SELLER_OR_CHAT_PATTERNS = [
      /^\s*tenho\b/i,
      /\beu\s+tenho\b/i,
      /\btemos\b/i,
      /\bvem\s+nele\b/i,
      /\bvem\s+que\s+tem\b/i,
      /\bpasso\s+por\b/i,
      /\bfa[cç]o\s+a\b/i,
      /\bt[oô]\s+vendendo\b/i,
      /\bvendo\b/i,
      /\b0\s*ciclos\b/i,
      /\bnunca\s+viu\s+chave\b/i,
      /\btela\s+ori\b/i,
      /\btrocadinho\b/i,
      /\btomar\s+no\b/i,
      /\bcu\b/i,
      /\bfdp\b/i,
      /\bkkk/i,
      /\bhaha/i,
      /\bengra[cç]ado\b/i,
      /\bcasamento\b/i,
      /\bde\s+volta\s+no\b/i,
      /\bdando\s+\d+\s+pro\b/i,
      /\banos\b/i,
      /^\s*(\d{1,2}[.,]\d{3}|\d{3,4})\s*$/
    ];

    if (!isPergunta && /^\s*tem\b/i.test(textoParaAnalise) && !/\b(quem|algu[eé]m|a[ií]|aqui)\b/i.test(textoParaAnalise)) {
      return null;
    }

    if (SELLER_OR_CHAT_PATTERNS.some((p) => p.test(textoParaAnalise))) {
      return null;
    }
  }

  // 3. INTENÇÃO DE COMPRA / CONSULTA
  if (isGroup) {
    const BUYER_INTENT_PATTERNS = [
      /\bquem\s+tem\b/i,
      /\balgu[eé]m\b/i,
      /\balgm\b/i,
      /\bpreciso\s+de\b/i,
      /\bt[oô]\s+precisando\b/i,
      /\bprocuro\b/i,
      /\bprocurando\b/i,
      /\bcompro\b/i,
      /\bcomprando\b/i,
      /\bqual\s+tem\b/i,
      /\bonde\s+tem\b/i,
      /\btem\s+a[ií]\b/i,
      /\btem\s+aqui\b/i,
      /\btem\s+dispon[ií]vel\b/i,
      /\bquem\s+t[aá]\s+tendo\b/i,
      /\bpra\s+hoje\b/i,
      /\bpra\s+agora\b/i,
      /\bpego\s+hoje\b/i,
      /\bpre[cç]o\s+campe[aã]o\b/i,
      /\bpre[cç]o\s+de\s+noia\b/i,
      /\bmelhor\s+pre[cç]o\b/i,
      /\bmenor\s+valor\b/i,
      /\bquem\s+tiver\b/i,
      /\bmanda\s+pv\b/i,
      /\bdispon[ií]vel\b.*\?/i,
      /\b(64|128|256|512|1tb)\s*(?:gb|gigas|g)?\s*\?+/i,
      /\b(pro|promax|pm|pmx|plus|mini)\b.*\?+/i
    ];

    const temIntencaoCompra = BUYER_INTENT_PATTERNS.some((p) => p.test(textoParaAnalise)) || textoParaAnalise.includes('?');
    if (!temIntencaoCompra) {
      return null;
    }
  }

  const isPerguntaQuantidade = /\b(quantos|quantas|qtos|qtas|qtd|quantidade)\b/i.test(textoParaAnalise);
  const isPerguntaGeralEstoque =
    /\b(estoque|dispon[ií]veis|disponivel|aparelhos|iphones|celulares|celular|cardapio|tabela)\b/i.test(textoParaAnalise) &&
    (/\b(o que|quais|qual|quantos|qtos|como|tem|temos)\b/i.test(textoParaAnalise) || textoParaAnalise.includes('?'));

  const modeloMatch = textoParaAnalise.match(IPHONE_REGEX);

  // 4. CONSULTA GERAL DE ESTOQUE (Sem modelo específico: "quantos tem?", "qual o estoque?", "o que tem disponível?")
  if (!modeloMatch && (isPerguntaGeralEstoque || isPerguntaQuantidade) && !isGroup) {
    const lojaIds = lojasParaConsulta.map((l) => l.id);
    const { data: estoqueGeralBruto } = await supabase
      .from('aparelhos')
      .select('id, loja_id, marca, modelo, capacidade, cor, preco, preco_atacado, precoAtacado, saude_bateria, status, condicao')
      .in('loja_id', lojaIds)
      .eq('ativo', true)
      .not('status', 'in', '(vendido,baixado)');
    // estaNoEstoque também descarta o legado com condicao='vendido'.
    const todosAparelhos = (estoqueGeralBruto || []).filter(estaNoEstoque);

    if (!todosAparelhos || todosAparelhos.length === 0) {
      return `No momento nosso estoque está zerado, mas estamos com reposição a caminho! 📦✨`;
    }

    const contagemMap = new Map<string, { count: number; menorPreco: number }>();
    todosAparelhos.forEach((ap) => {
      const modNorm = normalizarModelo(ap.modelo);
      const cap = ap.capacidade && ap.capacidade !== 'N/A' ? ap.capacidade : '';
      const chave = [modNorm, cap].filter(Boolean).join(' ');
      const precoNum = Number(ap.preco || ap.preco_atacado || (ap as any).precoAtacado || 0);
      const atual = contagemMap.get(chave) || { count: 0, menorPreco: precoNum };
      atual.count += 1;
      if (precoNum > 0 && (atual.menorPreco === 0 || precoNum < atual.menorPreco)) {
        atual.menorPreco = precoNum;
      }
      contagemMap.set(chave, atual);
    });

    const linhasResumo: string[] = [];
    contagemMap.forEach((val, mod) => {
      const precoStr = val.menorPreco > 0 ? ` - a partir de R$ ${val.menorPreco.toFixed(2).replace('.', ',')}` : '';
      linhasResumo.push(`• *${val.count}x* ${mod}${precoStr}`);
    });

    return `📱 *Estoque Disponível (${todosAparelhos.length} aparelhos no total):*\n\n${linhasResumo.join('\n')}\n\nQual desses modelos você gostaria de ver com mais detalhes? 😊`;
  }

  if (!modeloMatch) {
    return null;
  }

  // 5. EXTRAÇÃO ESPECÍFICA DO MODELO DE IPHONE
  const termoNumero = modeloMatch[1].toUpperCase();
  const sufRaw = (modeloMatch[2] || '').toLowerCase().replace(/\s+/g, '');

  let variante: 'PRO_MAX' | 'PRO' | 'PLUS' | 'MINI' | 'BASE_ONLY' | 'QUALQUER' = 'QUALQUER';
  let modeloAlvoFormatado = '';

  if (['pm', 'promax', 'pmax', 'pmx'].includes(sufRaw)) {
    variante = 'PRO_MAX';
    modeloAlvoFormatado = `iPhone ${termoNumero} Pro Max`;
  } else if (['p', 'pro'].includes(sufRaw)) {
    variante = 'PRO';
    modeloAlvoFormatado = `iPhone ${termoNumero} Pro`;
  } else if (['plus', '+', 'pl'].includes(sufRaw)) {
    variante = 'PLUS';
    modeloAlvoFormatado = `iPhone ${termoNumero} Plus`;
  } else if (sufRaw === 'mini') {
    variante = 'MINI';
    modeloAlvoFormatado = `iPhone ${termoNumero} Mini`;
  } else if (!sufRaw) {
    variante = 'BASE_ONLY';
    modeloAlvoFormatado = termoNumero === '16E' ? 'iPhone 16e' : `iPhone ${termoNumero}`;
  }

  // Anti-Flood em Grupos
  if (isGroup && remoteJid) {
    const floodKeyModelo = `${remoteJid}:${modeloAlvoFormatado}`;
    const ultimoEnvioModelo = await obterAntiFloodTimestamp(floodKeyModelo);
    if (ultimoEnvioModelo && agora - ultimoEnvioModelo < 30000) {
      return null;
    }

    const floodKeyParticipante = `${remoteJid}:${cleanSender}`;
    const ultimoEnvioParticipante = await obterAntiFloodTimestamp(floodKeyParticipante);
    if (ultimoEnvioParticipante && agora - ultimoEnvioParticipante < 20000) {
      return null;
    }
  }

  // 6. CONSULTA AO BANCO DE DADOS
  const lojaIds = lojasParaConsulta.map((l) => l.id);
  const mapLojas = new Map(lojasParaConsulta.map((l) => [l.id, l.nome]));

  const { data: aparelhosBrutos } = await supabase
    .from('aparelhos')
    .select('id, loja_id, marca, modelo, capacidade, cor, preco, preco_atacado, precoAtacado, saude_bateria, imei, codigo, status, condicao')
    .in('loja_id', lojaIds)
    .eq('ativo', true)
    .not('status', 'in', '(vendido,baixado)');
  // estaNoEstoque também descarta o legado com condicao='vendido'.
  const aparelhos = (aparelhosBrutos || []).filter(estaNoEstoque);

  if (!aparelhos || aparelhos.length === 0) {
    if (isGroup) return null;
    return `No momento nosso estoque está zerado, mas estamos recebendo novidades em breve!`;
  }

  const numLower = termoNumero.toLowerCase();
  const aparelhosDaGeracao = aparelhos.filter((a) => {
    const mod = String(a.modelo || '').toLowerCase();
    return new RegExp(`\\b${numLower}\\b`).test(mod) || mod.includes(`iphone ${numLower}`) || mod.includes(`ip ${numLower}`) || mod.startsWith(numLower);
  });

  let aparelhosEncontrados: any[] = [];
  if (variante === 'PRO_MAX') {
    aparelhosEncontrados = aparelhosDaGeracao.filter((a) => {
      const mod = String(a.modelo || '').toLowerCase();
      return mod.includes('pro max') || mod.includes('promax') || mod.includes('pmax');
    });
  } else if (variante === 'PRO') {
    aparelhosEncontrados = aparelhosDaGeracao.filter((a) => {
      const mod = String(a.modelo || '').toLowerCase();
      return (mod.includes('pro') || mod.includes(' pro ')) && !mod.includes('max') && !mod.includes('promax');
    });
  } else if (variante === 'PLUS') {
    aparelhosEncontrados = aparelhosDaGeracao.filter((a) => {
      const mod = String(a.modelo || '').toLowerCase();
      return mod.includes('plus') || mod.includes('+');
    });
  } else if (variante === 'MINI') {
    aparelhosEncontrados = aparelhosDaGeracao.filter((a) => {
      const mod = String(a.modelo || '').toLowerCase();
      return mod.includes('mini');
    });
  } else if (variante === 'BASE_ONLY') {
    const baseModels = aparelhosDaGeracao.filter((a) => {
      const mod = String(a.modelo || '').toLowerCase();
      return !mod.includes('pro') && !mod.includes('max') && !mod.includes('plus') && !mod.includes('mini');
    });
    aparelhosEncontrados = baseModels;
  } else {
    aparelhosEncontrados = aparelhosDaGeracao;
  }

  // 7. FILTRO DE CAPACIDADE (Se o comprador especificou ex: "256gb" ou "128")
  const capMatch = textoParaAnalise.match(/\b(64|128|256|512|1024|1\s*tb|1\s*tera)\s*(?:gb|gigas|g)?\b/i);
  if (capMatch) {
    const capAlvo = capMatch[1].toLowerCase().replace(/\s+/g, '');
    const filtradosPorCap = aparelhosEncontrados.filter((a) => {
      const cap = String(a.capacidade || '').toLowerCase();
      return cap.includes(capAlvo);
    });

    if (filtradosPorCap.length > 0) {
      aparelhosEncontrados = filtradosPorCap;
    } else if (isGroup) {
      return null;
    }
  }

  // 7.1. FILTRO DE COR (Se o comprador especificou uma cor na mensagem: ex: preto, branco, azul, etc.)
  const CORES_KEYWORDS: Record<string, string[]> = {
    preto: ['preto', 'black', 'grafite', 'meia-noite', 'space gray', 'space grey', 'cinza espacial'],
    branco: ['branco', 'white', 'prata', 'silver', 'estelar', 'starlight'],
    azul: ['azul', 'blue', 'sierra', 'ultramarine', 'ultramarino', 'pacífico', 'pacific'],
    roxo: ['roxo', 'purple', 'lilas', 'lilás', 'deep purple'],
    dourado: ['dourado', 'gold', 'ouro'],
    amarelo: ['amarelo', 'yellow'],
    verde: ['verde', 'green', 'teal', 'alpino', 'alpine'],
    vermelho: ['vermelho', 'red', 'product red'],
    rosa: ['rosa', 'pink', 'rose'],
    titanio_natural: ['natural', 'desert', 'deserto', 'titanium', 'titânio', 'cinza', 'gray', 'grey'],
    laranja: ['laranja', 'orange', 'coral']
  };

  let corSolicitada: string[] | null = null;
  for (const [, termos] of Object.entries(CORES_KEYWORDS)) {
    if (termos.some((termo) => new RegExp(`\\b${termo}\\b`, 'i').test(textoParaAnalise))) {
      corSolicitada = termos;
      break;
    }
  }

  if (corSolicitada) {
    const filtradosPorCor = aparelhosEncontrados.filter((a) => {
      const corAp = String(a.cor || '').toLowerCase();
      return corSolicitada!.some((termo) => corAp.includes(termo));
    });

    if (filtradosPorCor.length > 0) {
      aparelhosEncontrados = filtradosPorCor;
    } else if (isGroup) {
      return null;
    }
  }

  // 8. RESULTADO
  if (aparelhosEncontrados.length === 0) {
    if (isGroup) return null;
    return `No momento o *${modeloAlvoFormatado}* esgotou por aqui, mas estamos com novas unidades chegando! Quer ver algum outro modelo? 😊`;
  }

  if (isGroup && remoteJid) {
    historicoRespostasGrupo.set(`${remoteJid}:${modeloAlvoFormatado}`, agora);
    historicoRespostasGrupo.set(`${remoteJid}:${cleanSender}`, agora);
    persistirAntiFloodTimestamp(`${remoteJid}:${modeloAlvoFormatado}`, agora);
    persistirAntiFloodTimestamp(`${remoteJid}:${cleanSender}`, agora);
  }

  aparelhosEncontrados.sort((a, b) => normalizarModelo(a.modelo).localeCompare(normalizarModelo(b.modelo)));

  // Em grupos: Agrupar claramente por loja com visual limpo
  if (isGroup) {
    const aparelhosPorLoja = new Map<string, any[]>();
    aparelhosEncontrados.forEach((ap) => {
      const nomeLoja = (mapLojas.get(ap.loja_id) || 'Phone Center').toUpperCase().trim();
      const lista = aparelhosPorLoja.get(nomeLoja) || [];
      lista.push(ap);
      aparelhosPorLoja.set(nomeLoja, lista);
    });

    const blocosLojas: string[] = [];
    aparelhosPorLoja.forEach((itensLoja, nomeLoja) => {
      const linhasLoja: string[] = [];
      linhasLoja.push(`*${nomeLoja}*`);

      // Limitar a até 6 aparelhos por loja para manter a lista objetiva e sem poluição
      const itensExibicao = itensLoja.slice(0, 6);
      itensExibicao.forEach((a) => {
        const modNorm = normalizarModelo(a.modelo);
        const { emoji, nomeCor } = formatarCorEEmoji(a.cor);
        const cap = a.capacidade && a.capacidade !== 'N/A' ? `${a.capacidade}` : '';
        const batVal = a.saude_bateria || (a as any).saudeBateria;
        const batNum = batVal ? String(batVal).replace(/\D/g, '') : '';
        const bat = batNum ? `(${batNum}%)` : '';
        const modCap = [modNorm, cap].filter(Boolean).join(' ');
        const extras = [nomeCor, bat].filter(Boolean).join(' ');
        const precoValor = a.preco_atacado || (a as any).precoAtacado || a.preco;
        const precoFinal = precoValor ? `- R$ ${Number(precoValor).toFixed(2).replace('.', ',')}` : '';

        linhasLoja.push(`${emoji} ${modCap}${extras ? ` - ${extras}` : ''} ${precoFinal}`.replace(/\s+/g, ' ').trim());
      });

      if (itensLoja.length > 6) {
        linhasLoja.push(`_... e mais ${itensLoja.length - 6} opções_`);
      }

      blocosLojas.push(linhasLoja.join('\n'));
    });

    const prefixo = isPerguntaQuantidade
      ? `📦 Temos *${aparelhosEncontrados.length} unidade(s)* de *${modeloAlvoFormatado}* disponível(is):\n\n`
      : `Tem aqui esses modelos:\n\n`;

    return `${prefixo}${blocosLojas.join('\n\n')}`;
  }

  // No privado (atendimento direto ao cliente/lojista):
  const aparelhosExibicao = aparelhosEncontrados;
  let ultimoModelo = '';
  const linhasEncontrados: string[] = [];

  aparelhosExibicao.forEach((a) => {
    const modNorm = normalizarModelo(a.modelo);
    if (ultimoModelo && ultimoModelo !== modNorm) {
      linhasEncontrados.push('');
    }
    ultimoModelo = modNorm;

    const { emoji, nomeCor } = formatarCorEEmoji(a.cor);
    const cap = a.capacidade && a.capacidade !== 'N/A' ? `${a.capacidade}` : '';
    const batVal = a.saude_bateria || (a as any).saudeBateria;
    const batNum = batVal ? String(batVal).replace(/\D/g, '') : '';
    const bat = batNum ? `(${batNum}%)` : '';
    const modCap = [modNorm, cap].filter(Boolean).join(' ');
    const extras = [nomeCor, bat].filter(Boolean).join(' ');
    const precoValor = a.preco_atacado || (a as any).precoAtacado || a.preco;
    const precoFinal = precoValor ? `- R$ ${Number(precoValor).toFixed(2).replace('.', ',')}` : '';
    linhasEncontrados.push(`${emoji} ${modCap}${extras ? ` - ${extras}` : ''} ${precoFinal}`.replace(/\s+/g, ' ').trim());
  });

  const prefixo = isPerguntaQuantidade
    ? `📦 Temos *${aparelhosEncontrados.length} unidade(s)* de *${modeloAlvoFormatado}* disponível(is):\n\n`
    : `Temos disponível no estoque:\n\n`;

  return `${prefixo}${linhasEncontrados.join('\n')}`;
}

// ── AUXILIAR: JIDs equivalentes de um chat/usuário para busca e limpeza de propostas pendentes ──
function montarJidsPropostaChat(params: {
  remoteJid?: string | null;
  targetDestination?: string | null;
  isGroup?: boolean;
  authorPhone?: string | null;
  senderPhone?: string | null;
  ehModeradorMaster?: boolean;
}): string[] {
  const { remoteJid, targetDestination, isGroup, authorPhone, senderPhone, ehModeradorMaster } = params;
  const lista: Array<string | null | undefined> = [remoteJid, targetDestination];

  if (!isGroup) {
    if (targetDestination && !targetDestination.includes('@')) {
      lista.push(`${targetDestination}@s.whatsapp.net`);
    }
    if (authorPhone) {
      lista.push(authorPhone);
      if (!authorPhone.includes('@')) lista.push(`${authorPhone}@s.whatsapp.net`);
    }
    if (senderPhone) {
      lista.push(senderPhone);
      if (!senderPhone.includes('@')) lista.push(`${senderPhone}@s.whatsapp.net`);
    }
    if (ehModeradorMaster) {
      lista.push('105278892703905@lid');
    }
  } else {
    if (authorPhone) lista.push(authorPhone);
    if (senderPhone) lista.push(senderPhone);
    if (ehModeradorMaster) lista.push('105278892703905@lid');
  }

  return Array.from(new Set(lista.filter((j): j is string => Boolean(j && String(j).trim()))));
}

function mensagemAvisoMultiplasNotinhas(quantidade: number): string {
  return (
    `📌 Você tem *${quantidade} notinhas pendentes* neste chat.\n` +
    `Para evitar confirmar, editar ou cancelar a notinha errada, *responda (dando reply)* ou *reaja com ✅ / ❌* direto na prévia que deseja alterar.\n\n` +
    `💡 _Envie *!pendentes* para ver a fila ou *!cancelar todas* para limpar todas._`
  );
}

// ── AUXILIAR: Despacho paralelo de confirmação, link digital e PDF após emissão da notinha ──
async function despacharPosEmissaoNotinha(params: {
  instanceName: string;
  targetDestination: string;
  lojaEfetivaId: string;
  nomeLojaFallback: string;
  proposta: PropostaNotinha;
  resultadoEmissao: Awaited<ReturnType<typeof emitirNotinhaVenda>>;
  jidsLimpar: string[];
  chavesLimpar?: string[];
  idMensagemEditar?: string;
  enviarTexto: (inst: string, dest: string, text: string) => Promise<boolean>;
  silenciosoNoGrupo?: boolean;
}) {
  const {
    instanceName,
    targetDestination,
    lojaEfetivaId,
    nomeLojaFallback,
    proposta,
    resultadoEmissao,
    jidsLimpar,
    chavesLimpar = [],
    idMensagemEditar,
    enviarTexto,
    silenciosoNoGrupo = false,
  } = params;

  const nomeDaLoja = resultadoEmissao.nomeLoja || nomeLojaFallback || 'Nossa Loja';
  const nomeArquivo = resultadoEmissao.nomeArquivoPdf || `Recibo-${resultadoEmissao.vendaId || 'OK'}.pdf`;

  if (!resultadoEmissao.sucesso) {
    if (idMensagemEditar) {
      await editarOuResponderMensagemWhatsApp(instanceName, targetDestination, idMensagemEditar, resultadoEmissao.mensagem);
    } else {
      await enviarTexto(instanceName, targetDestination, resultadoEmissao.mensagem);
    }
    return;
  }

  let restantesPendentes = 0;
  const tarefas: Promise<any>[] = [
    removerPropostaNotinhaPendente(supabase, proposta, jidsLimpar, lojaEfetivaId, chavesLimpar)
      .then((qtd) => {
        restantesPendentes = qtd;
      })
      .catch(() => null),
  ];

  if (proposta.origemReacao?.messageId && proposta.origemReacao?.remoteJid) {
    tarefas.push(
      enviarReacaoWhatsApp(instanceName, proposta.origemReacao, '✅').catch((errReac) => {
        console.warn('[Reação Confirmação] Falha ao reagir com ✅ na mensagem original:', errReac);
      }),
      registrarReacaoMensagemCache(proposta.origemReacao.remoteJid, proposta.origemReacao.messageId, 'done'),
      removerPendenciaGarantiaResolvida(proposta.origemReacao.remoteJid, proposta.origemReacao.messageId)
    );
  }

  // 1. Verifica se há telefone válido do cliente para disparo do Recibo Digital e PDF em paralelo
  const telLimpo = proposta.telefone ? formatarTelefoneWhatsApp(proposta.telefone) : '';
  const temWhatsCliente = Boolean(resultadoEmissao.linkRecibo && telLimpo && telLimpo.length >= 12 && !telLimpo.startsWith('000'));

  let pdfEnviadoCliente = false;
  let linkEnviadoCliente = false;

  if (temWhatsCliente) {
    const destinoCliente = `${telLimpo}@s.whatsapp.net`;
    const primeiroNomeCli = (proposta.clienteNome || 'Cliente').trim().split(/\s+/)[0];
    const avisoAnexo = resultadoEmissao.pdfBase64
      ? '\n\n_Segue em anexo o arquivo PDF oficial do seu recibo e termo de garantia!_ 📱✨'
      : '\n\n_Guarde este link, ele é o comprovante oficial da sua garantia!_ 📱✨';
    const msgReciboCliente = `Olá, *${primeiroNomeCli}*! 🎉\nAgradecemos pela preferência na *${nomeDaLoja}*!\n\nAqui está o seu *Recibo Digital* com os detalhes da compra e o *Termo de Garantia*:\n🔗 ${resultadoEmissao.linkRecibo}${avisoAnexo}`;

    tarefas.push(
      (async () => {
        try {
          const [resTextoCli, resPdfCli] = await Promise.all([
            enviarTexto(instanceName, destinoCliente, msgReciboCliente),
            resultadoEmissao.pdfBase64
              ? enviarDocumentoWhatsAppDestino(
                  instanceName,
                  destinoCliente,
                  resultadoEmissao.pdfBase64,
                  nomeArquivo,
                  `📄 Recibo de Compra e Termo de Garantia - ${nomeDaLoja}`
                )
              : Promise.resolve({ ok: false, error: resultadoEmissao.erroPdf || 'PDF não gerado' }),
          ]);

          linkEnviadoCliente = Boolean(resTextoCli);
          pdfEnviadoCliente = Boolean(resPdfCli?.ok);

          if (!resPdfCli?.ok) {
            console.error(
              `❌ [PDF Cliente] Falha ao enviar PDF da venda #${resultadoEmissao.vendaId} para ${telLimpo}:`,
              resPdfCli?.error || resultadoEmissao.erroPdf
            );
          }

          if (lojaEfetivaId) {
            registrarLogWhatsappAsync({
              loja_id: lojaEfetivaId,
              contato: `${proposta.clienteNome} (${proposta.telefone})`,
              mensagem: `[RECIBO_WHATSAPP] Link: ${linkEnviadoCliente ? 'OK' : 'FALHA'} | PDF: ${pdfEnviadoCliente ? 'OK' : 'FALHA'} | ${resultadoEmissao.linkRecibo}`,
            });
          }
        } catch (errZapCli) {
          console.warn('Erro ao disparar recibo para o WhatsApp do cliente:', errZapCli);
        }
      })()
    );
  }

  // No grupo, o link na confirmação já dá acesso ao PDF e evita uma mensagem extra.
  const enviarPdfEquipe = !silenciosoNoGrupo && (!targetDestination.endsWith('@g.us') || !resultadoEmissao.linkRecibo);
  let pdfEnviadoEquipe = false;
  if (enviarPdfEquipe) {
    if (resultadoEmissao.pdfBase64) {
      tarefas.push(
        enviarDocumentoWhatsAppDestino(
          instanceName,
          targetDestination,
          resultadoEmissao.pdfBase64,
          nomeArquivo,
          `🖨️ *PDF da Compra #${resultadoEmissao.vendaId} gerado com sucesso!* Pronto para impressão na loja.`
        ).then((resEquipe) => {
          pdfEnviadoEquipe = resEquipe.ok;
          if (!resEquipe.ok) {
            console.error(
              `❌ [PDF Equipe] Falha ao enviar PDF da venda #${resultadoEmissao.vendaId} para ${targetDestination}:`,
              resEquipe.error
            );
          }
        })
      );
    } else {
      console.error(
        `❌ [PDF Equipe] PDF da venda #${resultadoEmissao.vendaId} não foi gerado:`,
        resultadoEmissao.erroPdf || 'motivo desconhecido'
      );
    }
  }

  // Aguarda os envios paralelos concluírem para reportar status real na confirmação da equipe
  await Promise.all(tarefas);

  if (silenciosoNoGrupo) {
    return;
  }

  let mensagemFinalEquipe = resultadoEmissao.mensagem;
  if (temWhatsCliente) {
    if (linkEnviadoCliente && pdfEnviadoCliente) {
      mensagemFinalEquipe += `\n\n📲 *Recibo Digital e PDF enviados para o WhatsApp do cliente!* (${proposta.telefone})`;
    } else if (linkEnviadoCliente) {
      mensagemFinalEquipe += `\n\n📲 *Recibo Digital enviado para o WhatsApp do cliente!* (${proposta.telefone})\n⚠️ _O anexo PDF não pôde ser entregue ao cliente no momento._`;
    }
  }
  if (enviarPdfEquipe && !pdfEnviadoEquipe) {
    mensagemFinalEquipe += `\n⚠️ _Aviso: não foi possível enviar o arquivo PDF neste chat. Use o link do Recibo Digital acima para imprimir._`;
  }
  if (restantesPendentes > 0) {
    mensagemFinalEquipe += `\n\n📌 _Ainda ${restantesPendentes === 1 ? 'resta *1 notinha pendente*' : `restam *${restantesPendentes} notinhas pendentes*`} neste chat._`;
  }

  if (idMensagemEditar) {
    await editarOuResponderMensagemWhatsApp(instanceName, targetDestination, idMensagemEditar, mensagemFinalEquipe);
  } else {
    await enviarTexto(instanceName, targetDestination, mensagemFinalEquipe);
  }
}

// ── POST: Processamento Principal do Webhook ──
export async function POST(request: Request) {
  try {
    const auth = autenticarWebhook(request);
    if (!auth.autorizado) {
      console.warn(`🔒 [Segurança] Webhook recusado: ${auth.motivo}`);
      return NextResponse.json({ error: auth.motivo }, { status: 401 });
    }

    const rawBody = await request.text();
    if (!rawBody || rawBody.trim() === '') {
      return NextResponse.json({ message: 'Payload vazio recebido.' }, { status: 200 });
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'JSON inválido no corpo da requisição.' }, { status: 400 });
    }

    // 1. Extração da instância e tipo de evento
    const instanceName =
      payload.instance ||
      payload.instanceName ||
      payload.data?.instance ||
      DEFAULT_INSTANCE;

    // Espelhamento opcional e não-bloqueante para PhoneCenterCRM (configurado por loja no Supabase)
    const chat = payload.data?.key?.remoteJid || payload.key?.remoteJid;
    if (typeof chat === 'string' && !chat.endsWith('@g.us')) {
      after(() => espelharWebhookEvolutionParaCrm(String(instanceName || ''), rawBody));
    }

    const eventName = String(payload.event || payload.type || '').toLowerCase();

    // 2. Trata eventos de Conexão / Status / QR Code
    if (eventName.includes('qrcode') || eventName.includes('connection')) {
      const lojaIdConexao = await resolverLojaId(instanceName);
      const qrCodeBase64 = payload.data?.qrcode?.base64 || payload.data?.qrcode || payload.qrcode;
      const connectionState = payload.data?.state || payload.data?.status || payload.state || payload.status;

      if (lojaIdConexao && (qrCodeBase64 || connectionState)) {
        let statusBanco = 'disconnected';
        if (['open', 'connected', 'isLogged', 'inChat'].includes(connectionState)) {
          statusBanco = 'connected';
        } else if (qrCodeBase64 || connectionState === 'connecting') {
          statusBanco = 'qr_code';
        }

        await supabase.from('whatsapp_sessions').upsert(
          {
            loja_id: lojaIdConexao,
            status: statusBanco,
            qr_code: statusBanco === 'connected' ? null : qrCodeBase64 || null,
            session_name: instanceName,
          },
          { onConflict: 'loja_id' }
        );
      }

      return NextResponse.json({ status: 'ok', message: 'Status de conexão atualizado.' }, { status: 200 });
    }

    // 3. Trata recebimento de mensagens (messages.upsert / MESSAGES_UPSERT)
    const isMessageEvent =
      eventName.includes('message') ||
      eventName.includes('upsert') ||
      payload.data?.key?.remoteJid ||
      payload.key?.remoteJid;

    if (!isMessageEvent) {
      return NextResponse.json({ status: 'ok', message: 'Evento ignorado.' }, { status: 200 });
    }

    // Extrai dados da mensagem ANTES de consultar o banco (evita DB hits em mensagens próprias/status)
    const msgData =
      payload.data?.message || payload.data?.reaction || payload.data?.key
        ? payload.data
        : payload;
    const key = msgData.key || {};
    const reactionMessagePreview =
      msgData.message?.reactionMessage ||
      payload.data?.reaction ||
      payload.reaction ||
      (eventName.includes('reaction') ? (payload.data || payload) : null);
    const emojiPreviewReacao = String(reactionMessagePreview?.text || '').trim();
    const ehReacaoReciboHumano = Boolean(reactionMessagePreview?.key?.id && emojiPreviewReacao === '🧾');
    const ehReacaoBloqueioPreview = Boolean(reactionMessagePreview?.key?.id && ehReacaoBloqueioAuto(emojiPreviewReacao));
    const textoPreviewFromMe = String(
      msgData.message?.conversation ||
        msgData.message?.extendedTextMessage?.text ||
        msgData.message?.ephemeralMessage?.message?.conversation ||
        msgData.message?.ephemeralMessage?.message?.extendedTextMessage?.text ||
        ''
    ).trim();
    const ehComandoAdminFromMe = /^!(?:modo|processar|rodarauto|varrer|autonotas|fecharnotas|fecharvendas|fechamento|fechamentodia|resumodia|pendencias|pend[êe]ncias|pendenciasgarantia|garantiaspendentes)\b/i.test(textoPreviewFromMe);
    const remoteJid = String(key.remoteJid || reactionMessagePreview?.key?.remoteJid || '');

    const isGroup = remoteJid.endsWith('@g.us');
    const instanciaInformada = payload.instance || payload.instanceName || payload.data?.instance;
    if (!instanciaInformada) return NextResponse.json({ status: 'ignored' });
    // Única operação permitida antes de conhecer a loja do grupo.
    if (/^!config\b/i.test(textoPreviewFromMe)) {
      if (!isGroup || auth.modo !== 'verificado' || key.fromMe || !key.id ||
          !eventName.includes('upsert') || reactionMessagePreview ||
          !/^[0-9]+(-[0-9]+)?@g\.us$/.test(remoteJid)) {
        return NextResponse.json({ status: 'ignored' });
      }
      const comando = lerConfig(textoPreviewFromMe);
      const telefone = numeroParticipante(escolherJidDeTelefone([
        key.participantPn, msgData.participantPn, key.participantAlt,
        msgData.participantAlt, key.participant, msgData.participant,
      ]));
      let resposta = ajudaGrupo;
      if (comando && !telefone) resposta = 'Número indisponível. Configure o grupo pelo painel.';
      if (comando && telefone) {
        const { data, error } = await supabase.rpc('configurar_grupo_bot', {
          p_instancia: instanceName, p_grupo: remoteJid, p_fone: telefone,
          p_canal: comando.canal, p_nome: comando.loja, p_msg: key.id,
        });
        if (error) return NextResponse.json({ status: 'error' }, { status: 503 });
        resposta = respostaConfig(data, comando.canal);
      }
      if (resposta) await despacharMensagemWhatsApp(instanceName, remoteJid, resposta);
      return NextResponse.json({ status: 'ok' });
    }
    const vinculo = isGroup ? await vinculoGrupo(remoteJid, { instancia: instanceName }) : null;
    const lojaId = isGroup ? vinculo?.loja_id : await resolverLojaId(instanceName);
    if (!lojaId) return NextResponse.json({ status: 'ignored' });
    if (isGroup) after(() => espelharWebhookEvolutionParaCrm(instanceName, rawBody, lojaId));

    // 3.1 Captura edições de mensagem no WhatsApp (ex: "Editada 14:41") e atualiza o snapshot da mensagem original
    const msgBrutoWebhook = msgData.message || payload.data?.update?.message || {};
    const protoEditWebhook =
      msgBrutoWebhook?.editedMessage?.message?.protocolMessage ||
      msgBrutoWebhook?.protocolMessage ||
      null;
    const targetEditId = String(protoEditWebhook?.key?.id || '').trim();
    const textoEditadoWebhook = protoEditWebhook?.editedMessage
      ? extrairTextoMensagemEvolution({ message: protoEditWebhook.editedMessage })
      : msgBrutoWebhook?.editedMessage?.message
        ? extrairTextoMensagemEvolution({ message: msgBrutoWebhook.editedMessage.message })
        : '';
    if (remoteJid && targetEditId && textoEditadoWebhook) {
      const snapAnterior = await buscarSnapshotMensagemWebhook(supabase, remoteJid, targetEditId);
      await salvarSnapshotMensagemWebhook(supabase, remoteJid, targetEditId, {
        texto: textoEditadoWebhook,
        pushName: msgData.pushName || snapAnterior?.pushName || null,
        foto: snapAnterior?.foto ?? undefined,
        hasImage: snapAnterior?.hasImage ?? false,
        timestamp: snapAnterior?.timestamp ?? Date.now(),
      });
      console.log(`✏️ [Webhook Edição] Snapshot atualizado para msg ${targetEditId} (${textoEditadoWebhook.length} chars)`);
      return NextResponse.json({ status: 'ok', message: 'Edição de mensagem sincronizada.' }, { status: 200 });
    }

    // Ignora chamadas de status broadcast ou mensagens enviadas pelo próprio bot (fromMe),
    // exceto reação humana (🧾/✅/🚨) ou comando administrativo explícito (!modo / !processar) enviado pelo dono no próprio aparelho.
    if (
      remoteJid.includes('status@broadcast') ||
      (key.fromMe && !ehReacaoReciboHumano && !ehReacaoBloqueioPreview && !ehComandoAdminFromMe)
    ) {
      return NextResponse.json({ status: 'ok', message: 'Mensagem própria ou broadcast ignorada.' }, { status: 200 });
    }

    console.log('📡 [Evolution Webhook Event]:', payload.event || payload.type || 'Evento sem nome');



    // ── IDEMPOTÊNCIA: a Evolution reentrega o webhook em timeout/erro ──
    // Sem esta trava um retry registra a mesma venda duas vezes.
    // Para reações, usa chave própria para não colidir com o ID da mensagem original.
    const chaveIdempotencia = reactionMessagePreview?.key?.id
      ? `react:${key.id || ''}:${reactionMessagePreview.key.id}:${emojiPreviewReacao}:${msgData.messageTimestamp || payload.date_time || ''}`
      : key.id;
    const jaProcessada = !(await registrarMensagemComoProcessada(supabase, chaveIdempotencia, {
      lojaId,
      remoteJid,
    }));
    if (jaProcessada) {
      console.log(`♻️ [Idempotência] Mensagem ${chaveIdempotencia} já processada; reentrega ignorada.`);
      return NextResponse.json({ status: 'ok', message: 'Mensagem já processada anteriormente.' }, { status: 200 });
    }

    if (!isGroup && !key.fromMe && !reactionMessagePreview && key.id && eventName.includes('upsert')) {
      const destino = escolherJidDeTelefone([key.remoteJidAlt, msgData.remoteJidAlt, remoteJid]);
      if (await tratarPosVenda(lojaId, destino, textoPreviewFromMe,
        resposta => despacharMensagemWhatsApp(instanceName, remoteJid, resposta))) {
        return NextResponse.json({ status: 'ok', message: 'Conversa de pós-venda tratada.' });
      }
    }

    const botSenderPhone = String(payload.sender || (msgData as any)?.me?.id || '')
      .replace(/@.*$/, '')
      .replace(/\D/g, '');
    // Em grupos o WhatsApp pode mandar o autor como LID (código interno "...@lid") e o
    // telefone em outro campo (participantPn / participantAlt, conforme a versão). O
    // telefone é o que bate com a equipe cadastrada, então ele tem preferência.
    const participantJid = escolherJidDeTelefone([
      (key as any).participantPn,
      (msgData as any).participantPn,
      (payload.data as any)?.participantPn,
      (key as any).participantAlt,
      (msgData as any).participantAlt,
      key.participant,
      msgData.participant,
      isGroup ? undefined : key.remoteJid,
    ]);
    const participantPhoneRaw = participantJid.replace(/@.*$/, '').replace(/\D/g, '');
    const participantPhone = normalizarTelefoneOuLid(participantPhoneRaw);

    const senderJid = String(
      (msgData as any).senderPn ||
      (payload.data as any)?.senderPn ||
      remoteJid ||
      ''
    );
    const senderPhoneRaw = senderJid.replace(/@.*$/, '').replace(/\D/g, '');
    const senderPhone = normalizarTelefoneOuLid(senderPhoneRaw);

    // Em reações com fromMe=true, remoteJid é o chat alvo (ex.: grupo/cliente), e o autor real é a instância/participante.
    const authorPhone = key.fromMe
      ? (participantPhone && participantPhone !== senderPhone
          ? participantPhone
          : normalizarTelefoneOuLid(botSenderPhone) || participantPhone || '')
      : isGroup
        ? (participantPhone || senderPhone)
        : senderPhone;
    const pushName = msgData.pushName || msgData.verifiedBizName || (isGroup ? 'Participante' : authorPhone || senderPhone);
    const targetDestination = isGroup ? remoteJid : (normalizarTelefoneOuLid(senderPhone) || normalizarTelefoneOuLid(remoteJid));

    // Garante que apenas a primeira resposta enviada de volta ao remetente receba o cabeçalho de transcrição do áudio
    let prefixoAudioPendente: string | null = null;
    const aplicarPrefixoAudio = (destination: string, text: string): string => {
      if (!prefixoAudioPendente) return text;
      if (destination === targetDestination) {
        const prefixo = prefixoAudioPendente;
        prefixoAudioPendente = null;
        return `${prefixo}${text}`;
      }
      return text;
    };
    const enviarMensagemWhatsAppComRetorno = (
      inst: string,
      destination: string,
      text: string
    ) => despacharMensagemWhatsAppComRetorno(inst, destination, aplicarPrefixoAudio(destination, text));
    const enviarMensagemWhatsApp = (
      inst: string,
      destination: string,
      text: string
    ) => despacharMensagemWhatsApp(inst, destination, aplicarPrefixoAudio(destination, text));

    const ehModeradorMaster = !isGroup && verificarSeModeradorOuDonoGeral(authorPhone);

    const usuarioResolvido = await resolverLojaEUsuarioPorTelefone(authorPhone, instanceName, isGroup, lojaId);
    if (!usuarioResolvido || usuarioResolvido.lojaId !== lojaId) {
      return NextResponse.json({ status: 'ignored' });
    }

    // No privado compartilhado, exija o número real e o cadastro da própria
    // loja da sessão. Um cliente ou responsável de outra loja não ganha acesso.
    const telefonePrivado = !isGroup && !key.fromMe
      ? numeroParticipante(escolherJidDeTelefone([senderJid, key.remoteJidAlt, msgData.remoteJidAlt, remoteJid]))
      : undefined;
    const ehEquipeNoNumeroDaLoja = !isGroup && !ehModeradorMaster && (
      String(instanceName).startsWith('loja-')
        ? (await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff', 'motoboy'])).autorizado
        : Boolean(telefonePrivado && ['owner', 'staff'].includes(usuarioResolvido.papel)
          && await equipeAutorizadaParaConsulta(lojaId, telefonePrivado))
    );
    if (!isGroup && !ehModeradorMaster && !ehReacaoReciboHumano && !ehEquipeNoNumeroDaLoja) {
      console.log(
        `🔇 [Privado Desativado] Mensagem de ${authorPhone || remoteJid} ignorada. Bot ativo apenas em grupos e no privado pessoal do dono.`
      );
      return NextResponse.json(
        {
          status: 'ignored',
          message:
            'Remetente sem acesso operacional no privado da loja.',
        },
        { status: 200 }
      );
    }

    const chaveModo = [lojaId, encodeURIComponent(instanceName), remoteJid, vinculo?.atualizado_em].filter(Boolean).join(':');
    const modoManual = await obterModoChat(chaveModo);
    const modoChat: ModoChat = modoManual !== 'padrao' || !vinculo ? modoManual
      : vinculo.finalidade === 'vendas' ? 'vendas'
      : vinculo.finalidade === 'atacado' ? 'multiplo' : 'estoque';

    // ── 2.9. RECONHECIMENTO DE COMANDOS POR ÁUDIO (RESTRITO AO PRIVADO PESSOAL DO DONO) ──
    const rawMsgEnvelope = msgData.message || {};
    const unwrappedMsgAudio =
      rawMsgEnvelope.ephemeralMessage?.message ||
      rawMsgEnvelope.viewOnceMessage?.message ||
      rawMsgEnvelope.viewOnceMessageV2?.message ||
      rawMsgEnvelope.viewOnceMessageV2Extension?.message ||
      rawMsgEnvelope;
    const audioMessageObj =
      unwrappedMsgAudio.audioMessage ||
      msgData.audioMessage ||
      payload.data?.audioMessage ||
      null;
    const hasAudioMessage = Boolean(
      audioMessageObj ||
      msgData.messageType === 'audioMessage' ||
      msgData.messageType === 'pttMessage' ||
      payload.data?.messageType === 'audioMessage' ||
      payload.data?.messageType === 'pttMessage'
    );

    if (hasAudioMessage) {
      const podeUsarAudioPrivado = verificarPermissaoAudioPrivado({
        isGroup,
        ehModeradorMaster,
        authorPhone,
        senderPhone,
        remoteJid,
      });

      if (!podeUsarAudioPrivado) {
        console.log(
          `🔇 [Áudio Ignorado] Origem ${authorPhone || senderPhone} (${isGroup ? 'grupo ' + remoteJid : 'privado'}) sem permissão para comandos por áudio.`
        );
        return NextResponse.json(
          {
            status: 'ignored',
            message: 'Áudio ignorado: comandos por voz habilitados apenas no chat privado pessoal do dono.',
          },
          { status: 200 }
        );
      }

      console.log(`🎤 [Áudio Privado] Mensagem de voz recebida de ${pushName} (${authorPhone || senderPhone}). Baixando e transcrevendo...`);

      let rawAudioBase64 =
        msgData.base64 ||
        msgData.message?.base64 ||
        payload.data?.base64 ||
        payload.data?.message?.base64 ||
        audioMessageObj?.base64 ||
        '';
      let audioMimeType =
        audioMessageObj?.mimetype ||
        rawMsgEnvelope.audioMessage?.mimetype ||
        'audio/ogg';

      if (!rawAudioBase64 && key.id) {
        const audioMediaResult = await buscarMidiaBase64Evolution(
          instanceName,
          key.id,
          msgData,
          remoteJid,
          audioMimeType || 'audio/ogg'
        );
        if (audioMediaResult) {
          rawAudioBase64 = audioMediaResult.base64;
          audioMimeType = audioMediaResult.mimetype || audioMimeType;
        }
      }

      const resultadoAudio = rawAudioBase64
        ? await transcreverAudioWhatsApp(rawAudioBase64, audioMimeType)
        : null;

      if (!resultadoAudio || !resultadoAudio.sucesso || !resultadoAudio.comandoNormalizado) {
        console.warn('⚠️ [Áudio Privado] Falha na transcrição:', resultadoAudio?.erro || 'Mídia vazia');
        await despacharMensagemWhatsApp(
          instanceName,
          targetDestination,
          '🎤⚠️ Não consegui entender o áudio. Pode repetir falando o comando com clareza?'
        );
        return NextResponse.json({ status: 'ok', message: 'Falha na transcrição do áudio.' }, { status: 200 });
      }

      console.log(
        `🎤 [Áudio Transcrito] (${resultadoAudio.motor}/${resultadoAudio.modelo}) "${resultadoAudio.textoLimpo}" -> "${resultadoAudio.comandoNormalizado}"`
      );

      const transcricaoSanitizada = resultadoAudio.textoLimpo.replace(/[_*\r\n]+/g, ' ').trim();
      prefixoAudioPendente = `🎤 _"${transcricaoSanitizada}"_\n\n`;

      msgData.message = {
        ...rawMsgEnvelope,
        conversation: resultadoAudio.comandoNormalizado,
      };
      if (!msgData.contextInfo && audioMessageObj?.contextInfo) {
        msgData.contextInfo = audioMessageObj.contextInfo;
      }
    }

    const nomeLoja = usuarioResolvido?.lojaNome || 'Phone Center';
    const nomeUsuario = usuarioResolvido?.usuarioNome || pushName;
    const papelUsuario = ehModeradorMaster ? 'owner' : (usuarioResolvido?.papel || 'staff');

    // ── DETECÇÃO DE MARCAÇÃO DO BOT (@MENCÃO / REPLY EM MENSAGEM CITADA) ──
    const marcacaoBot = extrairMensagemMarcadaParaBot({
      msgData,
      payload,
      botPhones: [botSenderPhone].filter(Boolean),
    });

    if (marcacaoBot.foiMarcado && marcacaoBot.usouMensagemCitada) {
      console.log(
        `🏷️ [Marcação do Bot] ${pushName} marcou o bot em mensagem citada (${marcacaoBot.tipoCitado || 'texto'} | stanzaId: ${marcacaoBot.quotedStanzaId || '-'})`
      );
    }

    // ── O BOT NÃO RESPONDE CLIENTES EM CHAT PRIVADO ──
    // Clientes que enviarem mensagens privadas sem formulário/operação são ignorados em silêncio.
    // Mas pedidos/notinhas, entradas de estoque e comandos sempre são atendidos no privado para teste ou uso da equipe!
    const rawMessageRoot = msgData.message || {};
    const messageContent =
      rawMessageRoot.ephemeralMessage?.message ||
      rawMessageRoot.viewOnceMessage?.message ||
      rawMessageRoot.viewOnceMessageV2?.message ||
      rawMessageRoot.viewOnceMessageV2Extension?.message ||
      rawMessageRoot.documentWithCaptionMessage?.message ||
      rawMessageRoot;

    const rawPreviewText =
      marcacaoBot.textoEfetivo ||
      messageContent.conversation ||
      messageContent.extendedTextMessage?.text ||
      messageContent.imageMessage?.caption ||
      msgData.caption ||
      '';
    const ehOperacaoEquipePreview =
      marcacaoBot.foiMarcado ||
      rawPreviewText.trim().startsWith('!') ||
      ehMensagemDeEntradaEstoque(rawPreviewText) ||
      Boolean(detectarVendaAtacadoPorTextoOuAudio(rawPreviewText)) ||
      Boolean(detectarFormularioOuPedidoVenda(rawPreviewText)) ||
      Boolean(interpretarTextoCorrecaoVenda(rawPreviewText));

    if (!isGroup && !usuarioResolvido && !ehModeradorMaster && !ehOperacaoEquipePreview) {
      console.log(`🔇 [Privado] Mensagem de cliente/número não cadastrado (${authorPhone}) ignorada. O bot não responde clientes.`);
      return NextResponse.json({
        status: 'ignored',
        message: 'Mensagem de cliente ignorada em chat privado. O bot responde apenas à equipe cadastrada ou em grupos.'
      }, { status: 200 });
    }

    // ── 3.0. TRATAMENTO DE REAÇÕES (EMISSÃO/CANCELAMENTO DE PRÉVIA OU REAÇÃO 🧾 NO HISTÓRICO -> PV) ──
    const reactionMessage = reactionMessagePreview;

    if (reactionMessage && reactionMessage.key?.id) {
      const idMensagemReagida = String(reactionMessage.key.id);
      const emojiReacao = String(reactionMessage.text || '').trim();
      const tipoBloqueioAuto = ehReacaoBloqueioAuto(emojiReacao);
      if (tipoBloqueioAuto) {
        const jidReacao = String(reactionMessage.key?.remoteJid || remoteJid || '');
        if (jidReacao) {
          void registrarReacaoMensagemCache(jidReacao, idMensagemReagida, tipoBloqueioAuto);
        }
      }
      const acaoReacao = interpretarReacaoNotinha(emojiReacao);

      if (acaoReacao) {
        console.log(`👍 [Reação Notinha] Emoji "${emojiReacao}" -> Ação: ${acaoReacao} para mensagem ${idMensagemReagida} em ${remoteJid}`);

        const jidsReacao = montarJidsPropostaChat({
          remoteJid,
          targetDestination,
          isGroup,
          authorPhone,
          senderPhone,
          ehModeradorMaster,
        });
        const lojaReacaoId = lojaId || usuarioResolvido?.lojaId || null;

        // Busca ESTRITAMENTE pelo ID exato da mensagem reagida (nunca faz fallback para :ultima,
        // garantindo que reagir numa prévia antiga/já finalizada jamais mexa em outra notinha do lote).
        const resolucaoReacao = await resolverPropostaAlvoNotinha({
          supabase,
          jids: jidsReacao,
          lojaId: lojaReacaoId,
          quotedStanzaId: idMensagemReagida,
          maxMinutosLegado: 30,
        });
        const propostaPendente = resolucaoReacao.status === 'encontrada' ? resolucaoReacao.proposta : null;

        if (propostaPendente) {
          const ehReacaoConfirmar = acaoReacao === 'confirmar' || acaoReacao === 'confirmar_sem_troca';

          if (ehReacaoConfirmar && (!propostaPendente.valorTotal || propostaPendente.valorTotal <= 0)) {
            await editarOuResponderMensagemWhatsApp(
              instanceName,
              targetDestination,
              idMensagemReagida,
              '⚠️ *Atenção:* O valor total da venda não foi informado!\nPor favor, informe o valor respondendo (dando reply nesta prévia) ex: *"o valor é 4800"* antes de confirmar a emissão da notinha.'
            );
            return NextResponse.json({ status: 'warning', message: 'Notinha sem valor pendente de informação.' }, { status: 200 });
          }

          if (ehReacaoConfirmar) {
            const lojaEfetivaId = lojaId || usuarioResolvido?.lojaId || '';
            const resultadoEmissao = await emitirNotinhaVenda(
              supabase,
              lojaEfetivaId,
              propostaPendente,
              nomeUsuario || pushName || 'Equipe',
              { pularCadastroTrocaEstoque: acaoReacao === 'confirmar_sem_troca' }
            );

            await despacharPosEmissaoNotinha({
              instanceName,
              targetDestination,
              lojaEfetivaId,
              nomeLojaFallback: nomeLoja,
              proposta: propostaPendente,
              resultadoEmissao,
              jidsLimpar: jidsReacao,
              idMensagemEditar: idMensagemReagida,
              enviarTexto: enviarMensagemWhatsApp,
            });

            return NextResponse.json({
              status: resultadoEmissao.sucesso ? 'ok' : 'error',
              message: resultadoEmissao.sucesso ? 'Notinha emitida com sucesso via reação.' : 'Falha na emissão da notinha.',
            }, { status: 200 });
          } else {
            const restantes = await removerPropostaNotinhaPendente(
              supabase,
              propostaPendente,
              jidsReacao,
              lojaReacaoId
            );
            const avisoRestantes =
              restantes > 0
                ? `\n\n📌 _Ainda ${restantes === 1 ? 'resta *1 notinha pendente*' : `restam *${restantes} notinhas pendentes*`} neste chat._`
                : '';
            const msgCancelamento =
              `❌ *Emissão da notinha cancelada por ${pushName}.*\n` +
              `Para tentar novamente, envie os dados corrigidos ou reaja com 🧾 novamente.` +
              avisoRestantes;
            await editarOuResponderMensagemWhatsApp(
              instanceName,
              targetDestination,
              idMensagemReagida,
              msgCancelamento
            );

            return NextResponse.json({ status: 'ok', message: 'Notinha cancelada com sucesso via reação.' }, { status: 200 });
          }
        }

        // ── REAÇÃO ✅ / ❌ EM VENDA ATACADO PENDENTE (OPÇÃO A) ──
        if (emojiReacao !== '🧾') {
          const atacadoPendenteReac = await buscarVendaAtacadoPendente(supabase, jidsReacao, idMensagemReagida);
          if (atacadoPendenteReac?.destino === 'saida') {
            return resolverSaidaAtacadoPendente({
              instanceName,
              grupo: targetDestination,
              lojaId: atacadoPendenteReac.lojaId || lojaReacaoId || '',
              pendente: atacadoPendenteReac,
              jids: jidsReacao,
              acao: acaoReacao === 'confirmar' || acaoReacao === 'confirmar_sem_troca' ? 'anotar' : 'descartar',
              porQuem: nomeUsuario || pushName,
              telefone: authorPhone,
              mensagemDoBot: idMensagemReagida,
            });
          }
          if (atacadoPendenteReac) {
            const lojaEfetivaAtac = atacadoPendenteReac.lojaId || lojaReacaoId || '';
            if (acaoReacao === 'confirmar' || acaoReacao === 'confirmar_sem_troca') {
              const { data: apsEstoqueAtac } = await supabase
                .from('aparelhos')
                .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
                .eq('loja_id', lojaEfetivaAtac)
                .order('ativo', { ascending: false })
                .order('dataCadastro', { ascending: false })
                .limit(600);

              const resultadoAtacado = await emitirVendaAtacadoComFoto({
                supabase,
                lojaId: lojaEfetivaAtac,
                vendaAtacado: atacadoPendenteReac.vendaAtacado,
                fotos: atacadoPendenteReac.fotos,
                estoque: apsEstoqueAtac || [],
                usuarioNome: nomeUsuario || pushName || atacadoPendenteReac.usuarioNome || 'Equipe',
              });

              await limparVendaAtacadoPendente(supabase, atacadoPendenteReac, jidsReacao);
              await editarOuResponderMensagemWhatsApp(
                instanceName,
                targetDestination,
                idMensagemReagida,
                resultadoAtacado.mensagem
              );
              if (resultadoAtacado.sucesso && resultadoAtacado.vendaUuid) {
                const payloadRec = {
                  vendaUuid: resultadoAtacado.vendaUuid,
                  vendaCodigo: resultadoAtacado.vendaId || 'OK',
                  clienteNome: atacadoPendenteReac.vendaAtacado.clienteNome,
                  custoTotal: resultadoAtacado.custoTotal || 0,
                  metodo: atacadoPendenteReac.vendaAtacado.formaPagamento || 'pix',
                  valorAtual: atacadoPendenteReac.vendaAtacado.valor,
                };
                await salvarVendaAtacadoRecente(supabase, lojaEfetivaAtac, remoteJid, idMensagemReagida, payloadRec);
              }
              return NextResponse.json(
                { status: resultadoAtacado.sucesso ? 'ok' : 'error', message: 'Venda atacado pendente confirmada via reação.' },
                { status: 200 }
              );
            } else {
              await limparVendaAtacadoPendente(supabase, atacadoPendenteReac, jidsReacao);
              await editarOuResponderMensagemWhatsApp(
                instanceName,
                targetDestination,
                idMensagemReagida,
                `❌ *Venda atacado pendente (${atacadoPendenteReac.vendaAtacado.clienteNome}) cancelada por ${pushName}.*`
              );
              return NextResponse.json({ status: 'ok', message: 'Venda atacado pendente cancelada via reação.' }, { status: 200 });
            }
          }

          // ── REAÇÃO ✅ / ❌ EM CADASTRO DE APARELHO POR FOTO PENDENTE ──
          const entradaFotoPendenteReac = await buscarEntradaFotoPendente(supabase, jidsReacao, idMensagemReagida);
          if (entradaFotoPendenteReac) {
            const lojaEfetivaEnt = entradaFotoPendenteReac.lojaId || lojaReacaoId || '';
            if (acaoReacao === 'confirmar' || acaoReacao === 'confirmar_sem_troca') {
              const resEntrada = await executarEntradaEstoquePorFoto(supabase, lojaEfetivaEnt, entradaFotoPendenteReac, {
                origemIsGroup: isGroup,
                origemRemoteJid: remoteJid,
              });
              await limparEntradaFotoPendente(supabase, entradaFotoPendenteReac, jidsReacao);
              await editarOuResponderMensagemWhatsApp(
                instanceName,
                targetDestination,
                idMensagemReagida,
                resEntrada.mensagem
              );
              return NextResponse.json(
                { status: resEntrada.sucesso ? 'ok' : 'warning', message: 'Entrada por foto processada via reação.' },
                { status: 200 }
              );
            } else {
              await limparEntradaFotoPendente(supabase, entradaFotoPendenteReac, jidsReacao);
              await editarOuResponderMensagemWhatsApp(
                instanceName,
                targetDestination,
                idMensagemReagida,
                `❌ *Cadastro por foto (${entradaFotoPendenteReac.modelo}) cancelado.*`
              );
              return NextResponse.json({ status: 'ok', message: 'Cadastro por foto cancelado via reação.' }, { status: 200 });
            }
          }
        }

        // ── REAÇÃO 🧾 EM QUALQUER MENSAGEM DO HISTÓRICO (FOTO, TEXTO CRU OU FORMULÁRIO) -> ENVIA PRÉVIA NO PV DE QUEM REAGIU ──
        if (emojiReacao === '🧾') {
          const remoteJidOriginal = String(reactionMessage.key?.remoteJid || remoteJid || '');
          const telefoneReator =
            normalizarTelefoneOuLid(authorPhone || (key.fromMe ? botSenderPhone : senderPhone)).replace(/\D/g, '') ||
            '5531993586377';
          const lojaEfetivaId = lojaId;

          let autorizadoReator = ehModeradorMaster || verificarSeModeradorOuDonoGeral(telefoneReator);
          if (!autorizadoReator && lojaEfetivaId) {
            const permReator = await verificarPermissaoWhatsApp(lojaEfetivaId, telefoneReator, ['owner', 'staff']);
            autorizadoReator = permReator.autorizado && (!isGroup || permReator.papel !== 'nao_configurado');
          }

          if (!autorizadoReator) {
            console.log(`🔇 [Reação 🧾] Reator ${telefoneReator} não autorizado na loja ${lojaEfetivaId}.`);
            return NextResponse.json(
              { status: 'ignored', message: 'Reação 🧾 ignorada: usuário não autorizado.' },
              { status: 200 }
            );
          }

          const pvJidPadraoReator = `${telefoneReator}@s.whatsapp.net`;
          const jidsDestinoPv = Array.from(
            new Set(
              [
                pvJidPadraoReator,
                telefoneReator,
                verificarSeModeradorOuDonoGeral(telefoneReator) ? '105278892703905@lid' : null,
              ].filter((j): j is string => Boolean(j))
            )
          );

          // Evita duplicar caso reaja 🧾 duas vezes na mesma mensagem enquanto ainda está pendente no PV
          const pendentesAtuaisPv = await listarPropostasNotinhaPendentes(supabase, jidsDestinoPv, lojaEfetivaId);
          const jaPendente = pendentesAtuaisPv.find(
            (p) =>
              p.origemReacao?.messageId === idMensagemReagida &&
              p.origemReacao?.remoteJid === remoteJidOriginal
          );
          if (jaPendente) {
            await despacharMensagemWhatsApp(
              instanceName,
              telefoneReator,
              `ℹ️ A notinha de *${jaPendente.clienteNome}* (${jaPendente.modelo}) já está na sua fila de pendentes!\nResponda (dando reply) ou reaja com ✅ / ❌ direto na prévia dela.`
            );
            return NextResponse.json(
              { status: 'ok', message: 'Prévia já está pendente no privado do reator.' },
              { status: 200 }
            );
          }

          let snapshot = await buscarSnapshotMensagemWebhook(supabase, remoteJidOriginal, idMensagemReagida);
          if (!snapshot && targetDestination && targetDestination !== remoteJidOriginal) {
            snapshot = await buscarSnapshotMensagemWebhook(supabase, targetDestination, idMensagemReagida);
          }

          const precisaBuscarHist = !snapshot || (snapshot.hasImage && !snapshot.foto);
          const msgHist = precisaBuscarHist
            ? await buscarMensagemHistoricoEvolution(instanceName, remoteJidOriginal, idMensagemReagida)
            : null;

          if (!snapshot && !msgHist) {
            await despacharMensagemWhatsApp(
              instanceName,
              telefoneReator,
              '⚠️ Não encontrei o conteúdo dessa mensagem no histórico do WhatsApp. Encaminhe ou responda a mensagem marcando o bot!'
            );
            return NextResponse.json(
              { status: 'warning', message: 'Mensagem reagida com 🧾 não encontrada no histórico.' },
              { status: 200 }
            );
          }

          let textoOriginal = String(snapshot?.texto || msgHist?.texto || '').trim();
          const hasImgOrigem = Boolean(snapshot?.hasImage || msgHist?.hasImage);
          const pushNameOrigem = snapshot?.pushName || msgHist?.pushName || pushName;
          const authorOrigem =
            snapshot?.authorPhone ||
            normalizarTelefoneOuLid(msgHist?.participant || reactionMessage.key?.participant || '');
          const fromMeOrigem = Boolean(reactionMessage.key?.fromMe ?? snapshot?.fromMe ?? msgHist?.fromMe);
          const participantOrigem =
            reactionMessage.key?.participant || snapshot?.participant || msgHist?.participant || undefined;

          const fotosParaProposta: FotoRecenteCache[] = [];
          if (snapshot?.foto && (snapshot.foto.imei || snapshot.foto.modelo)) {
            fotosParaProposta.push(snapshot.foto);
          } else if (hasImgOrigem) {
            let imgBase64 = msgHist?.base64 || '';
            let imgMime = msgHist?.imageMimeType || 'image/jpeg';

            if (!imgBase64) {
              const rawWrapper = msgHist?.rawMessage || {
                key: {
                  id: idMensagemReagida,
                  remoteJid: remoteJidOriginal,
                  fromMe: fromMeOrigem,
                  ...(participantOrigem ? { participant: participantOrigem } : {}),
                },
              };
              const mediaRes = await buscarMidiaBase64Evolution(
                instanceName,
                idMensagemReagida,
                rawWrapper,
                remoteJidOriginal,
                imgMime
              );
              if (mediaRes) {
                imgBase64 = mediaRes.base64;
                imgMime = mediaRes.mimetype || imgMime;
              }
            }

            if (imgBase64) {
              try {
                const visionHist = await processImageVision(imgBase64, imgMime);
                if (visionHist) {
                  const imeiHist = visionHist.imei ? String(visionHist.imei).replace(/\D/g, '') : null;
                  const modeloHist = visionHist.modelo ? String(visionHist.modelo).trim() : null;
                  const capHist = visionHist.capacidade ? String(visionHist.capacidade).trim() : null;
                  const corHist = visionHist.cor ? String(visionHist.cor).trim() : null;
                  const batHist = visionHist.saude_bateria ? Number(visionHist.saude_bateria) : null;

                  if (!textoOriginal && visionHist.texto_venda_visivel) {
                    textoOriginal = String(visionHist.texto_venda_visivel).trim();
                  }

                  if (imeiHist || modeloHist) {
                    const fotoOcrHist: FotoRecenteCache = {
                      imei: imeiHist,
                      modelo: modeloHist,
                      capacidade: capHist,
                      cor: corHist,
                      bateria: batHist,
                      pushName: pushNameOrigem,
                      timestamp: Date.now(),
                    };
                    fotosParaProposta.push(fotoOcrHist);

                    void salvarSnapshotMensagemWebhook(
                      supabase,
                      remoteJidOriginal,
                      idMensagemReagida,
                      {
                        texto: textoOriginal,
                        hasImage: true,
                        foto: fotoOcrHist,
                        pushName: pushNameOrigem,
                        authorPhone: authorOrigem,
                        participant: participantOrigem,
                        fromMe: fromMeOrigem,
                        timestamp: Date.now(),
                      },
                      lojaEfetivaId
                    );
                  }
                }
              } catch (ocrErr) {
                console.warn('⚠️ [Reação 🧾] Erro no OCR da imagem histórica:', ocrErr);
              }
            }
          }

          if (fotosParaProposta.length === 0) {
            const fotoRecenteChat =
              (await buscarFotoRecente(
                supabase,
                lojaEfetivaId,
                remoteJidOriginal,
                authorOrigem || '',
                undefined,
                60
              )) ||
              (telefoneReator && telefoneReator !== authorOrigem
                ? await buscarFotoRecente(supabase, lojaEfetivaId, remoteJidOriginal, telefoneReator, undefined, 60)
                : null);

            if (fotoRecenteChat) {
              fotosParaProposta.push(fotoRecenteChat);
            }
          }

          // Fallback histórico: quando a reação 🧾 ocorre horas depois em um formulário de texto,
          // busca fotos de etiqueta/IMEI enviadas até 5 min antes/depois da mensagem reagida no mesmo chat/grupo.
          if (fotosParaProposta.length === 0 && remoteJidOriginal) {
            const fotosVizinhas = await buscarFotosVizinhasHistoricoEvolution(
              instanceName,
              remoteJidOriginal,
              idMensagemReagida,
              snapshot?.timestamp,
              300
            );
            for (const fv of fotosVizinhas) {
              const snapFoto = await buscarSnapshotMensagemWebhook(supabase, remoteJidOriginal, fv.id);
              if (snapFoto?.foto && (snapFoto.foto.imei || snapFoto.foto.modelo)) {
                fotosParaProposta.push(snapFoto.foto);
                continue;
              }
              try {
                const mediaViz = await buscarMidiaBase64Evolution(
                  instanceName,
                  fv.id,
                  fv.rawMessage,
                  remoteJidOriginal,
                  fv.mimeType
                );
                if (!mediaViz?.base64) continue;
                const visionViz = await processImageVision(
                  mediaViz.base64,
                  mediaViz.mimetype || fv.mimeType
                );
                if (!visionViz) continue;
                const imeiViz = visionViz.imei ? String(visionViz.imei).replace(/\D/g, '') : null;
                const modeloViz = visionViz.modelo ? String(visionViz.modelo).trim() : null;
                if (imeiViz || modeloViz) {
                  const fotoObj: FotoRecenteCache = {
                    imei: imeiViz,
                    modelo: modeloViz,
                    capacidade: visionViz.capacidade ? String(visionViz.capacidade).trim() : null,
                    cor: visionViz.cor ? String(visionViz.cor).trim() : null,
                    bateria: visionViz.saude_bateria ? Number(visionViz.saude_bateria) : null,
                    pushName: pushNameOrigem,
                    timestamp: Date.now(),
                  };
                  fotosParaProposta.push(fotoObj);
                  void salvarSnapshotMensagemWebhook(
                    supabase,
                    remoteJidOriginal,
                    fv.id,
                    {
                      texto: '',
                      hasImage: true,
                      foto: fotoObj,
                      pushName: pushNameOrigem,
                      authorPhone: authorOrigem,
                      participant: participantOrigem,
                      fromMe: Boolean(fv.rawMessage?.key?.fromMe),
                      timestamp: Date.now(),
                    },
                    lojaEfetivaId
                  );
                }
              } catch (vizErr) {
                console.warn('⚠️ [Reação 🧾] Erro no OCR da foto vizinha:', vizErr);
              }
            }
          }

          const vendaExtraida = extrairVendaDeMensagemReagidaComRecibo(
            textoOriginal,
            fotosParaProposta,
            pushNameOrigem
          );

          if (!vendaExtraida) {
            await despacharMensagemWhatsApp(
              instanceName,
              telefoneReator,
              '⚠️ Li a mensagem reagida com 🧾, mas não encontrei dados de venda ou foto suficientes para montar a notinha.'
            );
            return NextResponse.json(
              { status: 'ok', message: 'Sem dados suficientes na mensagem reagida com 🧾.' },
              { status: 200 }
            );
          }

          const { data: apsEstoque } = await supabase
            .from('aparelhos')
            .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
            .eq('loja_id', lojaEfetivaId)
            .order('ativo', { ascending: false })
            .order('dataCadastro', { ascending: false })
            .limit(600);

          const origemReacao: OrigemReacaoNotinha = {
            remoteJid: remoteJidOriginal,
            messageId: idMensagemReagida,
            fromMe: fromMeOrigem,
            ...(participantOrigem ? { participant: participantOrigem } : {}),
          };

          const propostaIdUnico = `notinha-reac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const proposta = construirPropostaNotinha({
            id: propostaIdUnico,
            lojaId: lojaEfetivaId,
            remoteJid: remoteJidOriginal,
            origemReacao,
            vendaDetectada: vendaExtraida,
            estoque: apsEstoque || [],
            fotosRecentes: fotosParaProposta,
            pushName: pushNameOrigem,
          });
          proposta.semExpiracao = true;

          const msgPv =
            `📥 *Notinha capturada via reação 🧾*\n` +
            (remoteJidOriginal.endsWith('@g.us') ? `_Origem: Grupo_\n\n` : '\n') +
            formatarMensagemPreviaNotinha(proposta);

          const destinoPrivado = telefoneReator;
          const envioPv = await despacharMensagemWhatsAppComRetorno(instanceName, destinoPrivado, msgPv);

          if (envioPv.ok) {
            const refMsgPv = envioPv.messageId || propostaIdUnico;
            await salvarPropostaNotinha(supabase, lojaEfetivaId, pvJidPadraoReator, refMsgPv, proposta, {
              semExpiracao: true,
              jidsAdicionais: jidsDestinoPv.filter((j) => j !== pvJidPadraoReator),
            });
          }

          if (lojaEfetivaId) {
            registrarLogWhatsappAsync({
              loja_id: lojaEfetivaId,
              contato: `${pushName} (Reação 🧾 -> PV ${destinoPrivado})`,
              mensagem: `[REAÇÃO 🧾 -> PV] ${proposta.clienteNome} | ${proposta.modelo} (IMEI: ${proposta.imei || '-'})`,
            });
          }

          return NextResponse.json(
            {
              status: envioPv.ok ? 'ok' : 'error',
              message: envioPv.ok
                ? 'Prévia da notinha enviada no privado do reator com sucesso.'
                : 'Falha ao enviar prévia no privado do reator.',
            },
            { status: 200 }
          );
        }
      }
    }

    // ── 3.1. RECONHECIMENTO DE IMAGEM / ETIQUETA COM IA VISION OCR (DIRETA OU MARCADA EM REPLY) ──
    const hasDirectImage = Boolean(
      messageContent.imageMessage ||
      msgData.imageMessage ||
      msgData.messageType === 'imageMessage' ||
      payload.data?.messageType === 'imageMessage'
    );
    const hasQuotedImage = Boolean(
      marcacaoBot.foiMarcado &&
      marcacaoBot.usouMensagemCitada &&
      marcacaoBot.tipoCitado === 'imagem' &&
      marcacaoBot.quotedImageMessage
    );
    const hasQuotedResumoEtiqueta = Boolean(
      marcacaoBot.foiMarcado &&
      marcacaoBot.usouMensagemCitada &&
      marcacaoBot.tipoCitado === 'resumo_etiqueta' &&
      marcacaoBot.dadosEtiquetaCitada
    );
    const hasImage = hasDirectImage || hasQuotedImage || hasQuotedResumoEtiqueta;

    if (hasImage) {
      if (modoChat === 'off') {
        return NextResponse.json({ status: 'ok', message: 'Chat desativado via !modo off.' }, { status: 200 });
      }

      const captionText =
        (marcacaoBot.usouMensagemCitada ? marcacaoBot.textoEfetivo : '') ||
        messageContent.imageMessage?.caption ||
        msgData.message?.imageMessage?.caption ||
        msgData.imageMessage?.caption ||
        payload.data?.message?.imageMessage?.caption ||
        msgData.caption ||
        payload.data?.caption ||
        '';

      if (isGroup && ehFormularioDeNotinhaNoGrupo(captionText)) {
        if (hasDirectImage && key.id) {
          await salvarSnapshotMensagemWebhook(supabase, remoteJid, String(key.id), {
            texto: captionText, hasImage: true, pushName, authorPhone,
            participant: key.participant || undefined, fromMe: Boolean(key.fromMe), timestamp: Date.now(),
          }, lojaId);
        }
        return NextResponse.json({ status: 'ignored', message: 'Formulário em grupo aguardando reação 🧾.' });
      }

      const ehEntradaFotoDireta = Boolean(captionText && ehLegendaEntradaFotoDireta(captionText));
      const ehEntradaNaFoto = Boolean(
        captionText && (ehEntradaFotoDireta || ehMensagemDeEntradaEstoque(captionText))
      );
      let vendaAtacadoNaFoto =
        captionText && modoChat !== 'estoque' && !ehEntradaNaFoto
          ? modoChat === 'multiplo'
            ? detectarVendaAtacadoMultiploComFoto(captionText)
            : detectarVendaAtacadoComFoto(captionText)
          : null;
      const vendaDetectadaNaFoto =
        !isGroup && !vendaAtacadoNaFoto && !ehEntradaNaFoto && captionText
          ? detectarFormularioOuPedidoVenda(captionText)
          : null;

      if ((modoChat === 'vendas' || modoChat === 'auto') && ehEntradaNaFoto) {
        return NextResponse.json({ status: 'ok', message: 'Entrada de estoque ignorada no modo vendas.' }, { status: 200 });
      }
      if (modoChat === 'estoque' && vendaDetectadaNaFoto) {
        return NextResponse.json({ status: 'ok', message: 'Formulário de venda ignorado no modo estoque.' }, { status: 200 });
      }

      const ehOperacaoGrupo =
        marcacaoBot.foiMarcado ||
        captionText.trim().startsWith('!') ||
        Boolean(vendaDetectadaNaFoto) ||
        Boolean(vendaAtacadoNaFoto) ||
        ehEntradaNaFoto;

      // Grupo de atacado: foto + nome do lojista na legenda vira SAÍDA de atacado (sai do
      // estoque e fica aguardando preço no painel), não venda direta.
      const ehFotoNoGrupoAtacado = Boolean(isGroup && lojaId && hasDirectImage && (await ehGrupoDeAtacado(lojaId, remoteJid)));
      const ehSaidaGrupoAtacado = ehFotoNoGrupoAtacado && Boolean(vendaAtacadoNaFoto);

      if (lojaId) {
        const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
        if (!perm.autorizado) {
          if (ehFotoNoGrupoAtacado) {
            // Toda foto ignorada ganha ⚠️ (com ou sem o nome do lojista: sem ele, o nome viria na
            // mensagem seguinte e também não registraria). A explicação vai a cada 6 horas por pessoa.
            console.warn(`[Saída atacado] Autor não reconhecido no grupo de atacado: ${participantJid || authorPhone} (${pushName})`);
            await avisarAutorForaDaEquipe({
              instanceName,
              grupo: targetDestination,
              post: { remoteJid, messageId: String(key.id || ''), ...(key.participant ? { participant: String(key.participant) } : {}) },
              lojista: vendaAtacadoNaFoto?.clienteNome,
              nome: pushName,
              telefone: authorPhone,
            });
            return NextResponse.json({ status: 'error', message: 'Autor fora da equipe no grupo de atacado.' }, { status: 200 });
          }
          if (!isGroup || ehOperacaoGrupo) {
            await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Este comando é restrito à equipe autorizada da loja.');
          }
          return NextResponse.json({ status: 'error', message: 'Acesso negado' }, { status: 200 });
        }

        // Registra IMEDIATAMENTE no Supabase que há uma foto em processamento neste chat,
        // antes mesmo do download da mídia e do OCR Vision, eliminando qualquer condição de corrida com o formulário!
        await registrarFotoProcessando(supabase, lojaId, remoteJid, authorPhone);
      }

      console.log(
        `📸 Imagem ${hasQuotedImage ? 'citada/marcada' : hasQuotedResumoEtiqueta ? 'de etiqueta citada' : 'recebida'} de ${pushName} (${targetDestination}). Iniciando processamento...`
      );

      let rawBase64 = '';
      let mimeType = 'image/jpeg';

      if (hasDirectImage) {
        rawBase64 =
          msgData.base64 ||
          msgData.message?.base64 ||
          payload.data?.base64 ||
          payload.data?.message?.base64 ||
          messageContent.imageMessage?.base64 ||
          '';
        mimeType = messageContent.imageMessage?.mimetype || 'image/jpeg';

        // Se não veio base64 direto no payload, busca na Evolution API
        if (!rawBase64 && key.id) {
          console.log(`📥 Buscando mídia base64 na Evolution API para a mensagem ${key.id}...`);
          const mediaResult = await buscarMidiaBase64Evolution(instanceName, key.id, msgData, remoteJid);
          if (mediaResult) {
            rawBase64 = mediaResult.base64;
            mimeType = mediaResult.mimetype || mimeType;
          }
        }
      } else if (hasQuotedImage && marcacaoBot.quotedImageMessage) {
        const qImg = marcacaoBot.quotedImageMessage;
        rawBase64 = qImg.base64 || '';
        mimeType = qImg.mimetype || 'image/jpeg';

        const stanzaAlvo = marcacaoBot.quotedStanzaId || key.id;
        if (!rawBase64 && stanzaAlvo) {
          console.log(`📥 Buscando mídia base64 da FOTO CITADA (${stanzaAlvo}) na Evolution API...`);
          const quotedMsgWrapper = {
            key: {
              id: stanzaAlvo,
              remoteJid,
              fromMe: false,
              ...(marcacaoBot.quotedParticipant ? { participant: marcacaoBot.quotedParticipant } : {}),
            },
            message: {
              imageMessage: qImg,
            },
          };
          const mediaResult = await buscarMidiaBase64Evolution(
            instanceName,
            stanzaAlvo,
            quotedMsgWrapper,
            remoteJid
          );
          if (mediaResult) {
            rawBase64 = mediaResult.base64;
            mimeType = mediaResult.mimetype || mimeType;
          }
        }
      }

      if (!rawBase64 && !hasQuotedResumoEtiqueta) {
        await limparFotoProcessando(supabase, remoteJid);
      }

      if (rawBase64 || hasQuotedResumoEtiqueta || ehSaidaGrupoAtacado) {
        try {
          const visionLido: VisionEtiquetaResult | null = hasQuotedResumoEtiqueta
            ? ({
                tipo_documento: 'etiqueta_caixa',
                modelo: marcacaoBot.dadosEtiquetaCitada?.modelo || null,
                capacidade: marcacaoBot.dadosEtiquetaCitada?.capacidade || null,
                cor: marcacaoBot.dadosEtiquetaCitada?.cor || null,
                imei: marcacaoBot.dadosEtiquetaCitada?.imei || null,
              } as VisionEtiquetaResult)
            : rawBase64
              ? await processImageVision(rawBase64, mimeType, ehFotoNoGrupoAtacado ? PROMPT_VISION_SAIDA_ATACADO : undefined).catch((errVision) => {
                  if (!ehSaidaGrupoAtacado) throw errVision;
                  console.warn('[Saída atacado] Leitura da foto falhou:', errVision);
                  return null;
                })
              : null;
          // No grupo de atacado a foto que não deu para ler (ou baixar) vira pendência com aviso,
          // em vez de sumir calada.
          const visionData: VisionEtiquetaResult | null =
            visionLido || (ehSaidaGrupoAtacado ? ({ tipo_documento: 'outro' } as VisionEtiquetaResult) : null);

          if (visionData) {
            console.log('🤖 Resultado do OCR Vision:', JSON.stringify(visionData));

            if (isGroup && ehFormularioDeNotinhaNoGrupo(String(visionData.texto_venda_visivel || ''))) {
              await limparFotoProcessando(supabase, remoteJid);
              if (hasDirectImage && key.id) {
                await salvarSnapshotMensagemWebhook(supabase, remoteJid, String(key.id), {
                  texto: String(visionData.texto_venda_visivel), hasImage: true, pushName, authorPhone,
                  participant: key.participant || undefined, fromMe: Boolean(key.fromMe), timestamp: Date.now(),
                }, lojaId);
              }
              return NextResponse.json({ status: 'ignored', message: 'Formulário em imagem aguardando reação 🧾.' });
            }

            const leituraInicialAtacado = ehFotoNoGrupoAtacado ? lerFotoDaSaida(visionData as Record<string, unknown>) : null;
            const imeiLido = leituraInicialAtacado
              ? leituraInicialAtacado.imei
              : visionData.imei ? String(visionData.imei).replace(/\D/g, '') : null;
            let modeloLido = visionData.modelo ? String(visionData.modelo).trim() : null;
            let capLida = visionData.capacidade ? String(visionData.capacidade).trim() : null;
            let corLida = visionData.cor ? String(visionData.cor).trim() : null;
            const bateriaLida = visionData.saude_bateria ? Number(visionData.saude_bateria) : null;

            // Se a foto é um print contendo texto de comprador/valor visível (ex: "GM 700") e não veio legenda separada
            if (!vendaAtacadoNaFoto && !vendaDetectadaNaFoto && visionData.texto_venda_visivel && modoChat !== 'estoque'
              && (!isGroup || ehFotoNoGrupoAtacado)) {
              const textoVisivel = String(visionData.texto_venda_visivel).trim();
              vendaAtacadoNaFoto =
                modoChat === 'multiplo'
                  ? detectarVendaAtacadoMultiploComFoto(textoVisivel)
                  : detectarVendaAtacadoComFoto(textoVisivel);
            }

            // Enriquecimento com a tabela 'aparelhos' pelo IMEI completo (15 dígitos) ou pelos 4 últimos dígitos
            if (lojaId && imeiLido && imeiLido.length >= 4) {
              try {
                const ultimos4 = imeiLido.slice(-4);
                const filtroImei =
                  imeiLido.length > 4
                    ? `imei.eq.${imeiLido},imei.ilike.%${imeiLido}%,imei.eq.${ultimos4},imei.ilike.%${ultimos4}`
                    : `imei.eq.${imeiLido},imei.ilike.%${imeiLido}%`;

                const { data: apsMatch } = await supabase
                  .from('aparelhos')
                  .select('id, modelo, capacidade, cor, imei, preco, custo, status, ativo')
                  .eq('loja_id', lojaId)
                  .or(filtroImei)
                  .limit(10);

                if (apsMatch && apsMatch.length > 0) {
                  const apAtivo =
                    apsMatch.find((a) => estaNoEstoque(a) && String(a.imei || '').replace(/\D/g, '') === imeiLido) ||
                    apsMatch.find((a) => estaNoEstoque(a)) ||
                    apsMatch[0];

                  if (apAtivo) {
                    if (apAtivo.modelo) {
                      modeloLido = String(apAtivo.modelo).trim();
                      visionData.modelo = modeloLido;
                    }
                    if (apAtivo.capacidade) {
                      capLida = String(apAtivo.capacidade).trim();
                      visionData.capacidade = capLida;
                    }
                    if (apAtivo.cor) {
                      corLida = String(apAtivo.cor).trim();
                      visionData.cor = corLida;
                    }
                  }
                }
              } catch (errEnrich) {
                console.warn('[Vision OCR] Aviso ao enriquecer dados da foto com estoque:', errEnrich);
              }
            }

            // Salva no Supabase (whatsapp_acoes_pendentes) e remove a flag foto_processando
            // No grupo de atacado a foto sem legenda também fica guardada (até de acessório), para o
            // nome do lojista que vier na mensagem seguinte (3.3b) virar saída.
            const leituraGrupoAtacado = ehFotoNoGrupoAtacado ? lerFotoDaSaida(visionData as Record<string, unknown>) : null;
            const fotoOcrSnapshot: FotoRecenteCache | undefined =
              imeiLido || modeloLido || leituraGrupoAtacado?.descricao
                ? {
                    imei: imeiLido,
                    modelo: modeloLido,
                    capacidade: capLida,
                    cor: corLida,
                    bateria: bateriaLida,
                    observacoes: visionData.observacoes || null,
                    dataEntrada: visionData.data_entrada || null,
                    pushName,
                    timestamp: Date.now(),
                    ...(leituraGrupoAtacado
                      ? {
                          categoriaItem: leituraGrupoAtacado.categoria,
                          descricaoItem: leituraGrupoAtacado.descricao || null,
                          ...(leituraGrupoAtacado.itens ? { itensFoto: leituraGrupoAtacado.itens } : {}),
                        }
                      : {}),
                  }
                : undefined;

            if (lojaId && fotoOcrSnapshot) {
              await salvarFotoRecente(supabase, lojaId, remoteJid, authorPhone, fotoOcrSnapshot);
            } else {
              await limparFotoProcessando(supabase, remoteJid);
            }

            if (hasDirectImage && key.id) {
              void salvarSnapshotMensagemWebhook(
                supabase,
                remoteJid,
                String(key.id),
                {
                  texto: captionText || String(visionData.texto_venda_visivel || ''),
                  hasImage: true,
                  foto: fotoOcrSnapshot,
                  pushName,
                  authorPhone,
                  participant: key.participant || undefined,
                  fromMe: Boolean(key.fromMe),
                  timestamp: Date.now(),
                },
                lojaId
              );
            }

            // ── CASO 0: Grupo de atacado — foto + lojista na legenda vira saída de atacado ──
            if (ehSaidaGrupoAtacado && vendaAtacadoNaFoto && lojaId) {
              await limparFotoRecente(supabase, remoteJid, authorPhone);
              const leituraSaida = lerFotoDaSaida(visionData as Record<string, unknown>);
              const postDaFoto: PostComFoto = {
                remoteJid,
                messageId: String(key.id || ''),
                ...(key.participant ? { participant: String(key.participant) } : {}),
              };
              const quemPostou = nomeUsuario || pushName || 'Equipe';
              const resultadoSaida = await registrarSaidaPelaFotoDoGrupo({
                supabase,
                lojaId,
                lojista: vendaAtacadoNaFoto.clienteNome,
                preco: vendaAtacadoNaFoto.valor,
                leitura: leituraSaida,
                foto: rawBase64 ? { base64: rawBase64, mime: mimeType } : null,
                quem: quemPostou,
              });
              const statusSaida = await responderSaidaDoGrupo({
                instanceName,
                grupo: targetDestination,
                lojaId,
                post: postDaFoto,
                resultado: resultadoSaida,
                vendaAtacado: vendaAtacadoNaFoto,
                leitura: leituraSaida,
                quem: quemPostou,
                jids: montarJidsPropostaChat({ remoteJid, targetDestination, isGroup, authorPhone, senderPhone, ehModeradorMaster }),
              });
              await supabase.from('whatsapp_logs').insert({
                loja_id: lojaId,
                contato: `${pushName} (Grupo atacado)`,
                mensagem: `[SAÍDA ATACADO] ${vendaAtacadoNaFoto.clienteNome} | ${leituraSaida.categoria}: ${leituraSaida.descricao || '-'} (IMEI: ${leituraSaida.imei || '-'}) -> ${resultadoSaida.tipo}`,
                created_at: new Date().toISOString(),
              });
              return NextResponse.json({ status: 'ok', message: statusSaida }, { status: 200 });
            }

            // ── CASO 1: A foto foi enviada na mesma mensagem com legenda de formulário de pedido / venda ──
            if (vendaDetectadaNaFoto && lojaId) {
              await limparFotoRecente(supabase, remoteJid, authorPhone);

              const { data: apsEstoque } = await supabase
                .from('aparelhos')
                .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
                .eq('loja_id', lojaId)
                .order('ativo', { ascending: false })
                .order('dataCadastro', { ascending: false })
                .limit(600);

              const fotosLegenda: FotoRecenteCache[] =
                imeiLido || modeloLido
                  ? [
                      {
                        imei: imeiLido,
                        modelo: modeloLido,
                        capacidade: capLida,
                        cor: corLida,
                        pushName,
                        timestamp: Date.now(),
                      },
                    ]
                  : [];

              if (modoChat === 'auto') {
                const msgIdFoto = String(key?.id || '').trim();
                const origemFotoAuto: OrigemReacaoNotinha = {
                  remoteJid,
                  messageId: msgIdFoto,
                  fromMe: Boolean(key?.fromMe),
                  ...(key?.participant ? { participant: String(key.participant) } : {}),
                };
                const resFotoAuto = await processarVendaAutomaticaComAuditoria({
                  instanceName,
                  remoteJid,
                  targetDestination,
                  lojaId,
                  nomeLojaFallback: nomeLoja || 'Phone Center',
                  textoOriginal: captionText,
                  vendaDetectada: vendaDetectadaNaFoto,
                  origemReacao: origemFotoAuto,
                  fotosParaProposta: fotosLegenda,
                  pushName,
                  vendedorFallback: nomeUsuario || pushName || 'Automação WhatsApp',
                });
                return NextResponse.json(
                  { status: 'ok', message: `Modo automático (foto+pedido): ${resFotoAuto.status} (${resFotoAuto.cliente}).` },
                  { status: 200 }
                );
              }

              const proposta = construirPropostaNotinha({
                id: `notinha-${Date.now()}`,
                lojaId,
                remoteJid,
                vendaDetectada: vendaDetectadaNaFoto,
                estoque: apsEstoque || [],
                fotosRecentes: fotosLegenda,
                pushName,
              });

              const msgPrevia = (imeiLido ? `📸 *Foto da caixa:* IMEI \`${imeiLido}\` lido com sucesso e vinculado à notinha!\n\n` : '') + formatarMensagemPreviaNotinha(proposta);
              const envio = await enviarMensagemWhatsAppComRetorno(instanceName, targetDestination, msgPrevia);
              if (envio.messageId) {
                const jidsSalvarFotoForm = montarJidsPropostaChat({
                  remoteJid,
                  targetDestination,
                  isGroup,
                  authorPhone,
                  senderPhone,
                  ehModeradorMaster,
                });
                await salvarPropostaNotinha(supabase, lojaId, remoteJid, envio.messageId, proposta, {
                  semExpiracao: !isGroup,
                  jidsAdicionais: jidsSalvarFotoForm.filter((j) => j !== remoteJid),
                });
              }

              if (lojaId) {
                await supabase.from('whatsapp_logs').insert({
                  loja_id: lojaId,
                  contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
                  mensagem: `[FOTO+PEDIDO] Notinha gerada: ${proposta.modelo} (IMEI: ${proposta.imei || '-'})`,
                  created_at: new Date().toISOString(),
                });
              }

              return NextResponse.json({ status: 'ok', message: 'Notinha gerada a partir de formulário com foto.' }, { status: 200 });
            }

            // ── CASO 1B: Foto com IMEI + nome do comprador de atacado na legenda (ou em reply à foto/etiqueta) ──
            if (vendaAtacadoNaFoto && lojaId) {
              await limparFotoRecente(supabase, remoteJid, authorPhone);

              if (!imeiLido && !modeloLido) {
                await enviarMensagemWhatsApp(
                  instanceName,
                  targetDestination,
                  '⚠️ Não consegui identificar o IMEI na foto. Envie uma foto mais nítida da etiqueta ou informe o IMEI!'
                );
                return NextResponse.json({ status: 'ok', message: 'OCR sem IMEI/modelo para venda atacado.' }, { status: 200 });
              }

              const { data: apsEstoque } = await supabase
                .from('aparelhos')
                .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
                .eq('loja_id', lojaId)
                .order('ativo', { ascending: false })
                .order('dataCadastro', { ascending: false })
                .limit(600);

              const fotosAtacadoCaption: FotoRecenteCache[] = [
                {
                  imei: imeiLido,
                  modelo: modeloLido,
                  capacidade: capLida,
                  cor: corLida,
                  bateria: bateriaLida,
                  observacoes: visionData.observacoes || null,
                  dataEntrada: visionData.data_entrada || null,
                  pushName,
                  timestamp: Date.now(),
                },
              ];

              const avaliacaoEstoque = avaliarEstoqueVendaAtacadoComFoto(fotosAtacadoCaption, apsEstoque || []);
              if (!avaliacaoEstoque.todosConfirmadosNoEstoque) {
                const motivoEstoque =
                  avaliacaoEstoque.itens
                    .map((it) => it.cruzamento.mensagem)
                    .filter(Boolean)
                    .join(' | ') || 'Aparelho não localizado com certeza no estoque';

                const dadosPendente: DadosVendaAtacadoPendente = {
                  id: `atacado-pend-${Date.now()}`,
                  lojaId,
                  vendaAtacado: vendaAtacadoNaFoto,
                  fotos: fotosAtacadoCaption,
                  usuarioNome: nomeUsuario || pushName || 'Equipe',
                  motivoEstoque,
                  criadoEm: Date.now(),
                };

                const envioPend = await enviarMensagemWhatsAppComRetorno(
                  instanceName,
                  targetDestination,
                  formatarMensagemAtacadoPendente(dadosPendente)
                );
                const jidsAtacadoPend = montarJidsPropostaChat({
                  remoteJid,
                  targetDestination,
                  isGroup,
                  authorPhone,
                  senderPhone,
                  ehModeradorMaster,
                });
                await salvarVendaAtacadoPendente(
                  supabase,
                  lojaId,
                  jidsAtacadoPend,
                  envioPend.messageId || dadosPendente.id,
                  dadosPendente
                );
                await supabase.from('whatsapp_logs').insert({
                  loja_id: lojaId,
                  contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
                  mensagem: `[FOTO+ATACADO PENDENTE] ${vendaAtacadoNaFoto.clienteNome} (IMEI: ${imeiLido || '-'} | Valor: R$ ${vendaAtacadoNaFoto.valor})`,
                  created_at: new Date().toISOString(),
                });

                return NextResponse.json(
                  { status: 'pending', message: 'Venda atacado aguardando IMEI ou confirmação de estoque.' },
                  { status: 200 }
                );
              }

              const resultadoAtacado = await emitirVendaAtacadoComFoto({
                supabase,
                lojaId,
                vendaAtacado: vendaAtacadoNaFoto,
                fotos: fotosAtacadoCaption,
                estoque: apsEstoque || [],
                usuarioNome: nomeUsuario || pushName || 'Equipe',
              });

              const envioAtacado = await enviarMensagemWhatsAppComRetorno(
                instanceName,
                targetDestination,
                resultadoAtacado.mensagem
              );
              if (resultadoAtacado.sucesso && resultadoAtacado.vendaUuid) {
                await salvarVendaAtacadoRecente(supabase, lojaId, remoteJid, envioAtacado.messageId, {
                  vendaUuid: resultadoAtacado.vendaUuid,
                  vendaCodigo: resultadoAtacado.vendaId || 'OK',
                  clienteNome: vendaAtacadoNaFoto.clienteNome,
                  custoTotal: resultadoAtacado.custoTotal || 0,
                  metodo: vendaAtacadoNaFoto.formaPagamento || 'pix',
                  valorAtual: vendaAtacadoNaFoto.valor,
                });
                if (targetDestination !== remoteJid) {
                  await salvarVendaAtacadoRecente(supabase, lojaId, targetDestination, envioAtacado.messageId, {
                    vendaUuid: resultadoAtacado.vendaUuid,
                    vendaCodigo: resultadoAtacado.vendaId || 'OK',
                    clienteNome: vendaAtacadoNaFoto.clienteNome,
                    custoTotal: resultadoAtacado.custoTotal || 0,
                    metodo: vendaAtacadoNaFoto.formaPagamento || 'pix',
                    valorAtual: vendaAtacadoNaFoto.valor,
                  });
                }
              }
              await supabase.from('whatsapp_logs').insert({
                loja_id: lojaId,
                contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
                mensagem: `[FOTO+ATACADO] ${vendaAtacadoNaFoto.clienteNome} (IMEI: ${imeiLido || '-'} | Valor: R$ ${vendaAtacadoNaFoto.valor})`,
                created_at: new Date().toISOString(),
              });

              return NextResponse.json(
                { status: resultadoAtacado.sucesso ? 'ok' : 'error', message: 'Venda atacado por foto processada.' },
                { status: 200 }
              );
            }

            // ── SINCRONIZAÇÃO COM FORMULÁRIO ENVIADO JUNTO OU LOGO ANTES/DEPOIS (OU REPLY EM PRÉVIA) ──
            const jidsBuscaFoto = montarJidsPropostaChat({
              remoteJid,
              targetDestination,
              isGroup,
              authorPhone,
              senderPhone,
              ehModeradorMaster,
            });

            // 1. Se o usuário deu reply numa prévia específica com a foto, vincula EXATAMENTE àquela prévia
            let resolucaoFoto = await resolverPropostaAlvoNotinha({
              supabase,
              jids: jidsBuscaFoto,
              lojaId,
              quotedStanzaId: marcacaoBot.quotedStanzaId,
              modeloDesejado: marcacaoBot.quotedStanzaId ? null : modeloLido,
              maxMinutosLegado: 20,
            });
            let proposta = resolucaoFoto.status === 'encontrada' ? resolucaoFoto.proposta : null;

            // Se a proposta encontrada já contém este exato IMEI (porque o webhook do formulário já consumiu esta foto e enviou a prévia),
            // ignora para não enviar uma segunda mensagem repetida!
            if (proposta && imeiLido && propostaJaContemImei(proposta, imeiLido)) {
              console.log(`✅ [FOTO+FORMULÁRIO] IMEI ${imeiLido} já consta na proposta recém-criada; evitando envio duplicado.`);
              return NextResponse.json({ status: 'ok', message: 'Foto já incluída na prévia da notinha.' }, { status: 200 });
            }

            // 2. Se ainda não há proposta pronta (e não era reply específico), aguarda janela de consumo simultâneo
            if (!proposta && resolucaoFoto.status !== 'multiplas' && !marcacaoBot.quotedStanzaId && lojaId && (imeiLido || modeloLido)) {
              const esperaConsumoMs = marcacaoBot.foiMarcado ? 4800 : 2400;
              const foiConsumida = await aguardarOuVerificarFotoConsumida(supabase, remoteJid, esperaConsumoMs, imeiLido);
              if (foiConsumida) {
                console.log(`✅ [FOTO+FORMULÁRIO] Foto (IMEI: ${imeiLido}) já unificada pelo webhook do formulário!`);
                return NextResponse.json({ status: 'ok', message: 'Foto unificada automaticamente com o formulário de venda.' }, { status: 200 });
              }

              // Verifica novamente se uma proposta foi criada durante a janela de espera
              resolucaoFoto = await resolverPropostaAlvoNotinha({
                supabase,
                jids: jidsBuscaFoto,
                lojaId,
                modeloDesejado: modeloLido,
                maxMinutosLegado: 20,
              });
              proposta = resolucaoFoto.status === 'encontrada' ? resolucaoFoto.proposta : null;

              if (proposta && imeiLido && propostaJaContemImei(proposta, imeiLido)) {
                console.log(`✅ [FOTO+FORMULÁRIO] IMEI ${imeiLido} já consta na proposta criada durante a espera; evitando envio duplicado.`);
                return NextResponse.json({ status: 'ok', message: 'Foto já incluída na prévia da notinha.' }, { status: 200 });
              }
            }

            // ── CASO 2: Há uma notinha pendente de confirmação no chat e o usuário mandou/marcou a foto da caixa do aparelho ──
            if (proposta && imeiLido && lojaId) {
              if (propostaJaContemImei(proposta, imeiLido)) {
                console.log(`✅ [FOTO+NOTINHA] IMEI ${imeiLido} já consta na proposta pendente; evitando envio duplicado.`);
                return NextResponse.json({ status: 'ok', message: 'Foto já incluída na prévia da notinha.' }, { status: 200 });
              }

              await limparFotoRecente(supabase, remoteJid, authorPhone);

              const { data: apsEstoque } = await supabase
                .from('aparelhos')
                .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
                .eq('loja_id', lojaId)
                .order('ativo', { ascending: false })
                .order('dataCadastro', { ascending: false })
                .limit(600);

              vincularFotoEmPropostaNotinha(
                proposta,
                {
                  imei: imeiLido,
                  modelo: modeloLido,
                  capacidade: capLida,
                  cor: corLida,
                },
                apsEstoque || []
              );

              const msgPreviaAtualizada =
                `📸 *Foto da caixa associada à notinha!*\n🔢 IMEI \`${imeiLido}\` vinculado com sucesso ao pedido de *${proposta.clienteNome}*.\n\n` +
                formatarMensagemPreviaNotinha(proposta);

              const msgIdAnterior = proposta.messageId;
              const envio = await enviarMensagemWhatsAppComRetorno(instanceName, targetDestination, msgPreviaAtualizada);
              const refMsgId = envio.messageId || msgIdAnterior || `notinha-prev-${Date.now()}`;
              await salvarPropostaNotinha(supabase, lojaId, remoteJid, refMsgId, proposta, {
                semExpiracao: Boolean(proposta.semExpiracao || !isGroup),
                jidsAdicionais: jidsBuscaFoto.filter((j) => j !== remoteJid),
              });

              if (lojaId) {
                await supabase.from('whatsapp_logs').insert({
                  loja_id: lojaId,
                  contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
                  mensagem: `[FOTO+NOTINHA] IMEI ${proposta.imei} vinculado à notinha pendente: ${proposta.modelo}`,
                  created_at: new Date().toISOString(),
                });
              }

              return NextResponse.json({ status: 'ok', message: 'IMEI da foto vinculado à notinha pendente.' }, { status: 200 });
            }

            // ── CASO 3: A foto veio acompanhada de entrada de estoque OU foi enviada no !modo estoque ──
            const ehEntradaPorFotoNoModoEstoque =
              modoChat === 'estoque' && !vendaAtacadoNaFoto && !vendaDetectadaNaFoto && !captionText.trim().startsWith('!');
            if ((ehEntradaNaFoto || ehEntradaPorFotoNoModoEstoque) && lojaId) {
              const linhasCaption = String(captionText || '')
                .split(/\r?\n/)
                .map((l: string) => l.trim())
                .filter(Boolean);
              const ehListaFornecedorMultiLinha =
                linhasCaption.length >= 2 && ehMensagemDeEntradaEstoque(captionText) && !ehEntradaFotoDireta;

              if (!ehListaFornecedorMultiLinha) {
                const dadosEntradaFoto = construirDadosEntradaDeVision(
                  visionData,
                  lojaId,
                  captionText,
                  nomeUsuario || pushName || 'Equipe'
                );
                if (dadosEntradaFoto) {
                  await limparFotoRecente(supabase, remoteJid, authorPhone);
                  const resEntrada = await executarEntradaEstoquePorFoto(supabase, lojaId, dadosEntradaFoto, {
                    origemIsGroup: isGroup,
                    origemRemoteJid: remoteJid,
                  });
                  await enviarMensagemWhatsApp(instanceName, targetDestination, resEntrada.mensagem);
                  await supabase.from('whatsapp_logs').insert({
                    loja_id: lojaId,
                    contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
                    mensagem: `[FOTO+ENTRADA] ${dadosEntradaFoto.modelo} ${dadosEntradaFoto.capacidade} (IMEI: ${dadosEntradaFoto.imei || '-'} | Obs: ${dadosEntradaFoto.observacoes || '-'})`,
                    created_at: new Date().toISOString(),
                  });
                  return NextResponse.json(
                    { status: resEntrada.sucesso ? 'ok' : 'warning', message: 'Entrada de aparelho por foto processada.' },
                    { status: 200 }
                  );
                }
              }

              if (ehEntradaNaFoto) {
                let textoEntradaComImei = captionText;
                if (imeiLido && !captionText.includes(imeiLido)) {
                  textoEntradaComImei = `${captionText} imei: ${imeiLido}`;
                }

                await limparFotoRecente(supabase, remoteJid, authorPhone);

                const capabilityLote = obterCapability('create_aparelhos_lote');
                if (capabilityLote) {
                  const planoLojaFoto: TipoPlano = await obterPlanoLoja(lojaId);
                  const papelCapFoto: PapelUsuario = (papelUsuario as PapelUsuario) || 'staff';
                  const resultadoLote = await capabilityLote.executar(
                    {
                      supabase,
                      lojaId,
                      usuarioId: usuarioResolvido?.id || (usuarioResolvido as any)?.usuarioId,
                      pushName: nomeUsuario || pushName || 'Equipe',
                      papel: papelCapFoto,
                      planoLoja: planoLojaFoto,
                      isGroup,
                      authorPhone,
                    },
                    { texto: textoEntradaComImei }
                  );
                  const respostaTexto = typeof resultadoLote === 'string' ? resultadoLote : (resultadoLote as any)?.texto || String(resultadoLote || '');
                  await enviarMensagemWhatsApp(instanceName, targetDestination, respostaTexto);
                  return NextResponse.json({ status: 'ok', message: 'Entrada com foto processada com sucesso.' }, { status: 200 });
                }
              }
            }

            // No modo vendas/multiplo ou em grupos no modo padrão sem comando/legenda (e sem formulário ativo),
            // mantém a foto salva em `whatsapp_acoes_pendentes` (por 10 min) para quando o formulário chegar, sem poluir o chat.
            if (modoChat === 'vendas' || modoChat === 'multiplo' || modoChat === 'auto' || (modoChat === 'padrao' && isGroup && !ehOperacaoGrupo)) {
              return NextResponse.json({ status: 'ok', message: 'Foto salva no buffer aguardando formulário de venda.' }, { status: 200 });
            }

            // Grupo de atacado: a foto sem o nome do lojista não vira consulta de estoque no grupo;
            // fica guardada esperando o nome na mensagem seguinte (3.3b).
            if (ehFotoNoGrupoAtacado) {
              if (lojaId) {
                await supabase.from('whatsapp_logs').insert({
                  loja_id: lojaId,
                  contato: `${pushName} (Grupo atacado)`,
                  mensagem: `[SAÍDA ATACADO - FOTO SEM NOME] ${leituraGrupoAtacado?.descricao || visionData.modelo || '-'} (IMEI: ${visionData.imei || '-'}) guardada esperando o lojista`,
                  created_at: new Date().toISOString(),
                });
              }
              return NextResponse.json({ status: 'ok', message: 'Foto do grupo de atacado guardada esperando o lojista.' }, { status: 200 });
            }

            // ── CASO 4: Foto isolada de etiqueta/estoque (consulta ou novo aparelho) ──
            const respostaEtiqueta = await processarResultadoVisionEtiqueta(visionData, lojaId, pushName);
            const envioEtiqueta = await enviarMensagemWhatsAppComRetorno(instanceName, targetDestination, respostaEtiqueta);

            if (lojaId && respostaEtiqueta.includes('APARELHO NÃO ENCONTRADO NO ESTOQUE')) {
              const dadosEntradaPend = construirDadosEntradaDeVision(
                visionData,
                lojaId,
                captionText,
                nomeUsuario || pushName || 'Equipe'
              );
              if (dadosEntradaPend) {
                const jidsEntradaFoto = montarJidsPropostaChat({
                  remoteJid,
                  targetDestination,
                  isGroup,
                  authorPhone,
                  senderPhone,
                  ehModeradorMaster,
                });
                await salvarEntradaFotoPendente(
                  supabase,
                  lojaId,
                  jidsEntradaFoto,
                  envioEtiqueta.messageId || dadosEntradaPend.id,
                  dadosEntradaPend
                );
              }
            }

            if (lojaId) {
              await supabase.from('whatsapp_logs').insert({
                loja_id: lojaId,
                contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
                mensagem: `[FOTO/OCR] Lidos: ${visionData.modelo || visionData.tipo_documento} (IMEI: ${visionData.imei || '-'})`,
                created_at: new Date().toISOString(),
              });
            }

            return NextResponse.json({ status: 'ok', message: 'Foto processada com sucesso via IA Vision.' }, { status: 200 });
          } else {
            await limparFotoProcessando(supabase, remoteJid);
            await enviarMensagemWhatsApp(
              instanceName,
              targetDestination,
              '⚠️ Não consegui extrair as informações da foto. Certifique-se de que a etiqueta está focada e com boa iluminação!'
            );
            return NextResponse.json({ status: 'ok', message: 'Falha na leitura da imagem.' }, { status: 200 });
          }
        } catch (visionErr: any) {
          await limparFotoProcessando(supabase, remoteJid);
          console.error('❌ Erro no processamento de visão OCR:', visionErr);
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            '⚠️ Ocorreu uma instabilidade momentânea ao ler a foto. Por favor, tente enviar novamente!'
          );
          return NextResponse.json({ error: visionErr.message }, { status: 500 });
        }
      }
    }

    // ── 3.2. EXTRAÇÃO E TRATAMENTO DE TEXTO (INCLUINDO MENSAGEM CITADA MARCANDO O BOT) ──
    const textContent =
      (marcacaoBot.foiMarcado ? marcacaoBot.textoEfetivo : '') ||
      messageContent.conversation ||
      messageContent.extendedTextMessage?.text ||
      messageContent.imageMessage?.caption ||
      messageContent.buttonsResponseMessage?.selectedButtonId ||
      messageContent.listResponseMessage?.singleSelectReply?.selectedRowId ||
      '';

    if (!textContent || textContent.trim() === '') {
      return NextResponse.json({ status: 'ok', message: 'Mensagem sem conteúdo textual.' }, { status: 200 });
    }

    console.log(`📩 Mensagem recebida de ${pushName} (${isGroup ? 'Grupo ' + remoteJid : senderPhone}): "${textContent.slice(0, 60)}..."`);

    // 4. Salva log no Supabase (`whatsapp_logs`) em segundo plano sem travar a resposta
    if (lojaId) {
      registrarLogWhatsappAsync({
        loja_id: lojaId,
        contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
        mensagem: textContent,
      });
    }

    if (key.id && textContent && !hasDirectImage) {
      void salvarSnapshotMensagemWebhook(
        supabase,
        remoteJid,
        String(key.id),
        {
          texto: textContent,
          hasImage: false,
          pushName,
          authorPhone,
          participant: key.participant || undefined,
          fromMe: Boolean(key.fromMe),
          timestamp: Date.now(),
        },
        lojaId
      );
    }

    const lowerText = textContent.toLowerCase().trim();
    const ehComandoExplicito = textContent.trim().startsWith('!');
    if (isGroup && ehFormularioDeNotinhaNoGrupo(textContent)) {
      return NextResponse.json({ status: 'ignored', message: 'Formulário em grupo aguardando reação 🧾.' });
    }
    const telefoneDaConsulta = numeroParticipante(participantJid);
    if (vinculo?.finalidade === 'estoque' && !key.fromMe && !hasDirectImage && !ehComandoExplicito &&
      pareceConsultaEstoque(textContent, marcacaoBot.foiMarcado)) {
      if (!telefoneDaConsulta || !['owner', 'staff'].includes(usuarioResolvido.papel)
        || !await equipeAutorizadaParaConsulta(lojaId, telefoneDaConsulta)) {
        return NextResponse.json({ status: 'ignored' });
      }
      const resposta = await consultarEstoquePeloN8n(lojaId, textContent, nomeLoja);
      if (resposta !== undefined) {
        if (resposta) {
          const enviado = await enviarMensagemWhatsApp(instanceName, remoteJid, resposta);
          await auditarN8n(lojaId, 'estoque', enviado ? 'enviado' : 'falha_envio');
        } else await auditarN8n(lojaId, 'estoque', 'silenciado');
        return NextResponse.json({ status: 'ok', message: 'Consulta de estoque processada.' });
      }
    }
    const ehComandoModo = lowerText.startsWith('!modo');
    const ehComandoProcessarAuto = Boolean(interpretarComandoProcessarAuto(textContent));
    const ehComandoPendenciasGarantia = /^!(?:pendencias|pend[êe]ncias|pendenciasgarantia|garantiaspendentes)\b/i.test(lowerText);

    // ── CONTINUAÇÃO: CONFIRMAÇÃO PARA DISPARAR 1 REPLY POR NOTINHA PAUSADA NO GRUPO (PENDÊNCIAS DE GARANTIA) ──
    if (!ehComandoExplicito) {
      const acaoPendencias = interpretarRespostaEnvioPendenciasPv(textContent);
      if (acaoPendencias) {
        const confirmPendencias = await buscarConfirmacaoPendenciasPv(remoteJid, targetDestination);
        if (confirmPendencias) {
          await limparConfirmacaoPendenciasPv(remoteJid, targetDestination);

          if (acaoPendencias === 'ignorar') {
            await enviarMensagemWhatsApp(
              instanceName,
              targetDestination,
              '👍 Certo! As pendências de garantia não foram enviadas no grupo e ficaram apenas aqui.'
            );
            return NextResponse.json({ status: 'ok', message: 'Envio de pendências no grupo ignorado pelo dono.' }, { status: 200 });
          }

          let enviadosOk = 0;
          const itensNotificados: PendenciaGarantiaItem[] = [];
          for (const item of confirmPendencias.itens) {
            await enviarReacaoWhatsApp(confirmPendencias.instanceNameGrupo, item.origemReacao, '🚨');
            const textoReply = formatarMensagemPendenciaGarantiaGrupo({
              cliente: item.cliente,
              modelo: item.modelo,
              motivos: item.motivos,
            });
            const resReply = await despacharMensagemWhatsAppComReply(
              confirmPendencias.instanceNameGrupo,
              confirmPendencias.groupJid,
              textoReply,
              item.origemReacao
            );
            if (resReply.ok) enviadosOk += 1;
            itensNotificados.push({ ...item, notificadaNoGrupo: resReply.ok });
          }

          const totalAbertasGrupo = await salvarPendenciasGarantiaNoGrupo(
            confirmPendencias.groupJid,
            confirmPendencias.lojaId,
            itensNotificados
          );

          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            `✅ *Pendências de garantia enviadas no grupo ${confirmPendencias.groupName}!*\n` +
              `• Replies enviados (1 por notinha): *${enviadosOk}/${confirmPendencias.itens.length}*\n` +
              `• Total de pendências salvas em aberto no grupo: *${totalAbertasGrupo.length}*\n\n` +
              `💡 _Assim que os meninos corrigirem, você pode resolver reagindo com 🧾 na notinha ou usando *!pendencias* para ver o que ainda está em aberto._`
          );
          return NextResponse.json(
            { status: 'ok', message: `${enviadosOk} pendência(s) de garantia enviadas no grupo.` },
            { status: 200 }
          );
        }
      }
    }

    // ── CONTINUAÇÃO NO PRIVADO: RESPOSTA À PERGUNTA "PARA QUAL LOJA?" (!processar / !fechamento no PV) ──
    if (!isGroup && !ehComandoExplicito) {
      const pendenciaLojaPv = await buscarSelecaoLojaPendentePv(remoteJid);
      if (pendenciaLojaPv && !ehModeradorMaster && pendenciaLojaPv.lojas.some(l => l.id !== lojaId)) {
        await limparSelecaoLojaPendentePv(remoteJid);
        return NextResponse.json({status:'ignored'});
      }
      if (pendenciaLojaPv) {
        if (/^(?:cancelar|cancela|nao|n[aã]o|sair|desistir|abortar)$/i.test(lowerText)) {
          await limparSelecaoLojaPendentePv(remoteJid);
          await enviarMensagemWhatsApp(instanceName, targetDestination, '❌ Operação cancelada.');
          return NextResponse.json({ status: 'ok', message: 'Seleção de loja no PV cancelada.' }, { status: 200 });
        }

        const lojaEscolhida = escolherLojaPorTexto(textContent, pendenciaLojaPv.lojas);
        if (!lojaEscolhida) {
          const listaNumerada = pendenciaLojaPv.lojas.map((l, i) => `${i + 1}. ${l.nome}`).join('\n');
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            `❓ Não reconheci a loja *"${textContent.trim()}"*.\n\nEscolha respondendo o *nome* ou o *número*:\n${listaNumerada}\n\n_(Ou responda *cancelar*)_`
          );
          return NextResponse.json({ status: 'ok', message: 'Aguardando seleção válida de loja no PV.' }, { status: 200 });
        }

        await limparSelecaoLojaPendentePv(remoteJid);

        if (pendenciaLojaPv.tipo === 'fechamento') {
          const relatorioFechamento = await gerarRelatorioFechamentoDia(
            supabase,
            lojaEscolhida.id,
            lojaEscolhida.nome,
            pendenciaLojaPv.comandoOriginal
          );
          await enviarMensagemWhatsApp(instanceName, targetDestination, relatorioFechamento);
          return NextResponse.json({ status: 'ok', message: `Fechamento de ${lojaEscolhida.nome} enviado no PV.` }, { status: 200 });
        }

        const grupoEncontrado = await buscarGrupoVendasSaidasDaLoja(
          instanceName,
          lojaEscolhida.id,
          lojaEscolhida.nome
        );

        if (!grupoEncontrado) {
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            `❌ Não encontrei o grupo *VENDAS - SAÍDAS* para a loja *${lojaEscolhida.nome}* na instância conectada.\n\nVerifique se o bot está adicionado ao grupo de vendas da loja e tente novamente.`
          );
          return NextResponse.json({ status: 'error', message: 'Grupo VENDAS - SAÍDAS não encontrado.' }, { status: 200 });
        }

        const resVarredura = await executarVarreduraNotasGrupo({
          instanceNameGrupo: grupoEncontrado.instanceUsada,
          groupJid: grupoEncontrado.groupJid,
          groupName: grupoEncontrado.groupName,
          instanceNameResposta: instanceName,
          destinoResposta: targetDestination,
          lojaId: lojaEscolhida.id,
          nomeLoja: lojaEscolhida.nome,
          dataIso: pendenciaLojaPv.dataIso,
          labelData: pendenciaLojaPv.labelData,
          simular: pendenciaLojaPv.simular,
          reprocessarAlertas: Boolean(pendenciaLojaPv.reprocessarAlertas),
          vendedorFallback: nomeUsuario || pushName || 'Automação WhatsApp',
        });

        return NextResponse.json(
          {
            status: 'ok',
            message: `Varredura PV concluída para ${lojaEscolhida.nome} (${resVarredura.aprovadas} aprovadas, ${resVarredura.reprovadas} pausadas).`,
          },
          { status: 200 }
        );
      }
    }

    if (modoChat === 'off' && !ehComandoModo && !ehComandoProcessarAuto && !ehComandoPendenciasGarantia) {
      return NextResponse.json({ status: 'ok', message: 'Chat desativado via !modo off.' }, { status: 200 });
    }

    // Plano e papel resolvidos uma única vez (com cache de 2 min): valem tanto para os atalhos
    // !comando quanto para as ações que a IA executa.
    const planoLoja: TipoPlano = await obterPlanoLoja(lojaId);
    const papelCapability: PapelUsuario = (papelUsuario as PapelUsuario) || 'staff';

    // ── VERIFICAÇÃO DO MODO DO CHAT (CONFIGURÁVEL VIA !modo) ──
    const ehComandoFechamento = /^!(?:fechamento|fechamentodia|resumodia)\b/i.test(lowerText);
    const ehComandoEmprestados = ehComandoListarEmprestados(textContent);
    const emprestimoDetectado = detectarComandoAparelhoEmprestado(textContent);
    const saidaDiretaDetectada = detectarSaidaDiretaEstoque(textContent);
    const valorEdicaoRapida = parseValorEdicaoRapida(textContent);
    const vendaAtacadoTexto =
      modoChat === 'estoque' || modoChat === 'off'
        ? null
        : modoChat === 'multiplo'
          ? detectarVendaAtacadoMultiploComFoto(textContent)
          : detectarVendaAtacadoComFoto(textContent);
    const vendaAtacadoDireta =
      modoChat === 'estoque' || modoChat === 'off'
        ? null
        : detectarVendaAtacadoPorTextoOuAudio(textContent);
    const temFotoAtivaParaAtacado = Boolean(
      vendaAtacadoTexto &&
      lojaId &&
      (await temFotoRecenteOuProcessando(supabase, remoteJid, authorPhone))
    );

    const jidsCorrecao = montarJidsPropostaChat({
      remoteJid, targetDestination, isGroup, authorPhone, senderPhone, ehModeradorMaster,
    });
    const mensagemCorrecao = textoPreviewFromMe || textContent;
    const correcaoDiretaModelo = interpretarCorrecaoDiretaDeModelo(mensagemCorrecao, Boolean(marcacaoBot.quotedStanzaId));
    const correcaoSoltaNoGrupo = isGroup && !marcacaoBot.quotedStanzaId && Boolean(correcaoDiretaModelo);
    const usarContextoRecenteNaCorrecao = !isGroup && ['owner', 'staff'].includes(papelUsuario);
    const contextoCorrecao = modoChat !== 'off' && !ehComandoExplicito && !key.fromMe && !hasDirectImage
      && ['owner', 'staff'].includes(papelUsuario)
      && !interpretarConfirmacaoTextoNotinha(mensagemCorrecao)
      && (Boolean(marcacaoBot.quotedStanzaId) || correcaoSoltaNoGrupo || (!isGroup && !detectarFormularioOuPedidoVenda(mensagemCorrecao)))
      && mensagemCorrecao.length <= 700
      ? await resolverPropostaAlvoNotinha({
          supabase, lojaId, jids: correcaoSoltaNoGrupo ? [remoteJid] : jidsCorrecao, quotedStanzaId: marcacaoBot.quotedStanzaId,
          somenteRecentes: correcaoSoltaNoGrupo,
          usarContextoRecente: usarContextoRecenteNaCorrecao,
        })
      : null;
    const alvoContextual = contextoCorrecao?.status === 'encontrada' && contextoCorrecao.proposta.lojaId === lojaId
      ? contextoCorrecao.proposta : null;
    const correcaoContextual = alvoContextual
      ? correcaoDiretaModelo || await interpretarCorrecaoContextual(mensagemCorrecao, {
          modelo: alvoContextual.modelo, cor: alvoContextual.cor, capacidade: alvoContextual.capacidade,
        })
      : null;

    if (correcaoSoltaNoGrupo && (!contextoCorrecao || contextoCorrecao.status === 'nao_encontrada')) {
      return NextResponse.json({ status: 'ignored', message: 'Sem prévia recente para corrigir neste grupo.' });
    }

    if (modoChat === 'off') {
      // Se estiver desligado, aceita apenas comando de modo para religar ou !processar/!pendencias explícito do dono
      if (!ehComandoModo && !ehComandoProcessarAuto && !ehComandoPendenciasGarantia) {
        return NextResponse.json({ status: 'ok', message: 'Chat desativado via !modo off.' }, { status: 200 });
      }
    } else if (modoChat === 'vendas' || modoChat === 'multiplo' || modoChat === 'auto') {
      // ── MODO AUTO / VENDAS / MÚLTIPLO: Foco exclusivo em vendas/notinhas/atacado ──
      // O bot atende estritamente a:
      // 1. Comando de modo (!modo), !processar, !pendencias, !fechamento e !emprestados
      // 2. Formulários de venda / pedidos ou venda atacado por foto + nome (e múltiplos valores no !modo multiplo)
      // 3. Confirmações, cancelamentos ou correções quando HÁ notinha pendente, atacado pendente ou edição de valor de atacado recente
      // 4. Marcação do bot em mensagens de formulário ou etiquetas de aparelhos
      const ehFormularioVenda = Boolean(detectarFormularioOuPedidoVenda(textContent));
      const ehComandoPendentes = /^!\s*(?:pendentes|cancelar\s+todas|limpar\s+pendentes)\b/i.test(lowerText);
      const ehPossivelConfirmacao = Boolean(interpretarConfirmacaoTextoNotinha(textContent));
      const ehPossivelCorrecao = Boolean(correcaoDiretaModelo || correcaoContextual || interpretarTextoCorrecaoVenda(textContent));
      const ehPossivelImeiCorrecao = Boolean(
        extrairImeiCorrecaoRapida(textContent, Boolean(marcacaoBot.quotedStanzaId))
      );

      let temNotinhaPendente = false;
      let temAtacadoPendente = false;
      if (lojaId && (ehPossivelConfirmacao || ehPossivelCorrecao || ehPossivelImeiCorrecao)) {
        const jidsModoVenda = montarJidsPropostaChat({
          remoteJid,
          targetDestination,
          isGroup,
          authorPhone,
          senderPhone,
          ehModeradorMaster,
        });
        if (ehPossivelConfirmacao || ehPossivelCorrecao) {
          const resolucaoModo = await resolverPropostaAlvoNotinha({
            supabase,
            jids: jidsModoVenda,
            lojaId,
            quotedStanzaId: marcacaoBot.quotedStanzaId,
            maxMinutosLegado: 30,
          });
          temNotinhaPendente = resolucaoModo.status !== 'nao_encontrada';
        }
        if (ehPossivelConfirmacao || ehPossivelImeiCorrecao) {
          const atacadoModo =
            (await buscarVendaAtacadoPendente(supabase, jidsModoVenda, marcacaoBot.quotedStanzaId)) ||
            (marcacaoBot.quotedStanzaId
              ? await buscarVendaAtacadoPendente(supabase, jidsModoVenda, null)
              : null);
          temAtacadoPendente = Boolean(atacadoModo);
        }
      }

      const ehOperacaoVendaValida =
        ehComandoModo ||
        ehComandoProcessarAuto ||
        ehComandoPendenciasGarantia ||
        ehComandoFechamento ||
        ehComandoEmprestados ||
        ehComandoPendentes ||
        ehFormularioVenda ||
        Boolean(vendaAtacadoDireta) ||
        temFotoAtivaParaAtacado ||
        valorEdicaoRapida !== null ||
        temAtacadoPendente ||
        (ehPossivelConfirmacao && temNotinhaPendente) ||
        (ehPossivelCorrecao && temNotinhaPendente) ||
        (marcacaoBot.foiMarcado && (
          ehFormularioVenda ||
          Boolean(detectarFormularioOuPedidoVenda(marcacaoBot.textoEfetivo)) ||
          Boolean(marcacaoBot.dadosEtiquetaCitada) ||
          marcacaoBot.tipoCitado === 'imagem' ||
          temAtacadoPendente ||
          (ehPossivelConfirmacao && temNotinhaPendente) ||
          (ehPossivelCorrecao && temNotinhaPendente)
        ));

      if (!ehOperacaoVendaValida) {
        return NextResponse.json(
          { status: 'ignored', message: `Chat em modo ${modoChat}: mensagens paralelas e outros comandos ignorados.` },
          { status: 200 }
        );
      }
    } else if (modoChat === 'estoque') {
      // ── MODO ESTOQUE: Foco exclusivo em entradas, saídas, empréstimos, consultas e lista atualizada ──
      if (ehComandoExplicito) {
        const bloqueio = bloquearAtalhoForaDoPlano(lowerText, planoLoja, papelCapability);
        if (bloqueio) {
          await enviarMensagemWhatsApp(instanceName, targetDestination, bloqueio);
          return NextResponse.json({ status: 'blocked', message: 'Atalho fora do plano da loja.' }, { status: 200 });
        }
      }

      const ehFormularioVenda = Boolean(detectarFormularioOuPedidoVenda(textContent));
      if (ehFormularioVenda && !emprestimoDetectado && !saidaDiretaDetectada) {
        return NextResponse.json(
          { status: 'ignored', message: 'Chat em modo estoque: formulário de venda ignorado (use !modo vendas).' },
          { status: 200 }
        );
      }

      const comandoEstoquePermitido = /^!\s*(?:modo|processar|rodarauto|varrer|autonotas|pendencias|pend[êe]ncias|ajuda|menu|estoque|lista(?:atacado)?|entradas?|importar|checarimei|etiquetas?|manutencao|manuten[cç][aã]o|baixa|emprestados?|emprestar|devolver|devolvido|fechamento|fechamentodia|resumodia|limparestoque|conferencia|buscar|modelo)(?=\s|$)/i.test(
        lowerText
      );
      if (ehComandoExplicito && !comandoEstoquePermitido) {
        return NextResponse.json(
          { status: 'ignored', message: 'Chat em modo estoque: comando fora do escopo de estoque ignorado.' },
          { status: 200 }
        );
      }

      const ehPedidoLista = detectarComandoListaEstoque(lowerText) !== null;
      const ehOperacaoEstoque =
        ehComandoModo ||
        ehComandoProcessarAuto ||
        ehComandoPendenciasGarantia ||
        ehComandoFechamento ||
        ehComandoEmprestados ||
        comandoEstoquePermitido ||
        Boolean(emprestimoDetectado) ||
        Boolean(saidaDiretaDetectada) ||
        ehMensagemDeEntradaEstoque(textContent) ||
        ehPedidoLista ||
        marcacaoBot.foiMarcado ||
        Boolean(correcaoContextual || (correcaoSoltaNoGrupo && contextoCorrecao)) ||
        !avaliarRuidoDeGrupo(textContent).ehRuido;

      if (isGroup && !ehOperacaoEstoque) {
        return NextResponse.json(
          { status: 'ok', message: 'Chat em modo estoque: ruído de grupo ignorado.' },
          { status: 200 }
        );
      }
    } else {
      // Antes, atalhos como !abater e !fiado executavam sem checar o plano: uma
      // loja do Entrada usava recursos do Intermediário só evitando a IA.
      if (ehComandoExplicito) {
        const bloqueio = bloquearAtalhoForaDoPlano(lowerText, planoLoja, papelCapability);
        if (bloqueio) {
          await enviarMensagemWhatsApp(instanceName, targetDestination, bloqueio);
          return NextResponse.json({ status: 'blocked', message: 'Atalho fora do plano da loja.' }, { status: 200 });
        }
      }

      if (modoChat === 'padrao') {
        // Se for grupo no modo padrão, o bot fica calado e atende apenas a:
        // 1. Mensagens onde o bot foi marcado (@Astrogeek / reply)
        // 2. Comandos explícitos iniciados com !
        // 3. Entradas inteligentes de estoque, empréstimos e saídas diretas por IMEI
        // 4. Pedidos / formulários de venda para geração de notinha automática (ou atacado com foto + nome)
        // 5. Correções de dados de notinha pendente, IMEI de atacado pendente ou valor de atacado recente
        const ehImeiCorrecaoGrupo = Boolean(extrairImeiCorrecaoRapida(textContent, false));
        const ehConfirmacaoOuCadastroGrupo =
          Boolean(interpretarConfirmacaoTextoNotinha(textContent)) ||
          /^!?(?:cadastrar|cadastra|sim\s+cadastrar|pode\s+cadastrar)\b/i.test(lowerText);
        let temPendenciaFotoGrupo = false;
        if (isGroup && lojaId && (ehImeiCorrecaoGrupo || ehConfirmacaoOuCadastroGrupo)) {
          const jidsPadraoGrupo = montarJidsPropostaChat({
            remoteJid,
            targetDestination,
            isGroup,
            authorPhone,
            senderPhone,
            ehModeradorMaster,
          });
          const [atacadoG, entradaG] = await Promise.all([
            buscarVendaAtacadoPendente(supabase, jidsPadraoGrupo, marcacaoBot.quotedStanzaId),
            buscarEntradaFotoPendente(supabase, jidsPadraoGrupo, marcacaoBot.quotedStanzaId),
          ]);
          temPendenciaFotoGrupo = Boolean(atacadoG || entradaG);
        }

        const ehOperacaoLoja =
          marcacaoBot.foiMarcado ||
          ehComandoExplicito ||
          ehComandoFechamento ||
          ehComandoEmprestados ||
          Boolean(emprestimoDetectado) ||
          Boolean(saidaDiretaDetectada) ||
          ehMensagemDeEntradaEstoque(textContent) ||
          Boolean(vendaAtacadoDireta) ||
          temFotoAtivaParaAtacado ||
          valorEdicaoRapida !== null ||
          temPendenciaFotoGrupo ||
          Boolean(detectarFormularioOuPedidoVenda(textContent)) ||
          Boolean(correcaoContextual || (correcaoSoltaNoGrupo && contextoCorrecao) || interpretarTextoCorrecaoVenda(textContent));

        if (isGroup && !ehOperacaoLoja) {
          return NextResponse.json({ status: 'ok', message: 'Chat configurado em modo padrão: mensagens sem comando ou operação de loja ignoradas em grupo.' }, { status: 200 });
        }
      }
    }

    // ── ENTRADA INTELIGENTE DE APARELHOS NO ESTOQUE (TEXTO LIVRE OU LISTA) ──
    if (ehMensagemDeEntradaEstoque(textContent)) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para cadastrar aparelhos no estoque. Contate o suporte.");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }

      const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!perm.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* O cadastro de aparelhos no estoque é restrito à equipe autorizada.');
        return NextResponse.json({ status: 'unauthorized', message: 'Sem permissão para cadastrar estoque' }, { status: 200 });
      }

      const capabilityLote = obterCapability('create_aparelhos_lote');
      if (capabilityLote) {
        const resultadoLote = await capabilityLote.executar(
          {
            supabase,
            lojaId,
            usuarioId: usuarioResolvido?.id || (usuarioResolvido as any)?.usuarioId,
            pushName: nomeUsuario || pushName || 'Equipe',
            papel: papelCapability,
            planoLoja,
            isGroup,
            authorPhone,
          },
          { texto: textContent }
        );
        const respostaTexto = typeof resultadoLote === 'string' ? resultadoLote : (resultadoLote as any)?.texto || String(resultadoLote || '');
        await enviarMensagemWhatsApp(instanceName, targetDestination, respostaTexto);
        return NextResponse.json({ status: 'ok', message: 'Entrada de aparelhos em lote processada com sucesso.' }, { status: 200 });
      }
    }

    // ── 3.2b. EDIÇÃO RÁPIDA DE VALOR DE ATACADO VIA REPLY DIRETO À MENSAGEM DE ATACADO ──
    if (marcacaoBot.quotedStanzaId && valorEdicaoRapida !== null && lojaId) {
      const edicaoReply = await tentarEditarValorVendaAtacado({
        supabase,
        lojaId,
        remoteJid,
        quotedStanzaId: marcacaoBot.quotedStanzaId,
        texto: textContent,
      });
      if (edicaoReply.editado) {
        if (edicaoReply.mensagem) {
          await enviarMensagemWhatsApp(instanceName, targetDestination, edicaoReply.mensagem);
        }
        return NextResponse.json({ status: 'ok', message: 'Valor da venda de atacado atualizado via reply.' }, { status: 200 });
      }
    }

    // ── 3.2c. COMANDOS DA FILA DE NOTINHAS PENDENTES (!pendentes / !cancelar todas) ──
    if (/^!\s*pendentes\b/i.test(lowerText) && lojaId) {
      const jidsFila = montarJidsPropostaChat({
        remoteJid,
        targetDestination,
        isGroup,
        authorPhone,
        senderPhone,
        ehModeradorMaster,
      });
      const pendentes = await listarPropostasNotinhaPendentes(supabase, jidsFila, lojaId);
      await enviarMensagemWhatsApp(instanceName, targetDestination, formatarListaPropostasPendentes(pendentes));
      return NextResponse.json({ status: 'ok', message: `Lista de notinhas pendentes enviada (${pendentes.length}).` }, { status: 200 });
    }

    if (/^!\s*(?:cancelar\s+todas|limpar\s+pendentes)\b/i.test(lowerText) && lojaId) {
      const jidsFila = montarJidsPropostaChat({
        remoteJid,
        targetDestination,
        isGroup,
        authorPhone,
        senderPhone,
        ehModeradorMaster,
      });
      const removidas = await limparTodasPropostasNotinhaPendentes(supabase, jidsFila, lojaId);
      const msgLimpeza =
        removidas > 0
          ? `🗑️ *${removidas} ${removidas === 1 ? 'notinha pendente cancelada' : 'notinhas pendentes canceladas'}!* Fila limpa.`
          : '✅ Não havia nenhuma notinha pendente na fila.';
      await enviarMensagemWhatsApp(instanceName, targetDestination, msgLimpeza);
      return NextResponse.json({ status: 'ok', message: `Fila de pendentes limpa (${removidas}).` }, { status: 200 });
    }

    // ── 3.2d. VÍNCULO RÁPIDO DE IMEI EM VENDA DE ATACADO PENDENTE (EX: "imei 7887" OU "7887" EM REPLY) ──
    const imeiCorrecaoAtacado = extrairImeiCorrecaoRapida(textContent, Boolean(marcacaoBot.quotedStanzaId));
    if (imeiCorrecaoAtacado && lojaId) {
      const jidsAtacadoImei = montarJidsPropostaChat({
        remoteJid,
        targetDestination,
        isGroup,
        authorPhone,
        senderPhone,
        ehModeradorMaster,
      });
      const atacadoPend =
        (await buscarVendaAtacadoPendente(supabase, jidsAtacadoImei, marcacaoBot.quotedStanzaId)) ||
        (marcacaoBot.quotedStanzaId
          ? await buscarVendaAtacadoPendente(supabase, jidsAtacadoImei, null)
          : null);

      if (atacadoPend?.destino === 'saida') {
        return resolverSaidaAtacadoPendente({
          instanceName,
          grupo: targetDestination,
          lojaId: atacadoPend.lojaId || lojaId,
          pendente: atacadoPend,
          jids: jidsAtacadoImei,
          acao: 'imei',
          imei: imeiCorrecaoAtacado,
          porQuem: nomeUsuario || pushName,
          telefone: authorPhone,
        });
      }

      if (atacadoPend) {
        const { data: apsEstoque } = await supabase
          .from('aparelhos')
          .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
          .eq('loja_id', lojaId)
          .order('ativo', { ascending: false })
          .order('dataCadastro', { ascending: false })
          .limit(600);

        const { dadosAtualizados, avaliacao } = aplicarImeiEmAtacadoPendente(
          atacadoPend,
          imeiCorrecaoAtacado,
          apsEstoque || []
        );

        if (avaliacao.todosConfirmadosNoEstoque) {
          const resultadoAtacado = await emitirVendaAtacadoComFoto({
            supabase,
            lojaId,
            vendaAtacado: dadosAtualizados.vendaAtacado,
            fotos: dadosAtualizados.fotos,
            estoque: apsEstoque || [],
            usuarioNome: nomeUsuario || pushName || dadosAtualizados.usuarioNome || 'Equipe',
          });

          await limparVendaAtacadoPendente(supabase, atacadoPend, jidsAtacadoImei);

          const envioAtacado = await enviarMensagemWhatsAppComRetorno(
            instanceName,
            targetDestination,
            resultadoAtacado.mensagem
          );
          if (resultadoAtacado.sucesso && resultadoAtacado.vendaUuid) {
            const payloadRecente = {
              vendaUuid: resultadoAtacado.vendaUuid,
              vendaCodigo: resultadoAtacado.vendaId || 'OK',
              clienteNome: dadosAtualizados.vendaAtacado.clienteNome,
              custoTotal: resultadoAtacado.custoTotal || 0,
              metodo: dadosAtualizados.vendaAtacado.formaPagamento || 'pix',
              valorAtual: dadosAtualizados.vendaAtacado.valor,
            };
            await salvarVendaAtacadoRecente(supabase, lojaId, remoteJid, envioAtacado.messageId, payloadRecente);
            if (targetDestination !== remoteJid) {
              await salvarVendaAtacadoRecente(supabase, lojaId, targetDestination, envioAtacado.messageId, payloadRecente);
            }
          }

          await supabase.from('whatsapp_logs').insert({
            loja_id: lojaId,
            contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
            mensagem: `[ATACADO_PENDENTE->IMEI] ${dadosAtualizados.vendaAtacado.clienteNome} (IMEI: ${imeiCorrecaoAtacado})`,
            created_at: new Date().toISOString(),
          });

          return NextResponse.json(
            { status: resultadoAtacado.sucesso ? 'ok' : 'error', message: 'IMEI vinculado e venda atacado registrada.' },
            { status: 200 }
          );
        } else {
          const msgNaoEncontrado =
            `⚠️ *Não localizei aparelho disponível no estoque com final \`${imeiCorrecaoAtacado}\`.*\n` +
            `📦 *Detalhe:* ${dadosAtualizados.motivoEstoque}\n\n` +
            `💡 Envie outro IMEI (ex: \`imei 7887\`), responda *confirmar* / reaja com ✅ para lançar sem vínculo de estoque, ou *cancelar* / ❌ para descartar.`;
          const envioNovo = await enviarMensagemWhatsAppComRetorno(instanceName, targetDestination, msgNaoEncontrado);
          await salvarVendaAtacadoPendente(
            supabase,
            lojaId,
            jidsAtacadoImei,
            envioNovo.messageId || atacadoPend.messageId || dadosAtualizados.id,
            dadosAtualizados
          );
          return NextResponse.json(
            { status: 'pending', message: 'IMEI informado não localizado no estoque para atacado pendente.' },
            { status: 200 }
          );
        }
      }
    }

    // ── 3.3. CONFIRMAÇÃO OU CANCELAMENTO DE NOTINHA / ATACADO PENDENTE / ENTRADA POR FOTO POR TEXTO ──
    const acaoConfirmacaoTexto = interpretarConfirmacaoTextoNotinha(textContent);
    const ehConfirmacaoTexto =
      acaoConfirmacaoTexto === 'confirmar' || acaoConfirmacaoTexto === 'confirmar_sem_troca';
    const ehCancelamentoTexto = acaoConfirmacaoTexto === 'cancelar';
    const ehComandoCadastrarFoto = /^!?(?:cadastrar|cadastra|sim\s+cadastrar|pode\s+cadastrar|registrar\s+no\s+estoque|colocar\s+no\s+estoque)\b/i.test(
      lowerText
    );

    if ((ehConfirmacaoTexto || ehCancelamentoTexto || ehComandoCadastrarFoto) && lojaId) {
      const jidsTexto = montarJidsPropostaChat({
        remoteJid,
        targetDestination,
        isGroup,
        authorPhone,
        senderPhone,
        ehModeradorMaster,
      });

      if (ehConfirmacaoTexto || ehCancelamentoTexto) {
        const resolucaoTexto = await resolverPropostaAlvoNotinha({
          supabase,
          jids: jidsTexto,
          lojaId,
          quotedStanzaId: marcacaoBot.quotedStanzaId,
          maxMinutosLegado: 30,
        });

        if (resolucaoTexto.status === 'multiplas') {
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            mensagemAvisoMultiplasNotinhas(resolucaoTexto.propostas.length)
          );
          return NextResponse.json({ status: 'warning', message: 'Múltiplas notinhas pendentes; aguardando reply ou reação específica.' }, { status: 200 });
        }

        const propostaPendente = resolucaoTexto.status === 'encontrada' ? resolucaoTexto.proposta : null;

        if (propostaPendente) {
          if (ehConfirmacaoTexto && (!propostaPendente.valorTotal || propostaPendente.valorTotal <= 0)) {
            await enviarMensagemWhatsApp(
              instanceName,
              targetDestination,
              '⚠️ *Atenção:* O valor total da venda não foi informado!\nPor favor, informe o valor respondendo (dando reply na prévia) ex: *"o valor é 4800"* antes de confirmar a emissão da notinha.'
            );
            return NextResponse.json({ status: 'warning', message: 'Notinha sem valor pendente de informação.' }, { status: 200 });
          }

          if (ehConfirmacaoTexto) {
            const lojaEfetivaId = lojaId || usuarioResolvido?.lojaId || '';
            const resultadoEmissao = await emitirNotinhaVenda(
              supabase,
              lojaEfetivaId,
              propostaPendente,
              nomeUsuario || pushName || 'Equipe',
              { pularCadastroTrocaEstoque: acaoConfirmacaoTexto === 'confirmar_sem_troca' }
            );

            await despacharPosEmissaoNotinha({
              instanceName,
              targetDestination,
              lojaEfetivaId,
              nomeLojaFallback: nomeLoja,
              proposta: propostaPendente,
              resultadoEmissao,
              jidsLimpar: jidsTexto,
              enviarTexto: enviarMensagemWhatsApp,
            });

            return NextResponse.json({ status: 'ok', message: 'Notinha emitida com sucesso via texto.' }, { status: 200 });
          } else {
            const restantes = await removerPropostaNotinhaPendente(
              supabase,
              propostaPendente,
              jidsTexto,
              lojaId
            );
            const avisoRestantes =
              restantes > 0
                ? `\n\n📌 _Ainda ${restantes === 1 ? 'resta *1 notinha pendente*' : `restam *${restantes} notinhas pendentes*`} neste chat._`
                : '';
            await enviarMensagemWhatsApp(
              instanceName,
              targetDestination,
              `❌ *Emissão da notinha de ${propostaPendente.clienteNome} cancelada por ${pushName}.*${avisoRestantes}`
            );
            return NextResponse.json({ status: 'ok', message: 'Notinha cancelada com sucesso via texto.' }, { status: 200 });
          }
        }
      }

      // Se não havia notinha comum pendente, verifica atacado pendente ou entrada de estoque por foto pendente
      const [atacadoPendTexto, entradaFotoPendTexto] = await Promise.all([
        ehComandoCadastrarFoto
          ? Promise.resolve(null)
          : buscarVendaAtacadoPendente(supabase, jidsTexto, marcacaoBot.quotedStanzaId),
        buscarEntradaFotoPendente(supabase, jidsTexto, marcacaoBot.quotedStanzaId),
      ]);

      const escolherEntrada =
        Boolean(entradaFotoPendTexto) &&
        (!atacadoPendTexto ||
          ehComandoCadastrarFoto ||
          (entradaFotoPendTexto?.criadoEm || 0) >= (atacadoPendTexto?.criadoEm || 0));

      if (escolherEntrada && entradaFotoPendTexto) {
        if (ehConfirmacaoTexto || ehComandoCadastrarFoto) {
          const resEntrada = await executarEntradaEstoquePorFoto(supabase, lojaId, entradaFotoPendTexto, {
            origemIsGroup: isGroup,
            origemRemoteJid: remoteJid,
          });
          await limparEntradaFotoPendente(supabase, entradaFotoPendTexto, jidsTexto);
          await enviarMensagemWhatsApp(instanceName, targetDestination, resEntrada.mensagem);
          await supabase.from('whatsapp_logs').insert({
            loja_id: lojaId,
            contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
            mensagem: `[FOTO+ENTRADA CONF] ${entradaFotoPendTexto.modelo} ${entradaFotoPendTexto.capacidade} (IMEI: ${entradaFotoPendTexto.imei || '-'})`,
            created_at: new Date().toISOString(),
          });
          return NextResponse.json(
            { status: resEntrada.sucesso ? 'ok' : 'warning', message: 'Aparelho cadastrado no estoque via confirmação de texto.' },
            { status: 200 }
          );
        } else if (ehCancelamentoTexto) {
          await limparEntradaFotoPendente(supabase, entradaFotoPendTexto, jidsTexto);
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            `❌ *Cadastro de ${entradaFotoPendTexto.modelo} pela foto cancelado por ${pushName}.*`
          );
          return NextResponse.json({ status: 'ok', message: 'Entrada por foto cancelada via texto.' }, { status: 200 });
        }
      }

      if (atacadoPendTexto?.destino === 'saida' && (ehConfirmacaoTexto || ehCancelamentoTexto)) {
        return resolverSaidaAtacadoPendente({
          instanceName,
          grupo: targetDestination,
          lojaId: atacadoPendTexto.lojaId || lojaId,
          pendente: atacadoPendTexto,
          jids: jidsTexto,
          acao: ehConfirmacaoTexto ? 'anotar' : 'descartar',
          porQuem: nomeUsuario || pushName,
          telefone: authorPhone,
        });
      }

      if (atacadoPendTexto) {
        if (ehConfirmacaoTexto) {
          const { data: apsEstoque } = await supabase
            .from('aparelhos')
            .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
            .eq('loja_id', lojaId)
            .order('ativo', { ascending: false })
            .order('dataCadastro', { ascending: false })
            .limit(600);

          const resultadoAtacado = await emitirVendaAtacadoComFoto({
            supabase,
            lojaId,
            vendaAtacado: atacadoPendTexto.vendaAtacado,
            fotos: atacadoPendTexto.fotos,
            estoque: apsEstoque || [],
            usuarioNome: nomeUsuario || pushName || atacadoPendTexto.usuarioNome || 'Equipe',
          });

          await limparVendaAtacadoPendente(supabase, atacadoPendTexto, jidsTexto);
          const envioAtacado = await enviarMensagemWhatsAppComRetorno(
            instanceName,
            targetDestination,
            resultadoAtacado.mensagem
          );
          if (resultadoAtacado.sucesso && resultadoAtacado.vendaUuid) {
            const payloadRecente = {
              vendaUuid: resultadoAtacado.vendaUuid,
              vendaCodigo: resultadoAtacado.vendaId || 'OK',
              clienteNome: atacadoPendTexto.vendaAtacado.clienteNome,
              custoTotal: resultadoAtacado.custoTotal || 0,
              metodo: atacadoPendTexto.vendaAtacado.formaPagamento || 'pix',
              valorAtual: atacadoPendTexto.vendaAtacado.valor,
            };
            await salvarVendaAtacadoRecente(supabase, lojaId, remoteJid, envioAtacado.messageId, payloadRecente);
            if (targetDestination !== remoteJid) {
              await salvarVendaAtacadoRecente(supabase, lojaId, targetDestination, envioAtacado.messageId, payloadRecente);
            }
          }
          return NextResponse.json(
            { status: resultadoAtacado.sucesso ? 'ok' : 'error', message: 'Venda atacado pendente confirmada via texto.' },
            { status: 200 }
          );
        } else if (ehCancelamentoTexto) {
          await limparVendaAtacadoPendente(supabase, atacadoPendTexto, jidsTexto);
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            `❌ *Venda atacado pendente de ${atacadoPendTexto.vendaAtacado.clienteNome} cancelada por ${pushName}.*`
          );
          return NextResponse.json({ status: 'ok', message: 'Venda atacado pendente cancelada via texto.' }, { status: 200 });
        }
      }
    }

    // ── 3.3b. VENDA DE ATACADO VIA FOTO RECENTE + NOME DO COMPRADOR ABAIXO ──
    if (temFotoAtivaParaAtacado && vendaAtacadoTexto && lojaId) {
      const fotosAtacado = await aguardarEBuscarFotosRecentes(
        supabase,
        lojaId,
        remoteJid,
        authorPhone,
        undefined,
        5,
        1500
      );

      // Grupo de atacado: cada foto vira uma saída (aguardando preço), como a foto com legenda.
      if (fotosAtacado.length > 0 && isGroup && (await ehGrupoDeAtacado(lojaId, remoteJid))) {
        await limparFotoRecente(supabase, remoteJid, authorPhone);
        return registrarSaidasDoGrupoPorTexto({
          instanceName,
          grupo: targetDestination,
          lojaId,
          post: { remoteJid, messageId: String(key.id || ''), ...(key.participant ? { participant: String(key.participant) } : {}) },
          itens: fotosAtacado,
          vendaAtacado: vendaAtacadoTexto,
          quem: nomeUsuario || pushName || 'Equipe',
          nomeNoWhatsApp: pushName,
          telefone: authorPhone,
          jids: montarJidsPropostaChat({ remoteJid, targetDestination, isGroup, authorPhone, senderPhone, ehModeradorMaster }),
          contato: `${pushName} (Grupo atacado)`,
          rotulo: 'SAÍDA ATACADO - NOME ABAIXO DA FOTO',
        });
      }

      if (fotosAtacado.length > 0) {
        const { data: apsEstoque } = await supabase
          .from('aparelhos')
          .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
          .eq('loja_id', lojaId)
          .order('ativo', { ascending: false })
          .order('dataCadastro', { ascending: false })
          .limit(600);

        const avaliacaoEstoque = avaliarEstoqueVendaAtacadoComFoto(fotosAtacado, apsEstoque || []);
        if (!avaliacaoEstoque.todosConfirmadosNoEstoque) {
          await limparFotoRecente(supabase, remoteJid, authorPhone);
          const motivoEstoque =
            avaliacaoEstoque.itens
              .map((it) => it.cruzamento.mensagem)
              .filter(Boolean)
              .join(' | ') || 'Aparelho não localizado com certeza no estoque';

          const dadosPendente: DadosVendaAtacadoPendente = {
            id: `atacado-pend-${Date.now()}`,
            lojaId,
            vendaAtacado: vendaAtacadoTexto,
            fotos: fotosAtacado,
            usuarioNome: nomeUsuario || pushName || 'Equipe',
            motivoEstoque,
            criadoEm: Date.now(),
          };

          const envioPend = await enviarMensagemWhatsAppComRetorno(
            instanceName,
            targetDestination,
            formatarMensagemAtacadoPendente(dadosPendente)
          );
          const jidsAtacadoPend = montarJidsPropostaChat({
            remoteJid,
            targetDestination,
            isGroup,
            authorPhone,
            senderPhone,
            ehModeradorMaster,
          });
          await salvarVendaAtacadoPendente(
            supabase,
            lojaId,
            jidsAtacadoPend,
            envioPend.messageId || dadosPendente.id,
            dadosPendente
          );
          await supabase.from('whatsapp_logs').insert({
            loja_id: lojaId,
            contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
            mensagem: `[ATACADO_FOTO PENDENTE] ${vendaAtacadoTexto.clienteNome} (${fotosAtacado.length} foto(s) | Valor: R$ ${vendaAtacadoTexto.valor})`,
            created_at: new Date().toISOString(),
          });

          return NextResponse.json(
            { status: 'pending', message: 'Venda atacado por foto recente aguardando IMEI ou confirmação de estoque.' },
            { status: 200 }
          );
        }

        const resultadoAtacado = await emitirVendaAtacadoComFoto({
          supabase,
          lojaId,
          vendaAtacado: vendaAtacadoTexto,
          fotos: fotosAtacado,
          estoque: apsEstoque || [],
          usuarioNome: nomeUsuario || pushName || 'Equipe',
        });

        const envioAtacado = await enviarMensagemWhatsAppComRetorno(instanceName, targetDestination, resultadoAtacado.mensagem);
        if (resultadoAtacado.sucesso) {
          await limparFotoRecente(supabase, remoteJid, authorPhone);
          if (resultadoAtacado.vendaUuid) {
            const payloadRecente = {
              vendaUuid: resultadoAtacado.vendaUuid,
              vendaCodigo: resultadoAtacado.vendaId || 'OK',
              clienteNome: vendaAtacadoTexto.clienteNome,
              custoTotal: resultadoAtacado.custoTotal || 0,
              metodo: vendaAtacadoTexto.formaPagamento || 'pix',
              valorAtual: vendaAtacadoTexto.valor,
            };
            await salvarVendaAtacadoRecente(supabase, lojaId, remoteJid, envioAtacado.messageId, payloadRecente);
            if (targetDestination !== remoteJid) {
              await salvarVendaAtacadoRecente(supabase, lojaId, targetDestination, envioAtacado.messageId, payloadRecente);
            }
          }
        }
        await supabase.from('whatsapp_logs').insert({
          loja_id: lojaId,
          contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
          mensagem: `[ATACADO_FOTO] ${vendaAtacadoTexto.clienteNome} (${fotosAtacado.length} foto(s) | Valor: R$ ${vendaAtacadoTexto.valor})`,
          created_at: new Date().toISOString(),
        });

        return NextResponse.json(
          { status: resultadoAtacado.sucesso ? 'ok' : 'error', message: 'Venda atacado registrada a partir de foto recente.' },
          { status: 200 }
        );
      }
    }

    // ── 3.3b-2. VENDA DE ATACADO DIRETA POR TEXTO OU ÁUDIO (APARELHO + IMEI + COMPRADOR NA MESMA FRASE) ──
    if (vendaAtacadoDireta && lojaId) {
      if (isGroup && (await ehGrupoDeAtacado(lojaId, remoteJid))) {
        return registrarSaidasDoGrupoPorTexto({
          instanceName,
          grupo: targetDestination,
          lojaId,
          post: { remoteJid, messageId: String(key.id || ''), ...(key.participant ? { participant: String(key.participant) } : {}) },
          itens: [{ ...vendaAtacadoDireta.fotoVirtual, categoriaItem: 'aparelho' }],
          vendaAtacado: vendaAtacadoDireta.vendaAtacado,
          quem: nomeUsuario || pushName || 'Equipe',
          nomeNoWhatsApp: pushName,
          telefone: authorPhone,
          jids: montarJidsPropostaChat({ remoteJid, targetDestination, isGroup, authorPhone, senderPhone, ehModeradorMaster }),
          contato: `${pushName} (Grupo atacado)`,
          rotulo: 'SAÍDA ATACADO - POR TEXTO',
        });
      }
      const { data: apsEstoque } = await supabase
        .from('aparelhos')
        .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
        .eq('loja_id', lojaId)
        .order('ativo', { ascending: false })
        .order('dataCadastro', { ascending: false })
        .limit(600);

      const fotosVirtuaisAtacado = [vendaAtacadoDireta.fotoVirtual];
      const avaliacaoEstoqueDireta = avaliarEstoqueVendaAtacadoComFoto(
        fotosVirtuaisAtacado,
        apsEstoque || []
      );
      if (!avaliacaoEstoqueDireta.todosConfirmadosNoEstoque) {
        const motivoEstoque =
          avaliacaoEstoqueDireta.itens
            .map((it) => it.cruzamento.mensagem)
            .filter(Boolean)
            .join(' | ') || 'Aparelho não localizado com certeza no estoque';

        const dadosPendente: DadosVendaAtacadoPendente = {
          id: `atacado-pend-${Date.now()}`,
          lojaId,
          vendaAtacado: vendaAtacadoDireta.vendaAtacado,
          fotos: fotosVirtuaisAtacado,
          usuarioNome: nomeUsuario || pushName || 'Equipe',
          motivoEstoque,
          criadoEm: Date.now(),
        };

        const envioPend = await enviarMensagemWhatsAppComRetorno(
          instanceName,
          targetDestination,
          formatarMensagemAtacadoPendente(dadosPendente)
        );
        const jidsAtacadoPend = montarJidsPropostaChat({
          remoteJid,
          targetDestination,
          isGroup,
          authorPhone,
          senderPhone,
          ehModeradorMaster,
        });
        await salvarVendaAtacadoPendente(
          supabase,
          lojaId,
          jidsAtacadoPend,
          envioPend.messageId || dadosPendente.id,
          dadosPendente
        );
        await supabase.from('whatsapp_logs').insert({
          loja_id: lojaId,
          contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
          mensagem: `[ATACADO_DIRETO PENDENTE] ${vendaAtacadoDireta.vendaAtacado.clienteNome} (IMEI: ${vendaAtacadoDireta.fotoVirtual.imei || '-'} | Valor: R$ ${vendaAtacadoDireta.vendaAtacado.valor})`,
          created_at: new Date().toISOString(),
        });

        return NextResponse.json(
          { status: 'pending', message: 'Venda atacado por texto aguardando IMEI ou confirmação de estoque.' },
          { status: 200 }
        );
      }

      const resultadoAtacado = await emitirVendaAtacadoComFoto({
        supabase,
        lojaId,
        vendaAtacado: vendaAtacadoDireta.vendaAtacado,
        fotos: fotosVirtuaisAtacado,
        estoque: apsEstoque || [],
        usuarioNome: nomeUsuario || pushName || 'Equipe',
      });

      const envioAtacado = await enviarMensagemWhatsAppComRetorno(
        instanceName,
        targetDestination,
        resultadoAtacado.mensagem
      );
      if (resultadoAtacado.sucesso && resultadoAtacado.vendaUuid) {
        const payloadRecente = {
          vendaUuid: resultadoAtacado.vendaUuid,
          vendaCodigo: resultadoAtacado.vendaId || 'OK',
          clienteNome: vendaAtacadoDireta.vendaAtacado.clienteNome,
          custoTotal: resultadoAtacado.custoTotal || 0,
          metodo: vendaAtacadoDireta.vendaAtacado.formaPagamento || 'pix',
          valorAtual: vendaAtacadoDireta.vendaAtacado.valor,
        };
        await salvarVendaAtacadoRecente(supabase, lojaId, remoteJid, envioAtacado.messageId, payloadRecente);
        if (targetDestination !== remoteJid) {
          await salvarVendaAtacadoRecente(supabase, lojaId, targetDestination, envioAtacado.messageId, payloadRecente);
        }
      }
      await supabase.from('whatsapp_logs').insert({
        loja_id: lojaId,
        contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
        mensagem: `[ATACADO_DIRETO] ${vendaAtacadoDireta.vendaAtacado.clienteNome} (IMEI: ${vendaAtacadoDireta.fotoVirtual.imei || '-'} | Valor: R$ ${vendaAtacadoDireta.vendaAtacado.valor})`,
        created_at: new Date().toISOString(),
      });

      return NextResponse.json(
        { status: resultadoAtacado.sucesso ? 'ok' : 'error', message: 'Venda atacado direta por texto/áudio registrada.' },
        { status: 200 }
      );
    }

    // ── 3.3. RESPOSTA DE CORREÇÃO DE DADOS DE NOTINHA PENDENTE ──
    const ehNovaVendaSemReply =
      !marcacaoBot.quotedStanzaId && Boolean(detectarFormularioOuPedidoVenda(textContent));
    const correcaoDetectada = correcaoContextual || (contextoCorrecao ? correcaoDiretaModelo : null) || (ehNovaVendaSemReply ? null : interpretarTextoCorrecaoVenda(textContent));
    if (correcaoDetectada && lojaId) {
      const resolucaoCorrecao = contextoCorrecao || await resolverPropostaAlvoNotinha({
        supabase, jids: jidsCorrecao, lojaId, quotedStanzaId: marcacaoBot.quotedStanzaId,
        usarContextoRecente: usarContextoRecenteNaCorrecao,
      });

      if (resolucaoCorrecao.status === 'multiplas') {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          mensagemAvisoMultiplasNotinhas(resolucaoCorrecao.propostas.length)
        );
        return NextResponse.json({ status: 'warning', message: 'Múltiplas notinhas pendentes; aguardando reply na prévia específica.' }, { status: 200 });
      }

      const proposta = resolucaoCorrecao.status === 'encontrada' ? resolucaoCorrecao.proposta : null;

      if (proposta && (!proposta.lojaId || proposta.lojaId === lojaId)) {
        if (correcaoContextual && ['modelo', 'cor'].includes(correcaoContextual.campo) && (proposta.itens?.length || 0) > 1) {
          await enviarMensagemWhatsApp(instanceName, targetDestination, 'Essa prévia tem mais de um aparelho. Para evitar alterar o item errado, revise os itens no formulário da venda.');
          return NextResponse.json({ status: 'warning', message: 'Correção de item ambígua.' });
        }
        if (correcaoDetectada.campo === 'email') {
          proposta.email = correcaoDetectada.valor;
          if (!proposta.telefone && proposta.clienteNome) {
            const { data: clientes } = await supabase.from('clientes').select('nome,telefone')
              .eq('loja_id', lojaId).eq('email', proposta.email!).limit(2);
            const chaveNome = (nome: string) => nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
            if (clientes?.length === 1 && clientes[0].telefone && clientes[0].nome
              && chaveNome(clientes[0].nome) === chaveNome(proposta.clienteNome)) {
              proposta.telefone = formatarTelefoneWhatsApp(clientes[0].telefone);
            }
          }
        } else if (correcaoDetectada.campo === 'telefone') proposta.telefone = correcaoDetectada.valor;
        else if (correcaoDetectada.campo === 'valor') {
          proposta.valorTotal = correcaoDetectada.valor;
          if (Array.isArray(proposta.itens) && proposta.itens.length > 0) {
            const valDiv = Number((proposta.valorTotal / proposta.itens.length).toFixed(2));
            proposta.itens.forEach((it, idx) => {
              it.valorUnitario =
                idx === proposta.itens!.length - 1
                  ? Number((proposta.valorTotal - valDiv * (proposta.itens!.length - 1)).toFixed(2))
                  : valDiv;
            });
          }
          sincronizarResumoPropostaMultiItens(proposta);
        } else if (correcaoDetectada.campo === 'custo') {
          proposta.custo = correcaoDetectada.valor;
          if (Array.isArray(proposta.itens) && proposta.itens.length > 0) {
            const custoDiv = Number((Number(correcaoDetectada.valor) / proposta.itens.length).toFixed(2));
            proposta.itens.forEach((it, idx) => {
              it.custo =
                idx === proposta.itens!.length - 1
                  ? Number((Number(correcaoDetectada.valor) - custoDiv * (proposta.itens!.length - 1)).toFixed(2))
                  : custoDiv;
            });
          }
        } else if (correcaoDetectada.campo === 'cliente') {
          proposta.clienteNome = correcaoDetectada.valor;
        } else if (correcaoDetectada.campo === 'data') {
          proposta.dataVenda = correcaoDetectada.valor;
          proposta.dataVendaInformada = true;
        } else if (correcaoDetectada.campo === 'upgrade') {
          const novoUpgrade = String(correcaoDetectada.valor || '').trim();
          if (!novoUpgrade) {
            proposta.isUpgrade = false;
            proposta.modeloTroca = undefined;
            proposta.imeiTroca = undefined;
            proposta.valorTroca = undefined;
            proposta.trocas = undefined;
            if (Array.isArray(proposta.itens) && proposta.itens.length > 0) {
              proposta.itens.forEach((it) => {
                it.modeloTroca = undefined;
                it.capacidadeTroca = undefined;
                it.corTroca = undefined;
                it.imeiTroca = undefined;
                it.valorTroca = undefined;
              });
            }
          } else {
            const parseValorR = (s: string) => {
              const limpo = s.trim();
              if (limpo.includes(',')) return parseFloat(limpo.replace(/\./g, '').replace(',', '.')) || 0;
              return parseFloat(limpo.replace(/\./g, '')) || 0;
            };
            const valoresEncontrados = Array.from(novoUpgrade.matchAll(/R\$\s*([0-9.,]+)/gi))
              .map((m) => parseValorR(m[1]))
              .filter((n) => n > 0);
            const somaValores = valoresEncontrados.reduce((acc, n) => acc + n, 0);

            const textoSemValores = novoUpgrade
              .replace(/\(\s*R\$\s*[0-9.,]+\s*\)/gi, '')
              .replace(/R\$\s*[0-9.,]+/gi, '')
              .replace(/\s+/g, ' ')
              .trim();

            const partes = textoSemValores
              .split(/\s+\+\s+/)
              .map((p) => p.trim())
              .filter(Boolean);

            proposta.isUpgrade = true;
            proposta.modeloTroca = textoSemValores || novoUpgrade;
            if (somaValores > 0) {
              proposta.valorTroca = somaValores;
            }
            proposta.trocas =
              partes.length > 1
                ? partes.map((mod, idx) => ({
                    modelo: mod,
                    valor: valoresEncontrados.length === partes.length ? valoresEncontrados[idx] : undefined,
                  }))
                : [{ modelo: textoSemValores || novoUpgrade, valor: somaValores > 0 ? somaValores : proposta.valorTroca }];

            if (Array.isArray(proposta.itens) && proposta.itens.length > 0) {
              proposta.itens[0].modeloTroca = proposta.modeloTroca;
              proposta.itens[0].capacidadeTroca = undefined;
              if (somaValores > 0) {
                proposta.itens[0].valorTroca = somaValores;
              }
            }
          }
          sincronizarResumoPropostaMultiItens(proposta);
        } else if (
          correcaoDetectada.campo === 'imei' ||
          correcaoDetectada.campo === 'cor' ||
          correcaoDetectada.campo === 'modelo'
        ) {
          const { data: apsEstoque } = await supabase
            .from('aparelhos')
            .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
            .eq('loja_id', lojaId)
            .order('ativo', { ascending: false })
            .order('dataCadastro', { ascending: false })
            .limit(600);

          if (correcaoDetectada.campo === 'imei') {
            vincularFotoEmPropostaNotinha(proposta, { imei: correcaoDetectada.valor }, apsEstoque || []);
          } else if (correcaoDetectada.campo === 'modelo') {
            const novoModelo = String(correcaoDetectada.valor || '').trim();
            const jaTemCapacidade = /\b\d+\s*(?:gb|tb)\b/i.test(novoModelo);
            proposta.modelo = novoModelo;
            if (jaTemCapacidade) {
              proposta.capacidade = undefined;
            }
            if (Array.isArray(proposta.itens) && proposta.itens.length > 0) {
              proposta.itens[0].modelo = novoModelo;
              if (jaTemCapacidade) {
                proposta.itens[0].capacidade = undefined;
              }
            }
            const cruzamento = cruzarAparelhoComEstoque(apsEstoque || [], {
              modelo: novoModelo,
              capacidade: jaTemCapacidade ? undefined : proposta.itens?.[0]?.capacidade || proposta.capacidade,
              cor: proposta.itens?.[0]?.cor || proposta.cor,
              imei: proposta.itens?.[0]?.imei || proposta.imei,
            });
            proposta.statusEstoque = cruzamento.mensagem;
            proposta.aparelhoId = cruzamento.aparelhoEncontrado?.id;
            if (proposta.itens && proposta.itens.length > 0) {
              proposta.itens[0].statusEstoque = cruzamento.mensagem;
              proposta.itens[0].aparelhoId = undefined;
              if (cruzamento.aparelhoEncontrado?.id) {
                proposta.itens[0].aparelhoId = cruzamento.aparelhoEncontrado.id;
                if (!correcaoContextual) proposta.itens[0].custo = cruzamento.aparelhoEncontrado.custo || undefined;
              }
              sincronizarResumoPropostaMultiItens(proposta);
            }
          } else if (correcaoDetectada.campo === 'cor') {
            proposta.cor = correcaoDetectada.valor;
            if (Array.isArray(proposta.itens) && proposta.itens.length > 0) {
              proposta.itens[0].cor = correcaoDetectada.valor;
            }
            const cruzamento = cruzarAparelhoComEstoque(apsEstoque || [], {
              modelo: proposta.itens?.[0]?.modelo || proposta.modelo,
              capacidade: proposta.itens?.[0]?.capacidade || proposta.capacidade,
              cor: proposta.cor,
              imei: proposta.itens?.[0]?.imei || proposta.imei,
            });
            proposta.statusEstoque = cruzamento.mensagem;
            proposta.aparelhoId = cruzamento.aparelhoEncontrado?.id;
            if (proposta.itens && proposta.itens.length > 0) {
              proposta.itens[0].statusEstoque = cruzamento.mensagem;
              proposta.itens[0].aparelhoId = undefined;
              if (cruzamento.aparelhoEncontrado?.id) {
                proposta.itens[0].aparelhoId = cruzamento.aparelhoEncontrado.id;
                if (!correcaoContextual) proposta.itens[0].custo = cruzamento.aparelhoEncontrado.custo || undefined;
              }
              sincronizarResumoPropostaMultiItens(proposta);
            }
          }

        }

        const msgIdAnterior = proposta.messageId;
        const msgPreviaAtualizada = `✏️ *Dado atualizado com sucesso!*\n\n` + formatarMensagemPreviaNotinha(proposta);
        const envio = await enviarMensagemWhatsAppComRetorno(instanceName, targetDestination, msgPreviaAtualizada);
        const refMsgId = envio.messageId || msgIdAnterior || `notinha-prev-${Date.now()}`;
        await salvarPropostaNotinha(supabase, lojaId, remoteJid, refMsgId, proposta, {
          semExpiracao: Boolean(proposta.semExpiracao || !isGroup),
          jidsAdicionais: jidsCorrecao.filter((j) => j !== remoteJid),
        });

        return NextResponse.json({ status: 'ok', message: 'Notinha corrigida e reenviada para confirmação.' }, { status: 200 });
      }
    }

    // ── 3.3c. EDIÇÃO RÁPIDA DE VALOR DE ATACADO SEM REPLY (QUANDO A ÚLTIMA VENDA FICOU COM R$ 0,00) ──
    if (!marcacaoBot.quotedStanzaId && valorEdicaoRapida !== null && lojaId) {
      const edicaoDireta = await tentarEditarValorVendaAtacado({
        supabase,
        lojaId,
        remoteJid,
        texto: textContent,
      });
      if (edicaoDireta.editado) {
        if (edicaoDireta.mensagem) {
          await enviarMensagemWhatsApp(instanceName, targetDestination, edicaoDireta.mensagem);
        }
        return NextResponse.json({ status: 'ok', message: 'Valor da venda de atacado atualizado diretamente.' }, { status: 200 });
      }
    }

    // ── 3.3d. FECHAMENTO RÁPIDO DO DIA (!fechamento / !fechamentodia / !resumodia) ──
    if (ehComandoFechamento) {
      if (!isGroup && (ehModeradorMaster || papelUsuario === 'owner' || Boolean(key.fromMe))) {
        const lojasDisponiveis = ehModeradorMaster ? await listarLojasAtivasParaSelecao() : [{ id: lojaId, nome: nomeLoja }];
        if (lojasDisponiveis.length > 0) {
          const textoSemCmd = textContent
            .replace(/^!(?:fechamento|fechamentodia|resumodia)\b/i, '')
            .replace(/\b(?:hoje|ontem|dia|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/gi, '')
            .trim();
          const lojaInline = textoSemCmd ? escolherLojaPorTexto(textoSemCmd, lojasDisponiveis) : null;

          if (lojaInline) {
            const relatorioFechamento = await gerarRelatorioFechamentoDia(supabase, lojaInline.id, lojaInline.nome, textContent);
            await enviarMensagemWhatsApp(instanceName, targetDestination, relatorioFechamento);
            return NextResponse.json({ status: 'ok', message: `Fechamento de ${lojaInline.nome} enviado no PV.` }, { status: 200 });
          }

          await salvarSelecaoLojaPendentePv(remoteJid, lojaId, {
            tipo: 'fechamento',
            dataIso: obterDataBrasiliaDeTimestamp(Date.now()),
            labelData: 'fechamento',
            simular: false,
            comandoOriginal: textContent,
            lojas: lojasDisponiveis,
            criadoEm: Date.now(),
          });

          const listaNumerada = lojasDisponiveis.map((l, i) => `${i + 1}. ${l.nome}`).join('\n');
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            `🏪 *Para qual loja deseja gerar o fechamento?*\n\n${listaNumerada}\n\n💬 _Responda com o *nome da loja* (ex: Lucas Imports) ou o *número*._\n💡 _Para varrer e emitir as notas do grupo VENDAS - SAÍDAS use *!processar hoje* ou *!processar ontem*._`
          );
          return NextResponse.json({ status: 'ok', message: 'Aguardando escolha de loja para !fechamento no PV.' }, { status: 200 });
        }
      }

      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '❌ Não consegui identificar sua loja para gerar o fechamento do dia.');
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }
      const permFechamento = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!permFechamento.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* O fechamento do dia é restrito à equipe autorizada da loja.');
        return NextResponse.json({ status: 'unauthorized', message: 'Sem permissão para fechamento' }, { status: 200 });
      }
      const relatorioFechamento = await gerarRelatorioFechamentoDia(supabase, lojaId, nomeLoja, textContent);
      await enviarMensagemWhatsApp(instanceName, targetDestination, relatorioFechamento);
      return NextResponse.json({ status: 'ok', message: 'Fechamento do dia enviado.' }, { status: 200 });
    }

    // ── 3.3e. CONTROLE DE APARELHOS EMPRESTADOS (!emprestados / registro / devolução) ──
    if (ehComandoEmprestados) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '❌ Não consegui identificar sua loja para consultar os aparelhos emprestados.');
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }
      const permEmprestados = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!permEmprestados.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* A consulta de aparelhos emprestados é restrita à equipe autorizada.');
        return NextResponse.json({ status: 'unauthorized', message: 'Sem permissão para listar emprestados' }, { status: 200 });
      }
      const listaEmprestados = await listarAparelhosEmprestados(supabase, lojaId, nomeLoja);
      await enviarMensagemWhatsApp(instanceName, targetDestination, listaEmprestados);
      return NextResponse.json({ status: 'ok', message: 'Lista de aparelhos emprestados enviada.' }, { status: 200 });
    }

    if (emprestimoDetectado) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '❌ Não consegui identificar sua loja para registrar o empréstimo.');
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }
      const permEmprestimo = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!permEmprestimo.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Registrar ou encerrar empréstimos é restrito à equipe autorizada.');
        return NextResponse.json({ status: 'unauthorized', message: 'Sem permissão para empréstimo' }, { status: 200 });
      }
      const respostaEmprestimo =
        emprestimoDetectado.acao === 'emprestar'
          ? await registrarAparelhoEmprestado(supabase, lojaId, emprestimoDetectado, nomeUsuario || pushName || 'Equipe')
          : await registrarDevolucaoEmprestado(supabase, lojaId, emprestimoDetectado.imei, emprestimoDetectado.observacao);

      await enviarMensagemWhatsApp(instanceName, targetDestination, respostaEmprestimo);
      await supabase.from('whatsapp_logs').insert({
        loja_id: lojaId,
        contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
        mensagem: `[EMPRESTADO_${emprestimoDetectado.acao.toUpperCase()}] IMEI ${emprestimoDetectado.imei}`,
        created_at: new Date().toISOString(),
      });
      return NextResponse.json({ status: 'ok', message: 'Operação de aparelho emprestado registrada.' }, { status: 200 });
    }

    // ── 3.3f. SAÍDA DIRETA NO ESTOQUE POR IMEI (MANUTENÇÃO / BAIXA) ──
    if (saidaDiretaDetectada) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '❌ Não consegui identificar sua loja para dar baixa ou enviar para manutenção.');
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }
      const permSaida = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!permSaida.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Movimentações diretas de estoque são restritas à equipe autorizada.');
        return NextResponse.json({ status: 'unauthorized', message: 'Sem permissão para saída direta' }, { status: 200 });
      }
      const respostaSaida = await executarSaidaDiretaEstoque(
        supabase,
        lojaId,
        saidaDiretaDetectada,
        nomeUsuario || pushName || 'Bot WhatsApp'
      );
      await enviarMensagemWhatsApp(instanceName, targetDestination, respostaSaida);
      await supabase.from('whatsapp_logs').insert({
        loja_id: lojaId,
        contato: `${pushName} (${isGroup ? 'Grupo' : senderPhone})`,
        mensagem: `[SAIDA_DIRETA_${saidaDiretaDetectada.tipo.toUpperCase()}] IMEI ${saidaDiretaDetectada.imei} -> ${saidaDiretaDetectada.destinoOuMotivo}`,
        created_at: new Date().toISOString(),
      });
      return NextResponse.json({ status: 'ok', message: 'Saída direta de estoque executada.' }, { status: 200 });
    }

    // ── 3.4. DETECÇÃO AUTOMÁTICA DE PEDIDO / FORMULÁRIO DE VENDA (NOTINHA AUTOMÁTICA COM 1 OU MAIS APARELHOS) ──
    const vendaDetectada = isGroup || modoChat === 'estoque' ? null : detectarFormularioOuPedidoVenda(textContent);
    if (vendaDetectada && (vendaDetectada.aparelho?.modelo || vendaDetectada.valorTotal || vendaDetectada.cliente?.nome) && lojaId) {
      const listaAparelhosPedido =
        Array.isArray(vendaDetectada.aparelhos) && vendaDetectada.aparelhos.length > 0
          ? vendaDetectada.aparelhos
          : [vendaDetectada.aparelho];

      const algumSemImei = listaAparelhosPedido.some((ap) => !ap?.imei);
      const esperaNovaFotoMs = marcacaoBot.foiMarcado ? 2400 : 700;
      const modelosAlvo = listaAparelhosPedido.map((ap) => ap?.modelo);

      // Busca fotos recentes (se necessário) e estoque completo EM PARALELO para reduzir latência
      const [fotosRecentesVinculadas, { data: apsEstoque }] = await Promise.all([
        algumSemImei
          ? aguardarEBuscarFotosRecentes(
              supabase,
              lojaId,
              remoteJid,
              authorPhone,
              modelosAlvo,
              10,
              esperaNovaFotoMs
            )
          : Promise.resolve([] as FotoRecenteCache[]),
        supabase
          .from('aparelhos')
          .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, condicao, ativo, data_saida, cliente, dataCadastro')
          .eq('loja_id', lojaId)
          .order('ativo', { ascending: false })
          .order('dataCadastro', { ascending: false })
          .limit(600),
      ]);

      // ── MODO AUTOMÁTICO (!modo auto): Dupla checagem rigorosa (Regras + IA Gemini), sem entrada de upgrade no estoque, reação ✅ ou 🚨 ──
      if (modoChat === 'auto') {
        const msgIdAtual = String(key?.id || '').trim();
        if (msgIdAtual) {
          const reacoesCache = await buscarReacoesCacheDoChat(remoteJid);
          const reacoesMsg = reacoesCache.get(msgIdAtual);
          if (reacoesMsg && (reacoesMsg.has('done') || reacoesMsg.has('urgencia'))) {
            return NextResponse.json(
              { status: 'ignored', message: 'Mensagem já marcada com ✅ ou 🚨 anteriormente.' },
              { status: 200 }
            );
          }
        }

        const fotosAuto: FotoRecenteCache[] = [...fotosRecentesVinculadas];
        if (algumSemImei && fotosAuto.length === 0 && msgIdAtual) {
          const fotosViz = await coletarFotosVizinhasComOcr({
            instanceName,
            remoteJid,
            messageId: msgIdAtual,
            lojaId,
            timestampRefMs: Date.now(),
            pushName,
            authorPhone,
            participant: key?.participant ? String(key.participant) : undefined,
            janelaSegundos: 300,
          });
          fotosAuto.push(...fotosViz);
        }

        const origemAuto: OrigemReacaoNotinha = {
          remoteJid,
          messageId: msgIdAtual,
          fromMe: Boolean(key?.fromMe),
          ...(key?.participant ? { participant: String(key.participant) } : {}),
        };

        const resAuto = await processarVendaAutomaticaComAuditoria({
          instanceName,
          remoteJid,
          targetDestination,
          lojaId,
          nomeLojaFallback: nomeLoja || 'Phone Center',
          textoOriginal: textContent,
          vendaDetectada,
          origemReacao: origemAuto,
          fotosParaProposta: fotosAuto,
          pushName,
          vendedorFallback: nomeUsuario || pushName || 'Automação WhatsApp',
        });

        return NextResponse.json(
          {
            status: 'ok',
            message: `Modo automático: nota ${resAuto.status} (${resAuto.cliente}).`,
            vendaId: resAuto.vendaId,
            motivos: resAuto.motivos,
          },
          { status: 200 }
        );
      }

      const proposta = construirPropostaNotinha({
        id: `notinha-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        lojaId,
        remoteJid,
        vendaDetectada,
        estoque: apsEstoque || [],
        fotosRecentes: fotosRecentesVinculadas,
        pushName,
      });

      const imeisDaFoto = fotosRecentesVinculadas.map((f) => f.imei).filter(Boolean);
      const cabecalhoFotoAssociada =
        imeisDaFoto.length > 1
          ? `📸 *Fotos das caixas associadas:* IMEIs \`${imeisDaFoto.join('`, `')}\` vinculados automaticamente!\n\n`
          : imeisDaFoto.length === 1
          ? `📸 *Foto da caixa associada:* IMEI \`${imeisDaFoto[0]}\` vinculado automaticamente da foto enviada!\n\n`
          : '';

      const msgPrevia = cabecalhoFotoAssociada + formatarMensagemPreviaNotinha(proposta);
      const envio = await enviarMensagemWhatsAppComRetorno(instanceName, targetDestination, msgPrevia);
      const refMsgId = envio.messageId || `notinha-prev-${Date.now()}`;
      const jidsForm = montarJidsPropostaChat({
        remoteJid,
        targetDestination,
        isGroup,
        authorPhone,
        senderPhone,
        ehModeradorMaster,
      });
      await salvarPropostaNotinha(supabase, lojaId, remoteJid, refMsgId, proposta, {
        semExpiracao: !isGroup,
        jidsAdicionais: jidsForm.filter((j) => j !== remoteJid),
      });

      return NextResponse.json({ status: 'ok', message: 'Prévia de notinha gerada com sucesso a partir de pedido.' }, { status: 200 });
    }

    if ((modoChat === 'vendas' || modoChat === 'multiplo' || modoChat === 'auto') && !ehComandoModo && !ehComandoProcessarAuto && !ehComandoPendenciasGarantia) {
      return NextResponse.json(
        { status: 'ignored', message: `Chat em modo ${modoChat}: mensagem sem formulário/atacado válido ignorada.` },
        { status: 200 }
      );
    }

    // ── 4.1. CONSULTA DE PLANOS DA PLATAFORMA PHONE CENTER ──
    const ehPerguntaPlanos =
      /quais planos temos|quais s[aã]o os planos|tabela de planos|planos do sistema|valores dos planos|como funcionam os planos|planos phone center/i.test(lowerText);

    if (ehPerguntaPlanos) {
      const msgPlanos = gerarMensagemTabelaPlanos({
        nomeUsuario,
        nomeLoja,
        planoTipo: usuarioResolvido?.planoTipo,
        planoStatus: usuarioResolvido?.planoStatus,
      });

      await enviarMensagemWhatsApp(instanceName, targetDestination, msgPlanos);
      return NextResponse.json({ status: 'ok', message: 'Tabela de planos enviada.' }, { status: 200 });
    }

    const ehPerguntaVencimento =
      /(?:quando (?:meu|o)? ?plano (?:vai )?venc|quando vence|vencimento (?:do )?plano|plano (?:vai )?venc|meu plano t[aá] ativo|quantos dias de plano|dias restantes do plano|validade do plano)/i.test(lowerText);

    if (ehPerguntaVencimento) {
      const msgVencimento = gerarMensagemVencimentoPlano({
        nomeUsuario,
        nomeLoja,
        planoTipo: usuarioResolvido?.planoTipo,
        planoStatus: usuarioResolvido?.planoStatus,
        dataVencimentoFormatada: usuarioResolvido?.dataVencimento ? formatarDataSegura(usuarioResolvido.dataVencimento) : undefined,
        diasRestantes: usuarioResolvido?.diasRestantes,
        papelUsuario,
      });

      await enviarMensagemWhatsApp(instanceName, targetDestination, msgVencimento);
      return NextResponse.json({ status: 'ok', message: 'Informações de vencimento enviadas.' }, { status: 200 });
    }

    // ── 5. COMANDO: !vender [identificador] [valor] [comprador?] ──
    if (lowerText.startsWith('!vender')) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para executar este comando, contate o suporte");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }

      const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!perm.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Este comando é restrito à equipe autorizada da loja.');
        return NextResponse.json({ status: 'error', message: 'Acesso negado' }, { status: 200 });
      }

      const partes = textContent.trim().split(/\s+/);
      if (partes.length < 3) {
        const msgErro = `⚠️ *Formato de venda incompleto!*\nUse: *!vender [IMEI ou ID] [Valor] [Nome do Cliente (opcional)]*\nExemplo: *!vender 356829104829102 2800 Lucas*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgErro);
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      const termoBusca = partes[1].trim();
      const valorNum = parseFloat(partes[2].replace(/[^\d.,]/g, '').replace(',', '.'));
      const compradorNome = partes.slice(3).join(' ').trim() || pushName || 'Cliente WhatsApp';

      if (isNaN(valorNum) || valorNum <= 0) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, `⚠️ Valor numérico inválido: "${partes[2]}". Digite um valor válido.`);
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      const qApar = supabase.from('aparelhos').select('*').eq('loja_id', lojaId);

      // `id` é uuid: comparar com um IMEI derrubava a consulta e o aparelho nunca era achado.
      const filtrosVenda = [`imei.eq.${termoBusca}`, `imei.ilike.%${termoBusca}%`, `codigo.eq.${termoBusca}`];
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(termoBusca)) filtrosVenda.push(`id.eq.${termoBusca}`);
      const { data: aparelhos } = await qApar.or(filtrosVenda.join(',')).limit(5);

      // O mesmo IMEI pode ter um registro antigo já vendido: o que está no estoque vem primeiro.
      const aparelho = aparelhos?.find((a) => estaNoEstoque(a)) || aparelhos?.[0];

      if (!aparelho) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, `❌ Não encontrei nenhum aparelho com o código ou IMEI "${termoBusca}". Verifique se o identificador está correto!`);
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      if (!estaNoEstoque(aparelho)) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, `⚠️ O aparelho *${aparelho.modelo}* (IMEI: ${aparelho.imei}) já consta como ${aparelho.status === 'baixado' ? 'baixado' : 'vendido'} no sistema!`);
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      // Checagem de limite de aprovação manual da loja
      const { data: lojaRow } = await supabase
        .from('lojas')
        .select('configuracoes')
        .eq('id', lojaId)
        .maybeSingle();

      const limiteAprovacao = Number((lojaRow?.configuracoes as any)?.limite_aprovacao_manual || 0);

      if (limiteAprovacao > 0 && valorNum > limiteAprovacao) {
        try {
          await supabase.from('acoes_pendentes_aprovacao').insert({
            loja_id: lojaId,
            tipo: 'venda',
            payload: {
              aparelho_id: aparelho.id,
              termoBusca,
              modelo: aparelho.modelo,
              marca: aparelho.marca,
              capacidade: aparelho.capacidade,
              imei: aparelho.imei,
              valor: valorNum,
              compradorNome,
              pushName,
              authorPhone,
              targetDestination,
              instanceName,
            },
            status: 'pendente',
            criado_por_telefone: authorPhone,
            criado_em: new Date().toISOString(),
          });
        } catch (penErr) {
          console.error('Erro ao inserir acoes_pendentes_aprovacao:', penErr);
        }

        try {
          await supabase.from('logs_sistema').insert({
            loja_id: lojaId,
            tipo_evento: 'aprovacao_pendente',
            acao: `Venda retida para aprovação: ${aparelho.modelo}`,
            detalhes: `Venda no valor de R$ ${valorNum.toFixed(2)} acima do limite de confirmação automática (R$ ${limiteAprovacao.toFixed(2)}).`,
            ator_telefone: authorPhone,
            ator_papel: perm.papel,
            valor_anterior: { status: aparelho.status, condicao: aparelho.condicao },
            valor_novo: { status: 'pendente_aprovacao', valor: valorNum, limite: limiteAprovacao },
            created_at: new Date().toISOString(),
          });
        } catch (logErr) {
          console.warn('Falha silenciosa ao registrar log_sistema:', logErr);
        }

        const msgRetida = `⚠️ *VENDA RETIDA PARA APROVAÇÃO MANUAL*

📱 *Aparelho:* ${aparelho.marca} ${aparelho.modelo} (${aparelho.capacidade || 'N/A'})
🔢 *IMEI:* \`${aparelho.imei || termoBusca}\`
💰 *Valor:* R$ ${valorNum.toFixed(2).replace('.', ',')}
👤 *Comprador:* ${compradorNome}

🔒 Este valor ultrapassa o limite de confirmação automática configurado na loja (R$ ${limiteAprovacao.toFixed(2).replace('.', ',')}).
A venda foi enviada para validação de um administrador no painel!`;

        await enviarMensagemWhatsApp(instanceName, targetDestination, msgRetida);
        return NextResponse.json({ status: 'ok', message: 'Venda pendente de aprovação manual.' }, { status: 200 });
      }

      // Venda e baixa numa transação só: sem venda sem baixa nem baixa sem venda, e dois
      // pedidos simultâneos não vendem o mesmo aparelho.
      const custoNum = Number(aparelho.custo || aparelho.precoCusto || custoEfetivo(aparelho) || 0);
      const lucroNum = valorNum - custoNum;
      const margemPercent = custoNum > 0 ? ((lucroNum / custoNum) * 100).toFixed(1) : '100';

      try {
        await registrarVendaAtomica(supabase, {
          venda: {
            loja_id: lojaId,
            clienteNome: compradorNome,
            vendedor: await vendedorDaVendaBot(supabase, lojaId, { remetente: `WhatsApp (${pushName})` }),
            tipoEntrega: 'Varejo',
            valor: valorNum,
            custo: custoNum,
            lucro: lucroNum,
            percentualLucro: parseFloat(margemPercent) || 0,
            dataPagamento: new Date().toISOString(),
            status: 'pago',
            metodo: 'pix',
            valorPago: valorNum,
            saldoDevedor: 0,
            descricao: `Venda via WhatsApp: ${aparelho.marca} ${aparelho.modelo}`,
            garantia: '3 Meses (Garantia Legal)',
            descontoTotal: 0,
            itens: [
              {
                id: Date.now().toString(),
                aparelhoId: aparelho.id,
                descricao: `${aparelho.marca} ${aparelho.modelo} (${aparelho.capacidade || 'N/A'}) - IMEI: ${aparelho.imei || termoBusca}`,
                quantidade: 1,
                valorInterno: custoNum,
                valorExibir: valorNum,
                desconto: 0,
                tipoDesconto: 'R$',
                total: valorNum,
                observacao: `Venda balcão via WhatsApp para ${compradorNome}`,
              },
            ],
            pagamentos: [
              {
                id: Date.now().toString(),
                metodo: 'pix',
                valor: valorNum,
                parcelas: 1,
              },
            ],
          },
          aparelhoIds: [aparelho.id],
          camposAparelho: { [aparelho.id]: { cliente: compradorNome } },
          origem: 'bot_whatsapp',
          usuarioNome: nomeUsuario || pushName,
          observacao: `Venda via WhatsApp para ${compradorNome} por R$ ${valorNum.toFixed(2)}`,
        });
      } catch (erroVenda) {
        console.error('❌ Venda via !vender não foi gravada:', erroVenda);
        const mensagemVenda =
          erroVenda instanceof ErroVenda && erroVenda.codigo === 'fora_do_estoque'
            ? `⚠️ O aparelho *${aparelho.modelo}* (IMEI: ${aparelho.imei}) já saiu do estoque. A venda não foi registrada.`
            : `❌ Não consegui registrar a venda do *${aparelho.modelo}* (${erroVenda instanceof Error ? erroVenda.message : 'erro no banco'}). Nada foi alterado.`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, mensagemVenda);
        return NextResponse.json({ status: 'error', message: 'Falha ao registrar a venda.' }, { status: 200 });
      }

      // 3. Log de auditoria estruturado
      try {
        await supabase.from('logs_sistema').insert({
          loja_id: lojaId,
          tipo_evento: 'venda',
          acao: `Venda WhatsApp: ${aparelho.modelo}`,
          detalhes: `Aparelho ${aparelho.modelo} (IMEI ${aparelho.imei}) vendido para ${compradorNome} por R$ ${valorNum.toFixed(2)}`,
          ator_telefone: authorPhone,
          ator_papel: perm.papel,
          valor_anterior: {
            status: aparelho.status,
            condicao: aparelho.condicao,
            comprador: aparelho.comprador,
            precoVenda: aparelho.precoVenda,
          },
          valor_novo: {
            status: 'vendido',
            ativo: false,
            comprador: compradorNome,
            precoVenda: valorNum,
          },
          created_at: new Date().toISOString(),
        });
      } catch (logErr) {
        console.warn('Falha silenciosa ao registrar log_sistema:', logErr);
      }

      const respVenda = `🎉 *VENDA REGISTRADA COM SUCESSO!*

📱 *Aparelho:* ${aparelho.marca} ${aparelho.modelo} (${aparelho.capacidade || 'N/A'})
🔢 *IMEI:* \`${aparelho.imei || termoBusca}\`
👤 *Comprador:* ${compradorNome}
💰 *Valor Final:* R$ ${valorNum.toFixed(2).replace('.', ',')}
📦 *Status:* Baixado do estoque oficial!

Os relatórios de vendas e auditoria da loja já foram atualizados. 🚀`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, respVenda);
      return NextResponse.json({ status: 'ok', message: 'Venda registrada via WhatsApp.' }, { status: 200 });
    }

    // ── 6. COMANDO: !cadastrar [modelo] [capacidade] [imei] [preco] ──
    if (lowerText.startsWith('!cadastrar')) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para executar este comando, contate o suporte");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }

      const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!perm.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Este comando é restrito à equipe autorizada da loja.');
        return NextResponse.json({ status: 'error', message: 'Acesso negado' }, { status: 200 });
      }

      const partes = textContent.trim().split(/\s+/);
      if (partes.length < 3) {
        const msgErro = `⚠️ *Formato de cadastro incompleto!*\nUse: *!cadastrar [Modelo] [Capacidade] [IMEI] [Preço]*\nExemplo: *!cadastrar POCO F8 Pro 512GB 868972083436361* ou *!cadastrar iPhone 13 128GB 356829104829102 2800*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgErro);
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      // Extração robusta dos parâmetros de !cadastrar
      let imeiCad = '';
      let precoCad = 0;
      let capCad = '128GB';
      let capEncontrada = false;

      const tokens = partes.slice(1); // descarta "!cadastrar"
      const tokensModelo: string[] = [];

      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const apenasDigitos = tok.replace(/\D/g, '');

        // Token de Capacidade (ex: 64GB, 128GB, 256GB, 512GB, 1TB)
        if (/^\d+\s*(?:gb|tb)$/i.test(tok) && !capEncontrada) {
          capCad = tok.toUpperCase();
          capEncontrada = true;
          continue;
        }

        // Token de IMEI: qualquer sequência de 10 a 18 dígitos numéricos é SEMPRE IMEI, nunca preço!
        if (apenasDigitos.length >= 10 && apenasDigitos.length <= 18) {
          if (!imeiCad) {
            imeiCad = apenasDigitos;
          }
          continue;
        }

        // Token de Preço: valor razoável (< 50.000) com formatação monetária ou se for o último token
        const limpoPreco = tok.replace(/[^\d.,]/g, '').replace(',', '.');
        const numPreco = parseFloat(limpoPreco);
        if (
          !isNaN(numPreco) &&
          numPreco > 0 &&
          numPreco < 50000 &&
          apenasDigitos.length < 7 &&
          (tok.toLowerCase().includes('r$') || i === tokens.length - 1) &&
          precoCad === 0
        ) {
          precoCad = numPreco;
          continue;
        }

        tokensModelo.push(tok);
      }

      let modeloCad = tokensModelo.join(' ').trim() || 'Smartphone';
      modeloCad = limparNomeModelo(modeloCad);

      // Marca inteligente baseada no modelo
      let marcaCad = 'Smartphone';
      const modUpper = modeloCad.toUpperCase();
      if (modUpper.includes('IPHONE') || modUpper.includes('APPLE')) {
        marcaCad = 'Apple';
      } else if (modUpper.includes('POCO') || modUpper.includes('REDMI') || modUpper.includes('XIAOMI')) {
        marcaCad = 'Xiaomi';
      } else if (modUpper.includes('SAMSUNG') || modUpper.includes('GALAXY')) {
        marcaCad = 'Samsung';
      } else if (modUpper.includes('MOTOROLA') || modUpper.includes('MOTO')) {
        marcaCad = 'Motorola';
      } else if (modUpper.includes('REALME')) {
        marcaCad = 'Realme';
      }

      const novoAparelho = {
        loja_id: lojaId,
        marca: marcaCad,
        modelo: modeloCad,
        capacidade: capCad,
        imei: imeiCad || null,
        preco: precoCad > 0 ? precoCad : 0,
        condicao: 'seminovo',
        status: 'disponivel',
        ativo: true,
        dataCadastro: new Date().toISOString(),
        observacoes: null,
      };

      // estoque-guard: auditado
      const { data: inserido, error: errCad } = await supabase.from('aparelhos').insert(novoAparelho).select().single();

      if (errCad) {
        console.error('❌ Erro ao cadastrar aparelho via WhatsApp:', errCad);
        await enviarMensagemWhatsApp(instanceName, targetDestination, `❌ Erro ao cadastrar aparelho: ${errCad.message}`);
        return NextResponse.json({ status: 'error' }, { status: 500 });
      }

      const entradaCad = await registrarEntradaEstoque(supabase, {
        aparelhos: inserido ? [inserido] : [],
        origem: 'bot_whatsapp',
        lojaId,
        usuarioNome: nomeUsuario || pushName,
        observacao: 'Cadastro via WhatsApp (!cadastrar)',
      });
      if (!entradaCad.auditoriaRegistrada) {
        console.warn('[Estoque] Aparelho cadastrado via !cadastrar sem auditoria completa:', entradaCad.erroAuditoria);
      }

      try {
        await supabase.from('logs_sistema').insert({
          loja_id: lojaId,
          tipo_evento: 'estoque',
          acao: `Entrada via WhatsApp: ${modeloCad}`,
          detalhes: `Aparelho ${modeloCad} (${capCad}) cadastrado por ${pushName} (${authorPhone})`,
          ator_telefone: authorPhone,
          ator_papel: perm.papel,
          valor_anterior: null,
          valor_novo: {
            id: inserido?.id,
            modelo: modeloCad,
            capacidade: capCad,
            imei: imeiCad,
            preco: precoCad,
          },
          created_at: new Date().toISOString(),
        });
      } catch (logErr) {
        console.warn('Falha silenciosa no log_sistema:', logErr);
      }

      const respCad = `✅ *NOVO APARELHO CADASTRADO NO ESTOQUE!*

📱 *Modelo:* ${modeloCad}
💾 *Capacidade:* ${capCad}
🔢 *IMEI:* \`${imeiCad || 'Não informado'}\`
💵 *Preço de Venda:* ${precoCad > 0 ? `R$ ${precoCad.toFixed(2).replace('.', ',')}` : 'A definir'}
📦 *Status:* 🟢 Disponível para venda

ID do Sistema: \`${inserido?.id?.slice(0, 8) || 'Criado'}\` ✨`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, respCad);
      return NextResponse.json({ status: 'ok', message: 'Aparelho cadastrado com sucesso.' }, { status: 200 });
    }

    // ── 7. COMANDO: !preco [identificador] [novo_valor] ──
    if (lowerText.startsWith('!preco') || lowerText.startsWith('!preço')) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para executar este comando, contate o suporte");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }

      const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!perm.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Este comando é restrito à equipe autorizada da loja.');
        return NextResponse.json({ status: 'error', message: 'Acesso negado' }, { status: 200 });
      }

      const partes = textContent.trim().split(/\s+/);
      if (partes.length < 3) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, `⚠️ Use: *!preco [IMEI ou Código] [Novo Valor]*\nExemplo: *!preco 356829104829102 2750*`);
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      const ident = partes[1].trim();
      const novoValor = parseFloat(partes[2].replace(/[^\d.,]/g, '').replace(',', '.'));

      if (isNaN(novoValor) || novoValor <= 0) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, `⚠️ Valor numérico inválido: "${partes[2]}".`);
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      const qP = supabase.from('aparelhos').select('*').eq('loja_id', lojaId);

      const filtrosPreco = [`imei.eq.${ident}`, `imei.ilike.%${ident}%`, `codigo.eq.${ident}`];
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ident)) filtrosPreco.push(`id.eq.${ident}`);
      const { data: apars } = await qP.or(filtrosPreco.join(',')).limit(5);

      const apar = apars?.find((a) => estaNoEstoque(a)) || apars?.[0];

      if (!apar) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, `❌ Aparelho não encontrado para o identificador "${ident}".`);
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      // estoque-guard: sem-ciclo
      await supabase.from('aparelhos').update({ preco: novoValor }).eq('id', apar.id);

      try {
        await supabase.from('logs_sistema').insert({
          loja_id: lojaId,
          tipo_evento: 'estoque',
          acao: `Preço alterado: ${apar.modelo}`,
          detalhes: `Preço de ${apar.modelo} alterado de R$ ${apar.preco} para R$ ${novoValor} via WhatsApp por ${pushName} (${authorPhone})`,
          ator_telefone: authorPhone,
          ator_papel: perm.papel,
          valor_anterior: { preco: apar.preco },
          valor_novo: { preco: novoValor },
          created_at: new Date().toISOString(),
        });
      } catch (logErr) {
        console.warn('Falha silenciosa no log_sistema:', logErr);
      }

      const respPreco = `✅ *PREÇO ATUALIZADO COM SUCESSO!*

📱 *Aparelho:* ${apar.modelo} (${apar.capacidade || ''})
💵 *Novo Preço de Varejo:* R$ ${novoValor.toFixed(2).replace('.', ',')}
🔢 *IMEI:* \`${apar.imei || ident}\``;

      await enviarMensagemWhatsApp(instanceName, targetDestination, respPreco);
      return NextResponse.json({ status: 'ok', message: 'Preço atualizado via WhatsApp.' }, { status: 200 });
    }

    // ── 8. LISTA DE PREÇOS DE FORNECEDOR ──
    const isListaPrecos =
      !isGroup &&
      (textContent.includes('📲') ||
        textContent.includes('📱') ||
        (textContent.split('\n').length > 4 && /iPhone\s*\d+/i.test(textContent)));

    if (isListaPrecos) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para executar este comando, contate o suporte");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }

      const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!perm.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Este comando é restrito à equipe autorizada da loja.');
        return NextResponse.json({ status: 'error', message: 'Acesso negado' }, { status: 200 });
      }

      const lines = textContent.split('\n');
      const totalProcessados = await processarListaPrecos(lines, pushName, lojaId);

      if (totalProcessados > 0) {
        const respostaLista = `🚀 *Phone Center Auto-Bot*\n\nRecebemos sua lista! Processamos *${totalProcessados} modelos* e atualizamos o estoque da loja automaticamente.\n\nObrigado! ✅`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, respostaLista);
        return NextResponse.json({ status: 'ok', message: `Lista processada: ${totalProcessados} modelos.` }, { status: 200 });
      }
    }

    // ── 9. COMANDO: !plano e !assinatura ──
    if (lowerText.startsWith('!plano') || lowerText.startsWith('!assinatura') || lowerText === 'plano' || lowerText === 'assinatura') {
      const resolvedLojaId = lojaId || (await resolverLojaId(instanceName));
      if (!resolvedLojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '❌ Nenhuma loja encontrada vinculada a esta sessão do WhatsApp.');
        return NextResponse.json({ status: 'error', message: 'Loja não encontrada' }, { status: 200 });
      }

      const perm = await verificarPermissaoWhatsApp(resolvedLojaId, authorPhone, ['owner', 'staff']);
      if (!perm.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Este comando é restrito à equipe autorizada da loja.');
        return NextResponse.json({ status: 'error', message: 'Acesso negado' }, { status: 200 });
      }

      const { data: loja } = await supabase
        .from('lojas')
        .select('*')
        .eq('id', resolvedLojaId)
        .maybeSingle();

      if (!loja) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '❌ Informações da loja não localizadas.');
        return NextResponse.json({ status: 'error', message: 'Loja não encontrada' }, { status: 200 });
      }

      // 1. Calcular dias restantes e status
      let diasRestantes = 0;
      let dataVencimentoFmt = 'Não definida';
      let isVencido = false;

      if (loja.data_vencimento) {
        const parts = String(loja.data_vencimento).split('T')[0].split('-');
        if (parts.length === 3) {
          const year = parseInt(parts[0], 10);
          const month = parseInt(parts[1], 10) - 1;
          const day = parseInt(parts[2], 10);
          const venc = new Date(year, month, day, 23, 59, 59, 999);
          const diffTime = venc.getTime() - Date.now();
          diasRestantes = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          dataVencimentoFmt = `${String(day).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}/${year}`;
          isVencido = diasRestantes <= 0;
        }
      }

      const valorMensalBase = Number(loja.valor_mensalidade || 99.90);
      const valorDiaria = valorMensalBase / 30;

      // 2. Se for apenas consulta (!plano ou !assinatura sem intenção explícita de pagar)
      const querPagar = lowerText.includes('pagar') || lowerText.includes('renovar') || lowerText.includes('pix');
      if (!querPagar) {
        let label1Mes = `R$ ${valorMensalBase.toFixed(2).replace('.', ',')} (30 dias)`;
        if (diasRestantes > 0 && diasRestantes < 30 && (loja.plano_status === 'ativo' || !loja.plano_status)) {
          const diasFaltantes = 30 - diasRestantes;
          const valorParcial = Math.max(1.00, Number((diasFaltantes * valorDiaria).toFixed(2)));
          label1Mes = `R$ ${valorParcial.toFixed(2).replace('.', ',')} (Proporcional: ${diasFaltantes} dias p/ completar 30 dias)`;
        }

        const v3Meses = (valorMensalBase * 3).toFixed(2).replace('.', ',');
        const v6Meses = (valorMensalBase * 6).toFixed(2).replace('.', ',');
        const v1Ano = (valorMensalBase * 12).toFixed(2).replace('.', ',');

        const statusTexto = isVencido 
          ? `🔴 *Vencido* (Vencido há ${Math.abs(diasRestantes)} dias)` 
          : `🟢 *Ativo* (Restam ${diasRestantes} dias)`;

        const msgMenuPlano = `📋 *ASSINATURA - ${loja.nome || 'SISTEMA'}*\n\n` +
          `• *Status*: ${statusTexto}\n` +
          `• *Vencimento*: ${dataVencimentoFmt}\n` +
          `• *Mensalidade Base*: R$ ${valorMensalBase.toFixed(2).replace('.', ',')}/mês\n\n` +
          `💡 *Deseja renovar ou adiantar sua assinatura?*\n` +
          `Envie um dos comandos abaixo para gerar o PIX imediato:\n\n` +
          `👉 *!plano pagar*\n` +
          `_${label1Mes}_\n\n` +
          `👉 *!plano pagar 3 meses*\n` +
          `_3 Meses (+90 dias): R$ ${v3Meses}_\n\n` +
          `👉 *!plano pagar 6 meses*\n` +
          `_6 Meses (+180 dias): R$ ${v6Meses}_\n\n` +
          `👉 *!plano pagar 1 ano*\n` +
          `_1 Ano (+365 dias): R$ ${v1Ano}_\n\n` +
          `_⚡ O PIX gerado possui validade de 5 minutos com Copia e Cola e imagem do QR Code._`;

        await enviarMensagemWhatsApp(instanceName, targetDestination, msgMenuPlano);
        return NextResponse.json({ status: 'ok', message: 'Menu de planos enviado.' }, { status: 200 });
      }

      // 3. Se solicitou pagamento (!plano pagar ...)
      let diasAdicionar = 30;
      let valorFinal = valorMensalBase;
      let labelPeriodo = '1 Mês';

      if (lowerText.includes('1 ano') || lowerText.includes('12 meses') || lowerText.includes('ano') || lowerText.includes('anual')) {
        diasAdicionar = 365;
        valorFinal = Number((valorMensalBase * 12).toFixed(2));
        labelPeriodo = '1 Ano (+365 dias)';
      } else if (lowerText.includes('6 meses') || lowerText.includes('semestral')) {
        diasAdicionar = 180;
        valorFinal = Number((valorMensalBase * 6).toFixed(2));
        labelPeriodo = '6 Meses (+180 dias)';
      } else if (lowerText.includes('3 meses') || lowerText.includes('trimestral')) {
        diasAdicionar = 90;
        valorFinal = Number((valorMensalBase * 3).toFixed(2));
        labelPeriodo = '3 Meses (+90 dias)';
      } else {
        // 1 Mês (aplica proporcionalidade se estiver ativo com dias restantes < 30)
        if (diasRestantes > 0 && diasRestantes < 30 && (loja.plano_status === 'ativo' || !loja.plano_status)) {
          const diasFaltantes = 30 - diasRestantes;
          valorFinal = Math.max(1.00, Number((diasFaltantes * valorDiaria).toFixed(2)));
          diasAdicionar = diasFaltantes;
          labelPeriodo = `Renovação Proporcional (${diasFaltantes} dias)`;
        } else {
          valorFinal = valorMensalBase;
          diasAdicionar = 30;
          labelPeriodo = '1 Mês (+30 dias)';
        }
      }

      // Buscar Access Token Mercado Pago da plataforma (conta central do dono da plataforma)
      const tokenMercadoPago = process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim();

      if (!tokenMercadoPago) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '❌ O Mercado Pago ainda não está configurado no sistema. Contate o suporte.');
        return NextResponse.json({ status: 'error', message: 'Token Mercado Pago não configurado' }, { status: 200 });
      }

      // Gerar PIX no Mercado Pago com expiração em 5 minutos
      const payerEmail = (loja.email && loja.email.includes('@')) ? loja.email.trim() : 'financeiro@painelcelular.com.br';
      const payerName = (loja.nome || pushName || 'Cliente').trim().slice(0, 30);
      const expiraEm5Min = new Date(Date.now() + 5 * 60 * 1000).toISOString();

      try {
        const mpResponse = await fetch('https://api.mercadopago.com/v1/payments', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${tokenMercadoPago}`,
            'Content-Type': 'application/json',
            'X-Idempotency-Key': `${loja.id}-${Date.now()}`,
          },
          body: JSON.stringify({
            transaction_amount: Number(valorFinal.toFixed(2)),
            description: `Assinatura ${labelPeriodo} - ${(loja.nome || 'Loja').slice(0, 30)}`,
            payment_method_id: 'pix',
            date_of_expiration: expiraEm5Min,
            payer: {
              email: payerEmail,
              first_name: payerName,
            },
            external_reference: loja.id,
          }),
        });

        const mpData = await mpResponse.json().catch(() => ({}));

        if (!mpResponse.ok || !mpData.point_of_interaction?.transaction_data) {
          const erroMp = mpData.message || mpData.cause?.[0]?.description || 'Erro ao comunicar com Mercado Pago';
          await enviarMensagemWhatsApp(instanceName, targetDestination, `❌ Falha ao gerar PIX no Mercado Pago: ${erroMp}`);
          return NextResponse.json({ status: 'error', message: erroMp }, { status: 200 });
        }

        const txData = mpData.point_of_interaction.transaction_data;
        const paymentId = String(mpData.id);
        const qrCode = txData.qr_code;
        const qrCodeBase64 = txData.qr_code_base64;

        // Registrar no histórico de pagamentos com rastreamento completo
        await supabase.from('historico_pagamentos_planos').insert({
          loja_id: loja.id,
          valor: valorFinal,
          status: 'pendente',
          mp_payment_id: paymentId,
          qr_code: qrCode,
          qr_code_base64: qrCodeBase64,
          observacao: `PIX WhatsApp | Periodo: ${labelPeriodo} | Dias: ${diasAdicionar} | Destino: ${targetDestination} | Instancia: ${instanceName}`,
        });

        // 1. Enviar mensagem de texto com instruções e Copia e Cola
        const msgTextoPix = `💳 *PIX DE ASSINATURA GERADO!* 💳\n\n` +
          `📌 *Plano*: ${labelPeriodo}\n` +
          `💰 *Valor*: R$ ${valorFinal.toFixed(2).replace('.', ',')}\n` +
          `⏳ *Validade*: 5 minutos\n\n` +
          `👇 *PIX Copia e Cola (toque para copiar):*`;

        await enviarMensagemWhatsApp(instanceName, targetDestination, msgTextoPix);
        await enviarMensagemWhatsApp(instanceName, targetDestination, qrCode);

        // 2. Enviar QR Code visual em imagem
        const qrMedia = qrCodeBase64
          ? `data:image/png;base64,${qrCodeBase64}`
          : `https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(qrCode)}`;

        await enviarImagemWhatsApp(
          instanceName,
          targetDestination,
          qrMedia,
          `📱 *QR Code PIX*\nEscaneie no app do seu banco para pagar R$ ${valorFinal.toFixed(2).replace('.', ',')}.\nValidade: 5 minutos.`
        );

        // 3. Monitoramento em background do ciclo de vida de 5 minutos
        after(async () => {
          await monitorarCicloVidaPix({
            paymentId,
            lojaId: loja.id,
            diasAdicionar,
            valorFinal,
            instanceName,
            targetDestination,
            tokenMercadoPago,
          });
        });

        return NextResponse.json({ status: 'ok', message: 'PIX gerado e enviado com sucesso.' }, { status: 200 });
      } catch (mpErr: any) {
        console.error('Erro na requisição ao Mercado Pago:', mpErr);
        await enviarMensagemWhatsApp(instanceName, targetDestination, `❌ Falha ao conectar ao Mercado Pago: ${mpErr?.message || 'Erro de rede'}`);
        return NextResponse.json({ status: 'error', message: mpErr?.message }, { status: 200 });
      }
    }

    // ── 10. COMANDO: !estoque, !lista, !lista atacado e !estoque completo ──
    const modoListaEstoque = detectarComandoListaEstoque(lowerText);
    if (modoListaEstoque) {
      const resolvedLojaId = lojaId || (await resolverLojaId(instanceName));
      if (!resolvedLojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para executar este comando, contate o suporte");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }
      const isAtacado = modoListaEstoque === 'atacado';
      const isCompleto = modoListaEstoque === 'completo';

      const { data: loja } = await supabase
        .from('lojas')
        .select('*')
        .eq('id', resolvedLojaId)
        .maybeSingle();

      const isLucas = await verificarSeLojaLucasImports(resolvedLojaId, instanceName);

      // Em grupos: se NÃO for a Lucas Imports, apenas o próprio cliente/dono da loja pode disparar o comando !estoque / !lista atacado
      if (isGroup && !isLucas) {
        const lojaTelefone = (loja?.telefone || '').replace(/\D/g, '');

        const isDono = ehModeradorMaster || (lojaTelefone && participantPhone && (lojaTelefone.endsWith(participantPhone.slice(-8)) || participantPhone.endsWith(lojaTelefone.slice(-8))));

        if (!isDono && lojaTelefone && lojaTelefone !== 'Não informado') {
          console.log(`[Segurança Multi-Tenant] Comando !estoque em grupo ignorado: ${participantPhone} não é o dono da loja ${loja?.nome}.`);
          return NextResponse.json({ status: 'ok', message: 'Comando em grupo restrito ao dono da loja.' }, { status: 200 });
        }
      }

      // Consulta paginada de todos os aparelhos não-inativos da loja (inclui status/ativo NULL
      // que .eq('ativo', true) e .not('status', 'in', ...) descartavam no PostgreSQL).
      const aparelhosBrutos = await buscarTodasPaginas<any>((de, ate) =>
        supabase
          .from('aparelhos')
          .select('*')
          .eq('loja_id', resolvedLojaId)
          .or('ativo.is.null,ativo.eq.true')
          .order('id')
          .range(de, ate)
      );
      // estaNoEstoque descarta vendido, baixado, cliente e o legado com condicao='vendido'.
      const aparelhos = (aparelhosBrutos || []).filter(estaNoEstoque);

      if (!aparelhos || aparelhos.length === 0) {
        const nomeLoja = (loja?.nome || 'PHONE CENTER').trim().toUpperCase();
        const tituloVazio = isAtacado
          ? `📦 *ESTOQUE ATACADO - ${nomeLoja}*`
          : `📋 *ESTOQUE - ${nomeLoja}*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, `${tituloVazio}\n\nNenhum aparelho disponível em estoque no momento.`);
        return NextResponse.json({ status: 'ok', message: 'Estoque vazio.' }, { status: 200 });
      }

      // Cofres só entram na lista interna (!estoque e !estoque completo); a de atacado vai para
      // o cliente e não mostra onde o aparelho está guardado. Loja sem a tabela segue sem cofres.
      let cofresDaLoja: Array<{ id: string; nome: string; ordem?: number | null; ativo?: boolean | null }> = [];
      if (!isAtacado) {
        const { data: cofres, error: erroCofres } = await supabase
          .from('estoque_cofres')
          .select('id, nome, ordem, ativo')
          .eq('loja_id', resolvedLojaId);
        if (!erroCofres) cofresDaLoja = cofres || [];
      }

      const mensagemBase = gerarListaEstoqueWhatsApp(aparelhos, {
        cofres: cofresDaLoja,
        modoAtacado: isAtacado || isCompleto,
        incluirCodigo: !isAtacado,
        incluirManutencao: isCompleto,
        mostrarQuantidade: !isAtacado,
        nomeLoja: loja?.nome || 'PHONE CENTER',
      });

      const rodape = isAtacado
        ? ''
        : isCompleto
          ? `\n\n💡 _Para vender um aparelho envie:_ *!vender [CÓDIGO/IMEI] [VALOR]*`
          : `\n\n💡 _Para lista de atacado envie:_ *!lista atacado*`;

      const mensagemEstoque = mensagemBase + rodape;
      await enviarMensagemWhatsApp(instanceName, targetDestination, mensagemEstoque);
      return NextResponse.json({ status: 'ok', message: `Estoque enviado (${aparelhos.length} itens, modo=${modoListaEstoque}).` }, { status: 200 });
    }

    // ── 10.1. COMANDO: !buscar [modelo / termo] ──
    if (/^!\s*busc(?:ar|a)\b/i.test(lowerText)) {
      const resolvedLojaId = lojaId || (await resolverLojaId(instanceName));
      if (!resolvedLojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para executar este comando, contate o suporte");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }

      const { data: loja } = await supabase
        .from('lojas')
        .select('*')
        .eq('id', resolvedLojaId)
        .maybeSingle();

      const nomeLojaExibicao = (loja?.nome || 'PHONE CENTER').trim().toUpperCase();

      // Extrai o termo pesquisado após "!buscar" ou "!busca"
      const termoBusca = textContent.replace(/^!\s*(?:buscar|busca)\s*/i, '').trim();

      if (!termoBusca || termoBusca.toLowerCase() === 'ajuda') {
        const msgAjudaBusca = `🔍 *Busca Rápida de Aparelhos — ${nomeLojaExibicao}*

Envie o modelo que deseja consultar no estoque:
• *!buscar 15 pro max* (ou *!buscar 15pm*)
• *!buscar 15 pro* (ou *!buscar 15p*)
• *!buscar 13 128gb*
• *!buscar 14 plus azul*
• *!buscar 12 mini*
• *!buscar xr*

💡 O comando filtra por modelo, capacidade e cor em tempo real!`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgAjudaBusca);
        return NextResponse.json({ status: 'ok', message: 'Ajuda de busca enviada.' }, { status: 200 });
      }

      // Consulta estoque ativo da loja (paginado e sem perder status/ativo NULL)
      let aparelhosBrutos: any[] = [];
      let errEstoque: unknown = null;
      try {
        aparelhosBrutos = await buscarTodasPaginas<any>((de, ate) =>
          supabase
            .from('aparelhos')
            .select('id, marca, modelo, capacidade, cor, preco, preco_atacado, precoAtacado, saude_bateria, imei, codigo, status, condicao, ativo')
            .eq('loja_id', resolvedLojaId)
            .or('ativo.is.null,ativo.eq.true')
            .order('id')
            .range(de, ate)
        );
      } catch (err) {
        errEstoque = err;
      }
      // estaNoEstoque também descarta o legado com condicao='vendido'.
      const aparelhos = (aparelhosBrutos || []).filter(estaNoEstoque);

      if (errEstoque || !aparelhos || aparelhos.length === 0) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          `🔍 *BUSCA DE APARELHOS - ${nomeLojaExibicao}*\n\nNenhum aparelho disponível em estoque no momento.`
        );
        return NextResponse.json({ status: 'ok', message: 'Estoque vazio.' }, { status: 200 });
      }

      // Parser inteligente de modelo de iPhone
      const IPHONE_REGEX = /(?:iphone\s*|ip\s*)?(16e|17e|18e|20|1[1-9]|xr|xs|se)\s*(pro\s*max|promax|pmax|pmx|p\s*max|pm|pro\b|p\b|plus|\+|air|mini)?/i;
      const modeloMatch = termoBusca.match(IPHONE_REGEX);

      let aparelhosFiltrados: any[] = [];
      let modeloIdentificado = '';

      if (modeloMatch) {
        const termoNumero = modeloMatch[1].toUpperCase();
        const sufRaw = (modeloMatch[2] || '').toLowerCase().replace(/\s+/g, '');

        let variante: 'PRO_MAX' | 'PRO' | 'PLUS' | 'AIR' | 'MINI' | 'BASE_ONLY' | 'QUALQUER' = 'QUALQUER';

        if (['pm', 'promax', 'pmax', 'pmx'].includes(sufRaw)) {
          variante = 'PRO_MAX';
          modeloIdentificado = `iPhone ${termoNumero} Pro Max`;
        } else if (['p', 'pro'].includes(sufRaw)) {
          variante = 'PRO';
          modeloIdentificado = `iPhone ${termoNumero} Pro`;
        } else if (['plus', '+', 'pl'].includes(sufRaw)) {
          variante = 'PLUS';
          modeloIdentificado = `iPhone ${termoNumero} Plus`;
        } else if (sufRaw === 'air') {
          variante = 'AIR';
          modeloIdentificado = `iPhone ${termoNumero} Air`;
        } else if (sufRaw === 'mini') {
          variante = 'MINI';
          modeloIdentificado = `iPhone ${termoNumero} Mini`;
        } else if (!sufRaw) {
          variante = 'BASE_ONLY';
          modeloIdentificado = /^\d+E$/.test(termoNumero) ? `iPhone ${termoNumero.toLowerCase()}` : `iPhone ${termoNumero}`;
        }

        const numLower = termoNumero.toLowerCase();
        const aparelhosDaGeracao = aparelhos.filter((a) => {
          const mod = String(a.modelo || '').toLowerCase();
          return new RegExp(`\\b${numLower}\\b`).test(mod) || mod.includes(`iphone ${numLower}`) || mod.includes(`ip ${numLower}`) || mod.startsWith(numLower);
        });

        if (variante === 'PRO_MAX') {
          aparelhosFiltrados = aparelhosDaGeracao.filter((a) => {
            const mod = String(a.modelo || '').toLowerCase();
            return mod.includes('pro max') || mod.includes('promax') || mod.includes('pmax');
          });
        } else if (variante === 'PRO') {
          aparelhosFiltrados = aparelhosDaGeracao.filter((a) => {
            const mod = String(a.modelo || '').toLowerCase();
            return (mod.includes('pro') || mod.includes(' pro ')) && !mod.includes('max') && !mod.includes('promax');
          });
        } else if (variante === 'PLUS') {
          aparelhosFiltrados = aparelhosDaGeracao.filter((a) => {
            const mod = String(a.modelo || '').toLowerCase();
            return mod.includes('plus') || mod.includes('+');
          });
        } else if (variante === 'AIR') {
          aparelhosFiltrados = aparelhosDaGeracao.filter((a) => {
            const mod = String(a.modelo || '').toLowerCase();
            return mod.includes('air');
          });
        } else if (variante === 'MINI') {
          aparelhosFiltrados = aparelhosDaGeracao.filter((a) => {
            const mod = String(a.modelo || '').toLowerCase();
            return mod.includes('mini');
          });
        } else if (variante === 'BASE_ONLY') {
          aparelhosFiltrados = aparelhosDaGeracao.filter((a) => {
            const mod = String(a.modelo || '').toLowerCase();
            return !mod.includes('pro') && !mod.includes('max') && !mod.includes('plus') && !mod.includes('air') && !mod.includes('mini');
          });
        } else {
          aparelhosFiltrados = aparelhosDaGeracao;
        }

        // Filtro de capacidade
        const capMatch = termoBusca.match(/\b(64|128|256|512|1024|1\s*tb|1\s*tera)\s*(?:gb|gigas|g)?\b/i);
        if (capMatch) {
          const capAlvo = capMatch[1].toLowerCase().replace(/\s+/g, '');
          const porCap = aparelhosFiltrados.filter((a) => String(a.capacidade || '').toLowerCase().includes(capAlvo));
          if (porCap.length > 0) {
            aparelhosFiltrados = porCap;
          }
        }

        // Filtro de cor
        const CORES_KEYWORDS: Record<string, string[]> = {
          preto: ['preto', 'black', 'grafite', 'meia-noite', 'space gray', 'space grey', 'cinza espacial'],
          branco: ['branco', 'white', 'prata', 'silver', 'estelar', 'starlight'],
          azul: ['azul', 'blue', 'sierra', 'ultramarine', 'ultramarino', 'pacífico', 'pacific'],
          roxo: ['roxo', 'purple', 'lilas', 'lilás', 'deep purple'],
          dourado: ['dourado', 'gold', 'ouro'],
          amarelo: ['amarelo', 'yellow'],
          verde: ['verde', 'green', 'teal', 'alpino', 'alpine'],
          vermelho: ['vermelho', 'red', 'product red'],
          rosa: ['rosa', 'pink', 'rose'],
          titanio_natural: ['natural', 'desert', 'deserto', 'titanium', 'titânio', 'cinza', 'gray', 'grey'],
          laranja: ['laranja', 'orange', 'coral']
        };

        let corSolicitada: string[] | null = null;
        for (const [, termos] of Object.entries(CORES_KEYWORDS)) {
          if (termos.some((termo) => new RegExp(`\\b${termo}\\b`, 'i').test(termoBusca))) {
            corSolicitada = termos;
            break;
          }
        }

        if (corSolicitada) {
          const porCor = aparelhosFiltrados.filter((a) => {
            const corAp = String(a.cor || '').toLowerCase();
            return corSolicitada!.some((termo) => corAp.includes(termo));
          });
          if (porCor.length > 0) {
            aparelhosFiltrados = porCor;
          }
        }
      } else {
        // Busca genérica por termos (ex: Xiaomi, Samsung, Motorola ou modelo específico)
        const palavrasChave = termoBusca.toLowerCase().split(/\s+/).filter(Boolean);
        aparelhosFiltrados = aparelhos.filter((a) => {
          const textoAparelho = `${a.marca || ''} ${a.modelo || ''} ${a.capacidade || ''} ${a.cor || ''} ${a.codigo || ''} ${a.imei || ''}`.toLowerCase();
          return palavrasChave.every((p: string) => textoAparelho.includes(p));
        });
        modeloIdentificado = termoBusca;
      }

      if (aparelhosFiltrados.length === 0) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          `🔍 *BUSCA DE APARELHOS - ${nomeLojaExibicao}*\n\n❌ Nenhum aparelho encontrado para: "*${termoBusca}*".\n\n💡 Envie *!estoque* para ver todos os itens disponíveis.`
        );
        return NextResponse.json({ status: 'ok', message: 'Nenhum resultado na busca.' }, { status: 200 });
      }

      // Ordenação e formatação idêntica ao padrão solicitado
      aparelhosFiltrados.sort((a, b) => normalizarModelo(a.modelo).localeCompare(normalizarModelo(b.modelo)));

      let ultimoModelo = '';
      const linhasResultado: string[] = [];

      aparelhosFiltrados.forEach((a) => {
        const modNorm = normalizarModelo(a.modelo);
        if (ultimoModelo && ultimoModelo !== modNorm) {
          linhasResultado.push('');
        }
        ultimoModelo = modNorm;

        const { emoji, nomeCor } = formatarCorEEmoji(a.cor);
        const cap = a.capacidade && a.capacidade !== 'N/A' ? `${a.capacidade}` : '';
        const batVal = a.saude_bateria || (a as any).saudeBateria;
        const batNum = batVal ? String(batVal).replace(/\D/g, '') : '';
        const bat = batNum ? `(${batNum}%)` : '';
        const modCap = [modNorm, cap].filter(Boolean).join(' ');
        const extras = [nomeCor, bat].filter(Boolean).join(' ');
        const cod = a.codigo || (a.imei ? `...${String(a.imei).slice(-4)}` : `#${String(a.id).slice(0, 4)}`);
        const precoAtacadoVal = a.preco_atacado || (a as any).precoAtacado || a.preco;
        const atacadoFmt = precoAtacadoVal ? `R$ ${Number(precoAtacadoVal).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'Consulte';

        linhasResultado.push(`${emoji} ${modCap}${extras ? ` - ${extras}` : ''} | Cód: ${cod} | Atacado: ${atacadoFmt}`.replace(/\s+/g, ' ').trim());
      });

      const cabecalho = `🔍 *BUSCA DE APARELHOS - ${nomeLojaExibicao}*\nTotal encontrado: *${aparelhosFiltrados.length} ${aparelhosFiltrados.length === 1 ? 'aparelho' : 'aparelhos'}*\n\n`;
      const rodape = `\n\n💡 _Para vender um aparelho envie:_ *!vender [CÓDIGO/IMEI] [VALOR]*`;
      const mensagemBusca = cabecalho + linhasResultado.join('\n') + rodape;

      await enviarMensagemWhatsApp(instanceName, targetDestination, mensagemBusca);
      return NextResponse.json({ status: 'ok', message: `Busca respondida (${aparelhosFiltrados.length} itens).` }, { status: 200 });
    }

    // ── 10.2. COMANDO: !modo [teste | padrao | off | status] ──
    if (lowerText.startsWith('!modo')) {
      let isDonoOuMaster = ehModeradorMaster || papelUsuario === 'owner' || Boolean(key.fromMe);

      if (!isDonoOuMaster && lojaId) {
        const permConfig = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner']);
        isDonoOuMaster = permConfig.autorizado;
      }

      if (!isDonoOuMaster) {
        const numeroVisivel = authorPhone || senderPhone || 'desconhecido';
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          `❌ *Acesso Restrito:* alterar o modo de operação do bot é permitido apenas ao dono da loja.\n\n` +
            `📱 Seu número chegou aqui como *${numeroVisivel}*.\n\n` +
            `Se você é o dono, cadastre este número em *Configurações > Equipe* com o papel *Proprietário* e tente de novo.`
        );
        return NextResponse.json({ status: 'ok', message: 'Sem permissão para alterar modo.' }, { status: 200 });
      }

      const partes = textContent.trim().split(/\s+/);
      const subComando = partes[1] ? partes[1].toLowerCase() : 'status';

      if (
        subComando === 'auto' ||
        subComando === 'automatico' ||
        subComando === 'automático' ||
        subComando === 'piloto' ||
        subComando === 'autovendas'
      ) {
        await definirModoChat(chaveModo, 'auto');
        const msgModo = `⚙️ *Modo do Chat — Phone Center*

🤖 Modo atualizado com sucesso para: *MODO AUTOMÁTICO (Emissão Auditada)*!

🛡️ *Regras rígidas ativas neste grupo:*
• Lê formulários de venda sem reação ✅ ou 🚨 e vincula fotos de IMEI vizinhas.
• *Dupla checagem obrigatória:* valida estoque real, IMEI/Serial, cliente/contato e soma financeira + auditoria final via IA (Gemini) antes de lançar.
• *Upgrade protegido:* NUNCA dá entrada de aparelho de troca no estoque — documenta tudo na observação/descrição da venda e no recibo.
• Se passar 100% na auditoria → lança a venda e reage com ✅ na nota.
• Se houver qualquer erro, conflito ou dúvida → *não lança* e reage com 🚨 para revisão manual.

📋 *Varredura manual de notas pendentes:*
• *!processar hoje* — Processa somente notas de hoje sem ✅ ou 🚨
• *!processar ontem* — Processa notas de ontem sem ✅ ou 🚨
• *!processar DD/MM* — Processa uma data específica
• _Adicione *simular* no final (ex: \`!processar ontem simular\`) para auditar sem emitir nem reagir._

💡 _Para voltar para prévia manual envie:_ *!modo vendas* ou *!modo off*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgModo);
        return NextResponse.json({ status: 'ok', message: 'Modo automático ativado.' }, { status: 200 });
      }

      if (subComando === 'vendas' || subComando === 'venda' || subComando === 'notinhas' || subComando === 'notinha') {
        await definirModoChat(chaveModo, 'vendas');
        const msgModo = `⚙️ *Modo do Chat — Phone Center*

🧾 Modo atualizado com sucesso para: *MODO VENDAS*!

🎯 *Neste modo, o bot opera com foco exclusivo na emissão de notinhas:*
• Lê apenas formulários de vendas e pedidos enviados neste chat.
• Processa fotos de caixas/etiquetas para vincular IMEIs diretamente aos pedidos.
• Responde apenas à marcação do bot em notas, confirmações (*SIM* / *CONFIRMAR* / ✅), cancelamentos (*CANCELAR* / ❌) ou correções de dados.
• 🤫 *Ignora 100% das mensagens paralelas, entradas de estoque e consultas.*

💡 _Para voltar ou trocar envie:_ *!modo auto*, *!modo estoque* ou *!modo completo*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgModo);
        return NextResponse.json({ status: 'ok', message: 'Modo vendas ativado.' }, { status: 200 });
      }

      if (subComando === 'estoque' || subComando === 'stock') {
        await definirModoChat(chaveModo, 'estoque');
        const msgModo = `⚙️ *Modo do Chat — Phone Center*

📦 Modo atualizado com sucesso para: *MODO ESTOQUE*!

🎯 *Neste modo, o bot opera exclusivamente com o estoque (separado de vendas):*
• Registra *entradas* de aparelhos (usando o mesmo padrão do *Importar > Lista Simples*).
• Consulta *saídas*, IMEIs, datas de entrada/saída e dúvidas sobre aparelhos.
• Envia a *lista atualizada* de estoque (*!estoque*, *!lista*, *!lista atacado* ou *"manda a lista atualizada"*).
• 🤫 *Ignora formulários de venda (reservados ao !modo vendas) e conversas paralelas.*

💡 _Para voltar ou trocar envie:_ *!modo completo* ou *!modo vendas*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgModo);
        return NextResponse.json({ status: 'ok', message: 'Modo estoque ativado.' }, { status: 200 });
      }

      if (subComando === 'completo' || subComando === 'full' || subComando === 'tudo') {
        await definirModoChat(chaveModo, 'completo');
        const msgModo = `⚙️ *Modo do Chat — Phone Center*

⚡ Modo atualizado com sucesso para: *MODO COMPLETO*!

🚀 *Neste modo, o bot aceita todos os comandos e funções:*
• Formulários de venda e notinhas, entradas/saídas de estoque, consultas, fiado, OS e relatórios.
• Atende comandos com *!* e perguntas operacionais em linguagem natural.

💡 _Para restringir por função envie:_ *!modo vendas* ou *!modo estoque*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgModo);
        return NextResponse.json({ status: 'ok', message: 'Modo completo ativado.' }, { status: 200 });
      }

      if (subComando === 'teste' || subComando === 'test' || subComando === 'dev') {
        await definirModoChat(chaveModo, 'teste');
        const msgModo = `⚙️ *Modo do Chat — Phone Center*

🧪 Modo atualizado com sucesso para: *MODO TESTE*!

🚀 *Novas funções em desenvolvimento + acesso completo:*
• Consulta livre de estoque, datas de entrada/saída e IMEIs.
• Recursos experimentais e inteligência consultiva avançada.
• Proteção de segurança: nunca vaza custos ou lucros internos em grupos.

💡 _Para trocar de modo envie:_ *!modo completo*, *!modo estoque* ou *!modo vendas*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgModo);
        return NextResponse.json({ status: 'ok', message: 'Modo teste ativado.' }, { status: 200 });
      }

      if (subComando === 'multiplo' || subComando === 'múltiplo' || subComando === 'lote' || subComando === 'atacado') {
        await definirModoChat(chaveModo, 'multiplo');
        const msgModo = `⚙️ *Modo do Chat — Phone Center*

📸 Modo atualizado com sucesso para: *MODO MÚLTIPLO (Teste de Atacado em Lote)*!

🎯 *Como funciona neste modo:*
• Envie várias fotos de caixas/etiquetas com IMEI seguidas e depois mande embaixo o nome + valores individuais.
• Exemplos: *"João 2500 / 3100"*, *"Lucas 2400 + 2800"* ou *"Pedro\\n2500\\n3100"* (ou só *"João"* para deixar em R$ 0,00 e editar depois).
• Também aceita notinhas normais de varejo e responde a edições rápidas de valor.

💡 _Para voltar para outro modo envie:_ *!modo vendas*, *!modo estoque* ou *!modo padrao*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgModo);
        return NextResponse.json({ status: 'ok', message: 'Modo múltiplo ativado.' }, { status: 200 });
      }

      if (subComando === 'padrao' || subComando === 'padrão' || subComando === 'normal' || subComando === 'comandos' || subComando === 'comando') {
        await definirModoChat(chaveModo, 'padrao');
        const msgModo = `⚙️ *Modo do Chat — Phone Center*

🤖 Modo atualizado com sucesso para: *MODO PADRÃO*!

🔇 O assistente fica focado no básico e direto ao ponto.
• Não puxa assunto e não se intromete em conversas de grupos.
• Atende a comandos operacionais com *!* e perguntas pontuais diretas.

💡 _Para ver todos os modos envie:_ *!modo*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgModo);
        return NextResponse.json({ status: 'ok', message: 'Modo padrão ativado.' }, { status: 200 });
      }

      if (subComando === 'off' || subComando === 'desativar' || subComando === 'pausar' || subComando === 'silencio' || subComando === 'desligar') {
        await definirModoChat(chaveModo, 'off');
        const msgModo = `⚙️ *Modo do Chat — Phone Center*

🛑 O bot foi *DESATIVADO* por completo neste chat.

Ele não responderá a nenhuma mensagem nem comando até você reativar.

💡 _Para religar o bot envie:_ *!modo auto*, *!modo vendas* ou *!modo completo*`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgModo);
        return NextResponse.json({ status: 'ok', message: 'Bot desativado no chat.' }, { status: 200 });
      }

      // Exibição de Status / Ajuda do !modo
      const modoAtual = await obterModoChat(chaveModo);
      const modoFormatado =
        modoAtual === 'auto'
          ? '🤖 *MODO AUTOMÁTICO* (dupla checagem + IA Gemini, sem upgrade no estoque, ✅ ou 🚨)'
          : modoAtual === 'vendas'
          ? '🧾 *MODO VENDAS* (lê apenas formulários, confirma e edita notinhas)'
          : modoAtual === 'multiplo'
          ? '📸 *MODO MÚLTIPLO* (teste de atacado em lote com múltiplas fotos + valores individuais)'
          : modoAtual === 'estoque'
          ? '📦 *MODO ESTOQUE* (entradas, saídas diretas, empréstimos, consultas e lista atualizada)'
          : modoAtual === 'completo'
          ? '⚡ *MODO COMPLETO* (aceita todos os comandos e tudo)'
          : modoAtual === 'teste'
          ? '🧪 *MODO TESTE* (novas funções em desenvolvimento)'
          : modoAtual === 'off'
          ? '🛑 *MODO OFF* (desativado por completo)'
          : '🤖 *MODO PADRÃO* (silencioso, comandos e básico)';

      const msgStatus = `⚙️ *Modo do Chat — Phone Center*

📍 *Chat:* ${isGroup ? 'Grupo' : 'Privado'} (\`${remoteJid.slice(0, 18)}...\`)
🎯 *Modo Atual:* ${modoFormatado}

*Como alternar entre os modos:*
• *!modo auto* — Emissão automática com dupla checagem + IA (sem entrada de upgrade no estoque, ✅ ou 🚨)
• *!modo vendas* — Lê apenas formulários, gera prévia manual para confirmar/editar
• *!modo multiplo* — Teste de vendas de atacado em lote (múltiplas fotos + valores individuais)
• *!modo estoque* — Entradas, saídas diretas, *!emprestados*, *!fechamento* e lista atualizada
• *!modo teste* — Novas funções em desenvolvimento
• *!modo completo* — Aceita todos os comandos e tudo
• *!modo off* — Desativa completamente`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, msgStatus);
      return NextResponse.json({ status: 'ok', message: 'Status do modo enviado.' }, { status: 200 });
    }

    // ── 10.3. COMANDO: !processar [hoje | ontem | DD/MM] [simular] (Varredura Auditada de Notas sem ✅ / 🚨) ──
    const cmdProcessarAuto = isGroup ? null : interpretarComandoProcessarAuto(textContent);
    if (cmdProcessarAuto) {
      let isDonoOuMaster = ehModeradorMaster || papelUsuario === 'owner' || Boolean(key.fromMe);
      if (!isDonoOuMaster && lojaId) {
        const permProc = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner']);
        isDonoOuMaster = permProc.autorizado;
      }

      if (!isDonoOuMaster) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          '❌ *Acesso Restrito:* o comando `!processar` é permitido apenas ao dono da loja.'
        );
        return NextResponse.json({ status: 'ok', message: 'Sem permissão para !processar.' }, { status: 200 });
      }

      // No PRIVADO (PV): pergunta qual loja (ou aceita o nome direto no comando) e varre o grupo VENDAS - SAÍDAS dela!
      if (!isGroup) {
        const lojasDisponiveis = ehModeradorMaster ? await listarLojasAtivasParaSelecao() : [{ id: lojaId, nome: nomeLoja }];
        if (lojasDisponiveis.length === 0) {
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            '❌ Não encontrei lojas ativas cadastradas para iniciar a varredura.'
          );
          return NextResponse.json({ status: 'error', message: 'Nenhuma loja ativa encontrada.' }, { status: 200 });
        }

        const textoSemCmd = textContent
          .replace(/^!(?:processar|rodarauto|varrer|autonotas|fecharnotas|fecharvendas)\b/i, '')
          .replace(/\b(?:hoje|ontem|simular|simulacao|simula[cç][aã]o|dry|teste|preview|reprocessar|retry|retentar|alertas|urgencias|urg[êe]ncias|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/gi, '')
          .trim();
        const lojaInline = textoSemCmd ? escolherLojaPorTexto(textoSemCmd, lojasDisponiveis) : null;

        if (!lojaInline) {
          await salvarSelecaoLojaPendentePv(remoteJid, lojaId, {
            tipo: 'processar',
            dataIso: cmdProcessarAuto.dataIso,
            labelData: cmdProcessarAuto.labelData,
            simular: cmdProcessarAuto.simular,
            reprocessarAlertas: Boolean(cmdProcessarAuto.reprocessarAlertas),
            comandoOriginal: textContent,
            lojas: lojasDisponiveis,
            criadoEm: Date.now(),
          });

          const listaNumerada = lojasDisponiveis.map((l, i) => `${i + 1}. ${l.nome}`).join('\n');
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            `🏪 *Para qual loja deseja ${cmdProcessarAuto.simular ? 'simular' : 'processar'} as notas de ${cmdProcessarAuto.labelData}?*\n\n${listaNumerada}\n\n💬 _Responda com o *nome da loja* (ex: Lucas Imports) ou o *número* da lista._\n_(O bot vai ler o grupo *VENDAS - SAÍDAS* dessa loja e mandar o relatório aqui no seu privado!)_`
          );
          return NextResponse.json({ status: 'ok', message: 'Aguardando escolha de loja no PV para !processar.' }, { status: 200 });
        }

        const grupoEncontrado = await buscarGrupoVendasSaidasDaLoja(
          instanceName,
          lojaInline.id,
          lojaInline.nome
        );
        if (!grupoEncontrado) {
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            `❌ Não encontrei o grupo *VENDAS - SAÍDAS* para a loja *${lojaInline.nome}* na instância conectada.`
          );
          return NextResponse.json({ status: 'error', message: 'Grupo VENDAS - SAÍDAS não encontrado.' }, { status: 200 });
        }

        const resPv = await executarVarreduraNotasGrupo({
          instanceNameGrupo: grupoEncontrado.instanceUsada,
          groupJid: grupoEncontrado.groupJid,
          groupName: grupoEncontrado.groupName,
          instanceNameResposta: instanceName,
          destinoResposta: targetDestination,
          lojaId: lojaInline.id,
          nomeLoja: lojaInline.nome,
          dataIso: cmdProcessarAuto.dataIso,
          labelData: cmdProcessarAuto.labelData,
          simular: cmdProcessarAuto.simular,
          reprocessarAlertas: Boolean(cmdProcessarAuto.reprocessarAlertas),
          vendedorFallback: nomeUsuario || pushName || 'Automação WhatsApp',
        });

        return NextResponse.json(
          { status: 'ok', message: `Varredura PV concluída (${resPv.aprovadas} aprovadas, ${resPv.reprovadas} pausadas).` },
          { status: 200 }
        );
      }

      // Dentro de um GRUPO: varre o próprio grupo
      if (!lojaId) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          '❌ Não consegui identificar a loja deste chat para rodar a automação.'
        );
        return NextResponse.json({ status: 'error', message: 'Loja não identificada.' }, { status: 200 });
      }

      const resGrupo = await executarVarreduraNotasGrupo({
        instanceNameGrupo: instanceName,
        groupJid: remoteJid,
        instanceNameResposta: instanceName,
        destinoResposta: targetDestination,
        lojaId,
        nomeLoja: nomeLoja || 'Phone Center',
        dataIso: cmdProcessarAuto.dataIso,
        labelData: cmdProcessarAuto.labelData,
        simular: cmdProcessarAuto.simular,
        reprocessarAlertas: Boolean(cmdProcessarAuto.reprocessarAlertas),
        vendedorFallback: nomeUsuario || pushName || 'Automação WhatsApp',
      });

      return NextResponse.json(
        {
          status: 'ok',
          message: `Varredura concluída (${resGrupo.aprovadas} aprovadas, ${resGrupo.reprovadas} pausadas).`,
        },
        { status: 200 }
      );
    }

    // ── 10.4. COMANDO: !pendencias [limpar] (Consulta/Limpeza das Pendências de Garantia salvas no grupo) ──
    if (ehComandoPendenciasGarantia) {
      let groupAlvo = isGroup ? remoteJid : '';
      let nomeGrupoAlvo = isGroup ? 'este grupo' : 'VENDAS - SAÍDAS';

      if (!groupAlvo && lojaId) {
        const grp = await buscarGrupoVendasSaidasDaLoja(instanceName, lojaId, nomeLoja || '');
        if (grp) {
          groupAlvo = grp.groupJid;
          nomeGrupoAlvo = grp.groupName;
        }
      }

      if (!groupAlvo) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          '❌ Não encontrei o grupo *VENDAS - SAÍDAS* vinculado para consultar as pendências de garantia.'
        );
        return NextResponse.json({ status: 'ok', message: 'Grupo não encontrado para !pendencias.' }, { status: 200 });
      }

      if (/\b(limpar|zerar|limpa|clear)\b/i.test(lowerText)) {
        const isDonoOuMaster = ehModeradorMaster || papelUsuario === 'owner' || Boolean(key.fromMe);
        if (!isDonoOuMaster) {
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            '❌ *Acesso Restrito:* apenas o dono da loja pode limpar as pendências de garantia.'
          );
          return NextResponse.json({ status: 'ok', message: 'Sem permissão para limpar pendências.' }, { status: 200 });
        }
        await limparPendenciasGarantiaDoGrupo(groupAlvo);
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          `🧹 Pendências de garantia salvas para *${nomeGrupoAlvo}* foram limpas.`
        );
        return NextResponse.json({ status: 'ok', message: 'Pendências de garantia limpas.' }, { status: 200 });
      }

      const listaAbertas = await listarPendenciasGarantiaDoGrupo(groupAlvo);
      if (listaAbertas.length === 0) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          `✅ *Nenhuma pendência de garantia em aberto* para *${nomeGrupoAlvo}*!`
        );
        return NextResponse.json({ status: 'ok', message: 'Sem pendências de garantia em aberto.' }, { status: 200 });
      }

      const linhasPend = [
        `🚨 *Pendências de Garantia em Aberto — ${nomeGrupoAlvo}* (${listaAbertas.length})`,
        `──────────────────────────`,
      ];
      for (let i = 0; i < listaAbertas.length; i++) {
        const it = listaAbertas[i];
        const dataFmt = it.dataIso && it.dataIso.length >= 10 ? `${it.dataIso.slice(8, 10)}/${it.dataIso.slice(5, 7)}` : '';
        const motivoResumo = (it.motivos || []).slice(0, 2).join(' | ');
        linhasPend.push(`${i + 1}. *${it.cliente}* (${it.modelo}${dataFmt ? ` · ${dataFmt}` : ''})\n   ↳ ${motivoResumo}`);
      }
      linhasPend.push('');
      linhasPend.push(`💡 _Quando emitir a nota (via 🧾 ou *!processar ... reprocessar*), ela sai automaticamente desta lista. Para zerar manualmente, use *!pendencias limpar*._`);

      await enviarMensagemWhatsApp(instanceName, targetDestination, linhasPend.join('\n'));
      return NextResponse.json({ status: 'ok', message: `Listadas ${listaAbertas.length} pendências de garantia.` }, { status: 200 });
    }

    // ── 11. COMANDO: !abater [lojista] [valor] (Gestão de Fiado/Atacado) ──
    if (lowerText.startsWith('!abater')) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para executar este comando, contate o suporte");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }

      const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!perm.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Este comando é restrito à equipe autorizada da loja.');
        return NextResponse.json({ status: 'error', message: 'Acesso negado' }, { status: 200 });
      }

      const partes = textContent.trim().split(/\s+/);
      if (partes.length < 3) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          '⚠️ *Formato de abatimento incompleto!*\nUse: *!abater [Nome do Lojista] [Valor]*\nExemplo: *!abater Lucas 1500*'
        );
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      const valorStr = partes[partes.length - 1];
      const valorAbate = parseFloat(valorStr.replace(/[^\d.,]/g, '').replace(',', '.'));

      if (isNaN(valorAbate) || valorAbate <= 0) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, `⚠️ Valor de abatimento inválido: "${valorStr}". Digite um valor numérico válido.`);
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      const nomeLojista = partes.slice(1, -1).join(' ').trim();
      if (!nomeLojista) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ Nome do lojista não informado.');
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      const { data: devedores, error: errDev } = await supabase
        .from('lojistas_devedores')
        .select('*')
        .eq('loja_id', lojaId)
        .eq('ativo', true)
        .ilike('nome', `%${nomeLojista}%`)
        .limit(5);

      if (errDev) {
        console.error('Erro ao buscar lojistas_devedores:', errDev);
      }

      if (!devedores || devedores.length === 0) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          `❌ Nenhum lojista devedor encontrado com o nome "*${nomeLojista}*" nesta loja. Verifique o cadastro no painel!`
        );
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      const devedor = devedores[0];
      const saldoAnterior = Number(devedor.saldo_devedor || 0);
      const novoSaldo = Math.max(0, Number((saldoAnterior - valorAbate).toFixed(2)));

      await supabase
        .from('lojistas_devedores')
        .update({
          saldo_devedor: novoSaldo,
          updated_at: new Date().toISOString(),
        })
        .eq('id', devedor.id);

      try {
        await supabase.from('historico_abatimentos').insert({
          loja_id: lojaId,
          lojista_id: devedor.id,
          valor: valorAbate,
          data: new Date().toISOString(),
          ator_telefone: authorPhone,
          observacao: `Abatimento via WhatsApp por ${pushName}`,
        });
      } catch (histErr) {
        console.warn('Falha ao inserir em historico_abatimentos:', histErr);
      }

      try {
        await supabase.from('logs_sistema').insert({
          loja_id: lojaId,
          tipo_evento: 'financeiro',
          acao: `Abatimento: ${devedor.nome}`,
          detalhes: `Abatimento de R$ ${valorAbate.toFixed(2)} registrado por ${pushName} (${authorPhone}). Saldo anterior: R$ ${saldoAnterior.toFixed(2)}, novo saldo: R$ ${novoSaldo.toFixed(2)}`,
          ator_telefone: authorPhone,
          ator_papel: perm.papel,
          valor_anterior: { saldo_devedor: saldoAnterior },
          valor_novo: { saldo_devedor: novoSaldo },
          created_at: new Date().toISOString(),
        });
      } catch (logErr) {
        console.warn('Falha ao inserir log de auditoria:', logErr);
      }

      const reciboAbate = `✅ *ABATIMENTO REGISTRADO COM SUCESSO!*

👤 *Lojista:* ${devedor.nome}
💵 *Valor Abatido:* R$ ${valorAbate.toFixed(2).replace('.', ',')}
📉 *Saldo Devedor Anterior:* R$ ${saldoAnterior.toFixed(2).replace('.', ',')}
💰 *Saldo Devedor Atual:* R$ ${novoSaldo.toFixed(2).replace('.', ',')}
✨ Registrado e arquivado no financeiro da loja!`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, reciboAbate);
      return NextResponse.json({ status: 'ok', message: 'Abatimento registrado.' }, { status: 200 });
    }

    // ── 12. COMANDO: !fiado ou !devedores (Contas a Receber da Loja) ou !saldo / !devo (Consulta de Débitos) ──
    const ehComandoFiadoLoja = lowerText === '!fiado' || lowerText.startsWith('!fiado ') || lowerText === '!devedores' || lowerText.startsWith('!devedores ');
    const ehComandoSaldo = lowerText === '!saldo' || lowerText === '!devo' || lowerText.startsWith('!saldo ') || lowerText.startsWith('!devo ');

    // Se for comando explícito de fiado da loja OU se o membro da equipe enviar !saldo
    if (ehComandoFiadoLoja || (ehComandoSaldo && usuarioResolvido && usuarioResolvido.papel !== 'nenhum' && lojaId && lowerText === '!saldo')) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar a sua loja para consultar o fiado.");
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      // Carteira de fiado é dado sensível (nome, telefone e dívida de terceiros).
      // O gate de atalho cobre !fiado, mas !devedores não é atalho de nenhuma
      // capacidade e passava direto — em grupo, qualquer participante fazia o
      // bot publicar a carteira inteira.
      const permFiado = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner']);
      if (!permFiado.autorizado || (isGroup && permFiado.papel === 'nao_configurado' && !ehModeradorMaster)) {
        console.warn('[Fiado] Consulta bloqueada', { authorPhone, remoteJid, isGroup, papel: permFiado.papel });
        if (!isGroup) {
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            '⚠️ *Acesso Restrito:* a carteira de fiado é visível apenas ao dono da loja.'
          );
        }
        return NextResponse.json({ status: 'error', message: 'Acesso negado ao fiado consolidado.' }, { status: 200 });
      }

      const fiadoConsolidado = await buscarFiadoConsolidadoLoja(supabase, lojaId);
      const totalFmt = fiadoConsolidado.totalFiadoEmAberto.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      if (fiadoConsolidado.devedores.length === 0) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, `🎉 *Parabéns! Sua loja não possui nenhum saldo de fiado pendente a receber no momento.*`);
        return NextResponse.json({ status: 'ok', message: 'Sem fiado pendente.' }, { status: 200 });
      }

      const listaFmt = fiadoConsolidado.devedores.map((d, i) => {
        const valFmt = d.saldo.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const cont = d.whatsapp || d.telefone ? ` (${d.whatsapp || d.telefone})` : '';
        return `${i + 1}. *${d.nome}*${cont}: R$ ${valFmt}`;
      }).join('\n');

      const msgFiado = `📋 *Fiado & Devedores - ${nomeLoja}*
💰 *Total a receber:* R$ ${totalFmt} (${fiadoConsolidado.devedores.length} lojistas)

${listaFmt}

💡 Use *!extrato [nome]* para ver o extrato completo com PIX.`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, msgFiado);
      return NextResponse.json({ status: 'ok', message: 'Relatório de fiado enviado.' }, { status: 200 });
    }

    if (ehComandoSaldo) {
      const cleanPhone = (authorPhone || senderPhone || '').replace(/\D/g, '');
      if (!cleanPhone || cleanPhone.length < 8) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ Não consegui identificar o número de telefone de origem para consultar seus débitos.');
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      const { data: todosDevedores, error: errDevs } = await supabase
        .from('lojistas_devedores')
        .select('id, nome, telefone, saldo_devedor, loja_id, lojas(nome)')
        .eq('ativo', true)
        .gt('saldo_devedor', 0);

      if (errDevs) {
        console.error('Erro ao consultar lojistas_devedores:', errDevs);
      }

      const meusDebitos = (todosDevedores || []).filter((item: any) => {
        const itemPhone = (item.telefone || '').replace(/\D/g, '');
        if (!itemPhone) return false;
        if (itemPhone === cleanPhone) return true;
        if (cleanPhone.endsWith(itemPhone) || itemPhone.endsWith(cleanPhone)) return true;
        if (cleanPhone.length >= 8 && itemPhone.length >= 8) {
          const l8User = cleanPhone.slice(-8);
          const l8Item = itemPhone.slice(-8);
          if (l8User === l8Item) {
            if (cleanPhone.length >= 10 && itemPhone.length >= 10) {
              const dddUser = cleanPhone.length >= 11 ? cleanPhone.slice(-11, -9) : cleanPhone.slice(-10, -8);
              const dddItem = itemPhone.length >= 11 ? itemPhone.slice(-11, -9) : itemPhone.slice(-10, -8);
              return dddUser === dddItem;
            }
            return true;
          }
        }
        return false;
      });

      if (meusDebitos.length === 0) {
        const msgSemDebito = `🎉 *Você não possui nenhum saldo devedor em aberto!*

Tudo em dia por aqui. Obrigado pela parceria e preferência! 🤝`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgSemDebito);
        return NextResponse.json({ status: 'ok', message: 'Sem débitos.' }, { status: 200 });
      }

      let totalGeral = 0;
      const linhasDebito: string[] = [];

      for (const deb of meusDebitos) {
        const saldoNum = Number(deb.saldo_devedor || 0);
        totalGeral += saldoNum;
        const nomeLoja = (deb.lojas as any)?.nome || 'Loja Parceira';
        linhasDebito.push(`🏪 *Loja:* ${nomeLoja}\n👤 *Titular:* ${deb.nome}\n💰 *Saldo Devedor:* R$ ${saldoNum.toFixed(2).replace('.', ',')}\n`);
      }

      const msgExtrato = `📋 *EXTRATO DE DÉBITOS EM ABERTO*

${linhasDebito.join('\n')}
────────────────────────
💵 *Total Geral Devido:* R$ ${totalGeral.toFixed(2).replace('.', ',')}

💡 _Para realizar pagamentos ou solicitar abatimentos, envie o comprovante ao responsável da loja._`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, msgExtrato);
      return NextResponse.json({ status: 'ok', message: 'Extrato de débitos enviado.' }, { status: 200 });
    }

    // ── 12.1 COMANDO: !extrato [lojista] ou Envio de Extrato Detalhado com Itens e PIX ──
    const ehPerguntaRelatorioGeral = /(?:venda|vendas|atacado|varejo|historico|histórico|relatorio|relatório|hoje|ontem|mes|mês|semana|quanto|faturamento|total)/i.test(lowerText);
    const ehComandoExtratoDireto = (lowerText.startsWith('!extrato') || lowerText === '!extrato') && !ehPerguntaRelatorioGeral;
    const ehPedidoExtratoNatural = !isGroup && !ehPerguntaRelatorioGeral && (
      lowerText === 'extrato' ||
      lowerText.startsWith('extrato ') ||
      /(?:me )?(?:manda|envia|gerar?|ver|passa|consultar?|qual|copia|quero)(?: o)? extrato/i.test(lowerText) ||
      /(?:extrato)(?: do)? (?:lojista|fiado|devedor|cliente|cl)/i.test(lowerText)
    );

    if (ehComandoExtratoDireto || ehPedidoExtratoNatural) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar a sua loja para consultar o extrato.");
        return NextResponse.json({ status: 'ok' }, { status: 200 });
      }

      let lojistaBusca = '';
      if (ehComandoExtratoDireto) {
        const partes = textContent.trim().split(/\s+/);
        if (partes.length > 1) {
          lojistaBusca = partes.slice(1).join(' ').trim();
        }
      } else {
        const mNome = textContent.match(/(?:extrato(?: do)?|lojista|cliente)\s+([A-Za-z0-9\s]+)/i);
        if (mNome && mNome[1]) {
          const possivelNome = mNome[1].trim();
          if (!['do', 'de', 'fiado', 'devedor', 'conta', 'por favor', 'agora'].includes(possivelNome.toLowerCase())) {
            lojistaBusca = possivelNome;
          }
        }
        if (!lojistaBusca && (lowerText.includes('cl') || lowerText === 'extrato')) {
          lojistaBusca = 'cl';
        }
      }

      const extrato = await buscarExtratoLojista(supabase, lojaId, lojistaBusca);
      if (!extrato) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, `ℹ️ *Nenhum lojista devedor com débitos ou aparelhos em aberto encontrado nesta loja.*`);
        return NextResponse.json({ status: 'ok', message: 'Sem devedores para extrato.' }, { status: 200 });
      }

      await enviarMensagemWhatsApp(instanceName, targetDestination, extrato.textoFormatado);
      return NextResponse.json({ status: 'ok', message: `Extrato do lojista ${extrato.lojistaNome} enviado via WhatsApp.` }, { status: 200 });
    }

    // ── 13. COMANDO: !checarimei [imei] ou !checar [imei] ──
    if (lowerText.startsWith('!checarimei') || lowerText.startsWith('!checar')) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para executar este comando, contate o suporte");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }

      if (!verificarPermissaoRecursoPlano(planoLoja, 'consulta_imei')) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          '⚠️ *Recurso do Plano Intermediário:* A checagem de IMEI e bloqueios de operadoras está disponível a partir do plano *Intermediário*.\n\nDigite *!plano* para conhecer os planos e solicitar upgrade!'
        );
        return NextResponse.json({ status: 'ok', message: 'Recurso bloqueado pelo plano' }, { status: 200 });
      }

      const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
      if (!perm.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* Este comando é restrito à equipe autorizada da loja.');
        return NextResponse.json({ status: 'error', message: 'Acesso negado' }, { status: 200 });
      }

      const partes = textContent.trim().split(/\s+/);
      const imeiArg = partes[1]?.replace(/\D/g, '') || '';

      if (!imeiArg || imeiArg.length < 14) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          '⚠️ *IMEI incompleto ou inválido!*\nO IMEI deve conter pelo menos 14 a 15 dígitos numéricos.\nExemplo: *!checarimei 356829104829102*'
        );
        return NextResponse.json({ status: 'ok', message: 'IMEI inválido' }, { status: 200 });
      }

      const resultado = await verificarImeiRoubado(lojaId, imeiArg);

      try {
        await supabase.from('logs_sistema').insert({
          loja_id: lojaId,
          tipo_evento: 'seguranca',
          acao: `Checagem IMEI: ${imeiArg}`,
          detalhes: `Consulta de IMEI realizada por ${pushName} (${authorPhone}). Resultado: ${resultado.bloqueado ? 'BLOQUEADO' : 'LIMPO'}`,
          ator_telefone: authorPhone,
          ator_papel: perm.papel,
          valor_novo: { imei: imeiArg, bloqueado: resultado.bloqueado, motivo: resultado.motivo || null },
          created_at: new Date().toISOString(),
        });
      } catch (logErr) {
        console.warn('Falha silenciosa ao registrar log_sistema:', logErr);
      }

      if (resultado.bloqueado) {
        const msgAlerta = `🔴 *ALERTA DE SEGURANÇA - IMEI COM RESTRIÇÃO!*

🔢 *IMEI:* \`${imeiArg}\`
⚠️ *Status:* *IMPEDIMENTO IDENTIFICADO*
🚨 *Motivo:* ${resultado.motivo || 'Consta restrição de furto/roubo ou bloqueio administrativo'}

🛑 *Recomendação:* Não compre nem receba este aparelho para manutenção!`;
        await enviarMensagemWhatsApp(instanceName, targetDestination, msgAlerta);
        return NextResponse.json({ status: 'ok', message: 'IMEI com restrição.' }, { status: 200 });
      }

      const msgLimpo = `🛡️ *CONSULTA DE IMEI - BASE DE SEGURANÇA*

🔢 *IMEI:* \`${imeiArg}\`
🛡️ *Status de Impedimento:* 🟢 *NENHUMA RESTRIÇÃO ENCONTRADA (LIMPO)*
✅ Aparelho verificado e liberado para negociação ou cadastro no estoque!

_Origem da verificação: Base de Segurança Phone Center & Validação GSMA._`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, msgLimpo);
      return NextResponse.json({ status: 'ok', message: 'IMEI limpo.' }, { status: 200 });
    }

    // ── 14. COMANDO: !broadcast [agora|status] ──
    if (lowerText.startsWith('!broadcast')) {
      if (!lojaId) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, "❌ Não consegui identificar sua loja para executar este comando, contate o suporte");
        return NextResponse.json({ status: 'error', message: 'Loja não identificada' }, { status: 200 });
      }

      if (!verificarPermissaoRecursoPlano(planoLoja, 'broadcast_grupos')) {
        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          '⚠️ *Recurso do Plano Intermediário:* O broadcast de tabelas de estoque em grupos está disponível a partir do plano *Intermediário*.\n\nDigite *!plano* para conhecer os planos e solicitar upgrade!'
        );
        return NextResponse.json({ status: 'ok', message: 'Recurso bloqueado pelo plano' }, { status: 200 });
      }

      const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner']);
      if (!perm.autorizado) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ *Acesso Restrito:* O comando de broadcast é restrito ao dono (owner) da loja.');
        return NextResponse.json({ status: 'error', message: 'Acesso negado' }, { status: 200 });
      }

      const { data: loja } = await supabase
        .from('lojas')
        .select('*')
        .eq('id', lojaId)
        .maybeSingle();

      const config = (loja?.configuracoes || {}) as any;
      const gruposBroadcast: string[] = Array.isArray(config.broadcast_grupos) ? config.broadcast_grupos : [];
      const ativo = Boolean(config.broadcast_listas_ativo);

      if (lowerText.includes('agora') || lowerText.includes('disparar')) {
        if (gruposBroadcast.length === 0) {
          await enviarMensagemWhatsApp(
            instanceName,
            targetDestination,
            '⚠️ *Nenhum grupo configurado para broadcast!*\nConfigure a lista de grupos nas configurações da sua loja no painel.'
          );
          return NextResponse.json({ status: 'ok' }, { status: 200 });
        }

        const { data: aparelhosBrutos } = await supabase
          .from('aparelhos')
          .select('marca, modelo, capacidade, cor, preco_atacado, precoAtacado, preco, saude_bateria, status, condicao')
          .eq('loja_id', lojaId)
          .eq('ativo', true)
          .not('status', 'in', '(vendido,baixado)');
        // estaNoEstoque também descarta o legado com condicao='vendido'.
        const aparelhos = (aparelhosBrutos || []).filter(estaNoEstoque);

        if (!aparelhos || aparelhos.length === 0) {
          await enviarMensagemWhatsApp(instanceName, targetDestination, '⚠️ O estoque da loja está vazio no momento. Nada a transmitir.');
          return NextResponse.json({ status: 'ok' }, { status: 200 });
        }

        aparelhos.sort((a, b) => normalizarModelo(a.modelo).localeCompare(normalizarModelo(b.modelo)));

        let ultimoMod = '';
        const linhasEstoque: string[] = [];
        aparelhos.forEach((a) => {
          const modNorm = normalizarModelo(a.modelo);
          if (ultimoMod && ultimoMod !== modNorm) linhasEstoque.push('');
          ultimoMod = modNorm;
          const { emoji, nomeCor } = formatarCorEEmoji(a.cor);
          const cap = a.capacidade ? `${a.capacidade}` : '';
          const bat = a.saude_bateria ? `(${a.saude_bateria}%)` : '';
          const preco = a.preco_atacado || (a as any).precoAtacado || a.preco;
          const precoFmt = preco ? `- R$ ${Number(preco).toFixed(2).replace('.', ',')}` : '';
          linhasEstoque.push(`${emoji} ${[modNorm, cap].filter(Boolean).join(' ')} ${[nomeCor, bat].filter(Boolean).join(' ')} ${precoFmt}`.replace(/\s+/g, ' ').trim());
        });

        const textoBroadcast = `📢 *TABELA ATUALIZADA - ${loja?.nome || 'PHONE CENTER'}*\n\n${linhasEstoque.join('\n')}\n\n📲 _Peça já o seu diretamente no privado!_`;

        let disparados = 0;
        for (const grupoId of gruposBroadcast) {
          if (!await vinculoGrupo(grupoId, { loja: lojaId })) continue;
          const enviado = await enviarMensagemWhatsApp(instanceName, grupoId, textoBroadcast);
          if (enviado) disparados++;
        }

        await enviarMensagemWhatsApp(
          instanceName,
          targetDestination,
          `✅ *BROADCAST TRANSMITIDO COM SUCESSO!*\n\n📡 Enviado para *${disparados} de ${gruposBroadcast.length} grupo(s)* configurados.`
        );
        return NextResponse.json({ status: 'ok', message: `Broadcast enviado para ${disparados} grupos.` }, { status: 200 });
      }

      const msgStatus = `📡 *CONFIGURAÇÃO DE BROADCAST AUTOMÁTICO*

🏪 *Loja:* ${loja?.nome || 'Phone Center'}
🟢 *Broadcast Automático:* ${ativo ? 'Ativado' : 'Desativado'}
👥 *Grupos Cadastrados:* ${gruposBroadcast.length} grupo(s)
${gruposBroadcast.map((g, idx) => `  ${idx + 1}. \`${g}\``).join('\n') || '  _Nenhum grupo cadastrado_'}

💡 *Para disparar o estoque agora mesmo para os grupos:*
Digite: *!broadcast agora*`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, msgStatus);
      return NextResponse.json({ status: 'ok', message: 'Status do broadcast enviado.' }, { status: 200 });
    }

    // ── 15. COMANDOS BÁSICOS (!ajuda, !menu) ──
    if (lowerText.startsWith('!ajuda') || lowerText.startsWith('!menu')) {
      // O menu é gerado a partir do registro de capacidades, então lista
      // exatamente o que o plano da loja libera — e nada além disso.
      const menuAjuda =
        montarMenuAjuda(planoLoja, papelCapability) +
        `\n\n🎛️ *Modos do Bot (!modo):*\n` +
        `• *!modo vendas* — Lê apenas formulários, confirma e edita notinhas\n` +
        `• *!modo multiplo* — Teste de atacado em lote (múltiplas fotos + valores individuais)\n` +
        `• *!modo estoque* — Entradas, saídas diretas, empréstimos e lista atualizada\n` +
        `• *!modo teste* — Novas funções em desenvolvimento\n` +
        `• *!modo completo* — Aceita todos os comandos e tudo\n` +
        `• *!modo off* — Desativa completamente\n` +
        `\n⚡ *Atalhos Rápidos:* *!fechamento [data]* · *!emprestados* · *!devolver [IMEI]* · *IMEI [MANUTENÇÃO "Nome"]* · *IMEI [BAIXA "Motivo"]*\n` +
        `\n⚙️ *Outros:* *!plano* (assinatura) · *!config entradas|vendas|estoque|atacado|off* · *!ajuda*`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, menuAjuda);
      return NextResponse.json({ status: 'ok', message: 'Menu de ajuda enviado.' }, { status: 200 });
    }

    if (isGroup && !ehComandoExplicito) {
      return NextResponse.json({ status: 'ignored', message: 'Grupo operacional: conversa livre silenciada.' });
    }

    // ── 12. CONSULTA NATURAL DE ESTOQUE (EXCLUSIVO LUCAS IMPORTS) ──
    const respostaNatural = await responderConsultaEstoqueNatural(
      textContent,
      pushName,
      lojaId,
      instanceName,
      isGroup,
      participantPhone || senderPhone,
      remoteJid
    );
    if (respostaNatural) {
      await enviarMensagemWhatsApp(instanceName, targetDestination, respostaNatural);
      return NextResponse.json({ status: 'ok', message: 'Consulta de estoque respondida naturalmente.' }, { status: 200 });
    }

    // ── 13. COMANDOS ESTRUTURADOS GEMINI PLAN (LINGUAGEM NATURAL) ──
    let nomeLojaGemini: string | undefined;
    if (lojaId) {
      const { data: lojaInfo } = await supabase.from('lojas').select('nome').eq('id', lojaId).maybeSingle();
      nomeLojaGemini = lojaInfo?.nome;
    }

    // O plano da loja define quais ações a IA sequer conhece: a lista vai
    // montada no prompt a partir do registro de capacidades, já filtrada.
    const capsDisponiveis = capabilitiesDisponiveis(planoLoja, papelCapability);

    const ctxCapability: ContextoCapability = {
      supabase,
      lojaId: lojaId || '',
      nomeLoja: nomeLojaGemini || nomeLoja,
      plano: planoLoja,
      papel: papelCapability,
      telefone: authorPhone,
      pushName: nomeUsuario || pushName,
      isGroup,
      delegates: {
        listarEstoque: async (termo: string) => {
          const lojasParaBusca = await obterLojasParaConsulta(lojaId, isGroup);
          if (lojasParaBusca.length <= 1) return null;
          return await responderConsultaEstoqueNatural(
            termo || textContent,
            pushName,
            lojaId,
            instanceName,
            isGroup,
            participantPhone || senderPhone,
            remoteJid
          );
        },
        consultarImei: async (imei: string) => {
          const checagem = await verificarImeiRoubado(lojaId || '', imei);
          if (checagem.bloqueado) {
            return (
              `\u{1F6A8} *IMEI ${imei} \u2014 ALERTA!*\n\n` +
              `${checagem.motivo || 'Aparelho consta como bloqueado/roubado.'}\n\n` +
              `\u26A0\uFE0F N\u00e3o recomendamos prosseguir com a negocia\u00e7\u00e3o.`
            );
          }
          // Antes respondia "Sem restrições" sem consultar base oficial nenhuma: o lojista
          // podia comprar aparelho roubado achando que estava verificado.
          return (
            `\u2139\uFE0F *IMEI ${imei}*\n\n` +
            `Nada consta nos aparelhos marcados como roubo, furto ou bloqueio no Phone Center.\n\n` +
            `\u26A0\uFE0F *N\u00e3o consultei a base oficial das operadoras.* Antes de comprar, confira em ` +
            `https://www.consultaaparelhoimpedido.com.br`
          );
        },
      },
    };

    /**
     * Executa uma capacidade e responde ao lojista.
     *
     * Em grupo, uma recusa (sem permissão, fora do plano) NÃO é publicada: a
     * mensagem quase sempre nasce de uma classificação errada da IA sobre um
     * papo qualquer, e a recusa vira um pitch de plano ou um "acesso restrito"
     * no meio da conversa dos outros.
     */
    const executarEResponder = async (action: string, params: Record<string, unknown>) => {
      const resultado = await executarCapability(action, ctxCapability, params);
      if (resultado.resposta && (resultado.ok || !isGroup)) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, sanitizarTextoWhatsApp(resultado.resposta));
      }
      return resultado;
    };

    const chavePend = chavePendencia(remoteJid, authorPhone || senderPhone);
    const pendencia = lojaId ? await obterPendencia(supabase, chavePend) : null;

    // ── 13.1 RESPOSTA A UM PEDIDO DE CONFIRMAÇÃO ──
    if (pendencia?.tipo === 'confirmacao' && !isGroup) {
      const decisao = interpretarConfirmacao(textContent);

      if (decisao === 'sim') {
        await limparPendencia(supabase, chavePend);
        await executarEResponder(pendencia.action, pendencia.params);
        return NextResponse.json({ status: 'ok', message: 'Ação confirmada e executada.' }, { status: 200 });
      }

      if (decisao === 'nao') {
        await limparPendencia(supabase, chavePend);
        await enviarMensagemWhatsApp(instanceName, targetDestination, '\u{1F44D} Ok, cancelei. Nada foi registrado.');
        return NextResponse.json({ status: 'ok', message: 'Ação cancelada pelo lojista.' }, { status: 200 });
      }
      // 'indefinido': o lojista mudou de assunto; segue o fluxo normal.
    }

    // Em grupo, descarta ruído ANTES de gastar uma chamada de IA. O modelo é
    // obrigado a devolver JSON de comando, então "kkk" ou um xingamento vinham
    // classificados como ação operacional.
    if (isGroup) {
      const avaliacao = avaliarRuidoDeGrupo(textContent);
      if (avaliacao.ehRuido) {
        console.log(`[Grupo] Mensagem ignorada (${avaliacao.motivo}): ${textContent.slice(0, 40)}`);
        return NextResponse.json({ status: 'ok', message: `Ruído em grupo ignorado: ${avaliacao.motivo}.` }, { status: 200 });
      }
    }

    const rawPlan = await gerarPlanoComGemini(textContent, {
      nome: nomeLojaGemini,
      lojaId: lojaId || undefined,
      secaoAcoes: montarSecaoAcoesPrompt(capsDisponiveis),
      dadosLoja: lojaId ? await montarDadosLojaParaPrompt(supabase, lojaId) : undefined,
      pendencia:
        pendencia?.tipo === 'faltando_dados'
          ? { action: pendencia.action, params: pendencia.params, campoFaltante: pendencia.resumo }
          : undefined,
    });
    let geminiPlan = parseGeminiPlan(rawPlan || '');

    // Cortesia ("bom dia", "valeu") não depende de dado nenhum da loja. Sem isto
    // cada saudação custava uma segunda chamada de IA mais a bateria de
    // consultas de estoque, vendas, fiado, OS e agenda da seção 14.
    if (!geminiPlan && !isGroup) {
      const social = parseRespostaSimples(rawPlan || '');
      if (social) {
        await enviarMensagemWhatsApp(instanceName, targetDestination, sanitizarTextoWhatsApp(social.texto));
        return NextResponse.json({ status: 'ok', message: 'Resposta social direta (1 chamada de IA).' }, { status: 200 });
      }
    }

    // ── 13.2 COMPLETA A AÇÃO QUE ESTAVA AGUARDANDO UM DADO ──
    // "2500" sozinho não vira plano nenhum; junto da ação pendente, vira a venda.
    if (pendencia?.tipo === 'faltando_dados' && !isGroup) {
      const mesmaAcao = geminiPlan?.action === pendencia.action;
      const semIntencaoNova = !geminiPlan || geminiPlan.confianca !== 'alta';

      if (mesmaAcao || semIntencaoNova) {
        geminiPlan = {
          type: 'command',
          action: pendencia.action as GeminiCommandAction,
          params: mesclarParams(pendencia.params, geminiPlan?.params || {}),
          confianca: 'alta',
        };
      } else {
        // Mudou de assunto: a pendência antiga não serve mais.
        await limparPendencia(supabase, chavePend);
      }
    }

    if (geminiPlan) {
      // Funil de confiança - Nível Médio: pergunta objetiva e guarda a ação
      if (geminiPlan.confianca === 'media' && geminiPlan.perguntaClarificacao) {
        // Em grupo, "faltou um dado" quase sempre significa que a mensagem não
        // era um comando. Perguntar de volta polui a conversa — e a pendência
        // gravada faria a PRÓXIMA mensagem qualquer ("kkk", "ok") virar uma
        // ação de confiança alta.
        if (isGroup) {
          return NextResponse.json({ status: 'ok', message: 'Intenção incompleta em grupo: ignorada.' }, { status: 200 });
        }
        if (lojaId) {
          await salvarPendencia(supabase, chavePend, lojaId, {
            tipo: 'faltando_dados',
            action: geminiPlan.action,
            params: geminiPlan.params,
            resumo: geminiPlan.perguntaClarificacao,
          });
        }
        await enviarMensagemWhatsApp(instanceName, targetDestination, `\u2753 ${geminiPlan.perguntaClarificacao}`);
        return NextResponse.json({ status: 'ok', message: 'Pergunta de clarificação enviada via IA.' }, { status: 200 });
      }

      // Funil de confiança - Nível Alto: executa / confirma
      if (geminiPlan.confianca === 'alta') {
        if (
          (geminiPlan.action === 'create_aparelhos_lote' || geminiPlan.action === 'create_aparelho') &&
          ehRelatorioOuConferencia(textContent)
        ) {
          console.log('[IA] Mensagem identificada como relatório/conferência de estoque; ignorando tentativa indevida de cadastro em lote.');
          return NextResponse.json({ status: 'ignored', message: 'Relatório/conferência de estoque não gera cadastro de novos aparelhos.' }, { status: 200 });
        }

        const capability = obterCapability(geminiPlan.action);

        if (capability && lojaId) {
          // Escrita sempre passa pela checagem de equipe. Em GRUPO, leitura
          // também: capacidades como list_clientes, list_devedores e
          // list_vendas despejam dados reais da loja, e sem esta checagem
          // qualquer participante desconhecido conseguiria publicá-los no grupo
          // só mandando uma frase que a IA classificasse errado.
          if (capability.escrita || isGroup) {
            const perm = await verificarPermissaoWhatsApp(lojaId, authorPhone, ['owner', 'staff']);
            // verificarPermissaoWhatsApp falha ABERTA quando a loja ainda não
            // cadastrou ninguém ('nao_configurado'), o que preserva lojas
            // antigas em produção. Em grupo esse fail-open anula o gate, então
            // ali exigimos vínculo de verdade.
            const liberado =
              perm.autorizado && !(isGroup && perm.papel === 'nao_configurado' && !ehModeradorMaster);
            if (!liberado) {
              console.warn('[IA] Ação bloqueada por permissão', {
                action: geminiPlan.action,
                escrita: capability.escrita,
                authorPhone,
                remoteJid,
                textContent: textContent.slice(0, 80),
              });
              // Em grupo não respondemos: a recusa pública quase sempre é fruto
              // de classificação errada e só polui a conversa.
              if (!isGroup) {
                await enviarMensagemWhatsApp(
                  instanceName,
                  targetDestination,
                  '\u26A0\uFE0F *Acesso Restrito:* Este comando operacional \u00e9 restrito \u00e0 equipe autorizada da loja.'
                );
              }
              return NextResponse.json({ status: 'error', message: 'Acesso negado para comando IA' }, { status: 200 });
            }
          }

          // ── 13.3 CONFIRMAÇÃO PARA VALOR ACIMA DO LIMITE DA LOJA ──
          // O limite já existia na config, mas só o !vender respeitava: vendas
          // registradas pela IA passavam direto.
          const pedido = await exigirConfirmacaoPorValor(
            supabase,
            lojaId,
            capability.escrita,
            capability.titulo,
            geminiPlan.params
          );
          if (pedido) {
            await salvarPendencia(supabase, chavePend, lojaId, {
              tipo: 'confirmacao',
              action: geminiPlan.action,
              params: geminiPlan.params,
              resumo: pedido,
            });
            await enviarMensagemWhatsApp(instanceName, targetDestination, pedido);
            return NextResponse.json({ status: 'ok', message: 'Confirmação solicitada ao lojista.' }, { status: 200 });
          }

          await limparPendencia(supabase, chavePend);
          const resultado = await executarEResponder(geminiPlan.action, geminiPlan.params);

          if (resultado.resposta) {
            return NextResponse.json(
              { status: resultado.ok ? 'ok' : 'blocked', message: `Capacidade ${geminiPlan.action}: ${resultado.ok ? 'executada' : resultado.motivo}` },
              { status: 200 }
            );
          }
        }

        // Chegar aqui significa que NADA foi executado: a capacidade não
        // existe, a loja não foi identificada ou a execução não produziu
        // resposta. Antes, o grupo recebia um buildWhatsAppText otimista
        // ("✅ Venda Registrada com Sucesso!") de uma venda que nunca existiu.
        if (isGroup) {
          console.warn('[IA] Plano de alta confiança sem execução; silenciado em grupo', {
            action: geminiPlan.action,
            temCapability: Boolean(capability),
            lojaId,
          });
          return NextResponse.json({ status: 'ok', message: 'Plano sem execução: ignorado em grupo.' }, { status: 200 });
        }


        // Em chat privado, se não for uma ação de alteração de banco (venda, aparelho, preco, abate),
        // NÃO enviamos mensagem genérica tipo "Consulta concluída com sucesso".
        // Deixamos prosseguir para a Seção 14 (Copiloto Operacional Inteligente) para responder de forma rica e neural!
      }

      // Se confiança for baixa em grupo, se não estiver em modo que libera copiloto em grupo ou se for ruído, ignora silenciosamente
      const modoPermiteCopilotoEmGrupo =
        modoChat === 'teste' || modoChat === 'completo' || modoChat === 'estoque';
      if (isGroup) {
        if (!modoPermiteCopilotoEmGrupo || avaliarRuidoDeGrupo(textContent).ehRuido) {
          return NextResponse.json({ status: 'ok', message: 'Mensagem em grupo ignorada (modo padrão ou ruído).' }, { status: 200 });
        }
      }
    }

    // ── 14. COPILOTO OPERACIONAL INTELIGENTE DO LOJISTA ──
    const deveResponderCopiloto =
      !isGroup ||
      ((modoChat === 'teste' || modoChat === 'completo' || modoChat === 'estoque') &&
        !avaliarRuidoDeGrupo(textContent).ehRuido);
    if (deveResponderCopiloto) {
      let modelosEstoque: string[] = [];
      let detalhesEstoqueFormatado = '';
      let detalhesSaidasFormatado = '';
      let detalhesEntradasRecentes = '';
      let totalEstoque = 0;
      let totalFiadoEmAberto = 0;
      let detalhesDevedoresFormatado = '';
      let totalVendasHoje = 0;
      let analiticaVendas: ResumoVendasAgregado | null = null;
      let resumoOSAbertas = '';
      let resumoAgendamentosHoje = '';
      let resumoGarantiasAtivas = '';

      const chaveSessao = `${remoteJid}:${authorPhone || senderPhone}`;
      let historicoChat: MensagemHistorico[] = [];

      if (lojaId) {
        const hojeIso = new Date().toISOString().split('T')[0];

        // Executa todas as consultas de contexto do Copiloto IA EM PARALELO
        const [
          resApsBrutos,
          resApsSaidos,
          fiadoConsolidado,
          analiticaRes,
          resOs,
          resAg,
          resGar,
          histRes,
        ] = await Promise.all([
          Promise.resolve(
            supabase
              .from('aparelhos')
              .select('codigo, imei, modelo, capacidade, cor, preco, precoAtacado, custo, saude_bateria, status, condicao, dataCadastro')
              .eq('loja_id', lojaId)
              .eq('ativo', true)
              .not('status', 'in', '(vendido,baixado)')
              .limit(80)
          ).catch(() => ({ data: null })),
          Promise.resolve(
            supabase
              .from('aparelhos')
              .select('codigo, imei, modelo, capacidade, cor, preco, precoAtacado, custo, cliente, data_saida, dataCadastro, motivo_saida, status')
              .eq('loja_id', lojaId)
              .or('status.in.(vendido,baixado),ativo.eq.false')
              .order('data_saida', { ascending: false, nullsFirst: false })
              .limit(30)
          ).catch((saidaErr) => {
            console.warn('[Copiloto IA] Erro ao carregar aparelhos saídos:', saidaErr);
            return { data: null };
          }),
          buscarFiadoConsolidadoLoja(supabase, lojaId).catch(() => ({
            totalFiadoEmAberto: 0,
            detalhesDevedoresFormatado: '',
          })),
          buscarResumoVendasLoja(supabase, lojaId).catch((eErr) => {
            console.error('[Copiloto IA] Erro ao carregar analítica de vendas:', eErr);
            return null;
          }),
          Promise.resolve(
            supabase
              .from('ordens_servico')
              .select('numeroOS, clienteNome, aparelhoModelo, defeito, status')
              .eq('loja_id', lojaId)
              .eq('ativo', true)
              .neq('status', 'entregue')
              .neq('status', 'cancelado')
              .order('dataEntrada', { ascending: false })
              .limit(10)
          ).catch((osErr) => {
            console.warn('[Copiloto IA] Erro ao carregar resumo de OS:', osErr);
            return { data: null };
          }),
          Promise.resolve(
            supabase
              .from('agendamentos')
              .select('clienteNome, hora, tipoServico, aparelhoModelo, status')
              .eq('loja_id', lojaId)
              .eq('ativo', true)
              .eq('data', hojeIso)
              .order('hora', { ascending: true })
              .limit(10)
          ).catch((agErr) => {
            console.warn('[Copiloto IA] Erro ao carregar resumo de Agendamentos:', agErr);
            return { data: null };
          }),
          Promise.resolve(
            supabase
              .from('garantias')
              .select('"clienteNome", "aparelhoDescricao", "dataInicio", "diasGarantia"')
              .eq('loja_id', lojaId)
              .eq('ativo', true)
              .order('dataInicio', { ascending: false })
              .limit(10)
          ).catch((garErr) => {
            console.warn('[Copiloto IA] Erro ao carregar resumo de Garantias:', garErr);
            return { data: null };
          }),
          obterHistoricoConversaRecente(chaveSessao),
        ]);

        historicoChat = histRes;

        const aps = (resApsBrutos.data || []).filter(estaNoEstoque);
        if (aps.length > 0) {
          totalEstoque = aps.length;
          const setModelos = new Set(aps.map((a) => [a.modelo, a.capacidade].filter(Boolean).join(' ')));
          modelosEstoque = Array.from(setModelos);

          detalhesEstoqueFormatado = aps.map((a) => {
            const bat = a.saude_bateria ? ` (Bat: ${a.saude_bateria})` : '';
            const preco = a.preco || a.precoAtacado ? ` - R$ ${(a.preco || a.precoAtacado).toLocaleString('pt-BR')}` : '';
            const custo = a.custo ? ` [Custo: R$ ${Number(a.custo).toLocaleString('pt-BR')}]` : '';
            const imeiStr = a.imei ? ` | IMEI: ${a.imei}` : '';
            const codStr = a.codigo ? ` | Cód: ${a.codigo}` : '';
            const dataCad = a.dataCadastro ? ` [Entrada: ${formatarDataSegura(a.dataCadastro)}]` : '';
            return `• ${a.modelo} ${a.capacidade || ''} ${a.cor || ''}${bat}${dataCad}${preco}${custo}${imeiStr}${codStr}`;
          }).join('\n');

          const apsOrdenadosPorEntrada = [...aps]
            .sort((a, b) => new Date(b.dataCadastro || 0).getTime() - new Date(a.dataCadastro || 0).getTime())
            .slice(0, 20);
          detalhesEntradasRecentes = apsOrdenadosPorEntrada.map((e) => {
            const dataCad = e.dataCadastro ? formatarDataSegura(e.dataCadastro) : 'Recente';
            const preco = e.preco || e.precoAtacado ? ` - R$ ${(e.preco || e.precoAtacado).toLocaleString('pt-BR')}` : '';
            return `• ${e.modelo} ${e.capacidade || ''} [Entrada: ${dataCad}]${preco} | IMEI: ${e.imei || '-'} | Cód: ${e.codigo || '-'}`;
          }).join('\n');
        }

        const apsSaidos = resApsSaidos.data || [];
        if (apsSaidos.length > 0) {
          detalhesSaidasFormatado = apsSaidos.map((s: any) => {
            const dataSaidaStr = s.data_saida ? formatarDataSegura(s.data_saida) : 'Data n/d';
            const dataEntradaStr = s.dataCadastro ? ` (Entrada: ${formatarDataSegura(s.dataCadastro)})` : '';
            const quem = s.cliente ? ` | Para: ${s.cliente}` : (s.motivo_saida ? ` | Motivo: ${s.motivo_saida}` : '');
            const imeiStr = s.imei ? ` | IMEI: ${s.imei}` : '';
            const codStr = s.codigo ? ` | Cód: ${s.codigo}` : '';
            const val = s.preco || s.precoAtacado ? ` | R$ ${(s.preco || s.precoAtacado).toLocaleString('pt-BR')}` : '';
            return `• ${s.modelo} ${s.capacidade || ''} ${s.cor || ''} [Saída: ${dataSaidaStr}]${dataEntradaStr}${quem}${imeiStr}${codStr}${val}`;
          }).join('\n');
        }

        totalFiadoEmAberto = fiadoConsolidado.totalFiadoEmAberto;
        detalhesDevedoresFormatado = fiadoConsolidado.detalhesDevedoresFormatado;

        if (analiticaRes) {
          analiticaVendas = analiticaRes;
          totalVendasHoje = analiticaVendas.hoje.total;
        }

        const osRows = resOs.data || [];
        if (osRows.length > 0) {
          resumoOSAbertas = osRows.map((o: any) => `• OS #${o.numeroOS || '?'}: ${o.clienteNome || 'Cliente'} (${o.aparelhoModelo || 'Aparelho'}) - Defeito: ${o.defeito || '-'} [Status: ${o.status}]`).join('\n');
        }

        const agRows = resAg.data || [];
        if (agRows.length > 0) {
          resumoAgendamentosHoje = agRows.map((a: any) => `• ${a.hora ? `${a.hora} - ` : ''}${a.clienteNome || 'Cliente'}: ${a.tipoServico || 'Serviço'} (${a.aparelhoModelo || '-'})`).join('\n');
        }

        const garRows = resGar.data || [];
        if (garRows.length > 0) {
          resumoGarantiasAtivas = garRows.map((g: any) => `• ${g.clienteNome || 'Cliente'} - ${g.aparelhoDescricao || 'Aparelho'} (${g.diasGarantia || 90} dias desde ${g.dataInicio || '-'})`).join('\n');
        }
      } else {
        historicoChat = await obterHistoricoConversaRecente(chaveSessao);
      }

      const respostaConversaIA = await responderConversaNaturalComGemini(textContent, {
        nomeLoja,
        nomeUsuario,
        papelUsuario,
        planoTipo: usuarioResolvido?.planoTipo || 'entrada',
        planoStatus: usuarioResolvido?.planoStatus || 'ativo',
        dataVencimento: usuarioResolvido?.dataVencimento ? formatarDataSegura(usuarioResolvido.dataVencimento) : undefined,
        diasRestantesPlano: usuarioResolvido?.diasRestantes,
        totalEstoque,
        modelosDisponiveis: modelosEstoque,
        detalhesEstoqueFormatado,
        detalhesSaidasFormatado,
        detalhesEntradasRecentes,
        totalFiadoEmAberto,
        detalhesDevedoresFormatado,
        totalVendasHoje,
        resumoVendasHoje: analiticaVendas?.hoje?.resumoTexto,
        resumoLucroHoje: analiticaVendas?.hoje?.resumoLucroTexto,
        resumoVendasSemana: analiticaVendas?.semana?.resumoTexto,
        resumoLucroSemana: analiticaVendas?.semana?.resumoLucroTexto,
        resumoVendasMes: analiticaVendas?.mes?.resumoTexto,
        resumoLucroMes: analiticaVendas?.mes?.resumoLucroTexto,
        historicoAtacadoMes: analiticaVendas?.historicoAtacadoMes,
        historicoVendasRecentes: analiticaVendas?.historicoRecente,
        resumoOSAbertas,
        resumoAgendamentosHoje,
        resumoGarantiasAtivas,
        historicoChat,
        isGroup,
        modoChat: modoChat === 'multiplo' || modoChat === 'auto' ? 'vendas' : modoChat,
      });

      if (respostaConversaIA.sucesso && respostaConversaIA.resposta) {
        // Registra a mensagem do usuário e da IA na memória de 3 minutos
        await registrarTurnosHistoricoConversa(chaveSessao, [
          { role: 'user', text: textContent },
          { role: 'model', text: respostaConversaIA.resposta },
        ]);

        await enviarMensagemWhatsApp(instanceName, targetDestination, respostaConversaIA.resposta);
        return NextResponse.json({ status: 'ok', message: `Resposta do copiloto enviada via IA (${respostaConversaIA.modeloUsado}).` }, { status: 200 });
      }

      // Se for grupo, silencia em caso de falha para não poluir
      if (isGroup) {
        return NextResponse.json({ status: 'ok', message: 'Falha na IA em grupo silenciada para evitar ruído.' }, { status: 200 });
      }

      // Mensagem de erro técnico solicitada caso o Gemini falhe em todos os modelos
      const msgErroTecnico = `⚠️ *O bot está com um erro técnico no módulo de inteligência neural (Google Gemini).*

Mande este relatório/log para os desenvolvedores:
\`\`\`
[Phone Center AI Engine Error]
Timestamp: ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
Loja: "${nomeLoja}" (${lojaId || 'sem_loja'})
Usuário: "${nomeUsuario}" (${papelUsuario})
Mensagem enviada: "${textContent.slice(0, 70)}"
Diagnóstico da API:
${respostaConversaIA.erroLog || 'Nenhum modelo Gemini respondeu com sucesso.'}
\`\`\`

💡 *Dica:* Enquanto nossa equipe técnica analisa, você pode utilizar os comandos operacionais do robô:
• *!estoque* - Ver aparelhos disponíveis com IMEI
• *!lista atacado* - Ver lista de atacado com valores e obs
• *!buscar [modelo]* - Localizar aparelho por modelo (ex: !buscar 15pm)
• *!vender* - Registrar venda na hora
• *!fiado* ou *!saldo* - Consultar devedores e recebíveis
• *!plano* - Consultar vencimento e assinatura`;

      await enviarMensagemWhatsApp(instanceName, targetDestination, msgErroTecnico);
      return NextResponse.json({ status: 'ok', message: 'Relatório de erro técnico no Gemini enviado ao lojista.' }, { status: 200 });
    }

    return NextResponse.json({ status: 'ok', message: 'Webhook processado com sucesso.' }, { status: 200 });
  } catch (error: any) {
    console.error('❌ Erro crítico no Webhook Evolution API:', error);
    return NextResponse.json({ error: error?.message || 'Erro interno no servidor.' }, { status: 500 });
  }
}
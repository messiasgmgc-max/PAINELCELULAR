import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { enviarReciboVendaEmail } from '@/lib/email/emailService';
import { registrarLog } from '@/lib/logger';
import {
  formatarCpf,
  montarAnexosComTermoAssinado,
  somenteDigitos,
  statusAtivacaoGarantia,
  validarPayloadAtivacao,
  type AnexoTermoAssinado,
} from '@/lib/recibo/ativacaoGarantia';
import { gerarReciboPdfBuffer } from '@/lib/recibo/gerarReciboPdf';
import {
  CAMPOS_LOJA_RECIBO,
  idReciboValido,
  mascararCpf,
  montarReciboPublico,
} from '@/lib/recibo/publico';
import {
  dadosReciboDaVenda,
  emailValidoParaRecibo,
  telefoneValidoParaRecibo,
} from '@/lib/recibo/reciboDaVenda';
import {
  codigoVenda,
  lerConfigReciboWhatsapp,
  montarMensagemRecibo,
  nomeArquivoRecibo,
} from '@/lib/whatsapp/reciboWhatsapp';
import { enviarDocumentoWhatsApp } from '@/lib/whatsappService';
import { enviarAnexoVendaNoGrupoWhatsApp, type VendaParaNotificacaoGrupo } from '@/lib/whatsapp/notificarVendaGrupo';

export const dynamic = 'force-dynamic';

type SituacaoEnvio = 'enviado' | 'sem_contato' | 'falhou';

/**
 * Ativação digital de garantia + auto-cadastro do cliente via link público (/recibo/[id]).
 *
 * Fluxo:
 * 1. Valida dados do cliente (nome, CPF, WhatsApp, e-mail, aceite e assinatura opcional).
 * 2. Verifica se a venda existe, não está cancelada e ainda permite ativação (uso único).
 * 3. Faz upsert do cliente na loja e vincula à venda + grava `termo_assinado` em `vendas.anexos`.
 * 4. Dispara o PDF da notinha + termo de garantia automaticamente no WhatsApp e e-mail do cliente.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const headers = { 'Cache-Control': 'private, no-store' };

  try {
    const { id: vendaId } = await params;
    if (!idReciboValido(vendaId)) {
      return NextResponse.json({ error: 'Link de garantia inválido.' }, { status: 404, headers });
    }

    const body = await request.json().catch(() => null);
    const validacao = validarPayloadAtivacao(body);
    if (!validacao.ok) {
      return NextResponse.json({ error: validacao.erro }, { status: 400, headers });
    }
    const { dados } = validacao;

    const { data: venda, error: erroVenda } = await supabaseAdmin
      .from('vendas')
      .select('*')
      .eq('id', vendaId)
      .maybeSingle();

    if (erroVenda) throw erroVenda;
    if (!venda || !venda.loja_id) {
      return NextResponse.json({ error: 'Venda não encontrada.' }, { status: 404, headers });
    }

    const revisaoEsperada = venda.revisao_notinha || 'original';
    const erroRevisao = () => NextResponse.json(
      { error: 'A notinha foi atualizada. Recarregue este mesmo link para conferir e assinar a versão atual.' },
      { status: 409, headers }
    );
    if ((body?.revisao ?? 'original') !== revisaoEsperada) return erroRevisao();

    const lojaId = String(venda.loja_id);
    let clienteExistenteNaVenda: Record<string, unknown> | null = null;
    if (venda.clienteId) {
      const { data } = await supabaseAdmin
        .from('clientes')
        .select('*')
        .eq('id', venda.clienteId)
        .eq('loja_id', lojaId)
        .maybeSingle();
      clienteExistenteNaVenda = data;
    }

    const statusAtual = statusAtivacaoGarantia(
      venda as Record<string, unknown>,
      clienteExistenteNaVenda
    );
    if (statusAtual.status === 'ativada') {
      return NextResponse.json(
        { error: 'Esta garantia já foi ativada anteriormente e está protegida contra alterações.' },
        { status: 409, headers }
      );
    }
    if (!statusAtual.podeAtivar) {
      return NextResponse.json(
        { error: 'Esta venda não está disponível para ativação pelo link.' },
        { status: 409, headers }
      );
    }

    // 1. Localiza ou cria o cliente na loja (prioriza CPF exato na loja)
    const cpfDigitos = somenteDigitos(dados.cpf);
    const cpfFormatado = formatarCpf(cpfDigitos);
    const { data: porCpf } = await supabaseAdmin
      .from('clientes')
      .select('*')
      .eq('loja_id', lojaId)
      .in('cpf', [cpfFormatado, cpfDigitos])
      .limit(1);

    const clienteEncontrado = (porCpf?.[0] || clienteExistenteNaVenda || null) as Record<string, unknown> | null;

    const extrasObs: string[] = [];
    if (dados.instagram) extrasObs.push(`Instagram: @${dados.instagram}`);
    if (dados.dataNascimento) extrasObs.push(`Nascimento: ${dados.dataNascimento}`);
    const obsAnterior = String(clienteEncontrado?.observacoes || '').trim();
    const observacoesCombinadas = [obsAnterior, ...extrasObs.filter((e) => !obsAnterior.includes(e))]
      .filter(Boolean)
      .join(' | ');

    let clienteSalvo: Record<string, unknown>;
    if (clienteEncontrado?.id) {
      const { data: atualizado, error: erroUpdCli } = await supabaseAdmin
        .from('clientes')
        .update({
          nome: dados.nome,
          cpf: cpfFormatado,
          telefone: dados.telefone,
          email: dados.email,
          ...(observacoesCombinadas ? { observacoes: observacoesCombinadas } : {}),
        })
        .eq('id', clienteEncontrado.id)
        .eq('loja_id', lojaId)
        .select('*')
        .single();
      if (erroUpdCli || !atualizado) throw erroUpdCli || new Error('Erro ao atualizar cliente.');
      clienteSalvo = atualizado;
    } else {
      const { data: criado, error: erroInsCli } = await supabaseAdmin
        .from('clientes')
        .insert({
          loja_id: lojaId,
          nome: dados.nome,
          cpf: cpfFormatado,
          telefone: dados.telefone,
          email: dados.email,
          ...(observacoesCombinadas ? { observacoes: observacoesCombinadas } : {}),
        })
        .select('*')
        .single();
      if (erroInsCli || !criado) throw erroInsCli || new Error('Erro ao cadastrar cliente.');
      clienteSalvo = criado;
    }

    // 2. Monta anexo de termo assinado + sobe PNG no Storage (best-effort) + atualiza a venda
    const agoraIso = new Date().toISOString();
    const ipHeader =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      null;
    const userAgent = (request.headers.get('user-agent') || '').slice(0, 180) || null;

    let caminhoAssinatura = '';
    if (dados.assinaturaDataUrl) {
      try {
        const matchB64 = dados.assinaturaDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([\s\S]+)$/i);
        if (matchB64?.[1] && matchB64?.[2]) {
          const mime = matchB64[1].toLowerCase();
          const ext = mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
          const caminho = `${lojaId}/${vendaId}/termo_assinado-${Date.now()}.${ext}`;
          const buf = Buffer.from(matchB64[2].replace(/\s+/g, ''), 'base64');
          const uploadRes = await supabaseAdmin.storage
            .from('vendas-anexos')
            .upload(caminho, buf, { contentType: mime, upsert: false });
          if (!uploadRes.error) {
            caminhoAssinatura = caminho;
          }
        }
      } catch (errUploadAss) {
        console.warn('[recibo/ativar] Aviso ao arquivar assinatura no Storage:', errUploadAss);
      }
    }

    const novoTermo: AnexoTermoAssinado = {
      tipo: 'termo_assinado',
      nome: 'termo-garantia-assinado.png',
      url: dados.assinaturaDataUrl || '',
      caminho: caminhoAssinatura,
      adicionado_em: agoraIso,
      ativado_em: agoraIso,
      aceite_termo: true,
      cliente_nome: dados.nome,
      cliente_cpf_mascarado: mascararCpf(cpfFormatado),
      ip: ipHeader,
      user_agent: userAgent,
      metodo: 'auto_cadastro_cliente',
    };

    const novosAnexos = montarAnexosComTermoAssinado(venda.anexos, novoTermo);

    const gravarAceite = supabaseAdmin
      .from('vendas')
      .update({
        clienteId: String(clienteSalvo.id),
        clienteNome: dados.nome,
        anexos: novosAnexos,
        revisao_notinha: randomUUID(),
      })
      .eq('id', vendaId)
      .eq('loja_id', lojaId);
    const { data: vendaAtualizada, error: erroUpdVenda } = await (venda.revisao_notinha
      ? gravarAceite.eq('revisao_notinha', venda.revisao_notinha)
      : gravarAceite.is('revisao_notinha', null)).select('*').maybeSingle();

    if (erroUpdVenda) throw erroUpdVenda;
    if (!vendaAtualizada) return erroRevisao();

    // 3. Best-effort: atualiza garantias vinculadas a esta venda (caso já criadas)
    try {
      await supabaseAdmin
        .from('garantias')
        .update({
          cliente_id: String(clienteSalvo.id),
          cliente_nome: dados.nome,
        })
        .eq('loja_id', lojaId)
        .eq('os_id', vendaId);
    } catch {
      // silencioso
    }

    // 4. Carrega loja e dispara PDF da notinha no WhatsApp e e-mail do cliente
    const { data: loja } = await supabaseAdmin
      .from('lojas')
      .select('*')
      .eq('id', lojaId)
      .maybeSingle();

    const origem = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/+$/, '');
    const linkRecibo = `${origem}/recibo/${vendaId}`;

    let whatsapp: SituacaoEnvio = 'sem_contato';
    let emailStatus: SituacaoEnvio = 'sem_contato';

    try {
      const dadosRecibo = dadosReciboDaVenda({
        venda: vendaAtualizada,
        loja,
        cliente: clienteSalvo,
        linkRecibo,
      });
      const pdfBase64 = (await gerarReciboPdfBuffer(dadosRecibo)).toString('base64');
      const descricaoItens = (dadosRecibo.itens || []).map((i) => i.modelo).join(', ');

      const enviarWa = async (): Promise<SituacaoEnvio> => {
        if (!telefoneValidoParaRecibo(clienteSalvo.telefone)) return 'sem_contato';
        const legenda =
          montarMensagemRecibo(lerConfigReciboWhatsapp(loja?.configuracoes).mensagem, {
            cliente: dadosRecibo.cliente.nome,
            loja: dadosRecibo.loja.nome,
            vendaId,
            valor: dadosRecibo.pagamento.valorTotal,
            aparelho: descricaoItens,
          }) + `\n\n✅ Garantia ativada com sucesso!\nRecibo online: ${linkRecibo}`;
        const envio = await enviarDocumentoWhatsApp({
          lojaId,
          telefone: String(clienteSalvo.telefone),
          base64: pdfBase64,
          nomeArquivo: nomeArquivoRecibo(vendaId),
          legenda,
        });
        return envio.success ? 'enviado' : 'falhou';
      };

      const enviarEm = async (): Promise<SituacaoEnvio> => {
        if (!emailValidoParaRecibo(clienteSalvo.email)) return 'sem_contato';
        const envio = await enviarReciboVendaEmail({
          para: String(clienteSalvo.email).trim(),
          clienteNome: dadosRecibo.cliente.nome,
          lojaNome: dadosRecibo.loja.nome,
          modeloAparelho: descricaoItens,
          imei: dadosRecibo.aparelho.imei || undefined,
          valor: dadosRecibo.pagamento.valorTotal,
          pdfBufferBase64: pdfBase64,
        });
        const ok = Boolean(
          envio &&
            (envio as { success?: boolean }).success !== false &&
            !(envio as { error?: unknown }).error
        );
        return ok ? 'enviado' : 'falhou';
      };

      [whatsapp, emailStatus] = await Promise.all([
        enviarWa().catch(() => 'falhou' as SituacaoEnvio),
        enviarEm().catch(() => 'falhou' as SituacaoEnvio),
      ]);
    } catch (errPdf) {
      console.error('[recibo/ativar] Aviso ao gerar/enviar PDF:', errPdf);
    }

    // 5. Encaminha a assinatura digital ao grupo da loja (se a venda já foi notificada) + log
    if (dados.assinaturaDataUrl) {
      try {
        const chaveNotif = `notificacao_venda_grupo:${lojaId}:${vendaId}`;
        const { data: jaNotif } = await supabaseAdmin
          .from('whatsapp_antiflood_cache')
          .select('chave')
          .eq('chave', chaveNotif)
          .limit(1);
        if (Array.isArray(jaNotif) && jaNotif.length > 0) {
          await enviarAnexoVendaNoGrupoWhatsApp({
            supabase: supabaseAdmin,
            lojaId,
            venda: vendaAtualizada as VendaParaNotificacaoGrupo,
            anexo: {
              tipo: 'termo_assinado',
              caminho: caminhoAssinatura || null,
              url: dados.assinaturaDataUrl,
              nome: 'assinatura-cliente.png',
            },
          });
        }
      } catch {
        // silencioso
      }
    }

    try {
      await registrarLog({
        loja_id: lojaId,
        usuario_nome: dados.nome,
        tipo_evento: 'venda',
        acao: 'Garantia ativada pelo cliente',
        detalhes: `Cliente ${dados.nome} ativou a garantia da venda #${codigoVenda(vendaId)} pelo link público (WhatsApp: ${whatsapp}, E-mail: ${emailStatus}).`,
      });
    } catch {
      // silencioso
    }

    // 6. Devolve o recibo público já atualizado e protegido (LGPD)
    const lojaPublica: Record<string, unknown> | null = loja
      ? CAMPOS_LOJA_RECIBO.reduce<Record<string, unknown>>((acc, campo) => {
          if (campo in loja) acc[campo] = (loja as Record<string, unknown>)[campo];
          return acc;
        }, {})
      : null;

    const reciboAtualizado = montarReciboPublico(
      vendaAtualizada as Record<string, unknown>,
      lojaPublica,
      clienteSalvo
    );

    return NextResponse.json(
      {
        ok: true,
        whatsapp,
        email: emailStatus,
        link: linkRecibo,
        recibo: reciboAtualizado,
      },
      { headers }
    );
  } catch (err: any) {
    console.error('[recibo/ativar] Erro inesperado:', err);
    return NextResponse.json(
      { error: err?.message || 'Não foi possível ativar sua garantia agora. Tente novamente.' },
      { status: 500, headers }
    );
  }
}

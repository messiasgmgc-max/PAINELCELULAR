import {
  extrairAtivacaoDosAnexos,
  extrairMarcadorAguardandoAtivacao,
  statusAtivacaoGarantia,
} from '@/lib/recibo/ativacaoGarantia';
import { ehNomeClienteGenerico, isVendaAtacado } from '@/lib/vendas/pendencias';
import { vendaCancelada } from '@/lib/vendas/situacao';

export type FrequenciaFollowupNotinha = 'diario' | 'semanal';

export interface ConfigFollowupNotinhas {
  ativo: boolean;
  frequencia: FrequenciaFollowupNotinha;
  janelaInicio: string;
  janelaFim: string;
  maxTentativas: number;
  mensagemTemplate: string;
  n8nWebhookUrl: string;
}

export interface RegistroFollowupNotinha {
  tipo: 'followup_notinha';
  enviado_em: string;
  tentativa: number;
  canal: 'n8n' | 'whatsapp';
  frequencia?: FrequenciaFollowupNotinha;
}

export interface VendaParaFollowupNotinha {
  id: string;
  ativo?: boolean | null;
  status?: string | null;
  clienteNome?: string | null;
  clienteId?: string | null;
  descricao?: string | null;
  aparelhoDescricao?: string | null;
  itens?: unknown;
  tipoEntrega?: string | null;
  canal?: string | null;
  tipo_venda?: string | null;
  tipoVenda?: string | null;
  dados_cliente_pendente?: boolean | null;
  dataPagamento?: string | null;
  anexos?: unknown;
}

export interface ClienteParaFollowupNotinha {
  id?: string | null;
  nome?: string | null;
  telefone?: string | null;
  cpf?: string | null;
  email?: string | null;
}

export type MotivoInelegibilidadeFollowup =
  | 'desativado'
  | 'fora_da_janela'
  | 'venda_inativa_ou_cancelada'
  | 'venda_atacado'
  | 'ja_assinada'
  | 'nao_pendente'
  | 'sem_telefone'
  | 'limite_tentativas'
  | 'aguardando_intervalo';

export interface ResultadoElegibilidadeFollowup {
  elegivel: boolean;
  motivo?: MotivoInelegibilidadeFollowup;
  tentativasEnviadas: number;
  ultimoEnvioEm: string | null;
  proximoEnvioEm: string | null;
  telefoneNormalizado: string;
}

export interface ParametrosElegibilidadeFollowup {
  venda: VendaParaFollowupNotinha | null | undefined;
  cliente?: ClienteParaFollowupNotinha | null;
  config: ConfigFollowupNotinhas;
  agora?: Date;
  timeZone?: string;
  ignorarJanela?: boolean;
  ignorarAtivo?: boolean;
  ultimoFollowupEm?: string | null;
  tentativasAnteriores?: number;
}

export interface ContextoMensagemFollowupNotinha {
  vendaId: string;
  nomeCliente?: string | null;
  nomeLoja?: string | null;
  modeloAparelho?: string | null;
  baseUrl?: string;
  template?: string | null;
}

export const CHAVE_FOLLOWUP_NOTINHAS = 'followup_notinhas';
export const TIPO_ANEXO_FOLLOWUP_NOTINHA = 'followup_notinha';

export const INTERVALO_MS_POR_FREQUENCIA: Record<FrequenciaFollowupNotinha, number> = {
  diario: 24 * 60 * 60 * 1000,
  semanal: 7 * 24 * 60 * 60 * 1000,
};

export const VARIAVEIS_FOLLOWUP_NOTINHA = [
  '{{cliente}}',
  '{{aparelho}}',
  '{{loja}}',
  '{{link}}',
  '{{pedido}}',
] as const;

export const MENSAGEM_FOLLOWUP_NOTINHA_PADRAO = [
  'Olá, {{cliente}}! Tudo bem?',
  '',
  'Notamos que os dados da sua notinha e ativação da garantia do *{{aparelho}}* (pedido #{{pedido}}) na *{{loja}}* ainda não foram concluídos.',
  '',
  'É muito importante finalizar esse preenchimento para deixar tudo registrado no seu nome e CPF — só assim a sua garantia fica devidamente ativada a partir da data da compra.',
  '',
  'Você pode concluir rapidinho pelo link abaixo:',
  '{{link}}',
  '',
  'Qualquer dúvida, estamos à disposição!',
].join('\n');

export const CONFIG_FOLLOWUP_NOTINHAS_PADRAO: ConfigFollowupNotinhas = {
  ativo: false,
  frequencia: 'diario',
  janelaInicio: '09:00',
  janelaFim: '19:00',
  maxTentativas: 4,
  mensagemTemplate: MENSAGEM_FOLLOWUP_NOTINHA_PADRAO,
  n8nWebhookUrl: '',
};

const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;

function comoObjeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

function horarioValido(hora: unknown): hora is string {
  return typeof hora === 'string' && HORA_VALIDA.test(hora.trim());
}

function normalizarFrequencia(valor: unknown): FrequenciaFollowupNotinha {
  return valor === 'semanal' ? 'semanal' : 'diario';
}

function normalizarMaxTentativas(valor: unknown): number {
  const n = Number(valor);
  if (!Number.isFinite(n)) return CONFIG_FOLLOWUP_NOTINHAS_PADRAO.maxTentativas;
  return Math.min(30, Math.max(1, Math.floor(n)));
}

function normalizarUrlHttp(valor: unknown): string {
  const limpo = String(valor ?? '').trim().slice(0, 400);
  return limpo && /^https?:\/\//i.test(limpo) ? limpo : '';
}

function normalizarTemplate(valor: unknown): string {
  if (typeof valor !== 'string') return MENSAGEM_FOLLOWUP_NOTINHA_PADRAO;
  const limpo = valor.trim().slice(0, 1500);
  return limpo || MENSAGEM_FOLLOWUP_NOTINHA_PADRAO;
}

export function lerConfigFollowupNotinhas(configuracoes: unknown): ConfigFollowupNotinhas {
  const salvo = comoObjeto(comoObjeto(configuracoes)[CHAVE_FOLLOWUP_NOTINHAS]);
  return {
    ativo: typeof salvo.ativo === 'boolean' ? salvo.ativo : CONFIG_FOLLOWUP_NOTINHAS_PADRAO.ativo,
    frequencia: normalizarFrequencia(salvo.frequencia),
    janelaInicio: horarioValido(salvo.janelaInicio)
      ? salvo.janelaInicio.trim()
      : CONFIG_FOLLOWUP_NOTINHAS_PADRAO.janelaInicio,
    janelaFim: horarioValido(salvo.janelaFim)
      ? salvo.janelaFim.trim()
      : CONFIG_FOLLOWUP_NOTINHAS_PADRAO.janelaFim,
    maxTentativas: normalizarMaxTentativas(salvo.maxTentativas),
    mensagemTemplate: normalizarTemplate(salvo.mensagemTemplate),
    n8nWebhookUrl: normalizarUrlHttp(salvo.n8nWebhookUrl),
  };
}

/** Preserva todas as outras chaves de `lojas.configuracoes` ao salvar o follow-up de notinhas. */
export function salvarConfigFollowupNotinhas(
  configuracoes: unknown,
  nova: Partial<ConfigFollowupNotinhas>
): Record<string, unknown> {
  const atual = lerConfigFollowupNotinhas(configuracoes);
  const mesclada: ConfigFollowupNotinhas = {
    ativo: typeof nova.ativo === 'boolean' ? nova.ativo : atual.ativo,
    frequencia:
      nova.frequencia !== undefined ? normalizarFrequencia(nova.frequencia) : atual.frequencia,
    janelaInicio:
      nova.janelaInicio !== undefined
        ? horarioValido(nova.janelaInicio)
          ? nova.janelaInicio.trim()
          : CONFIG_FOLLOWUP_NOTINHAS_PADRAO.janelaInicio
        : atual.janelaInicio,
    janelaFim:
      nova.janelaFim !== undefined
        ? horarioValido(nova.janelaFim)
          ? nova.janelaFim.trim()
          : CONFIG_FOLLOWUP_NOTINHAS_PADRAO.janelaFim
        : atual.janelaFim,
    maxTentativas:
      nova.maxTentativas !== undefined
        ? normalizarMaxTentativas(nova.maxTentativas)
        : atual.maxTentativas,
    mensagemTemplate:
      nova.mensagemTemplate !== undefined
        ? normalizarTemplate(nova.mensagemTemplate)
        : atual.mensagemTemplate,
    n8nWebhookUrl:
      nova.n8nWebhookUrl !== undefined
        ? normalizarUrlHttp(nova.n8nWebhookUrl)
        : atual.n8nWebhookUrl,
  };

  return {
    ...comoObjeto(configuracoes),
    [CHAVE_FOLLOWUP_NOTINHAS]: mesclada,
  };
}

export function normalizarTelefoneFollowup(telefone: unknown): string {
  const bruto = String(telefone ?? '').trim();
  if (!bruto) return '';
  const comMais = bruto.startsWith('+');
  const digitos = bruto.replace(/\D/g, '');
  if (digitos.length < 10 || /^0+$/.test(digitos)) return '';
  if (comMais) return digitos;
  if (digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13)) {
    return digitos;
  }
  if (digitos.length === 10 || digitos.length === 11) {
    return `55${digitos}`;
  }
  return digitos;
}

export function resolverTelefoneParaFollowup(
  venda: VendaParaFollowupNotinha | null | undefined,
  cliente?: ClienteParaFollowupNotinha | null
): string {
  const telCliente = normalizarTelefoneFollowup(cliente?.telefone);
  if (telCliente) return telCliente;
  const marcador = extrairMarcadorAguardandoAtivacao(venda?.anexos);
  return normalizarTelefoneFollowup(marcador?.telefone_sugerido);
}

export function resumoAparelhoDaVenda(venda: VendaParaFollowupNotinha | null | undefined): string {
  if (!venda) return 'seu aparelho';
  const direto = String(venda.descricao || venda.aparelhoDescricao || '').trim();
  if (direto) return direto;
  if (Array.isArray(venda.itens) && venda.itens.length > 0) {
    const nomes = venda.itens
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const obj = item as Record<string, unknown>;
        return String(obj.descricao || obj.modelo || obj.nome || '').trim();
      })
      .filter(Boolean)
      .slice(0, 3);
    if (nomes.length > 0) return nomes.join(' · ');
  }
  return 'seu aparelho';
}

export function extrairHistoricoFollowupNotinha(anexos: unknown): RegistroFollowupNotinha[] {
  if (!Array.isArray(anexos)) return [];
  const lista: RegistroFollowupNotinha[] = [];
  for (const item of anexos) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (obj.tipo !== TIPO_ANEXO_FOLLOWUP_NOTINHA) continue;
    const enviadoEm = typeof obj.enviado_em === 'string' ? obj.enviado_em.trim() : '';
    if (!enviadoEm || !Number.isFinite(Date.parse(enviadoEm))) continue;
    const tentativa = Number.isFinite(Number(obj.tentativa))
      ? Math.max(1, Math.floor(Number(obj.tentativa)))
      : lista.length + 1;
    const canal: 'n8n' | 'whatsapp' = obj.canal === 'n8n' ? 'n8n' : 'whatsapp';
    const frequencia =
      obj.frequencia === 'semanal'
        ? 'semanal'
        : obj.frequencia === 'diario'
          ? 'diario'
          : undefined;
    lista.push({
      tipo: TIPO_ANEXO_FOLLOWUP_NOTINHA,
      enviado_em: enviadoEm,
      tentativa,
      canal,
      ...(frequencia ? { frequencia } : {}),
    });
  }
  return lista.sort((a, b) => Date.parse(a.enviado_em) - Date.parse(b.enviado_em));
}

export function registrarFollowupNosAnexos(
  anexosAtuais: unknown,
  registro: Omit<RegistroFollowupNotinha, 'tipo'>
): Array<Record<string, unknown>> {
  const lista = Array.isArray(anexosAtuais)
    ? (anexosAtuais.filter((a) => a && typeof a === 'object') as Array<Record<string, unknown>>)
    : [];
  const novo: RegistroFollowupNotinha = {
    tipo: TIPO_ANEXO_FOLLOWUP_NOTINHA,
    enviado_em: registro.enviado_em,
    tentativa: Math.max(1, Math.floor(registro.tentativa)),
    canal: registro.canal,
    ...(registro.frequencia ? { frequencia: registro.frequencia } : {}),
  };
  return [...lista, novo as unknown as Record<string, unknown>];
}

function minutosDoHorario(hhmm: string): number {
  const [h, m] = hhmm.trim().split(':').map(Number);
  return h * 60 + m;
}

function minutosNaTimezone(data: Date, timeZone: string): number {
  try {
    const partes = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(data);
    const hora = Number(partes.find((p) => p.type === 'hour')?.value ?? '0') % 24;
    const minuto = Number(partes.find((p) => p.type === 'minute')?.value ?? '0');
    return hora * 60 + minuto;
  } catch {
    return data.getHours() * 60 + data.getMinutes();
  }
}

export function estaDentroDaJanelaHorario(
  janelaInicio: string,
  janelaFim: string,
  agora: Date = new Date(),
  timeZone = 'America/Sao_Paulo'
): boolean {
  const inicio = horarioValido(janelaInicio)
    ? minutosDoHorario(janelaInicio)
    : minutosDoHorario(CONFIG_FOLLOWUP_NOTINHAS_PADRAO.janelaInicio);
  const fim = horarioValido(janelaFim)
    ? minutosDoHorario(janelaFim)
    : minutosDoHorario(CONFIG_FOLLOWUP_NOTINHAS_PADRAO.janelaFim);
  const atual = minutosNaTimezone(agora, timeZone);

  if (inicio <= fim) {
    return atual >= inicio && atual <= fim;
  }
  // Janela atravessando meia-noite
  return atual >= inicio || atual <= fim;
}

export function estaElegivelParaFollowupNotinha(
  params: ParametrosElegibilidadeFollowup
): ResultadoElegibilidadeFollowup {
  const {
    venda,
    cliente = null,
    config,
    agora = new Date(),
    timeZone = 'America/Sao_Paulo',
    ignorarJanela = false,
    ignorarAtivo = false,
    ultimoFollowupEm = null,
    tentativasAnteriores = 0,
  } = params;

  const historico = extrairHistoricoFollowupNotinha(venda?.anexos);
  const tentativasEnviadas = Math.max(historico.length, Math.max(0, Math.floor(tentativasAnteriores)));

  const ultimoAnexoIso = historico.length > 0 ? historico[historico.length - 1].enviado_em : null;
  let ultimoEnvioEm: string | null = ultimoAnexoIso;
  if (ultimoFollowupEm && Number.isFinite(Date.parse(ultimoFollowupEm))) {
    if (!ultimoEnvioEm || Date.parse(ultimoFollowupEm) > Date.parse(ultimoEnvioEm)) {
      ultimoEnvioEm = ultimoFollowupEm;
    }
  }

  const telefoneNormalizado = resolverTelefoneParaFollowup(venda, cliente);

  const base = {
    tentativasEnviadas,
    ultimoEnvioEm,
    proximoEnvioEm: null as string | null,
    telefoneNormalizado,
  };

  if (!ignorarAtivo && !config.ativo) {
    return { elegivel: false, motivo: 'desativado', ...base };
  }

  if (!venda || venda.ativo === false || vendaCancelada(venda)) {
    return { elegivel: false, motivo: 'venda_inativa_ou_cancelada', ...base };
  }

  if (isVendaAtacado(venda)) {
    return { elegivel: false, motivo: 'venda_atacado', ...base };
  }

  if (extrairAtivacaoDosAnexos(venda.anexos)) {
    return { elegivel: false, motivo: 'ja_assinada', ...base };
  }

  const marcadorAguardando = extrairMarcadorAguardandoAtivacao(venda.anexos);
  const statusGarantia = statusAtivacaoGarantia(
    venda as unknown as Record<string, unknown>,
    (cliente || null) as unknown as Record<string, unknown> | null
  );
  const estaPendente = Boolean(
    venda.dados_cliente_pendente === true ||
      marcadorAguardando ||
      statusGarantia.status === 'pendente'
  );

  if (!estaPendente) {
    return { elegivel: false, motivo: 'nao_pendente', ...base };
  }

  if (!telefoneNormalizado) {
    return { elegivel: false, motivo: 'sem_telefone', ...base };
  }

  if (tentativasEnviadas >= config.maxTentativas) {
    return { elegivel: false, motivo: 'limite_tentativas', ...base };
  }

  if (ultimoEnvioEm) {
    const tsUltimo = Date.parse(ultimoEnvioEm);
    const intervaloMs = INTERVALO_MS_POR_FREQUENCIA[config.frequencia];
    const decorridoMs = agora.getTime() - tsUltimo;
    if (decorridoMs < intervaloMs) {
      return {
        elegivel: false,
        motivo: 'aguardando_intervalo',
        ...base,
        proximoEnvioEm: new Date(tsUltimo + intervaloMs).toISOString(),
      };
    }
  }

  if (!ignorarJanela && !estaDentroDaJanelaHorario(config.janelaInicio, config.janelaFim, agora, timeZone)) {
    return { elegivel: false, motivo: 'fora_da_janela', ...base };
  }

  return { elegivel: true, ...base };
}

function primeiroNomeValido(nome: string | null | undefined): string {
  const limpo = String(nome || '').trim();
  if (!limpo || ehNomeClienteGenerico(limpo) || /aguardando\s+(?:cliente|link|cadastro)/i.test(limpo)) {
    return '';
  }
  const primeiro = limpo.split(/\s+/)[0] || '';
  if (!primeiro || /^(cliente|consumidor|balc[aã]o|pendente)$/i.test(primeiro)) {
    return '';
  }
  return primeiro;
}

export function montarLinkRecibo(vendaId: string, baseUrl?: string): string {
  const base = String(baseUrl || process.env.NEXT_PUBLIC_APP_URL || 'https://app.phonecenter.tech')
    .trim()
    .replace(/\/+$/, '');
  return `${base}/recibo/${vendaId}`;
}

/** Gera a mensagem de follow-up da notinha pendente com link `/recibo/[id]` e aviso de garantia. */
export function montarMensagemFollowupNotinha(ctx: ContextoMensagemFollowupNotinha): string {
  const primeiroNome = primeiroNomeValido(ctx.nomeCliente);
  const loja = String(ctx.nomeLoja || 'Phone Center').trim() || 'Phone Center';
  const aparelho = String(ctx.modeloAparelho || 'seu aparelho').trim() || 'seu aparelho';
  const link = montarLinkRecibo(ctx.vendaId, ctx.baseUrl);
  const pedido = String(ctx.vendaId || '').slice(-6).toUpperCase() || 'RECIBO';

  let saida = normalizarTemplate(ctx.template);

  if (!primeiroNome) {
    saida = saida
      .replace(/Ol[aá],\s*\{\{cliente\}\}!/gi, 'Olá!')
      .replace(/Oi,\s*\{\{cliente\}\}!/gi, 'Oi!');
  }

  const mapa: Record<string, string> = {
    '{{cliente}}': primeiroNome || 'cliente',
    '{{aparelho}}': aparelho,
    '{{loja}}': loja,
    '{{link}}': link,
    '{{pedido}}': pedido,
  };

  for (const [chave, valor] of Object.entries(mapa)) {
    saida = saida.split(chave).join(valor);
  }

  saida = saida.trim();
  if (!saida.includes(link)) {
    saida = `${saida}\n\nLink da sua notinha e garantia:\n${link}`;
  }

  return saida;
}

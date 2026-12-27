import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const COOKIE_MOTOBOY = 'pc_motoboy_sessao';

export type OrigemAparelhoEntrega = 'estoque' | 'fornecedor';

export type StatusEntregaMotoboy =
  | 'aguardando_retirada'
  | 'retirado_fornecedor'
  | 'em_rota'
  | 'entregue'
  | 'cancelada';

export interface DadosEntregaNotificacao {
  vendaId: string;
  numeroVenda: string;
  aparelhoDescricao: string;
  origemAparelho: OrigemAparelhoEntrega;
  imeiVenda?: string | null;
  fornecedorNome?: string | null;
  fornecedorEndereco?: string | null;
  fornecedorTelefone?: string | null;
  clienteNome?: string | null;
  clienteTelefone?: string | null;
  enderecoEntrega: string;
  referenciaEntrega?: string | null;
  valorCorrida: number;
  temUpgrade?: boolean;
  upgradeModelo?: string | null;
  token: string;
}

export interface UpgradeMotoboyInput {
  modelo: string;
  capacidade?: string;
  cor?: string;
  imei?: string;
  bateria?: string;
  estado?: string;
  observacoes?: string;
}

export interface EventoEntregaMotoboy {
  acao: string;
  autor: string;
  em: string;
  tipo?: string;
  whatsapp_enviado?: boolean;
  whatsapp_erro?: string | null;
}

export interface InfoChegadaCliente {
  chegou_em: string | null;
  whatsappEnviado: boolean | null;
  whatsappErro: string | null;
}

export function formatarReaisEntrega(valor: number): string {
  const n = Number.isFinite(valor) ? valor : 0;
  const [i, d] = n.toFixed(2).split('.');
  return `R$ ${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
}

export function normalizarTelefone(raw: unknown): string {
  return String(raw || '').replace(/\D/g, '');
}

export function telefoneParaWhatsApp(raw: unknown): string {
  const d = normalizarTelefone(raw);
  if (d.length < 10) return '';
  return d.length <= 11 ? `55${d}` : d;
}

export function gerarTokenEntrega(): string {
  return randomBytes(16).toString('base64url');
}

export function gerarLinkMaps(endereco: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endereco.trim())}`;
}

export function validarPinMotoboy(pin: unknown): string | null {
  const limpo = String(pin || '').replace(/\D/g, '');
  if (limpo.length !== 4) return null;
  return limpo;
}

export function gerarHashPin(pin: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verificarHashPin(pin: string, hashArmazenado: string | null | undefined): boolean {
  if (!hashArmazenado || !hashArmazenado.includes(':')) return false;
  const [salt, expectedHex] = hashArmazenado.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = scryptSync(pin, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function textoNotificacaoMotoboy(e: DadosEntregaNotificacao, origin: string): string {
  const base = origin.replace(/\/$/, '');
  const linhas = [
    `*NOVA ENTREGA — Venda #${e.numeroVenda}*`,
    `Aparelho: *${e.aparelhoDescricao || 'Produto'}*`,
    '',
  ];

  if (e.origemAparelho === 'fornecedor') {
    const fornecedor = [e.fornecedorNome, e.fornecedorEndereco].filter(Boolean).join(': ');
    linhas.push(`*1️⃣ RETIRAR NO FORNECEDOR*`);
    linhas.push(fornecedor || 'Combinado com a loja');
    if (e.fornecedorTelefone) linhas.push(`Tel. fornecedor: ${e.fornecedorTelefone}`);
    linhas.push(`⚠️ Tirar foto e informar o IMEI na retirada.`);
    linhas.push('');
    linhas.push(`*2️⃣ ENTREGAR AO CLIENTE*`);
  } else {
    if (e.imeiVenda) linhas.push(`IMEI (estoque): ${e.imeiVenda}`);
    linhas.push(`*DESTINO — CLIENTE*`);
  }

  const contatoCliente = [e.clienteNome || 'Cliente', e.clienteTelefone ? `(${e.clienteTelefone})` : '']
    .filter(Boolean)
    .join(' ');
  linhas.push(contatoCliente);
  linhas.push(e.enderecoEntrega);
  if (e.referenciaEntrega) linhas.push(`Ref.: ${e.referenciaEntrega}`);
  linhas.push(`Mapa: ${gerarLinkMaps(e.enderecoEntrega)}`);

  if (e.temUpgrade) {
    linhas.push('');
    linhas.push(
      `🔁 *UPGRADE/TROCA:* recolher aparelho do cliente${e.upgradeModelo ? ` (${e.upgradeModelo})` : ''}.`,
    );
  }

  linhas.push('');
  linhas.push(`💰 *Sua corrida:* ${formatarReaisEntrega(e.valorCorrida)}`);
  linhas.push(`🔗 *Seu link único:* ${base}/entrega/${e.token}`);

  return linhas.join('\n');
}

export function textoClienteEmRota(params: {
  clienteNome?: string | null;
  numeroVenda: string;
  aparelhoDescricao?: string | null;
  motoboyNome?: string | null;
  reciboLink: string;
  confirmacaoLink?: string | null;
}): string {
  const primeiroNome = String(params.clienteNome || '').trim().split(/\s+/)[0] || 'Cliente';
  const motoboy = params.motoboyNome ? ` com *${params.motoboyNome}*` : '';
  const confirmacaoLimpa = String(params.confirmacaoLink || '').trim();
  const linhas = [
    `Olá ${primeiroNome}! Seu pedido *#${params.numeroVenda}*${params.aparelhoDescricao ? ` (${params.aparelhoDescricao})` : ''} *saiu para entrega*${motoboy}! 🛵`,
    '',
    `Aproveite para concluir os dados da sua notinha — é só assim que a *garantia começa a valer de verdade a partir da data da compra*.`,
    params.reciboLink,
  ];
  if (confirmacaoLimpa) {
    linhas.push(
      '',
      'Confirme seu *endereço/localização* (e o recebimento quando o aparelho chegar) em 1 toque:',
      confirmacaoLimpa,
    );
  }
  return linhas.join('\n');
}

export function mensagemMotoboyChegouParaCliente(params: {
  clienteNome?: string | null;
  motoboyNome?: string | null;
  aparelhoDescricao?: string | null;
  numeroVenda?: string | null;
  enderecoEntrega?: string | null;
  lojaNome?: string | null;
  confirmacaoLink?: string | null;
}): string {
  const primeiroNome = String(params.clienteNome || '').trim().split(/\s+/)[0] || 'Cliente';
  const motoboyLimpo = String(params.motoboyNome || '').trim();
  const motoboyTexto = motoboyLimpo ? `O motoboy *${motoboyLimpo}*` : 'Nosso motoboy';
  const aparelhoLimpo = String(params.aparelhoDescricao || '').trim();
  const numeroLimpo = String(params.numeroVenda || '').trim();
  const pedidoParte = [
    numeroLimpo ? `o pedido *#${numeroLimpo}*` : 'sua entrega',
    aparelhoLimpo ? `(${aparelhoLimpo})` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const linhas = [
    `Olá ${primeiroNome}! 🛵📍`,
    `${motoboyTexto} *acabou de chegar no endereço* com ${pedidoParte}.`,
  ];

  const enderecoLimpo = String(params.enderecoEntrega || '').trim();
  if (enderecoLimpo) {
    linhas.push(`Endereço: ${enderecoLimpo}`);
  }

  linhas.push('', 'Por favor, venha receber sua entrega assim que puder. Qualquer dúvida, estamos à disposição!');

  const confirmacaoLimpa = String(params.confirmacaoLink || '').trim();
  if (confirmacaoLimpa) {
    linhas.push('', 'Quando estiver com o aparelho em mãos, confirme o recebimento por aqui:', confirmacaoLimpa);
  }

  return linhas.join('\n');
}

export function extrairInfoChegadaCliente(
  eventos: unknown,
  chegouEmDireto?: string | null,
): InfoChegadaCliente {
  if (Array.isArray(eventos)) {
    for (let i = eventos.length - 1; i >= 0; i -= 1) {
      const ev = eventos[i];
      if (!ev || typeof ev !== 'object') continue;
      const tipo = typeof (ev as Record<string, unknown>).tipo === 'string'
        ? String((ev as Record<string, unknown>).tipo)
        : '';
      const acao = typeof (ev as Record<string, unknown>).acao === 'string'
        ? String((ev as Record<string, unknown>).acao)
        : '';
      if (tipo === 'chegada_cliente' || /chegou no cliente/i.test(acao)) {
        const emRaw = (ev as Record<string, unknown>).em;
        const em = typeof emRaw === 'string' && emRaw.trim() ? emRaw : null;
        const enviadoRaw = (ev as Record<string, unknown>).whatsapp_enviado;
        const erroRaw = (ev as Record<string, unknown>).whatsapp_erro;
        return {
          chegou_em: em || (typeof chegouEmDireto === 'string' && chegouEmDireto.trim() ? chegouEmDireto : null),
          whatsappEnviado: typeof enviadoRaw === 'boolean' ? enviadoRaw : null,
          whatsappErro: typeof erroRaw === 'string' && erroRaw.trim() ? erroRaw : null,
        };
      }
    }
  }

  return {
    chegou_em: typeof chegouEmDireto === 'string' && chegouEmDireto.trim() ? chegouEmDireto : null,
    whatsappEnviado: null,
    whatsappErro: null,
  };
}

export function validarImeiBasico(raw: unknown): string | null {
  const dig = String(raw || '').replace(/\D/g, '');
  if (dig.length < 8 || dig.length > 20) return null;
  return dig;
}

export function resumirCorridas(
  entregas: Array<{ valor_corrida?: number | string | null; status_pagamento_corrida?: string | null; status?: string | null }>,
): { total: number; aReceber: number; recebido: number; pendentes: number; concluidas: number } {
  let aReceber = 0;
  let recebido = 0;
  let pendentes = 0;
  let concluidas = 0;

  for (const e of entregas) {
    if (e.status === 'cancelada') continue;
    const valor = Number(e.valor_corrida) || 0;
    if (e.status === 'entregue') concluidas += 1;
    else pendentes += 1;
    if (e.status_pagamento_corrida === 'pago') recebido += valor;
    else aReceber += valor;
  }

  return {
    total: pendentes + concluidas,
    aReceber: Math.round(aReceber * 100) / 100,
    recebido: Math.round(recebido * 100) / 100,
    pendentes,
    concluidas,
  };
}

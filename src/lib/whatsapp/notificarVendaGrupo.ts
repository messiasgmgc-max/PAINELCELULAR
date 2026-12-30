import { grupoDaLoja } from './gruposLoja';
import { rotuloCondicao } from './condicao';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ehNomeDeGrupoDeAtacado } from '@/lib/atacado/saidaPeloGrupo';
import { categoriaDoItem } from '@/lib/vendas/vendaSimples';
import { ehTroca } from '@/lib/pdv/pagamentos';
import { isVendaAtacado } from '@/lib/vendas/pendencias';
import {
  enviarMidiaWhatsApp,
  enviarTextoWhatsApp,
} from '@/lib/whatsappService';

export type TipoGrupoVenda = 'varejo' | 'atacado';

export interface GrupoWhatsAppCandidato {
  id?: string;
  subject?: string;
  name?: string;
}

export interface ItemVendaNotificacao {
  categoria?: string | null;
  descricao?: string | null;
  condicaoOriginal?: string | null;
  condicao?: string | null;
  modelo?: string | null;
  capacidade?: string | null;
  cor?: string | null;
  imei?: string | null;
  codigo?: string | null;
  quantidade?: number | null;
  valor?: number | null;
  valorExibir?: number | null;
  valorUnitario?: number | null;
  total?: number | null;
  observacao?: string | null;
}

export interface PagamentoVendaNotificacao {
  id?: string;
  metodo?: string | null;
  valor?: number | null;
  parcelas?: number | null;
  descricao?: string | null;
  imei?: string | null;
  bateria?: string | null;
  observacao?: string | null;
}

export interface UpgradeDaVenda {
  estado: string;
  dados: {
    marca?: string;
    modelo?: string;
    capacidade?: string;
    cor?: string;
    condicao?: string;
    imei?: string;
    saude_bateria?: string;
    custo?: number;
  };
}

export interface EntregaVendaGrupo {
  origem_aparelho?: 'estoque' | 'fornecedor' | string | null;
  fornecedor_nome?: string | null;
  fornecedor_endereco?: string | null;
  fornecedor_telefone?: string | null;
  endereco_entrega?: string | null;
  referencia_entrega?: string | null;
  motoboy_nome?: string | null;
  valor_corrida?: number | string | null;
}

const SEPARADOR_GRUPO = '━━━━━━━━━━━━━━━━━━';

export interface VendaParaNotificacaoGrupo {
  id: string;
  loja_id?: string | null;
  clienteId?: string | null;
  clienteNome?: string | null;
  clienteTelefone?: string | null;
  vendedor?: string | null;
  tipoEntrega?: string | null;
  tipoVenda?: string | null;
  tipo_venda?: string | null;
  canal?: string | null;
  origem_venda?: string | null;
  descricao?: string | null;
  observacao?: string | null;
  observacoes?: string | null;
  itens?: ItemVendaNotificacao[] | null;
  pagamentos?: PagamentoVendaNotificacao[] | null;
  valor?: number | null;
  valorPago?: number | null;
  saldoDevedor?: number | null;
  descontoTotal?: number | null;
  metodo?: string | null;
  status?: string | null;
  garantia?: string | null;
  dataPagamento?: string | null;
  dataVencimento?: string | null;
  created_at?: string | null;
  anexos?: unknown;
}

export interface AnexoVendaGrupo {
  tipo: 'aparelho' | 'comprovante' | 'termo' | 'upgrade' | 'termo_assinado';
  caminho?: string | null;
  url?: string | null;
  nome?: string | null;
}

const ROTULO_ANEXO_GRUPO = {
  aparelho: 'aparelho vendido / IMEI',
  comprovante: 'comprovantes de pagamento',
  upgrade: 'aparelho recebido na troca',
  termo: 'termo',
} as const;

function categoriaAnexo(tipo: AnexoVendaGrupo['tipo']): keyof typeof ROTULO_ANEXO_GRUPO | null {
  // Assinatura digital do cliente fica apenas na notinha e no site (nunca vai ao grupo).
  if (tipo === 'termo_assinado') return null;
  return tipo;
}

export function anexosProntosParaGrupo(venda: VendaParaNotificacaoGrupo, _tipo: TipoGrupoVenda): AnexoVendaGrupo[] {
  // Não espera mais a assinatura do cliente: encaminha todos os anexos disponíveis junto com a venda.
  return extrairAnexosEnviaveisGrupo(venda.anexos);
}

export function textoDoLoteDeAnexos(tipos: AnexoVendaGrupo['tipo'][]): string {
  const categorias = new Set(tipos.map(categoriaAnexo).filter((c): c is keyof typeof ROTULO_ANEXO_GRUPO => c !== null));
  const rotulos = Object.entries(ROTULO_ANEXO_GRUPO)
    .filter(([categoria]) => categorias.has(categoria as keyof typeof ROTULO_ANEXO_GRUPO))
    .map(([, rotulo]) => rotulo);
  return rotulos.length ? `📎 *Anexos:* ${new Intl.ListFormat('pt-BR').format(rotulos)}.` : '';
}

export function inferirMimeDoAnexo(caminhoOuNome?: string | null): {
  mimetype: string;
  mediatype: 'image' | 'document';
  nomeArquivo: string;
} {
  const bruto = String(caminhoOuNome || '').trim();
  const base = bruto.split('/').pop() || 'anexo.jpg';
  const lower = base.toLowerCase();
  if (lower.endsWith('.pdf')) {
    return { mimetype: 'application/pdf', mediatype: 'document', nomeArquivo: base };
  }
  if (lower.endsWith('.png')) {
    return { mimetype: 'image/png', mediatype: 'image', nomeArquivo: base };
  }
  if (lower.endsWith('.webp')) {
    return { mimetype: 'image/webp', mediatype: 'image', nomeArquivo: base };
  }
  return { mimetype: 'image/jpeg', mediatype: 'image', nomeArquivo: base };
}

/**
 * Filtra de `vendas.anexos` os arquivos visuais/documentos que devem acompanhar
 * a confirmação da venda no grupo (aparelho/IMEI, comprovante, upgrade, termo).
 * A assinatura digital do cliente (`termo_assinado`) fica apenas na notinha e no site.
 */
export function extrairAnexosEnviaveisGrupo(anexos: unknown): AnexoVendaGrupo[] {
  if (!Array.isArray(anexos)) return [];
  const saida: AnexoVendaGrupo[] = [];
  for (const item of anexos) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const tipo = String(obj.tipo || '').trim();
    if (tipo !== 'comprovante' && tipo !== 'termo' && tipo !== 'aparelho' && tipo !== 'upgrade') {
      continue;
    }
    const caminho = typeof obj.caminho === 'string' ? obj.caminho.trim() : '';
    const url = typeof obj.url === 'string' ? obj.url.trim() : '';
    if (!caminho && !url) continue;
    saida.push({
      tipo,
      caminho: caminho || null,
      url: url || null,
      nome: typeof obj.nome === 'string' ? obj.nome.trim() : null,
    });
  }
  return saida;
}

export const MARCADOR_VENDA_SITE_GRUPO = '_Registrada pelo site · Painel Phone Center_';

function normalizarTextoGrupo(texto: string): string {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatarReais(valor: number): string {
  const num = Number.isFinite(valor) ? valor : 0;
  return `R$ ${num.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function formatarDataHoraBrasilia(iso?: string | null): string {
  const dt = iso ? new Date(iso) : new Date();
  const alvo = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(alvo);
  const get = (t: string) => partes.find((p) => p.type === t)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

function formatarDataCurtaBr(iso?: string | null): string {
  if (!iso) return '';
  const texto = String(iso).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    const [ano, mes, dia] = texto.split('-');
    return `${dia}/${mes}/${ano}`;
  }
  const dt = new Date(texto);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(dt);
}

function labelMetodoPagamento(metodo?: string | null): string {
  const m = String(metodo || '').trim().toLowerCase();
  if (!m) return 'Não informado';
  if (m === 'pix') return 'PIX';
  if (m === 'dinheiro') return 'Dinheiro';
  if (m === 'debito' || m === 'cartao_debito') return 'Cartão Débito';
  if (m === 'credito' || m === 'cartao_credito') return 'Cartão Crédito';
  if (m === 'troca' || m === 'upgrade' || m === 'trade_in' || m === 'trade-in') return 'Upgrade / Troca';
  if (m === 'fiado' || m === 'prazo') return 'Fiado / A Prazo';
  if (m === 'crediario') return 'Crediário';
  if (m === 'transferencia' || m === 'ted') return 'Transferência';
  if (m === 'link') return 'Link de Pagamento';
  return m.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function ehPagamentoTroca(p: PagamentoVendaNotificacao): boolean {
  const m = String(p?.metodo || '').trim().toLowerCase();
  return m === 'troca' || m === 'upgrade' || m === 'trade_in' || m === 'trade-in';
}

/**
 * Determina se a venda deve ir para o grupo de ATACADO ou para VENDAS - SAÍDAS (varejo).
 */
export function classificarCanalVendaGrupo(
  venda: Partial<VendaParaNotificacaoGrupo> | null | undefined,
  origem?: string | null
): TipoGrupoVenda {
  if (String(origem || '').trim().toLowerCase() === 'atacado') {
    return 'atacado';
  }
  if (venda && isVendaAtacado(venda)) {
    return 'atacado';
  }
  return 'varejo';
}

/**
 * Seleciona o grupo de atacado na lista de grupos da Evolution API, priorizando
 * nomes como "ATACADO - SAÍDAS" ou "ATACADO" e desempatando pelo nome da loja.
 */
export function escolherGrupoAtacado(
  grupos: GrupoWhatsAppCandidato[],
  nomeLoja?: string | null
): { id: string; nome: string } | null {
  const validos = (grupos || [])
    .filter((g): g is { id: string; subject?: string; name?: string } => typeof g?.id === 'string' && g.id.endsWith('@g.us'))
    .map((g) => ({
      id: g.id,
      nome: String(g.subject || g.name || '').trim(),
      norm: normalizarTextoGrupo(g.subject || g.name || ''),
    }))
    .filter((g) => Boolean(g.norm) && ehNomeDeGrupoDeAtacado(g.nome));

  if (validos.length === 0) return null;

  const lojaTokens = normalizarTextoGrupo(nomeLoja || '')
    .split(' ')
    .filter((t) => t.length >= 4);
  const temNomeLoja = (norm: string) => lojaTokens.length > 0 && lojaTokens.some((t) => norm.includes(t));

  const candidatos = validos
    .map((g) => {
      let score = 40;
      const temSaidas = /\bsaidas?\b/.test(g.norm);
      const temVendas = /\bvendas?\b/.test(g.norm);
      const temLista = /\blista\b|\bclientes?\b|\blogistas?\b|\blojistas?\b/.test(g.norm);

      if (g.norm === 'atacado saidas' || g.norm === 'atacado e saidas') score += 80;
      else if (temSaidas) score += 60;
      else if (temVendas) score += 45;
      else if (g.norm === 'atacado') score += 35;

      if (temNomeLoja(g.norm)) score += 25;
      if (temLista && !temSaidas && !temVendas) score -= 25;
      return { ...g, score };
    })
    .sort((a, b) => b.score - a.score);

  return { id: candidatos[0].id, nome: candidatos[0].nome };
}

/**
 * Formata a mensagem de resumo de venda lançada pelo site para envio no grupo do WhatsApp.
 */
export function formatarMensagemVendaGrupo(
  venda: VendaParaNotificacaoGrupo,
  opcoes?: {
    upgrades?: UpgradeDaVenda[];
    entrega?: EntregaVendaGrupo | null;
    tipo?: TipoGrupoVenda;
    nomeLoja?: string | null;
    telefoneCliente?: string | null;
  }
): string {
  const tipo: TipoGrupoVenda = opcoes?.tipo || classificarCanalVendaGrupo(venda);
  const codigo = String(venda.id || '').replace(/-/g, '').slice(-6).toUpperCase() || '000000';
  const nomeLoja = String(opcoes?.nomeLoja || '').trim();
  const sufixoLoja = nomeLoja ? ` · ${nomeLoja.toUpperCase()}` : '';

  const cabecalho =
    tipo === 'atacado'
      ? `📦 *VENDA ATACADO #${codigo}*${sufixoLoja}`
      : `🛒 *VENDA #${codigo}*${sufixoLoja}`;

  const clienteNome = String(venda.clienteNome || '').trim() || (tipo === 'atacado' ? 'Lojista' : 'Cliente');
  const telefone = String(opcoes?.telefoneCliente || venda.clienteTelefone || '').trim();
  const vendedor = String(venda.vendedor || '').trim();
  const dataHora = formatarDataHoraBrasilia(venda.dataPagamento || venda.created_at);

  const linhas: string[] = [cabecalho, SEPARADOR_GRUPO];
  linhas.push(`👤 *${tipo === 'atacado' ? 'Lojista' : 'Cliente'}:* ${clienteNome}`);
  if (telefone) {
    linhas.push(`📞 ${telefone}`);
  }
  const metaLinha = [vendedor ? `🧑‍💼 *Vendedor:* ${vendedor}` : '', `🕒 ${dataHora}`].filter(Boolean).join(' · ');
  if (metaLinha) {
    linhas.push(metaLinha);
  }

  // Itens da venda
  const itens = Array.isArray(venda.itens) ? venda.itens.filter(Boolean) : [];
  if (itens.length > 0) {
    const totalUnidades = itens.reduce((acc, it) => acc + Math.max(1, Number(it.quantidade) || 1), 0);
    linhas.push('');
    linhas.push(`📱 *ITENS (${totalUnidades} un)*`);
    itens.forEach((it) => {
      const qtd = Math.max(1, Number(it.quantidade) || 1);
      const descBase =
        String(it.descricao || '').trim() ||
        [it.modelo, it.capacidade, it.cor].map((p) => String(p || '').trim()).filter(Boolean).join(' ') ||
        'Item';
      const imei = String(it.imei || '').trim();
      const codigoItem = String(it.codigo || '').trim();
      const ident = imei
        ? descBase.includes(imei)
          ? ''
          : ` · IMEI ${imei}`
        : codigoItem && !descBase.includes(codigoItem)
          ? ` · ID ${codigoItem}`
          : '';
      const valorItem = Number(it.total ?? (Number(it.valor ?? it.valorExibir ?? it.valorUnitario ?? 0) * qtd));
      const precoStr = valorItem > 0 ? ` — *${formatarReais(valorItem)}*` : '';
      const prefixQtd = qtd > 1 ? `${qtd}x ` : '';
      linhas.push(`• ${prefixQtd}${descBase}${ident}${rotuloCondicao(it.condicaoOriginal || it.condicao)}${precoStr}`);
    });
  } else if (venda.descricao) {
    linhas.push('');
    linhas.push(`📱 *ITEM*`);
    linhas.push(`• ${String(venda.descricao).trim()}`);
  }

  // Upgrade / Troca
  const pagamentos = Array.isArray(venda.pagamentos) ? venda.pagamentos.filter(Boolean) : [];
  const trocas = pagamentos.filter(ehPagamentoTroca);
  const upgrades = opcoes?.upgrades || [];
  const resumoPdv = venda.descricao?.match(/\|\s*Upgrade:\s*([^|]+)/i)?.[1]?.trim();
  if (upgrades.length) {
    const estados: Record<string, string> = {
      pendente: 'Aguardando conferência', aprovado: 'Entrada autorizada', devolvido: 'Devolvido',
      saiu: 'Saiu no mesmo dia', excluido: 'Excluído da fila',
    };
    linhas.push('', '🔄 *UPGRADE / TROCA*');
    upgrades.forEach(({ dados: d, estado }, i) => {
      const pagamento = trocas.find(t => d.imei && t.imei === d.imei)
        || (trocas.length === upgrades.length ? trocas[i] : undefined);
      const marca = d.marca && !d.modelo?.toLowerCase().startsWith(d.marca.toLowerCase()) ? d.marca : '';
      const modelo = d.modelo ? [marca, d.modelo, d.capacidade, d.cor].filter(Boolean).join(' ')
        : pagamento?.descricao || 'Modelo a conferir';
      const imei = d.imei || pagamento?.imei;
      const bateria = d.saude_bateria || pagamento?.bateria;
      const valor = Number(pagamento?.valor ?? d.custo);
      linhas.push(`• *${modelo}*${rotuloCondicao(d.condicao)}`);
      const det = [`IMEI ${imei || 'a conferir'}`, bateria && `Bat ${String(bateria).replace(/%$/, '')}%`].filter(Boolean).join(' · ');
      linhas.push(`  ${det}`);
      const fin = [valor > 0 && `Avaliação ${formatarReais(valor)}`, estados[estado]].filter(Boolean).join(' · ');
      if (fin) linhas.push(`  ${fin}`);
    });
  } else if (resumoPdv && (!trocas.length || (trocas.length === 1 && !trocas[0].descricao))) {
    linhas.push('', '🔄 *UPGRADE / TROCA*', `• ${resumoPdv}`);
  } else if (trocas.length > 0) {
    linhas.push('', '🔄 *UPGRADE / TROCA*');
    trocas.forEach((t) => {
      const detalhes = [
        t.descricao ? String(t.descricao).trim() : '',
        t.imei ? `IMEI ${String(t.imei).trim()}` : '',
        t.bateria ? `Bat ${String(t.bateria).trim()}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const valorTroca = Number(t.valor || 0);
      const valorStr = valorTroca > 0 ? ` — *${formatarReais(valorTroca)}*` : '';
      linhas.push(`• ${detalhes || 'Aparelho na troca'}${valorStr}`);
    });
  }

  // Entrega / Motoboy / Fornecedor
  const entrega = opcoes?.entrega;
  if (entrega && (entrega.endereco_entrega || entrega.origem_aparelho === 'fornecedor' || entrega.fornecedor_nome)) {
    const ehFornecedor = entrega.origem_aparelho === 'fornecedor';
    const corridaNum = Number(entrega.valor_corrida || 0);
    linhas.push('', '🛵 *ENTREGA — MOTOBOY*');

    const motoboyInfo = [
      entrega.motoboy_nome ? `*Motoboy:* ${entrega.motoboy_nome}` : '',
      corridaNum > 0 ? `Corrida *${formatarReais(corridaNum)}*` : '',
    ].filter(Boolean).join(' · ');
    if (motoboyInfo) {
      linhas.push(`• ${motoboyInfo}`);
    }

    if (ehFornecedor) {
      const nomeForn = String(entrega.fornecedor_nome || '').trim();
      linhas.push(`• *Origem:* Fornecedor${nomeForn ? ` — *${nomeForn}*` : ''}`);
      if (entrega.fornecedor_telefone) {
        linhas.push(`  Tel. forn.: ${String(entrega.fornecedor_telefone).trim()}`);
      }
      if (entrega.fornecedor_endereco) {
        linhas.push(`  Retirada: ${String(entrega.fornecedor_endereco).trim()}`);
      }
    } else {
      linhas.push(`• *Origem:* Estoque da loja`);
    }

    if (entrega.endereco_entrega) {
      linhas.push(`• *Endereço:* ${String(entrega.endereco_entrega).trim()}`);
      if (entrega.referencia_entrega) {
        linhas.push(`  Ref.: ${String(entrega.referencia_entrega).trim()}`);
      }
    }
  }

  // Totais e pagamento
  const valorTotal = Number(venda.valor || 0);
  const desconto = Number(venda.descontoTotal || 0);
  linhas.push('', SEPARADOR_GRUPO);
  linhas.push(`💰 *TOTAL: ${formatarReais(valorTotal)}*${desconto > 0 ? ` _(desc. ${formatarReais(desconto)})_` : ''}`);

  if (pagamentos.length > 0) {
    const partesPgto = pagamentos.map((p) => {
      const label = labelMetodoPagamento(p.metodo);
      const parcelas = Number(p.parcelas || 1);
      const parcStr = parcelas > 1 ? ` ${parcelas}x` : '';
      const val = Number(p.valor || 0);
      if (pagamentos.length > 1 || val > 0) {
        return `${label}${parcStr}${val > 0 ? ` (${formatarReais(val)})` : ''}`;
      }
      return `${label}${parcStr}`;
    });
    linhas.push(`💳 *Pagamento:* ${partesPgto.join(' + ')}`);
  } else if (venda.metodo) {
    linhas.push(`💳 *Pagamento:* ${labelMetodoPagamento(venda.metodo)}`);
  }

  const saldoDevedor = Number(venda.saldoDevedor || 0);
  const status = String(venda.status || '').toLowerCase();
  if (saldoDevedor > 0.01) {
    const venc = formatarDataCurtaBr(venda.dataVencimento);
    linhas.push(`⚠️ *Saldo em aberto:* ${formatarReais(saldoDevedor)}${venc ? ` (venc. ${venc})` : ''}`);
  } else if (status === 'pendente' || status === 'parcial') {
    const pago = Number(venda.valorPago || 0);
    const falta = Math.max(0, valorTotal - pago);
    if (falta > 0.01) {
      const venc = formatarDataCurtaBr(venda.dataVencimento);
      linhas.push(`⚠️ *Saldo em aberto:* ${formatarReais(falta)}${venc ? ` (venc. ${venc})` : ''}`);
    }
  }

  const extras: string[] = [];
  const tipoEntrega = String(venda.tipoEntrega || '').trim();
  if (!entrega && tipoEntrega && tipoEntrega.toLowerCase() !== 'varejo' && tipoEntrega.toLowerCase() !== 'atacado') {
    extras.push(`🚚 ${tipoEntrega}`);
  }
  const origemVenda = String(venda.origem_venda || '').trim();
  if (origemVenda) {
    extras.push(`📍 Origem: ${origemVenda}`);
  }
  if (extras.length > 0) {
    linhas.push(extras.join(' · '));
  }

  const obs = String(venda.observacao || venda.observacoes || '').trim();
  if (obs) {
    linhas.push(`📝 *Obs:* ${obs}`);
  }

  linhas.push('');
  linhas.push(MARCADOR_VENDA_SITE_GRUPO);

  return linhas.join('\n');
}

export async function resolverGrupoDestinoVenda(
  lojaId: string | null | undefined,
  tipo: TipoGrupoVenda,
  nomeLoja?: string | null
): Promise<{ id: string; nome: string } | null> {
  const grupo = await grupoDaLoja(lojaId, tipo === 'atacado' ? 'atacado' : 'vendas');
  return grupo ? { id: grupo.jid, nome: grupo.nome } : null;
}

export interface ParamsNotificarVendaGrupo {
  supabase: SupabaseClient | null | undefined;
  lojaId?: string | null;
  venda: VendaParaNotificacaoGrupo;
  origem?: string | null;
  forcarTipo?: TipoGrupoVenda;
  entrega?: EntregaVendaGrupo | null;
  forcar?: boolean;
}

export interface ResultadoNotificarVendaGrupo {
  enviado: boolean;
  tipo: TipoGrupoVenda;
  grupoId?: string;
  grupoNome?: string;
  anexosEnviados?: number;
  motivo?: string;
}

async function baixarBase64DoAnexo(
  supabase: SupabaseClient | null | undefined,
  anexo: AnexoVendaGrupo
): Promise<{ base64: string; mimetype: string; mediatype: 'image' | 'document'; nomeArquivo: string } | null> {
  // Prioriza base64 inline salvo direto em `vendas.anexos` (instantâneo, sem round-trip ao Storage).
  if (anexo.url) {
    const matchData = anexo.url.match(/^data:([^;]+);base64,([\s\S]+)$/i);
    if (matchData?.[1] && matchData?.[2]) {
      const mimetype = matchData[1].toLowerCase();
      const mediatype: 'image' | 'document' = mimetype.startsWith('image/') ? 'image' : 'document';
      const ext = mimetype.includes('pdf') ? 'pdf' : mimetype.includes('png') ? 'png' : mimetype.includes('webp') ? 'webp' : 'jpg';
      return {
        base64: matchData[2].replace(/\s+/g, ''),
        mimetype,
        mediatype,
        nomeArquivo: anexo.nome || `${anexo.tipo}.${ext}`,
      };
    }
  }

  if (anexo.caminho && supabase && typeof (supabase as any).storage?.from === 'function') {
    try {
      const { data, error } = await supabase.storage.from('vendas-anexos').download(anexo.caminho);
      if (!error && data) {
        const arr = await data.arrayBuffer();
        const buf = Buffer.from(arr);
        if (buf.length > 0) {
          const info = inferirMimeDoAnexo(anexo.nome || anexo.caminho);
          const mimeReal = data.type && data.type !== 'application/octet-stream' ? data.type : info.mimetype;
          const mediatypeReal: 'image' | 'document' = mimeReal.startsWith('image/') ? 'image' : 'document';
          return {
            base64: buf.toString('base64'),
            mimetype: mimeReal,
            mediatype: mediatypeReal,
            nomeArquivo: info.nomeArquivo,
          };
        }
      }
    } catch (err) {
      console.warn('[Notificar Venda Grupo] Falha ao baixar anexo do Storage:', err);
    }
  }

  return null;
}

async function enviarAnexosNoGrupo(params: {
  supabase: SupabaseClient | null | undefined;
  lojaId: string | null;
  grupoId: string;
  venda: Pick<VendaParaNotificacaoGrupo, 'id' | 'clienteNome'>;
  anexos: AnexoVendaGrupo[];
  legendaPrimeiraMidia?: string;
}): Promise<AnexoVendaGrupo['tipo'][]> {
  const { supabase, lojaId, grupoId, venda, anexos, legendaPrimeiraMidia } = params;
  const enviados: AnexoVendaGrupo['tipo'][] = [];
  if (!anexos.length) return enviados;
  const cache = supabase?.from('whatsapp_antiflood_cache');
  const trava = `notificacao_venda_lote:${lojaId || 'sem-loja'}:${venda.id}`;
  const agora = Date.now();

  if (cache) {
    // Um novo anexo pode chegar quase ao mesmo tempo.
    await cache.delete().eq('chave', trava).lt('timestamp', agora - 10 * 60 * 1000);
    const { error } = await cache.insert({ chave: trava, timestamp: agora, created_at: new Date(agora).toISOString() });
    if (error?.code === '23505') return enviados;
    if (error) throw error;
  }
  try {
    const ordem = Object.keys(ROTULO_ANEXO_GRUPO);
    const lote = anexos
      .map((anexo, i) => ({ anexo, i }))
      .filter(({ anexo }) => categoriaAnexo(anexo.tipo) !== null)
      .sort((a, b) => {
        const ca = categoriaAnexo(a.anexo.tipo) || 'termo';
        const cb = categoriaAnexo(b.anexo.tipo) || 'termo';
        return ordem.indexOf(ca) - ordem.indexOf(cb);
      });

    for (const { anexo, i } of lote) {
      const idAnexo = anexo.caminho || `${anexo.tipo}-${i}`;
      const chaveAnexo = `notificacao_venda_anexo:${lojaId || 'sem-loja'}:${venda.id}:${idAnexo}`.slice(0, 240);

      if (supabase && typeof (supabase as any).from === 'function') {
        try {
          const { data: jaEnviado } = await supabase
            .from('whatsapp_antiflood_cache')
            .select('chave')
            .eq('chave', chaveAnexo)
            .limit(1);
          if (Array.isArray(jaEnviado) && jaEnviado.length > 0) continue;
        } catch {
          // segue
        }
      }

      const midia = await baixarBase64DoAnexo(supabase, anexo);
      if (!midia) continue;

      const legenda = enviados.length === 0 && legendaPrimeiraMidia ? legendaPrimeiraMidia : undefined;
      const res = await enviarMidiaWhatsApp({
        lojaId,
        telefone: grupoId,
        base64: midia.base64,
        mimetype: midia.mimetype,
        mediatype: midia.mediatype,
        nomeArquivo: midia.nomeArquivo,
        ...(legenda ? { legenda } : {}),
      });

      if (res.success) {
        enviados.push(anexo.tipo);
        if (supabase && typeof (supabase as any).from === 'function') {
          try {
            const ts = Date.now();
            await supabase.from('whatsapp_antiflood_cache').upsert(
              [{ chave: chaveAnexo, timestamp: ts, created_at: new Date(ts).toISOString() }],
              { onConflict: 'chave' }
            );
          } catch {
            // silencioso
          }
        }
      }
    }
  } finally {
    if (cache) await cache.delete().eq('chave', trava).eq('timestamp', agora);
  }
  return enviados;
}

/**
 * Envia um anexo adicionado posteriormente (comprovante, termo ou foto do upgrade)
 * para o mesmo grupo da venda no WhatsApp, sem duplicar envios já feitos.
 */
export async function enviarAnexoVendaNoGrupoWhatsApp(params: {
  supabase: SupabaseClient | null | undefined;
  lojaId: string | null;
  venda: VendaParaNotificacaoGrupo;
  anexo: AnexoVendaGrupo;
}): Promise<{ enviado: boolean; motivo?: string }> {
  const { supabase, venda, anexo } = params;
  const lojaId = params.lojaId || venda.loja_id || null;
  if (!venda?.id) return { enviado: false, motivo: 'Venda sem ID.' };

  // A assinatura digital do cliente fica somente na notinha e no site.
  if (anexo.tipo === 'termo_assinado') {
    return { enviado: false, motivo: 'Assinatura do cliente fica apenas na notinha e no site.' };
  }
  const tipo = classificarCanalVendaGrupo(venda, null);
  const anexos = anexosProntosParaGrupo({ ...venda, anexos: venda.anexos ?? [anexo] }, tipo);
  if (!anexos.length) return { enviado: false, motivo: 'Nenhum anexo enviável.' };
  let nomeLoja: string | null = null;
  if (lojaId && supabase && typeof (supabase as any).from === 'function') {
    try {
      const { data: loja } = await supabase.from('lojas').select('nome').eq('id', lojaId).maybeSingle();
      if (loja?.nome) nomeLoja = String(loja.nome);
    } catch {
      // silencioso
    }
  }

  const grupo = await resolverGrupoDestinoVenda(lojaId, tipo, nomeLoja);
  if (!grupo) return { enviado: false, motivo: 'Grupo não encontrado.' };

  const enviados = await enviarAnexosNoGrupo({
    supabase,
    lojaId,
    grupoId: grupo.id,
    venda,
    anexos,
  });
  if (!enviados.length) return { enviado: false };
  const codigo = venda.id.replace(/-/g, '').slice(-6).toUpperCase();
  const texto = `Venda #${codigo} · ${venda.clienteNome || 'Cliente'}\n${textoDoLoteDeAnexos(enviados)}`;
  const legenda = await enviarTextoWhatsApp({ lojaId, telefone: grupo.id, texto });
  return { enviado: true, ...(!legenda.success ? { motivo: legenda.error } : {}) };
}

/**
 * Dispara o resumo de uma venda lançada no site para o grupo de WhatsApp correto:
 * - Varejo → VENDAS - SAÍDAS
 * - Atacado → grupo de ATACADO
 *
 * Idempotente por vendaId via `whatsapp_antiflood_cache`.
 */
export async function notificarVendaNoGrupoWhatsApp(
  params: ParamsNotificarVendaGrupo
): Promise<ResultadoNotificarVendaGrupo> {
  const { supabase, venda, origem, forcarTipo } = params;
  const lojaId = params.lojaId || venda.loja_id || null;
  const tipo: TipoGrupoVenda = forcarTipo || classificarCanalVendaGrupo(venda, origem);

  if (!venda?.id) {
    return { enviado: false, tipo, motivo: 'Venda sem ID.' };
  }

  const chaveIdempotencia = `notificacao_venda_grupo:${lojaId || 'sem-loja'}:${venda.id}`;

  // 1. Checa idempotência (evita envio duplicado, exceto quando forçado)
  if (!params.forcar && supabase && typeof (supabase as any).from === 'function') {
    try {
      const { data: existente } = await supabase
        .from('whatsapp_antiflood_cache')
        .select('chave')
        .eq('chave', chaveIdempotencia)
        .limit(1);
      if (Array.isArray(existente) && existente.length > 0) {
        return { enviado: false, tipo, motivo: 'Venda já notificada no grupo.' };
      }
    } catch (err) {
      console.warn('[Notificar Venda Grupo] Aviso ao checar cache de idempotência:', err);
    }
  }

  // 2. Busca nome da loja e telefone do cliente (se ainda não vieram)
  let nomeLoja: string | null = null;
  let telefoneCliente: string | null = venda.clienteTelefone || null;

  if (supabase && typeof (supabase as any).from === 'function') {
    if (lojaId) {
      try {
        const { data: loja } = await supabase
          .from('lojas')
          .select('nome')
          .eq('id', lojaId)
          .maybeSingle();
        if (loja?.nome) nomeLoja = String(loja.nome);
      } catch {
        // silencioso
      }
    }

    if (!telefoneCliente && venda.clienteId) {
      try {
        const { data: cli } = await supabase
          .from('clientes')
          .select('telefone')
          .eq('id', venda.clienteId)
          .maybeSingle();
        if (cli?.telefone) telefoneCliente = String(cli.telefone);
      } catch {
        // silencioso
      }
    }
  }

  // 3. Resolve grupo de destino
  const grupo = await resolverGrupoDestinoVenda(lojaId, tipo, nomeLoja);
  if (!grupo) {
    console.warn(
      `[Notificar Venda Grupo] Grupo ${tipo === 'atacado' ? 'ATACADO' : 'VENDAS - SAÍDAS'} não encontrado para loja ${lojaId || 'padrão'}.`
    );
    return {
      enviado: false,
      tipo,
      motivo: `Grupo ${tipo === 'atacado' ? 'de atacado' : 'VENDAS - SAÍDAS'} não encontrado na instância WhatsApp.`,
    };
  }

  // O pagamento pode conter apenas o valor. A fila identifica cada aparelho recebido.
  let upgrades: UpgradeDaVenda[] = [];
  if (supabase && lojaId) {
    try {
      const { data, error } = await supabase.from('fila_upgrades')
        .select('dados,estado').eq('loja_id', lojaId).eq('venda_id', venda.id).order('posicao');
      if (error) throw error;
      upgrades = data || [];
    } catch {
      console.warn('[Notificar Venda Grupo] Fila indisponível, usando dados da venda.');
    }
  }

  // Busca dados da entrega / motoboy / fornecedor (ou usa o fallback enviado pelo PDV)
  let entrega: EntregaVendaGrupo | null = params.entrega || null;
  if (supabase && typeof (supabase as any).from === 'function') {
    try {
      let qEnt = supabase
        .from('entregas_motoboy')
        .select('motoboy_id, origem_aparelho, fornecedor_nome, fornecedor_endereco, fornecedor_telefone, endereco_entrega, referencia_entrega, valor_corrida')
        .eq('venda_id', venda.id)
        .order('created_at', { ascending: false })
        .limit(1);
      if (lojaId) qEnt = qEnt.eq('loja_id', lojaId);
      const { data: entRows, error: errEnt } = await qEnt;
      const ent = !errEnt && Array.isArray(entRows) ? entRows[0] : null;
      if (ent) {
        let motoboyNome: string | null = params.entrega?.motoboy_nome || null;
        if (!motoboyNome && ent.motoboy_id) {
          const { data: mb } = await supabase
            .from('motoboys')
            .select('nome')
            .eq('id', ent.motoboy_id)
            .maybeSingle();
          if (mb?.nome) motoboyNome = String(mb.nome);
        }
        entrega = {
          origem_aparelho: ent.origem_aparelho,
          fornecedor_nome: ent.fornecedor_nome,
          fornecedor_endereco: ent.fornecedor_endereco,
          fornecedor_telefone: ent.fornecedor_telefone,
          endereco_entrega: ent.endereco_entrega,
          referencia_entrega: ent.referencia_entrega,
          motoboy_nome: motoboyNome,
          valor_corrida: ent.valor_corrida,
        };
      }
    } catch {
      // tabela pode ainda não existir; mantém fallback
    }
  }

  const resumo = formatarMensagemVendaGrupo(venda, {
    upgrades,
    entrega,
    tipo,
    nomeLoja,
    telefoneCliente,
  });

  // 4. Grava trava antes do envio HTTP para evitar race condition
  const agora = Date.now();
  if (supabase && typeof (supabase as any).from === 'function') {
    try {
      await supabase.from('whatsapp_antiflood_cache').upsert(
        [
          {
            chave: chaveIdempotencia,
            timestamp: agora,
            created_at: new Date(agora).toISOString(),
          },
        ],
        { onConflict: 'chave' }
      );
    } catch (err) {
      console.warn('[Notificar Venda Grupo] Aviso ao gravar trava de idempotência:', err);
    }
  }

  // Envia o resumo completo COMO LEGENDA da 1ª mídia (ex.: foto do IMEI/aparelho vendido),
  // evitando mensagem separada de texto. As demais mídias (comprovantes/upgrade) seguem logo após.
  const anexos = anexosProntosParaGrupo(venda, tipo);
  const legendaAnexos = textoDoLoteDeAnexos(anexos.map((a) => a.tipo));
  const textoComLegenda = legendaAnexos ? `${resumo}\n\n${legendaAnexos}` : resumo;

  const enviados = await enviarAnexosNoGrupo({
    supabase,
    lojaId,
    grupoId: grupo.id,
    venda,
    anexos,
    legendaPrimeiraMidia: textoComLegenda,
  }).catch((errAnexos) => {
    console.warn('[Notificar Venda Grupo] Aviso ao enviar anexos no grupo:', errAnexos);
    return [] as AnexoVendaGrupo['tipo'][];
  });

  // Se não havia anexos ou todas as mídias falharam, envia o resumo em texto como fallback.
  if (enviados.length === 0) {
    const envio = await enviarTextoWhatsApp({
      lojaId,
      telefone: grupo.id,
      texto: resumo,
    });

    if (!envio.success) {
      console.warn('[Notificar Venda Grupo] Falha ao enviar mensagem:', envio.error);
      if (supabase && typeof (supabase as any).from === 'function') {
        try {
          await supabase.from('whatsapp_antiflood_cache').delete().eq('chave', chaveIdempotencia);
        } catch {
          // silencioso
        }
      }
      return {
        enviado: false,
        tipo,
        grupoId: grupo.id,
        grupoNome: grupo.nome,
        motivo: envio.error || 'Falha ao enviar mensagem no WhatsApp.',
      };
    }
  }

  const texto = enviados.length > 0 ? textoComLegenda : resumo;

  // 7. Log best-effort
  if (supabase && typeof (supabase as any).from === 'function') {
    try {
      await supabase.from('whatsapp_logs').insert({
        loja_id: lojaId,
        contato: `Grupo ${grupo.nome} (${grupo.id})`,
        mensagem: texto,
      });
    } catch {
      // silencioso
    }
  }

  return {
    enviado: true,
    tipo,
    grupoId: grupo.id,
    grupoNome: grupo.nome,
    anexosEnviados: enviados.length,
  };
}

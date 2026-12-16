import { chaveVendedor } from '@/lib/financeiro/regras';
import { vendaConta } from '@/lib/vendas/situacao';
import { categoriaDoItem, origemVendaValida, type CategoriaItem, type OrigemVenda } from '@/lib/vendas/vendaSimples';

/**
 * Fechamento da loja: o resumo de um período (um dia ou o mês) por vendedor, por
 * categoria e por forma de pagamento, e o que falta em cada venda para ela ficar
 * conferida. Nada aqui fala com o banco.
 */

export interface VendaFechamento {
  id: string;
  valor?: number | string | null;
  lucro?: number | string | null;
  status?: string | null;
  vendedor?: string | null;
  clienteNome?: string | null;
  dataPagamento?: string | null;
  metodo?: string | null;
  pagamentos?: unknown;
  itens?: unknown;
  anexos?: unknown;
  origem_venda?: OrigemVenda | string | null;
}

export type Pendencia = 'sem_vendedor' | 'sem_termo' | 'sem_comprovante' | 'pagamento_incompleto' | 'cancelamento_pedido';

export const ROTULO_PENDENCIA: Record<Pendencia, string> = {
  sem_vendedor: 'Sem vendedor',
  sem_termo: 'Falta o termo de garantia',
  sem_comprovante: 'Falta o comprovante',
  pagamento_incompleto: 'Pagamento incompleto',
  cancelamento_pedido: 'Cancelamento pedido',
};

interface Item {
  descricao?: string;
  quantidade?: unknown;
  total?: unknown;
  categoria?: unknown;
}

interface Pagamento {
  metodo?: unknown;
  valor?: unknown;
}

function numero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function centavos(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function lista<T>(valor: unknown): T[] {
  return Array.isArray(valor) ? (valor as T[]) : [];
}

function temAnexo(venda: VendaFechamento, tipo: 'termo' | 'comprovante'): boolean {
  return lista<{ tipo?: unknown }>(venda.anexos).some(
    (a) => a?.tipo === tipo || (tipo === 'termo' && a?.tipo === 'termo_assinado')
  );
}

/**
 * Pedido de cancelamento feito pelo vendedor. Fica junto dos anexos da venda (vendas.anexos),
 * como uma anotação sem arquivo: assim não precisa de coluna nova e some junto com a venda.
 */
export const TIPO_PEDIDO_CANCELAMENTO = 'pedido_cancelamento';

export interface PedidoCancelamento {
  tipo: typeof TIPO_PEDIDO_CANCELAMENTO;
  motivo: string;
  enviado_por: string;
  em: string;
}

export function pedidoDeCancelamento(venda: Pick<VendaFechamento, 'anexos'>): PedidoCancelamento | null {
  const achado = lista<{ tipo?: unknown }>(venda.anexos).find((a) => a?.tipo === TIPO_PEDIDO_CANCELAMENTO);
  return (achado as PedidoCancelamento | undefined) || null;
}

/** Anexos da venda com o pedido novo (um só por venda) ou sem pedido nenhum. */
export function anexosComPedido(anexos: unknown, pedido: Omit<PedidoCancelamento, 'tipo'> | null): unknown[] {
  const semPedido = lista<{ tipo?: unknown }>(anexos).filter((a) => a?.tipo !== TIPO_PEDIDO_CANCELAMENTO);
  return pedido ? [...semPedido, { tipo: TIPO_PEDIDO_CANCELAMENTO, ...pedido }] : semPedido;
}

/** Formas de pagamento da venda com valor; venda antiga sem `pagamentos` usa o método único. */
export function formasDaVenda(venda: VendaFechamento): Array<{ forma: string; valor: number }> {
  const pagamentos = lista<Pagamento>(venda.pagamentos).filter((p) => numero(p?.valor) > 0);
  if (pagamentos.length > 0) return pagamentos.map((p) => ({ forma: String(p.metodo || 'nao_informado'), valor: numero(p.valor) }));
  const valor = numero(venda.valor);
  return valor > 0 ? [{ forma: String(venda.metodo || 'nao_informado'), valor }] : [];
}

/** O que falta para a venda ficar conferida. Venda cancelada não tem pendência. */
export function pendenciasDaVenda(venda: VendaFechamento): Pendencia[] {
  if (!vendaConta(venda)) return [];
  const pendencias: Pendencia[] = [];
  const formas = formasDaVenda(venda);
  const status = String(venda.status || '').toLowerCase();
  const recebido = lista<Pagamento>(venda.pagamentos).reduce((t, p) => t + numero(p?.valor), 0);

  if (!String(venda.vendedor || '').trim()) pendencias.push('sem_vendedor');
  // O termo só existe para celular; acessório e serviço não têm garantia assinada.
  const temCelular = lista<Item>(venda.itens).some((i) => categoriaDoItem(i) === 'aparelho');
  if (temCelular && !temAnexo(venda, 'termo')) pendencias.push('sem_termo');
  // Venda paga só em dinheiro e/ou upgrade (troca) não tem comprovante bancário para fotografar.
  const semComprovante = formas.length > 0 && formas.every((f) => f.forma === 'dinheiro' || f.forma === 'trade_in');
  if (!semComprovante && !temAnexo(venda, 'comprovante')) pendencias.push('sem_comprovante');
  if (status === 'pendente' || status === 'parcial' || (lista(venda.pagamentos).length > 0 && recebido + 0.009 < numero(venda.valor))) {
    pendencias.push('pagamento_incompleto');
  }
  if (pedidoDeCancelamento(venda)) pendencias.push('cancelamento_pedido');
  return pendencias;
}

export type ChaveOrigemResumo = OrigemVenda | 'nao_informado';

export const ROTULO_ORIGEM_RESUMO: Record<ChaveOrigemResumo, string> = {
  organico: 'Orgânico',
  trafego_pago: 'Tráfego pago',
  nao_informado: 'Não informado',
};

export interface ResumoFechamento {
  quantidade: number;
  faturamento: number;
  lucro: number;
  canceladas: number;
  comPendencia: number;
  porVendedor: Array<{ vendedor: string; quantidade: number; faturamento: number }>;
  porCategoria: Array<{ categoria: CategoriaItem; unidades: number; faturamento: number }>;
  porForma: Array<{ forma: string; valor: number }>;
  porOrigem: Array<{ origem: ChaveOrigemResumo; quantidade: number; faturamento: number }>;
}

/**
 * Resumo das vendas de um período. O valor de cada categoria é o total dos itens
 * ajustado para fechar com o valor da venda (desconto no total é rateado).
 */
export function resumoFechamento(vendas: VendaFechamento[]): ResumoFechamento {
  const validas = vendas.filter(vendaConta);
  const vendedores = new Map<string, { vendedor: string; quantidade: number; faturamento: number }>();
  const categorias = new Map<CategoriaItem, { categoria: CategoriaItem; unidades: number; faturamento: number }>();
  const formas = new Map<string, number>();
  const origens = new Map<ChaveOrigemResumo, { origem: ChaveOrigemResumo; quantidade: number; faturamento: number }>();
  let faturamento = 0;
  let lucro = 0;
  let comPendencia = 0;

  for (const venda of validas) {
    const valor = numero(venda.valor);
    faturamento += valor;
    lucro += numero(venda.lucro);
    if (pendenciasDaVenda(venda).length > 0) comPendencia += 1;

    const origemChave: ChaveOrigemResumo = origemVendaValida(venda.origem_venda) || 'nao_informado';
    const o = origens.get(origemChave) || { origem: origemChave, quantidade: 0, faturamento: 0 };
    o.quantidade += 1;
    o.faturamento += valor;
    origens.set(origemChave, o);

    const nome = String(venda.vendedor || '').trim() || 'Sem vendedor';
    const chave = chaveVendedor(nome);
    const v = vendedores.get(chave) || { vendedor: nome, quantidade: 0, faturamento: 0 };
    v.quantidade += 1;
    v.faturamento += valor;
    vendedores.set(chave, v);

    const itens = lista<Item>(venda.itens);
    const somaItens = itens.reduce((t, i) => t + numero(i?.total), 0);
    if (itens.length === 0 || somaItens <= 0) {
      const c = categorias.get('outro') || { categoria: 'outro' as const, unidades: 0, faturamento: 0 };
      c.unidades += 1;
      c.faturamento += valor;
      categorias.set('outro', c);
    } else {
      const fator = valor / somaItens;
      for (const item of itens) {
        const categoria = categoriaDoItem(item);
        const c = categorias.get(categoria) || { categoria, unidades: 0, faturamento: 0 };
        c.unidades += Math.max(1, Math.floor(numero(item.quantidade)) || 1);
        c.faturamento += numero(item.total) * fator;
        categorias.set(categoria, c);
      }
    }

    for (const f of formasDaVenda(venda)) formas.set(f.forma, (formas.get(f.forma) || 0) + f.valor);
  }

  return {
    quantidade: validas.length,
    faturamento: centavos(faturamento),
    lucro: centavos(lucro),
    canceladas: vendas.length - validas.length,
    comPendencia,
    porVendedor: [...vendedores.values()].map((v) => ({ ...v, faturamento: centavos(v.faturamento) })).sort((a, b) => b.faturamento - a.faturamento),
    porCategoria: [...categorias.values()].map((c) => ({ ...c, faturamento: centavos(c.faturamento) })).sort((a, b) => b.faturamento - a.faturamento),
    porForma: [...formas.entries()].map(([forma, valor]) => ({ forma, valor: centavos(valor) })).sort((a, b) => b.valor - a.valor),
    porOrigem: [...origens.values()].map((o) => ({ ...o, faturamento: centavos(o.faturamento) })).sort((a, b) => b.faturamento - a.faturamento),
  };
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Dia pedido, se for uma data válida até hoje; senão hoje. */
export function diaDoFechamento(pedido: string | null | undefined, hoje: string): string {
  const dia = String(pedido || '');
  if (!DIA.test(dia) || dia > hoje) return hoje;
  return Number.isNaN(Date.parse(`${dia}T00:00:00Z`)) ? hoje : dia;
}

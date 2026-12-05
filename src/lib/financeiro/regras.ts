/**
 * Regras do módulo Financeiro (tabelas em supabase/migrations/20261204_financeiro.sql).
 *
 *   - conta paga = tem pago_em; vale valor_pago (ou valor, se não informado);
 *   - conta em aberto vencida = vencimento antes de hoje no fuso da loja;
 *   - DRE do período: vendas pela data do pagamento (mesma regra do Dashboard:
 *     cancelada/estornada e sem data não entram), despesas e outras receitas
 *     pela data em que foram PAGAS;
 *   - OS entregue entra pela data de entrada (mesma regra do Dashboard);
 *   - parcela de compra de fornecedor (compra_id) NÃO é despesa: é estoque, e o
 *     custo já entra no DRE quando o produto é vendido. Aparece só em Contas e
 *     no fluxo de caixa;
 *   - fluxo projetado: contas em aberto pelo vencimento; as já vencidas caem em hoje;
 *   - caixa esperado = abertura + vendas em dinheiro + suprimentos - sangrias.
 */
import {
  calcularTotaisVendas,
  diaNoFusoDaLoja,
  filtrarOsDoPeriodo,
  numeroSeguro,
  vendaEntraNoResumo,
  type VendaParaResumo,
} from '../dashboard/resumo';
import { vendaConta } from '../vendas/situacao';

export type TipoLancamento = 'pagar' | 'receber';
export type Recorrencia = 'nenhuma' | 'mensal';
export type SituacaoLancamento = 'pago' | 'vencido' | 'vence_hoje' | 'a_vencer';

export interface Lancamento {
  id: string;
  loja_id: string;
  tipo: TipoLancamento;
  descricao: string;
  categoria: string;
  pessoa: string;
  valor: number | string;
  vencimento: string;
  pago_em?: string | null;
  valor_pago?: number | string | null;
  forma_pagamento?: string | null;
  recorrencia: Recorrencia;
  recorrencia_grupo?: string | null;
  /** Parcela de uma compra de fornecedor (estoque, não despesa). */
  compra_id?: string | null;
  observacao?: string | null;
  criado_por?: string | null;
  created_at?: string;
  ativo?: boolean | null;
}

export interface OsFinanceiro {
  dataEntrada?: string | null;
  status?: string | null;
  precoVenda?: unknown;
  lucro?: unknown;
  ativo?: boolean | null;
}

export interface VendaFinanceiro extends VendaParaResumo {
  id?: string;
  vendedor?: string | null;
  ativo?: boolean | null;
}

export const CATEGORIAS_DESPESA = [
  'Aluguel',
  'Salários',
  'Comissões',
  'Benefícios',
  'Fornecedores',
  'Peças',
  'Marketing',
  'Impostos',
  'Energia / Internet',
  'Sistemas',
  'Frete / Motoboy',
  'Retirada do sócio',
  'Outros',
] as const;

export const CATEGORIAS_RECEITA = ['Serviços', 'Aporte do sócio', 'Reembolso', 'Rendimentos', 'Outros'] as const;

export const FORMAS_PAGAMENTO_CONTA = ['pix', 'dinheiro', 'cartao_credito', 'cartao_debito', 'boleto', 'transferencia'] as const;

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const MES = /^\d{4}-\d{2}$/;

function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function diaValido(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const dia = valor.slice(0, 10);
  return DIA.test(dia) ? dia : null;
}

function ativo(item: { ativo?: boolean | null }): boolean {
  return item.ativo !== false;
}

/** Hoje (AAAA-MM-DD) no fuso da loja. */
export function hojeNaLoja(agora: Date = new Date()): string {
  return diaNoFusoDaLoja(agora) as string;
}

/** Soma dias a um AAAA-MM-DD, sem depender de fuso. */
export function somarDias(dia: string, dias: number): string {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

export function diasEntre(de: string, ate: string): number {
  const [a1, m1, d1] = de.split('-').map(Number);
  const [a2, m2, d2] = ate.split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
}

/** Primeiro e último dia de um mês AAAA-MM. Mês inválido cai no mês de `hoje`. */
export function limitesDoMes(mes: string, hoje: string = hojeNaLoja()): { mes: string; inicio: string; fim: string } {
  const referencia = MES.test(mes) && Number(mes.slice(5)) >= 1 && Number(mes.slice(5)) <= 12 ? mes : hoje.slice(0, 7);
  const [ano, m] = referencia.split('-').map(Number);
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  return { mes: referencia, inicio: `${referencia}-01`, fim: `${referencia}-${String(ultimo).padStart(2, '0')}` };
}

export function mesAnterior(mes: string, passos: number = 1): string {
  const [ano, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(ano, m - 1 - passos, 1)).toISOString().slice(0, 7);
}

/** Mesmo dia no mês seguinte; dia 31 em mês curto vai para o último dia do mês. */
export function proximoVencimentoMensal(vencimento: string, diaOriginal?: number): string {
  const [ano, m, d] = vencimento.split('-').map(Number);
  const alvo = diaOriginal && diaOriginal >= 1 && diaOriginal <= 31 ? diaOriginal : d;
  const ultimo = new Date(Date.UTC(ano, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ano, m, Math.min(alvo, ultimo))).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Contas a pagar e a receber
// ---------------------------------------------------------------------------

export function lancamentoPago(l: Pick<Lancamento, 'pago_em'>): boolean {
  return !!diaValido(l.pago_em);
}

/** Valor que conta: o efetivamente pago quando informado, senão o valor da conta. */
export function valorEfetivo(l: Pick<Lancamento, 'valor' | 'valor_pago' | 'pago_em'>): number {
  if (lancamentoPago(l) && l.valor_pago !== null && l.valor_pago !== undefined && l.valor_pago !== '') {
    return numeroSeguro(l.valor_pago);
  }
  return numeroSeguro(l.valor);
}

export function situacaoLancamento(l: Pick<Lancamento, 'pago_em' | 'vencimento'>, hoje: string = hojeNaLoja()): SituacaoLancamento {
  if (lancamentoPago(l)) return 'pago';
  const vencimento = diaValido(l.vencimento);
  if (!vencimento || vencimento > hoje) return 'a_vencer';
  return vencimento === hoje ? 'vence_hoje' : 'vencido';
}

export interface ResumoContas {
  pagarAberto: number;
  pagarVencido: number;
  pagarProximos7Dias: number;
  receberAberto: number;
  receberVencido: number;
  quantidadeVencidas: number;
}

export function resumoContas(lancamentos: Lancamento[], hoje: string = hojeNaLoja()): ResumoContas {
  const limite = somarDias(hoje, 7);
  const r: ResumoContas = {
    pagarAberto: 0,
    pagarVencido: 0,
    pagarProximos7Dias: 0,
    receberAberto: 0,
    receberVencido: 0,
    quantidadeVencidas: 0,
  };
  for (const l of lancamentos) {
    if (!ativo(l) || lancamentoPago(l)) continue;
    const valor = numeroSeguro(l.valor);
    const situacao = situacaoLancamento(l, hoje);
    if (situacao === 'vencido') r.quantidadeVencidas += 1;
    if (l.tipo === 'pagar') {
      r.pagarAberto += valor;
      if (situacao === 'vencido') r.pagarVencido += valor;
      if (l.vencimento <= limite) r.pagarProximos7Dias += valor;
    } else {
      r.receberAberto += valor;
      if (situacao === 'vencido') r.receberVencido += valor;
    }
  }
  return {
    pagarAberto: arredondar(r.pagarAberto),
    pagarVencido: arredondar(r.pagarVencido),
    pagarProximos7Dias: arredondar(r.pagarProximos7Dias),
    receberAberto: arredondar(r.receberAberto),
    receberVencido: arredondar(r.receberVencido),
    quantidadeVencidas: r.quantidadeVencidas,
  };
}

// ---------------------------------------------------------------------------
// DRE
// ---------------------------------------------------------------------------

export interface LinhaCategoria {
  categoria: string;
  valor: number;
}

export interface Dre {
  inicio: string;
  fim: string;
  quantidadeVendas: number;
  receitaVendas: number;
  custoMercadoria: number;
  lucroBruto: number;
  taxasCartao: number;
  /** OS entregues no período. */
  quantidadeOs: number;
  receitaServicos: number;
  custoServicos: number;
  lucroServicos: number;
  outrasReceitas: number;
  /** Parcelas de compra pagas no período: saíram do caixa, mas não são despesa. */
  comprasPagas: number;
  despesas: number;
  despesasPorCategoria: LinhaCategoria[];
  resultado: number;
  /** resultado / (vendas + serviços), em %; null sem receita. */
  margem: number | null;
}

function pagoNoPeriodo(l: Lancamento, inicio: string, fim: string): boolean {
  const dia = diaValido(l.pago_em);
  return ativo(l) && !!dia && dia >= inicio && dia <= fim;
}

export function calcularDre(
  vendas: VendaFinanceiro[],
  lancamentos: Lancamento[],
  inicio: string,
  fim: string,
  ordens: OsFinanceiro[] = []
): Dre {
  const totais = calcularTotaisVendas(vendas.filter(ativo), inicio, fim);

  let quantidadeOs = 0;
  let receitaServicos = 0;
  let lucroServicos = 0;
  for (const os of filtrarOsDoPeriodo(ordens.filter(ativo), inicio, fim)) {
    if (os.status !== 'entregue') continue;
    quantidadeOs += 1;
    receitaServicos += numeroSeguro(os.precoVenda);
    lucroServicos += numeroSeguro(os.lucro);
  }

  const porCategoria = new Map<string, number>();
  let outrasReceitas = 0;
  let comprasPagas = 0;
  for (const l of lancamentos) {
    if (!pagoNoPeriodo(l, inicio, fim)) continue;
    const valor = valorEfetivo(l);
    if (l.tipo === 'receber') {
      outrasReceitas += valor;
    } else if (l.compra_id) {
      comprasPagas += valor;
    } else {
      const categoria = (l.categoria || '').trim() || 'Outros';
      porCategoria.set(categoria, (porCategoria.get(categoria) || 0) + valor);
    }
  }

  const despesasPorCategoria = [...porCategoria.entries()]
    .map(([categoria, valor]) => ({ categoria, valor: arredondar(valor) }))
    .sort((a, b) => b.valor - a.valor || a.categoria.localeCompare(b.categoria));
  const despesas = arredondar(despesasPorCategoria.reduce((t, c) => t + c.valor, 0));
  const resultado = arredondar(totais.lucroBruto - totais.taxas + lucroServicos + outrasReceitas - despesas);

  return {
    inicio,
    fim,
    quantidadeVendas: totais.quantidade,
    receitaVendas: totais.faturamento,
    custoMercadoria: totais.custo,
    lucroBruto: totais.lucroBruto,
    taxasCartao: totais.taxas,
    quantidadeOs,
    receitaServicos: arredondar(receitaServicos),
    custoServicos: arredondar(receitaServicos - lucroServicos),
    lucroServicos: arredondar(lucroServicos),
    outrasReceitas: arredondar(outrasReceitas),
    comprasPagas: arredondar(comprasPagas),
    despesas,
    despesasPorCategoria,
    resultado,
    margem:
      totais.faturamento + receitaServicos > 0
        ? arredondar((resultado / (totais.faturamento + receitaServicos)) * 100)
        : null,
  };
}

// ---------------------------------------------------------------------------
// Fluxo de caixa projetado
// ---------------------------------------------------------------------------

export interface DiaFluxo {
  dia: string;
  entradas: number;
  saidas: number;
  saldo: number;
  /** Soma o que já estava vencido antes de hoje (só no primeiro dia). */
  incluiVencidas: boolean;
}

export interface FluxoProjetado {
  dias: DiaFluxo[];
  entradas: number;
  saidas: number;
  saldoFinal: number;
  /** Primeiro dia em que o saldo acumulado fica negativo, se houver. */
  primeiroDiaNegativo: string | null;
}

export function fluxoProjetado(
  lancamentos: Lancamento[],
  hoje: string = hojeNaLoja(),
  dias: number = 30,
  saldoInicial: number = 0
): FluxoProjetado {
  const fim = somarDias(hoje, Math.max(1, dias) - 1);
  const mapa = new Map<string, { entradas: number; saidas: number; vencidas: boolean }>();

  for (const l of lancamentos) {
    if (!ativo(l) || lancamentoPago(l)) continue;
    const vencimento = diaValido(l.vencimento);
    if (!vencimento || vencimento > fim) continue;
    const dia = vencimento < hoje ? hoje : vencimento;
    const atual = mapa.get(dia) || { entradas: 0, saidas: 0, vencidas: false };
    const valor = numeroSeguro(l.valor);
    if (l.tipo === 'receber') atual.entradas += valor;
    else atual.saidas += valor;
    if (vencimento < hoje) atual.vencidas = true;
    mapa.set(dia, atual);
  }

  let saldo = saldoInicial;
  let entradas = 0;
  let saidas = 0;
  let primeiroDiaNegativo: string | null = null;
  const lista: DiaFluxo[] = [];
  for (const dia of [...mapa.keys()].sort()) {
    const item = mapa.get(dia)!;
    saldo += item.entradas - item.saidas;
    entradas += item.entradas;
    saidas += item.saidas;
    if (saldo < 0 && !primeiroDiaNegativo) primeiroDiaNegativo = dia;
    lista.push({
      dia,
      entradas: arredondar(item.entradas),
      saidas: arredondar(item.saidas),
      saldo: arredondar(saldo),
      incluiVencidas: item.vencidas,
    });
  }

  return {
    dias: lista,
    entradas: arredondar(entradas),
    saidas: arredondar(saidas),
    saldoFinal: arredondar(saldo),
    primeiroDiaNegativo,
  };
}

// ---------------------------------------------------------------------------
// Comissões
// ---------------------------------------------------------------------------

export type BaseComissao = 'faturamento' | 'lucro';

export interface RegraComissao {
  id?: string;
  vendedor: string;
  percentual: number | string;
  base: BaseComissao;
}

export interface ComissaoVendedor {
  vendedor: string;
  quantidade: number;
  faturamento: number;
  /** Lucro bruto menos taxa de cartão. */
  lucro: number;
  percentual: number;
  base: BaseComissao;
  comissao: number;
}

export const SEM_VENDEDOR = 'Sem vendedor';

export function chaveVendedor(nome: unknown): string {
  return typeof nome === 'string' ? nome.trim().toLowerCase() : '';
}

export function calcularComissoes(
  vendas: VendaFinanceiro[],
  regras: RegraComissao[],
  inicio: string,
  fim: string
): ComissaoVendedor[] {
  const regraPor = new Map<string, RegraComissao>();
  for (const regra of regras) {
    const chave = chaveVendedor(regra.vendedor);
    if (chave) regraPor.set(chave, regra);
  }

  const grupos = new Map<string, ComissaoVendedor>();
  for (const venda of vendas) {
    if (!ativo(venda) || !vendaEntraNoResumo(venda, inicio, fim)) continue;
    const chave = chaveVendedor(venda.vendedor);
    const regra = regraPor.get(chave);
    const grupo = grupos.get(chave) || {
      vendedor: chave ? String(venda.vendedor).trim() : SEM_VENDEDOR,
      quantidade: 0,
      faturamento: 0,
      lucro: 0,
      percentual: regra ? numeroSeguro(regra.percentual) : 0,
      base: regra?.base === 'lucro' ? 'lucro' : 'faturamento',
      comissao: 0,
    };
    const valor = numeroSeguro(venda.valor);
    const lucroBruto = venda.lucro === null || venda.lucro === undefined ? valor - numeroSeguro(venda.custo) : numeroSeguro(venda.lucro);
    grupo.quantidade += 1;
    grupo.faturamento += valor;
    grupo.lucro += lucroBruto - numeroSeguro(venda.taxa_cartao);
    grupos.set(chave, grupo);
  }

  return [...grupos.entries()]
    .map(([chave, g]) => {
      const baseValor = g.base === 'lucro' ? Math.max(0, g.lucro) : g.faturamento;
      return {
        ...g,
        faturamento: arredondar(g.faturamento),
        lucro: arredondar(g.lucro),
        // Venda sem vendedor não gera comissão para ninguém.
        comissao: chave ? arredondar((baseValor * g.percentual) / 100) : 0,
      };
    })
    .sort((a, b) => b.faturamento - a.faturamento || a.vendedor.localeCompare(b.vendedor));
}

// ---------------------------------------------------------------------------
// Caixa do balcão
// ---------------------------------------------------------------------------

export interface MovimentoCaixa {
  id?: string;
  sessao_id?: string;
  tipo: 'sangria' | 'suprimento';
  valor: number | string;
  motivo?: string | null;
  criado_por?: string | null;
  created_at?: string;
}

export interface SessaoCaixa {
  id: string;
  loja_id: string;
  aberto_em: string;
  aberto_por?: string | null;
  valor_abertura: number | string;
  fechado_em?: string | null;
  fechado_por?: string | null;
  valor_esperado?: number | string | null;
  valor_contado?: number | string | null;
  diferenca?: number | string | null;
  observacao?: string | null;
}

function ehDinheiro(metodo: unknown): boolean {
  return typeof metodo === 'string' && metodo.trim().toLowerCase().includes('dinheiro');
}

/** Quanto da venda entrou em dinheiro vivo (o que vai para a gaveta). */
export function valorEmDinheiro(venda: VendaParaResumo): number {
  const pagamentos = (Array.isArray(venda.pagamentos) ? venda.pagamentos : [])
    .map((p) => (p && typeof p === 'object' ? (p as Record<string, unknown>) : {}))
    .map((p) => ({ metodo: p.metodo, valor: numeroSeguro(p.valor) }))
    .filter((p) => p.valor > 0);
  if (pagamentos.length > 0) {
    return arredondar(pagamentos.filter((p) => ehDinheiro(p.metodo)).reduce((t, p) => t + p.valor, 0));
  }
  return ehDinheiro(venda.metodo) ? arredondar(numeroSeguro(venda.valor)) : 0;
}

/** Dinheiro que entrou na gaveta fora de uma venda (parcela de crediário paga em dinheiro). */
export interface RecebimentoDinheiro {
  /** AAAA-MM-DD do recebimento. */
  dia: string;
  valor: number | string;
}

export interface ConferenciaCaixa {
  abertura: number;
  vendasDinheiro: number;
  quantidadeVendasDinheiro: number;
  /** Parcelas de crediário recebidas em dinheiro nos dias em que o caixa esteve aberto. */
  crediarioDinheiro: number;
  quantidadeCrediario: number;
  suprimentos: number;
  sangrias: number;
  esperado: number;
}

/**
 * Dinheiro que deveria estar na gaveta. Conta vendas válidas feitas entre a
 * abertura e o fechamento (ou agora, se o caixa ainda está aberto).
 */
export function conferirCaixa(
  sessao: Pick<SessaoCaixa, 'aberto_em' | 'fechado_em' | 'valor_abertura'>,
  vendas: VendaFinanceiro[],
  movimentos: MovimentoCaixa[],
  agora: Date = new Date(),
  recebimentos: RecebimentoDinheiro[] = []
): ConferenciaCaixa {
  const desde = new Date(sessao.aberto_em).getTime();
  const ate = sessao.fechado_em ? new Date(sessao.fechado_em).getTime() : agora.getTime();

  let vendasDinheiro = 0;
  let quantidade = 0;
  for (const venda of vendas) {
    if (!ativo(venda) || !venda.dataPagamento) continue;
    const quando = new Date(venda.dataPagamento).getTime();
    if (Number.isNaN(quando) || quando < desde || quando > ate) continue;
    const dia = diaNoFusoDaLoja(venda.dataPagamento);
    if (!dia || !vendaEntraNoResumo(venda, dia, dia)) continue;
    const dinheiro = valorEmDinheiro(venda);
    if (dinheiro > 0) {
      vendasDinheiro += dinheiro;
      quantidade += 1;
    }
  }

  // A parcela guarda só o dia do pagamento (sem hora): vale o dia em que o caixa esteve aberto.
  const diaAbertura = diaNoFusoDaLoja(sessao.aberto_em) || '';
  const diaFechamento = diaNoFusoDaLoja(sessao.fechado_em || agora) || '';
  let crediarioDinheiro = 0;
  let quantidadeCrediario = 0;
  for (const r of recebimentos) {
    const dia = diaValido(r.dia);
    const valor = numeroSeguro(r.valor);
    if (!dia || valor <= 0 || dia < diaAbertura || dia > diaFechamento) continue;
    crediarioDinheiro += valor;
    quantidadeCrediario += 1;
  }

  let suprimentos = 0;
  let sangrias = 0;
  for (const m of movimentos) {
    if (m.tipo === 'suprimento') suprimentos += numeroSeguro(m.valor);
    else if (m.tipo === 'sangria') sangrias += numeroSeguro(m.valor);
  }

  const abertura = numeroSeguro(sessao.valor_abertura);
  return {
    abertura: arredondar(abertura),
    vendasDinheiro: arredondar(vendasDinheiro),
    quantidadeVendasDinheiro: quantidade,
    crediarioDinheiro: arredondar(crediarioDinheiro),
    quantidadeCrediario,
    suprimentos: arredondar(suprimentos),
    sangrias: arredondar(sangrias),
    esperado: arredondar(abertura + vendasDinheiro + crediarioDinheiro + suprimentos - sangrias),
  };
}

// ---------------------------------------------------------------------------
// Fiado (vendas em aberto) como contas a receber
// ---------------------------------------------------------------------------

export interface VendaEmAberto extends VendaParaResumo {
  id?: string;
  ativo?: boolean | null;
  loja_id?: string;
  clienteNome?: string | null;
  cliente_nome?: string | null;
  valorPago?: unknown;
  saldoDevedor?: unknown;
  dataVencimento?: string | null;
}

function ehCrediario(venda: VendaParaResumo): boolean {
  if (String(venda.metodo || '').toLowerCase() === 'crediario') return true;
  return (Array.isArray(venda.pagamentos) ? venda.pagamentos : []).some(
    (p) => p && typeof p === 'object' && String((p as Record<string, unknown>).metodo || '').toLowerCase() === 'crediario'
  );
}

/**
 * Vendas pendentes ou pagas em parte (fiado do varejo e do atacado) viram contas a
 * receber para o resumo e o fluxo de caixa. Nunca entram no DRE: a venda já contou.
 * Venda no crediário fica de fora, porque as parcelas dela já entram pelo carnê.
 */
export function vendasComoRecebiveis(vendas: VendaEmAberto[]): Lancamento[] {
  const recebiveis: Lancamento[] = [];
  for (const venda of vendas) {
    if (!ativo(venda) || !vendaConta(venda) || ehCrediario(venda)) continue;
    if (venda.status !== 'pendente' && venda.status !== 'parcial') continue;
    const saldo = numeroSeguro(venda.saldoDevedor);
    const restante = saldo > 0 ? saldo : Math.max(0, numeroSeguro(venda.valor) - numeroSeguro(venda.valorPago));
    const vencimento = diaValido(venda.dataVencimento) || diaNoFusoDaLoja(venda.dataPagamento ?? null);
    if (restante <= 0 || !vencimento) continue;
    const cliente = (venda.clienteNome || venda.cliente_nome || '').trim();
    recebiveis.push({
      id: `fiado-${venda.id ?? recebiveis.length}`,
      loja_id: venda.loja_id || '',
      tipo: 'receber',
      descricao: cliente ? `Fiado ${cliente}` : 'Fiado',
      categoria: 'Fiado',
      pessoa: cliente,
      valor: arredondar(restante),
      vencimento,
      pago_em: null,
      recorrencia: 'nenhuma',
      ativo: true,
    });
  }
  return recebiveis;
}

/** Diferença do fechamento: positivo = sobrou, negativo = faltou. */
export function diferencaCaixa(esperado: number, contado: number): number {
  return arredondar(contado - esperado);
}

/** Texto digitado ("1.234,56", "1234.56", "R$ 50") para número. Inválido vira null. */
export function lerValorDigitado(texto: string): number | null {
  const limpo = String(texto ?? '').replace(/[^\d.,-]/g, '');
  if (!limpo) return null;
  const normalizado = limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo;
  const n = Number(normalizado);
  return Number.isFinite(n) && n >= 0 ? arredondar(n) : null;
}

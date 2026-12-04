/**
 * Relatórios exportáveis (Excel e PDF).
 *
 * Cada relatório é uma tabela simples (colunas tipadas + linhas + total). A mesma tabela
 * alimenta a prévia na tela, a planilha e o PDF, então os três sempre mostram os mesmos
 * números. As contas vêm das regras já testadas do Financeiro e do Dashboard.
 */

import {
  diaNoFusoDaLoja,
  dividirPorFormaPagamento,
  formatarReais,
  numeroSeguro,
  rotuloFormaPagamento,
  vendaEntraNoResumo,
} from '../dashboard/resumo';
import {
  hojeNaLoja,
  limitesDoMes,
  mesAnterior,
  situacaoLancamento,
  somarDias,
  valorEfetivo,
  type ComissaoVendedor,
  type Dre,
  type Lancamento,
  type VendaFinanceiro,
} from '../financeiro/regras';
import { estaNoEstoque, type EstadoCicloAparelho } from '../estoque/ciclo';
import { custoEfetivo, precoAtacadoDe, temCustoRegistrado, type ValoresAparelho } from '../estoque/precificacao';
import { situacaoParcela, type ContratoCrediario, type ParcelaCrediario } from '../crediario/regras';

export type TipoColuna = 'texto' | 'moeda' | 'numero' | 'data' | 'percentual';
export type Celula = string | number | null;
export type Linha = Record<string, Celula>;

export interface Coluna {
  chave: string;
  rotulo: string;
  tipo: TipoColuna;
}

export interface Relatorio {
  id: string;
  titulo: string;
  inicio: string;
  fim: string;
  colunas: Coluna[];
  linhas: Linha[];
  /** Linha de total, mostrada no rodapé. */
  total?: Linha;
  /** Índices das linhas em negrito (subtotais do DRE). */
  negrito?: number[];
  observacoes?: string[];
}

function arredondar(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

function dataBr(dia: string): string {
  const [a, m, d] = dia.slice(0, 10).split('-');
  return a && m && d ? `${d}/${m}/${a}` : dia;
}

function ordenar(inicio: string, fim: string): [string, string] {
  return inicio <= fim ? [inicio, fim] : [fim, inicio];
}

// ---------------------------------------------------------------------------
// Períodos
// ---------------------------------------------------------------------------

export type AtalhoPeriodo = 'hoje' | '7dias' | 'mes' | 'mes_passado' | 'ano';

export const ATALHOS_PERIODO: Array<{ id: AtalhoPeriodo; rotulo: string }> = [
  { id: 'hoje', rotulo: 'Hoje' },
  { id: '7dias', rotulo: 'Últimos 7 dias' },
  { id: 'mes', rotulo: 'Este mês' },
  { id: 'mes_passado', rotulo: 'Mês passado' },
  { id: 'ano', rotulo: 'Este ano' },
];

export function periodoDoAtalho(atalho: AtalhoPeriodo, hoje: string = hojeNaLoja()): { inicio: string; fim: string } {
  const mes = hoje.slice(0, 7);
  if (atalho === 'hoje') return { inicio: hoje, fim: hoje };
  if (atalho === '7dias') return { inicio: somarDias(hoje, -6), fim: hoje };
  if (atalho === 'mes') return { inicio: `${mes}-01`, fim: hoje };
  if (atalho === 'ano') return { inicio: `${hoje.slice(0, 4)}-01-01`, fim: hoje };
  const anterior = limitesDoMes(mesAnterior(mes), hoje);
  return { inicio: anterior.inicio, fim: anterior.fim };
}

// ---------------------------------------------------------------------------
// DRE
// ---------------------------------------------------------------------------

export function relatorioDre(dre: Dre): Relatorio {
  const linhas: Linha[] = [];
  const negrito: number[] = [];
  const linha = (descricao: string, valor: number, destaque = false) => {
    if (destaque) negrito.push(linhas.length);
    linhas.push({ descricao, valor: arredondar(valor) });
  };

  linha(`Receita de vendas (${dre.quantidadeVendas})`, dre.receitaVendas);
  linha('(−) Custo da mercadoria vendida', -dre.custoMercadoria);
  linha('= Lucro bruto das vendas', dre.lucroBruto, true);
  linha('(−) Taxas de cartão', -dre.taxasCartao);
  linha(`Receita de serviços (${dre.quantidadeOs} OS entregues)`, dre.receitaServicos);
  linha('(−) Custo dos serviços', -dre.custoServicos);
  linha('= Lucro dos serviços', dre.lucroServicos, true);
  linha('(+) Outras receitas', dre.outrasReceitas);
  linha('(−) Despesas', -dre.despesas, true);
  for (const c of dre.despesasPorCategoria) linha(`      ${c.categoria}`, -c.valor);
  linha('= RESULTADO DO PERÍODO', dre.resultado, true);

  const observacoes = [
    dre.margem === null ? 'Sem receita no período.' : `Margem sobre a receita: ${String(dre.margem).replace('.', ',')}%.`,
  ];
  if (dre.comprasPagas > 0) {
    observacoes.push(
      `Compras de fornecedor pagas no período: ${formatarReais(dre.comprasPagas)}. Saíram do caixa, mas são estoque: o custo entra no resultado quando o produto é vendido.`
    );
  }

  return {
    id: 'dre',
    titulo: 'DRE - Resultado do período',
    inicio: dre.inicio,
    fim: dre.fim,
    colunas: [
      { chave: 'descricao', rotulo: 'Descrição', tipo: 'texto' },
      { chave: 'valor', rotulo: 'Valor', tipo: 'moeda' },
    ],
    linhas,
    negrito,
    observacoes,
  };
}

// ---------------------------------------------------------------------------
// Vendas
// ---------------------------------------------------------------------------

/** Venda como vem do banco (select *): os nomes de coluna variam entre camelCase e snake_case. */
export interface VendaRelatorio extends VendaFinanceiro {
  clienteNome?: string | null;
  cliente_nome?: string | null;
  descricao?: string | null;
  itens?: unknown;
}

function ativa(v: { ativo?: boolean | null }): boolean {
  return v.ativo !== false;
}

export function descricaoDaVenda(venda: VendaRelatorio): string {
  const itens = (Array.isArray(venda.itens) ? venda.itens : [])
    .map((item) => {
      const i = (item && typeof item === 'object' ? item : {}) as { descricao?: unknown; quantidade?: unknown };
      const nome = typeof i.descricao === 'string' ? i.descricao.trim() : '';
      const quantidade = numeroSeguro(i.quantidade);
      return nome ? (quantidade > 1 ? `${quantidade}x ${nome}` : nome) : '';
    })
    .filter(Boolean);
  if (itens.length > 0) return itens.join('; ');
  return typeof venda.descricao === 'string' ? venda.descricao.trim() : '';
}

function formasDaVenda(venda: VendaRelatorio): string {
  const formas = dividirPorFormaPagamento(venda).map((f) => rotuloFormaPagamento(f.forma));
  return [...new Set(formas)].join(' + ');
}

function lucroBruto(venda: VendaRelatorio): number {
  const valor = numeroSeguro(venda.valor);
  return venda.lucro === null || venda.lucro === undefined ? valor - numeroSeguro(venda.custo) : numeroSeguro(venda.lucro);
}

function doPeriodo(vendas: VendaRelatorio[], inicio: string, fim: string): VendaRelatorio[] {
  return vendas
    .filter((v) => ativa(v) && vendaEntraNoResumo(v, inicio, fim))
    .sort((a, b) => String(a.dataPagamento || '').localeCompare(String(b.dataPagamento || '')));
}

export function relatorioVendas(vendas: VendaRelatorio[], inicio: string, fim: string): Relatorio {
  const [de, ate] = ordenar(inicio, fim);
  const total = { valor: 0, custo: 0, taxa: 0, lucro: 0 };
  const linhas = doPeriodo(vendas, de, ate).map((v) => {
    const valor = numeroSeguro(v.valor);
    const custo = numeroSeguro(v.custo);
    const taxa = numeroSeguro(v.taxa_cartao);
    const lucro = lucroBruto(v) - taxa;
    total.valor += valor;
    total.custo += custo;
    total.taxa += taxa;
    total.lucro += lucro;
    return {
      data: diaNoFusoDaLoja(v.dataPagamento ?? null),
      cliente: (v.clienteNome || v.cliente_nome || '').trim() || '—',
      vendedor: (v.vendedor || '').trim() || '—',
      itens: descricaoDaVenda(v) || '—',
      forma: formasDaVenda(v),
      valor: arredondar(valor),
      custo: arredondar(custo),
      taxa: arredondar(taxa),
      lucro: arredondar(lucro),
    };
  });

  return {
    id: 'vendas',
    titulo: 'Vendas do período',
    inicio: de,
    fim: ate,
    colunas: [
      { chave: 'data', rotulo: 'Data', tipo: 'data' },
      { chave: 'cliente', rotulo: 'Cliente', tipo: 'texto' },
      { chave: 'vendedor', rotulo: 'Vendedor', tipo: 'texto' },
      { chave: 'itens', rotulo: 'Itens', tipo: 'texto' },
      { chave: 'forma', rotulo: 'Pagamento', tipo: 'texto' },
      { chave: 'valor', rotulo: 'Valor', tipo: 'moeda' },
      { chave: 'custo', rotulo: 'Custo', tipo: 'moeda' },
      { chave: 'taxa', rotulo: 'Taxa cartão', tipo: 'moeda' },
      { chave: 'lucro', rotulo: 'Lucro', tipo: 'moeda' },
    ],
    linhas,
    total: {
      data: null,
      cliente: `${linhas.length} ${linhas.length === 1 ? 'venda' : 'vendas'}`,
      vendedor: null,
      itens: null,
      forma: null,
      valor: arredondar(total.valor),
      custo: arredondar(total.custo),
      taxa: arredondar(total.taxa),
      lucro: arredondar(total.lucro),
    },
    observacoes: ['Vendas canceladas ficam de fora. Lucro = valor − custo − taxa de cartão.'],
  };
}

export function relatorioVendasPorDia(vendas: VendaRelatorio[], inicio: string, fim: string): Relatorio {
  const [de, ate] = ordenar(inicio, fim);
  const dias = new Map<string, { quantidade: number; valor: number; lucro: number }>();
  for (const v of doPeriodo(vendas, de, ate)) {
    const dia = diaNoFusoDaLoja(v.dataPagamento ?? null)!;
    const d = dias.get(dia) || { quantidade: 0, valor: 0, lucro: 0 };
    d.quantidade += 1;
    d.valor += numeroSeguro(v.valor);
    d.lucro += lucroBruto(v) - numeroSeguro(v.taxa_cartao);
    dias.set(dia, d);
  }
  const linhas = [...dias.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dia, d]) => ({
      data: dia,
      quantidade: d.quantidade,
      valor: arredondar(d.valor),
      ticket: arredondar(d.valor / d.quantidade),
      lucro: arredondar(d.lucro),
    }));
  const quantidade = linhas.reduce((t, l) => t + l.quantidade, 0);
  const valor = arredondar(linhas.reduce((t, l) => t + l.valor, 0));

  return {
    id: 'vendas_dia',
    titulo: 'Vendas por dia',
    inicio: de,
    fim: ate,
    colunas: [
      { chave: 'data', rotulo: 'Dia', tipo: 'data' },
      { chave: 'quantidade', rotulo: 'Vendas', tipo: 'numero' },
      { chave: 'valor', rotulo: 'Faturamento', tipo: 'moeda' },
      { chave: 'ticket', rotulo: 'Ticket médio', tipo: 'moeda' },
      { chave: 'lucro', rotulo: 'Lucro', tipo: 'moeda' },
    ],
    linhas,
    total: {
      data: 'Total',
      quantidade,
      valor,
      ticket: quantidade > 0 ? arredondar(valor / quantidade) : 0,
      lucro: arredondar(linhas.reduce((t, l) => t + l.lucro, 0)),
    },
  };
}

export function relatorioFormasPagamento(vendas: VendaRelatorio[], inicio: string, fim: string): Relatorio {
  const [de, ate] = ordenar(inicio, fim);
  const formas = new Map<string, { quantidade: number; valor: number }>();
  for (const v of doPeriodo(vendas, de, ate)) {
    for (const parte of dividirPorFormaPagamento(v)) {
      const rotulo = rotuloFormaPagamento(parte.forma);
      const f = formas.get(rotulo) || { quantidade: 0, valor: 0 };
      f.quantidade += 1;
      f.valor += parte.valor;
      formas.set(rotulo, f);
    }
  }
  const soma = [...formas.values()].reduce((t, f) => t + f.valor, 0);
  const linhas = [...formas.entries()]
    .map(([forma, f]) => ({
      forma,
      quantidade: f.quantidade,
      valor: arredondar(f.valor),
      participacao: soma > 0 ? arredondar((f.valor / soma) * 100) : 0,
    }))
    .sort((a, b) => b.valor - a.valor || a.forma.localeCompare(b.forma));

  return {
    id: 'formas',
    titulo: 'Vendas por forma de pagamento',
    inicio: de,
    fim: ate,
    colunas: [
      { chave: 'forma', rotulo: 'Forma de pagamento', tipo: 'texto' },
      { chave: 'quantidade', rotulo: 'Pagamentos', tipo: 'numero' },
      { chave: 'valor', rotulo: 'Valor', tipo: 'moeda' },
      { chave: 'participacao', rotulo: '% do total', tipo: 'percentual' },
    ],
    linhas,
    total: { forma: 'Total', quantidade: linhas.reduce((t, l) => t + l.quantidade, 0), valor: arredondar(soma), participacao: soma > 0 ? 100 : 0 },
    observacoes: ['Venda paga com mais de uma forma aparece em cada uma delas, com o valor dividido.'],
  };
}

// ---------------------------------------------------------------------------
// Comissões
// ---------------------------------------------------------------------------

export function relatorioComissoes(comissoes: ComissaoVendedor[], inicio: string, fim: string): Relatorio {
  const [de, ate] = ordenar(inicio, fim);
  const linhas = comissoes.map((c) => ({
    vendedor: c.vendedor,
    quantidade: c.quantidade,
    faturamento: c.faturamento,
    lucro: c.lucro,
    base: c.base === 'lucro' ? 'Lucro' : 'Faturamento',
    percentual: c.percentual,
    comissao: c.comissao,
  }));
  const soma = (chave: 'quantidade' | 'faturamento' | 'lucro' | 'comissao') => arredondar(linhas.reduce((t, l) => t + l[chave], 0));

  return {
    id: 'comissoes',
    titulo: 'Comissões por vendedor',
    inicio: de,
    fim: ate,
    colunas: [
      { chave: 'vendedor', rotulo: 'Vendedor', tipo: 'texto' },
      { chave: 'quantidade', rotulo: 'Vendas', tipo: 'numero' },
      { chave: 'faturamento', rotulo: 'Faturamento', tipo: 'moeda' },
      { chave: 'lucro', rotulo: 'Lucro', tipo: 'moeda' },
      { chave: 'base', rotulo: 'Comissão sobre', tipo: 'texto' },
      { chave: 'percentual', rotulo: '%', tipo: 'percentual' },
      { chave: 'comissao', rotulo: 'Comissão', tipo: 'moeda' },
    ],
    linhas,
    total: {
      vendedor: 'Total',
      quantidade: soma('quantidade'),
      faturamento: soma('faturamento'),
      lucro: soma('lucro'),
      base: null,
      percentual: null,
      comissao: soma('comissao'),
    },
    observacoes: ['Os percentuais são os definidos em Financeiro > Comissões. Vendedor sem regra aparece com 0%.'],
  };
}

// ---------------------------------------------------------------------------
// Contas a pagar e a receber
// ---------------------------------------------------------------------------

const SITUACAO: Record<string, string> = { pago: 'Pago', vencido: 'Vencido', vence_hoje: 'Vence hoje', a_vencer: 'A vencer' };

/** Contas com vencimento OU pagamento dentro do período. */
export function relatorioContas(lancamentos: Lancamento[], inicio: string, fim: string, hoje: string = hojeNaLoja()): Relatorio {
  const [de, ate] = ordenar(inicio, fim);
  const dentro = (dia?: string | null) => !!dia && dia.slice(0, 10) >= de && dia.slice(0, 10) <= ate;
  const totais = { pagar: 0, receber: 0, pago: 0 };

  const linhas = lancamentos
    .filter((l) => l.ativo !== false && (dentro(l.vencimento) || dentro(l.pago_em)))
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.descricao.localeCompare(b.descricao))
    .map((l) => {
      const valor = numeroSeguro(l.valor);
      const pago = l.pago_em ? valorEfetivo(l) : null;
      if (l.tipo === 'pagar') totais.pagar += valor;
      else totais.receber += valor;
      if (pago !== null) totais.pago += pago;
      return {
        tipo: l.tipo === 'pagar' ? 'A pagar' : 'A receber',
        descricao: l.descricao,
        categoria: l.categoria || '—',
        pessoa: l.pessoa || '—',
        vencimento: l.vencimento.slice(0, 10),
        valor: arredondar(valor),
        situacao: SITUACAO[situacaoLancamento(l, hoje)],
        pagoEm: l.pago_em ? l.pago_em.slice(0, 10) : null,
        valorPago: pago === null ? null : arredondar(pago),
      };
    });

  return {
    id: 'contas',
    titulo: 'Contas a pagar e a receber',
    inicio: de,
    fim: ate,
    colunas: [
      { chave: 'tipo', rotulo: 'Tipo', tipo: 'texto' },
      { chave: 'descricao', rotulo: 'Descrição', tipo: 'texto' },
      { chave: 'categoria', rotulo: 'Categoria', tipo: 'texto' },
      { chave: 'pessoa', rotulo: 'Fornecedor / Cliente', tipo: 'texto' },
      { chave: 'vencimento', rotulo: 'Vencimento', tipo: 'data' },
      { chave: 'valor', rotulo: 'Valor', tipo: 'moeda' },
      { chave: 'situacao', rotulo: 'Situação', tipo: 'texto' },
      { chave: 'pagoEm', rotulo: 'Pago em', tipo: 'data' },
      { chave: 'valorPago', rotulo: 'Valor pago', tipo: 'moeda' },
    ],
    linhas,
    observacoes: [
      `A pagar: ${formatarReais(arredondar(totais.pagar))}. A receber: ${formatarReais(arredondar(totais.receber))}. Já baixado: ${formatarReais(arredondar(totais.pago))}.`,
      'Entram as contas com vencimento ou pagamento dentro do período.',
    ],
  };
}

// ---------------------------------------------------------------------------
// Estoque (posição de hoje)
// ---------------------------------------------------------------------------

export interface AparelhoRelatorio extends EstadoCicloAparelho, ValoresAparelho {
  marca?: string | null;
  modelo?: string | null;
  capacidade?: string | null;
  cor?: string | null;
  imei?: string | null;
  numeroSerie?: string | null;
  quantidade?: unknown;
  dataCadastro?: string | null;
  created_at?: string | null;
}

function diasDesde(data: string | null | undefined, hoje: string): number | null {
  const dia = diaNoFusoDaLoja(data ?? null);
  if (!dia) return null;
  const [a1, m1, d1] = dia.split('-').map(Number);
  const [a2, m2, d2] = hoje.split('-').map(Number);
  return Math.max(0, Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000));
}

/** O que está no estoque hoje, com o dinheiro parado em cada item. */
export function relatorioEstoque(aparelhos: AparelhoRelatorio[], hoje: string = hojeNaLoja()): Relatorio {
  let semCusto = 0;
  const linhas = aparelhos
    .filter((a) => estaNoEstoque(a))
    .map((a) => {
      const quantidade = Math.max(1, Math.floor(numeroSeguro(a.quantidade)) || 1);
      const custo = custoEfetivo(a);
      if (!temCustoRegistrado(a)) semCusto += 1;
      return {
        produto: [a.marca, a.modelo, a.capacidade, a.cor].map((t) => (t || '').trim()).filter(Boolean).join(' ') || '—',
        condicao: (a.condicao || '').trim() || '—',
        identificador: (a.imei || a.numeroSerie || '').trim() || '—',
        quantidade,
        dias: diasDesde(a.dataCadastro || a.created_at, hoje),
        custo: arredondar(custo),
        atacado: arredondar(precoAtacadoDe(a)),
        venda: arredondar(numeroSeguro(a.preco)),
        custoTotal: arredondar(custo * quantidade),
        vendaTotal: arredondar(numeroSeguro(a.preco) * quantidade),
      };
    })
    .sort((x, y) => x.produto.localeCompare(y.produto) || (y.dias ?? 0) - (x.dias ?? 0));
  const soma = (chave: 'quantidade' | 'custoTotal' | 'vendaTotal') => arredondar(linhas.reduce((t, l) => t + l[chave], 0));

  return {
    id: 'estoque',
    titulo: 'Estoque e dinheiro parado',
    inicio: hoje,
    fim: hoje,
    colunas: [
      { chave: 'produto', rotulo: 'Produto', tipo: 'texto' },
      { chave: 'condicao', rotulo: 'Condição', tipo: 'texto' },
      { chave: 'identificador', rotulo: 'IMEI / Série', tipo: 'texto' },
      { chave: 'quantidade', rotulo: 'Qtd', tipo: 'numero' },
      { chave: 'dias', rotulo: 'Dias no estoque', tipo: 'numero' },
      { chave: 'custo', rotulo: 'Custo unit.', tipo: 'moeda' },
      { chave: 'atacado', rotulo: 'Atacado', tipo: 'moeda' },
      { chave: 'venda', rotulo: 'Venda', tipo: 'moeda' },
      { chave: 'custoTotal', rotulo: 'Custo total', tipo: 'moeda' },
      { chave: 'vendaTotal', rotulo: 'Venda total', tipo: 'moeda' },
    ],
    linhas,
    total: {
      produto: `${linhas.length} ${linhas.length === 1 ? 'item' : 'itens'}`,
      condicao: null,
      identificador: null,
      quantidade: soma('quantidade'),
      dias: null,
      custo: null,
      atacado: null,
      venda: null,
      custoTotal: soma('custoTotal'),
      vendaTotal: soma('vendaTotal'),
    },
    observacoes: [
      'Posição de hoje; o período escolhido não muda este relatório.',
      ...(semCusto > 0 ? [`${semCusto} item(ns) sem custo registrado: o custo mostrado é o preço de atacado.`] : []),
    ],
  };
}

// ---------------------------------------------------------------------------
// Crediário
// ---------------------------------------------------------------------------

const SITUACAO_PARCELA: Record<string, string> = { paga: 'Paga', vencida: 'Vencida', vence_hoje: 'Vence hoje', a_vencer: 'A vencer' };

/** Parcelas do crediário com vencimento OU pagamento dentro do período (contratos cancelados ficam de fora). */
export function relatorioCrediario(
  contratos: Array<Pick<ContratoCrediario, 'id' | 'status' | 'cliente_nome' | 'parcelas'>>,
  parcelas: ParcelaCrediario[],
  inicio: string,
  fim: string,
  hoje: string = hojeNaLoja()
): Relatorio {
  const [de, ate] = ordenar(inicio, fim);
  const dentro = (dia?: string | null) => !!dia && dia.slice(0, 10) >= de && dia.slice(0, 10) <= ate;
  const porId = new Map(contratos.filter((c) => c.status !== 'cancelado').map((c) => [c.id, c]));
  let emAberto = 0;
  let recebido = 0;

  const linhas = parcelas
    .filter((p) => p.ativo !== false && porId.has(p.contrato_id) && (dentro(p.vencimento) || dentro(p.pago_em)))
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.numero - b.numero)
    .map((p) => {
      const contrato = porId.get(p.contrato_id)!;
      const valor = numeroSeguro(p.valor);
      const pago = p.pago_em ? numeroSeguro(p.valor_pago ?? p.valor) : null;
      if (pago === null) emAberto += valor;
      else recebido += pago;
      return {
        cliente: contrato.cliente_nome,
        parcela: `${p.numero}/${contrato.parcelas}`,
        vencimento: p.vencimento.slice(0, 10),
        valor: arredondar(valor),
        situacao: SITUACAO_PARCELA[situacaoParcela(p, hoje)],
        pagoEm: p.pago_em ? p.pago_em.slice(0, 10) : null,
        valorPago: pago === null ? null : arredondar(pago),
      };
    });

  return {
    id: 'crediario',
    titulo: 'Crediário - parcelas',
    inicio: de,
    fim: ate,
    colunas: [
      { chave: 'cliente', rotulo: 'Cliente', tipo: 'texto' },
      { chave: 'parcela', rotulo: 'Parcela', tipo: 'texto' },
      { chave: 'vencimento', rotulo: 'Vencimento', tipo: 'data' },
      { chave: 'valor', rotulo: 'Valor', tipo: 'moeda' },
      { chave: 'situacao', rotulo: 'Situação', tipo: 'texto' },
      { chave: 'pagoEm', rotulo: 'Pago em', tipo: 'data' },
      { chave: 'valorPago', rotulo: 'Valor pago', tipo: 'moeda' },
    ],
    linhas,
    total: {
      cliente: `${linhas.length} ${linhas.length === 1 ? 'parcela' : 'parcelas'}`,
      parcela: null,
      vencimento: null,
      valor: arredondar(linhas.reduce((t, l) => t + l.valor, 0)),
      situacao: null,
      pagoEm: null,
      valorPago: arredondar(recebido),
    },
    observacoes: [`Em aberto: ${formatarReais(arredondar(emAberto))}. Recebido: ${formatarReais(arredondar(recebido))}.`],
  };
}

// ---------------------------------------------------------------------------
// Saídas: texto, planilha e HTML para imprimir
// ---------------------------------------------------------------------------

/** Texto de uma célula para a tela e para o PDF. */
export function formatarCelula(valor: Celula | undefined, tipo: TipoColuna): string {
  if (valor === null || valor === undefined || valor === '') return '';
  if (tipo === 'moeda') return formatarReais(numeroSeguro(valor));
  if (tipo === 'percentual') return `${String(arredondar(numeroSeguro(valor))).replace('.', ',')}%`;
  if (tipo === 'data') return typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}/.test(valor) ? dataBr(valor) : String(valor);
  return String(valor);
}

export function rotuloPeriodo(inicio: string, fim: string): string {
  return inicio === fim ? dataBr(inicio) : `${dataBr(inicio)} a ${dataBr(fim)}`;
}

export interface Planilha {
  nome: string;
  /** Matriz pronta para XLSX.utils.aoa_to_sheet: números ficam números. */
  linhas: Celula[][];
  larguras: number[];
  /** Colunas (índice) de dinheiro, para o formato #,##0.00. */
  colunasMoeda: number[];
  /** Linhas de dados começam neste índice da matriz. */
  primeiraLinhaDados: number;
}

/** Nome de aba do Excel: até 31 caracteres e sem \ / ? * [ ] : */
export function nomeDeAba(titulo: string): string {
  return titulo.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Relatório';
}

export function montarPlanilha(relatorio: Relatorio): Planilha {
  const paraCelula = (valor: Celula | undefined, tipo: TipoColuna): Celula => {
    if (valor === null || valor === undefined) return null;
    if (tipo === 'data') return formatarCelula(valor, 'data');
    return valor;
  };
  const converter = (linha: Linha) => relatorio.colunas.map((c) => paraCelula(linha[c.chave], c.tipo));

  const cabecalho: Celula[][] = [
    [relatorio.titulo],
    [`Período: ${rotuloPeriodo(relatorio.inicio, relatorio.fim)}`],
    [],
    relatorio.colunas.map((c) => c.rotulo),
  ];
  const linhas = [...cabecalho, ...relatorio.linhas.map(converter)];
  if (relatorio.total) linhas.push(converter(relatorio.total));
  if (relatorio.observacoes?.length) {
    linhas.push([]);
    for (const obs of relatorio.observacoes) linhas.push([obs]);
  }

  const larguras = relatorio.colunas.map((c) => {
    const maior = [relatorio.total, ...relatorio.linhas].reduce(
      (m, l) => Math.max(m, l ? formatarCelula(l[c.chave], c.tipo).length : 0),
      c.rotulo.length
    );
    return Math.min(60, Math.max(10, maior + 2));
  });

  return {
    nome: nomeDeAba(relatorio.titulo),
    linhas,
    larguras,
    colunasMoeda: relatorio.colunas.map((c, i) => (c.tipo === 'moeda' ? i : -1)).filter((i) => i >= 0),
    primeiraLinhaDados: cabecalho.length,
  };
}

export function nomeDoArquivo(base: string, inicio: string, fim: string, extensao: string): string {
  const limpo = base
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${limpo || 'relatorio'}_${inicio}${fim !== inicio ? `_a_${fim}` : ''}.${extensao}`;
}

function esc(valor: unknown): string {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const NUMERICO: TipoColuna[] = ['moeda', 'numero', 'percentual'];

function tabelaHtml(relatorio: Relatorio): string {
  const alinhar = (c: Coluna) => (NUMERICO.includes(c.tipo) ? ' class="num"' : '');
  const linha = (l: Linha, classe = '') =>
    `<tr${classe ? ` class="${classe}"` : ''}>${relatorio.colunas
      .map((c) => `<td${alinhar(c)}>${esc(formatarCelula(l[c.chave], c.tipo))}</td>`)
      .join('')}</tr>`;
  const negrito = new Set(relatorio.negrito || []);
  const corpo = relatorio.linhas.length
    ? relatorio.linhas.map((l, i) => linha(l, negrito.has(i) ? 'forte' : '')).join('')
    : `<tr><td colspan="${relatorio.colunas.length}" class="vazio">Nada no período.</td></tr>`;

  return `<section>
<h2>${esc(relatorio.titulo)}</h2>
<p class="periodo">Período: ${esc(rotuloPeriodo(relatorio.inicio, relatorio.fim))}</p>
<table>
<thead><tr>${relatorio.colunas.map((c) => `<th${alinhar(c)}>${esc(c.rotulo)}</th>`).join('')}</tr></thead>
<tbody>${corpo}</tbody>
${relatorio.total ? `<tfoot>${linha(relatorio.total)}</tfoot>` : ''}
</table>
${(relatorio.observacoes || []).map((o) => `<p class="obs">${esc(o)}</p>`).join('')}
</section>`;
}

/** Documento para imprimir ou salvar em PDF. Um relatório por página. */
export function relatoriosHtml(relatorios: Relatorio[], loja: { nome: string }, geradoEm: string): string {
  const largo = relatorios.some((r) => r.colunas.length > 6);
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<title>${esc(relatorios.length === 1 ? relatorios[0].titulo : 'Relatórios')} - ${esc(loja.nome)}</title>
<style>
@page { size: A4 ${largo ? 'landscape' : 'portrait'}; margin: 12mm; }
* { box-sizing: border-box; }
body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 11px; margin: 0; }
header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #111; padding-bottom: 6px; margin-bottom: 10px; }
header strong { font-size: 16px; }
header span { color: #555; font-size: 10px; }
section { page-break-after: always; }
section:last-of-type { page-break-after: auto; }
h2 { font-size: 14px; margin: 0 0 2px; }
.periodo { margin: 0 0 8px; color: #444; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th { text-align: left; background: #eee; border-bottom: 1px solid #999; padding: 5px 6px; font-size: 10px; text-transform: uppercase; }
td { padding: 4px 6px; border-bottom: 1px solid #ddd; vertical-align: top; white-space: pre-wrap; }
tr { page-break-inside: avoid; }
.num { text-align: right; white-space: nowrap; }
.forte td { font-weight: bold; background: #f6f6f6; }
tfoot td { font-weight: bold; border-top: 2px solid #111; border-bottom: none; }
.vazio { text-align: center; color: #777; padding: 16px; }
.obs { color: #555; font-size: 10px; margin: 6px 0 0; }
</style></head>
<body>
<header><strong>${esc(loja.nome)}</strong><span>Gerado em ${esc(geradoEm)}</span></header>
${relatorios.map(tabelaHtml).join('\n')}
</body></html>`;
}

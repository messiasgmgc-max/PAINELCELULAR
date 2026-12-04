/**
 * Regras de Compras (tabelas em supabase/migrations/20261204_compras_fornecedores.sql).
 *
 *   - aparelho entra um por IMEI/serial; sem identificador, entra pela quantidade;
 *   - acessório entra como uma linha de estoque com quantidade;
 *   - frete e desconto são rateados no custo unitário, na proporção do valor;
 *   - as parcelas somam exatamente o total (os centavos que sobram vão na última);
 *   - peça já cadastrada: o custo vira a média ponderada com o estoque atual.
 */
import { interpretarIdentificador, normalizarCapacidade, normalizarMarca, normalizarModelo } from '../pdv/cadastroRapido';
import { lerValorDigitado, proximoVencimentoMensal, type Lancamento } from '../financeiro/regras';
import { numeroSeguro } from '../dashboard/resumo';

export type TipoItemCompra = 'aparelho' | 'acessorio' | 'peca';

export interface ItemCompraForm {
  tipo: TipoItemCompra;
  marca: string;
  /** Modelo do aparelho ou nome do acessório/peça. */
  modelo: string;
  capacidade: string;
  cor: string;
  condicao: string;
  /** Um IMEI ou serial por linha (só aparelho). */
  identificadores: string;
  quantidade: string;
  custoUnitario: string;
  precoVenda: string;
  /** Peça já cadastrada que recebe o estoque (só peça). */
  pecaId: string;
}

export interface Identificador {
  imei?: string;
  numeroSerie?: string;
}

export interface ItemCompra {
  tipo: TipoItemCompra;
  descricao: string;
  marca: string;
  modelo: string;
  capacidade: string | null;
  cor: string | null;
  condicao: string;
  identificadores: Identificador[];
  quantidade: number;
  custoUnitario: number;
  /** Custo unitário com frete e desconto rateados. */
  custoFinal: number;
  precoVenda: number;
  pecaId: string | null;
}

export const ITEM_VAZIO: ItemCompraForm = {
  tipo: 'aparelho',
  marca: '',
  modelo: '',
  capacidade: '',
  cor: '',
  condicao: 'seminovo',
  identificadores: '',
  quantidade: '1',
  custoUnitario: '',
  precoVenda: '',
  pecaId: '',
};

function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function limpo(texto: unknown): string {
  return String(texto ?? '').trim().replace(/\s+/g, ' ');
}

// ---------------------------------------------------------------------------
// IMEIs
// ---------------------------------------------------------------------------

export interface LeituraIdentificadores {
  identificadores: Identificador[];
  /** Linhas recusadas (IMEI com dígito errado ou incompleto), como foram digitadas. */
  invalidos: string[];
  /** Identificadores que apareceram mais de uma vez no texto. */
  repetidos: string[];
}

/** Um identificador por linha (vírgula e ponto e vírgula também separam). */
export function lerIdentificadores(texto: string): LeituraIdentificadores {
  const saida: LeituraIdentificadores = { identificadores: [], invalidos: [], repetidos: [] };
  const vistos = new Set<string>();
  for (const linha of String(texto || '').split(/[\n,;]+/)) {
    const bruto = linha.trim();
    if (!bruto) continue;
    const leitura = interpretarIdentificador(bruto);
    if (leitura.tipo === 'vazio') continue;
    if (leitura.tipo === 'imei_invalido' || leitura.tipo === 'incompleto') {
      saida.invalidos.push(bruto);
      continue;
    }
    const chave = leitura.tipo === 'imei' ? leitura.imei : leitura.numeroSerie;
    if (vistos.has(chave)) {
      saida.repetidos.push(chave);
      continue;
    }
    vistos.add(chave);
    saida.identificadores.push(leitura.tipo === 'imei' ? { imei: leitura.imei } : { numeroSerie: leitura.numeroSerie });
  }
  return saida;
}

export function chaveIdentificador(id: Identificador): string {
  return id.imei || id.numeroSerie || '';
}

// ---------------------------------------------------------------------------
// Itens e totais
// ---------------------------------------------------------------------------

export type ValidacaoItens = { ok: true; itens: ItemCompra[] } | { ok: false; indice: number; erro: string };

const ROTULO_TIPO: Record<TipoItemCompra, string> = { aparelho: 'aparelho', acessorio: 'acessório', peca: 'peça' };

export function validarItens(forms: ItemCompraForm[]): ValidacaoItens {
  if (forms.length === 0) return { ok: false, indice: 0, erro: 'Adicione pelo menos um item.' };
  const itens: ItemCompra[] = [];
  const identificadoresVistos = new Set<string>();

  for (let i = 0; i < forms.length; i += 1) {
    const f = forms[i];
    const falha = (erro: string): ValidacaoItens => ({ ok: false, indice: i, erro: `Item ${i + 1}: ${erro}` });

    const ehAparelho = f.tipo === 'aparelho';
    const modelo = ehAparelho ? normalizarModelo(f.modelo) : limpo(f.modelo);
    const marca = ehAparelho ? normalizarMarca(f.marca) : limpo(f.marca);
    if (!modelo && !(f.tipo === 'peca' && f.pecaId)) {
      return falha(ehAparelho ? 'informe o modelo.' : `informe o nome do ${ROTULO_TIPO[f.tipo]}.`);
    }

    const custo = lerValorDigitado(f.custoUnitario);
    if (custo === null || custo <= 0) return falha('informe o custo unitário.');
    const preco = limpo(f.precoVenda) === '' ? 0 : lerValorDigitado(f.precoVenda);
    if (preco === null) return falha('preço de venda inválido.');

    let identificadores: Identificador[] = [];
    let quantidade: number;
    if (ehAparelho && limpo(f.identificadores)) {
      const leitura = lerIdentificadores(f.identificadores);
      if (leitura.invalidos.length) return falha(`IMEI inválido ou incompleto: ${leitura.invalidos.slice(0, 3).join(', ')}.`);
      if (leitura.repetidos.length) return falha(`IMEI repetido: ${leitura.repetidos.slice(0, 3).join(', ')}.`);
      for (const id of leitura.identificadores) {
        const chave = chaveIdentificador(id);
        if (identificadoresVistos.has(chave)) return falha(`o IMEI ${chave} já está em outro item desta compra.`);
        identificadoresVistos.add(chave);
      }
      identificadores = leitura.identificadores;
      quantidade = identificadores.length;
    } else {
      quantidade = Number(limpo(f.quantidade));
      if (!Number.isInteger(quantidade) || quantidade < 1) return falha('informe a quantidade.');
      if (quantidade > 500) return falha('quantidade acima de 500 em um item só.');
    }

    const capacidade = ehAparelho ? normalizarCapacidade(f.capacidade) : null;
    const cor = limpo(f.cor) || null;
    itens.push({
      tipo: f.tipo,
      descricao: [marca, modelo, capacidade, cor].filter(Boolean).join(' '),
      marca,
      modelo,
      capacidade,
      cor,
      condicao: ehAparelho ? f.condicao || 'seminovo' : 'novo',
      identificadores,
      quantidade,
      custoUnitario: custo,
      custoFinal: custo,
      precoVenda: preco,
      pecaId: f.tipo === 'peca' && f.pecaId ? f.pecaId : null,
    });
  }
  return { ok: true, itens };
}

export interface TotaisCompra {
  quantidade: number;
  valorProdutos: number;
  frete: number;
  desconto: number;
  total: number;
}

export function totaisCompra(itens: Array<Pick<ItemCompra, 'quantidade' | 'custoUnitario'>>, frete: number, desconto: number): TotaisCompra {
  const valorProdutos = arredondar(itens.reduce((t, i) => t + i.quantidade * i.custoUnitario, 0));
  const f = Math.max(0, numeroSeguro(frete));
  const d = Math.min(Math.max(0, numeroSeguro(desconto)), valorProdutos + f);
  return {
    quantidade: itens.reduce((t, i) => t + i.quantidade, 0),
    valorProdutos,
    frete: arredondar(f),
    desconto: arredondar(d),
    total: arredondar(valorProdutos + f - d),
  };
}

/** Distribui frete e desconto no custo unitário, na proporção do valor de cada item. */
export function ratearCusto(itens: ItemCompra[], frete: number, desconto: number): ItemCompra[] {
  const t = totaisCompra(itens, frete, desconto);
  const fator = t.valorProdutos > 0 ? t.total / t.valorProdutos : 1;
  return itens.map((i) => ({ ...i, custoFinal: arredondar(i.custoUnitario * fator) }));
}

// ---------------------------------------------------------------------------
// Parcelas
// ---------------------------------------------------------------------------

export interface Parcela {
  numero: number;
  valor: number;
  vencimento: string;
}

export function gerarParcelas(total: number, quantidade: number, primeiroVencimento: string): Parcela[] {
  const n = Math.min(Math.max(1, Math.trunc(quantidade) || 1), 48);
  const centavos = Math.round(total * 100);
  if (centavos <= 0) return [];
  const base = Math.floor(centavos / n);
  const diaOriginal = Number(primeiroVencimento.slice(8, 10));
  const parcelas: Parcela[] = [];
  let vencimento = primeiroVencimento;
  for (let i = 1; i <= n; i += 1) {
    parcelas.push({ numero: i, valor: (i === n ? centavos - base * (n - 1) : base) / 100, vencimento });
    vencimento = proximoVencimentoMensal(vencimento, diaOriginal);
  }
  return parcelas;
}

export interface DadosCompraParaConta {
  compraId: string;
  lojaId: string;
  fornecedorNome: string;
  numeroNota: string;
  dataCompra: string;
  /** Já paga na data da compra (à vista). */
  pagoAVista: boolean;
  formaPagamento: string;
  criadoPor: string | null;
}

/** Linhas de financeiro_lancamentos para as parcelas de uma compra. */
export function contasDaCompra(parcelas: Parcela[], dados: DadosCompraParaConta): Array<Record<string, unknown>> {
  const nota = dados.numeroNota ? ` NF ${dados.numeroNota}` : '';
  return parcelas.map((p) => ({
    loja_id: dados.lojaId,
    compra_id: dados.compraId,
    tipo: 'pagar',
    descricao: `Compra${nota} — ${dados.fornecedorNome}${parcelas.length > 1 ? ` (${p.numero}/${parcelas.length})` : ''}`,
    categoria: 'Fornecedores',
    pessoa: dados.fornecedorNome,
    valor: p.valor,
    vencimento: p.vencimento,
    pago_em: dados.pagoAVista ? dados.dataCompra : null,
    valor_pago: dados.pagoAVista ? p.valor : null,
    forma_pagamento: dados.pagoAVista ? dados.formaPagamento : null,
    recorrencia: 'nenhuma',
    observacao: '',
    criado_por: dados.criadoPor,
  }));
}

// ---------------------------------------------------------------------------
// Entrada no estoque
// ---------------------------------------------------------------------------

export interface ContextoEntrada {
  lojaId: string;
  fornecedorNome: string;
  numeroNota: string;
  dataCompra: string;
}

function observacaoEntrada(ctx: ContextoEntrada): string {
  const [a, m, d] = ctx.dataCompra.split('-');
  return `Compra de ${ctx.fornecedorNome}${ctx.numeroNota ? ` · NF ${ctx.numeroNota}` : ''} · ${d}/${m}/${a}`;
}

/** Linhas da tabela aparelhos para os itens de aparelho e acessório. */
export function linhasDeEstoque(itens: ItemCompra[], ctx: ContextoEntrada): Array<Record<string, unknown>> {
  const observacoes = observacaoEntrada(ctx);
  const linhas: Array<Record<string, unknown>> = [];
  for (const item of itens) {
    if (item.tipo === 'peca') continue;
    const base: Record<string, unknown> = {
      loja_id: ctx.lojaId,
      marca: item.marca || (item.tipo === 'acessorio' ? 'Acessório' : 'N/A'),
      modelo: item.modelo,
      condicao: item.condicao,
      status: 'disponivel',
      ativo: true,
      custo: item.custoFinal,
      preco: item.precoVenda,
      observacoes,
    };
    if (item.cor) base.cor = item.cor;

    if (item.tipo === 'acessorio') {
      linhas.push({ ...base, categoria: 'acessorio', quantidade: item.quantidade });
      continue;
    }
    if (item.capacidade) base.capacidade = item.capacidade;
    if (item.identificadores.length > 0) {
      for (const id of item.identificadores) linhas.push({ ...base, categoria: 'aparelho', ...id });
    } else {
      for (let i = 0; i < item.quantidade; i += 1) linhas.push({ ...base, categoria: 'aparelho' });
    }
  }
  return linhas;
}

/** Custo médio ponderado ao somar uma compra ao estoque de uma peça. */
/** Peças que uma compra cancelada precisa devolver, somadas por peça. */
export function pecasParaEstornar(itens: Array<{ tipo?: unknown; pecaId?: unknown; quantidade?: unknown }>): Array<{ pecaId: string; quantidade: number }> {
  const porPeca = new Map<string, number>();
  for (const item of itens) {
    const pecaId = typeof item.pecaId === 'string' ? item.pecaId.trim() : '';
    const quantidade = Math.floor(Number(item.quantidade) || 0);
    if (item.tipo !== 'peca' || !pecaId || quantidade <= 0) continue;
    porPeca.set(pecaId, (porPeca.get(pecaId) || 0) + quantidade);
  }
  return [...porPeca.entries()].map(([pecaId, quantidade]) => ({ pecaId, quantidade }));
}

export function custoMedio(estoqueAtual: number, custoAtual: number, quantidade: number, custoNovo: number): number {
  const atual = Math.max(0, numeroSeguro(estoqueAtual));
  const total = atual + quantidade;
  if (total <= 0) return arredondar(custoNovo);
  return arredondar((atual * numeroSeguro(custoAtual) + quantidade * custoNovo) / total);
}

// ---------------------------------------------------------------------------
// Fornecedores
// ---------------------------------------------------------------------------

export interface CompraResumo {
  id: string;
  fornecedor_id?: string | null;
  fornecedor_nome: string;
  data_compra: string;
  valor_total: number | string;
  status: string;
}

export interface ResumoFornecedor {
  compras: number;
  totalComprado: number;
  emAberto: number;
  ultimaCompra: string | null;
}

/** Por fornecedor_id: quanto já comprou, quanto a loja ainda deve e a última compra. */
export function resumoPorFornecedor(
  compras: CompraResumo[],
  lancamentos: Array<Pick<Lancamento, 'valor' | 'pago_em' | 'ativo'> & { compra_id?: string | null }>
): Map<string, ResumoFornecedor> {
  const fornecedorDaCompra = new Map<string, string>();
  const mapa = new Map<string, ResumoFornecedor>();
  for (const c of compras) {
    if (!c.fornecedor_id || c.status === 'cancelada') continue;
    fornecedorDaCompra.set(c.id, c.fornecedor_id);
    const r = mapa.get(c.fornecedor_id) || { compras: 0, totalComprado: 0, emAberto: 0, ultimaCompra: null };
    r.compras += 1;
    r.totalComprado = arredondar(r.totalComprado + numeroSeguro(c.valor_total));
    if (!r.ultimaCompra || c.data_compra > r.ultimaCompra) r.ultimaCompra = c.data_compra;
    mapa.set(c.fornecedor_id, r);
  }
  for (const l of lancamentos) {
    if (!l.compra_id || l.ativo === false || l.pago_em) continue;
    const fornecedorId = fornecedorDaCompra.get(l.compra_id);
    const r = fornecedorId ? mapa.get(fornecedorId) : undefined;
    if (r) r.emAberto = arredondar(r.emAberto + numeroSeguro(l.valor));
  }
  return mapa;
}

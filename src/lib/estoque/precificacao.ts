/**
 * Custo e preços do aparelho.
 *
 * Duas situações:
 *
 *  1. Aparelho SEM custo registrado: o preço de atacado faz o papel de custo em todas as
 *     contas e telas ("custo espelho"). É o piso pelo qual a loja repassa o aparelho, então
 *     o lucro passa a ser o que a venda rende acima do atacado.
 *
 *  2. Aparelho COM custo registrado: os três valores se separam.
 *       atacado = custo + 200
 *       venda   = atacado + 350
 *
 * Serviço feito no aparelho (troca de tela, bateria...) soma no custo SÓ no caso 2, e
 * empurra atacado e venda junto. No caso 1 o custo é o próprio atacado: aumentar o custo
 * sem mexer no atacado faria a venda no atacado dar prejuízo, então o serviço fica só
 * anotado no histórico.
 */

export const MARGEM_ATACADO = 200;
export const MARGEM_VENDA_SOBRE_ATACADO = 350;

export interface ValoresAparelho {
  custo?: unknown;
  preco?: unknown;
  precoAtacado?: unknown;
  preco_atacado?: unknown;
}

function numero(valor: unknown): number {
  if (typeof valor === 'number') return Number.isFinite(valor) && valor > 0 ? valor : 0;
  if (typeof valor !== 'string') return 0;
  const n = Number(valor.trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function arredondar(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

/** Custo gravado no cadastro; 0 quando não há. */
export function custoRegistrado(aparelho: ValoresAparelho | null | undefined): number {
  return aparelho ? numero(aparelho.custo) : 0;
}

export function temCustoRegistrado(aparelho: ValoresAparelho | null | undefined): boolean {
  return custoRegistrado(aparelho) > 0;
}

export function precoAtacadoDe(aparelho: ValoresAparelho | null | undefined): number {
  return aparelho ? numero(aparelho.precoAtacado ?? aparelho.preco_atacado) : 0;
}

/** Custo usado nas contas: o registrado ou, na falta dele, o preço de atacado. */
export function custoEfetivo(aparelho: ValoresAparelho | null | undefined): number {
  return custoRegistrado(aparelho) || precoAtacadoDe(aparelho);
}

/** O custo mostrado é só o espelho do atacado? */
export function custoEhEspelhoDoAtacado(aparelho: ValoresAparelho | null | undefined): boolean {
  return !temCustoRegistrado(aparelho) && precoAtacadoDe(aparelho) > 0;
}

/** Preços padrão a partir de um custo registrado. */
export function precosPeloCusto(custo: number): { precoAtacado: number; preco: number } {
  const base = numero(custo);
  if (base <= 0) return { precoAtacado: 0, preco: 0 };
  const precoAtacado = arredondar(base + MARGEM_ATACADO);
  return { precoAtacado, preco: arredondar(precoAtacado + MARGEM_VENDA_SOBRE_ATACADO) };
}

export interface EfeitoServico {
  /** false quando o custo é espelho do atacado: o serviço fica só no histórico. */
  somaNoCusto: boolean;
  custo: number;
  precoAtacado: number;
  preco: number;
}

/**
 * Valores do aparelho depois de um serviço. Com custo registrado, os três sobem o valor
 * do serviço (quem estava sem atacado ou sem venda ganha o preço padrão).
 */
export function aplicarServico(aparelho: ValoresAparelho, valorServico: number): EfeitoServico {
  const valor = numero(valorServico);
  const custoAtual = custoRegistrado(aparelho);
  const atacadoAtual = precoAtacadoDe(aparelho);
  const vendaAtual = numero(aparelho.preco);

  if (custoAtual <= 0 || valor <= 0) {
    return { somaNoCusto: false, custo: custoAtual, precoAtacado: atacadoAtual, preco: vendaAtual };
  }

  const custo = arredondar(custoAtual + valor);
  const padrao = precosPeloCusto(custo);
  return {
    somaNoCusto: true,
    custo,
    precoAtacado: atacadoAtual > 0 ? arredondar(atacadoAtual + valor) : padrao.precoAtacado,
    preco: vendaAtual > 0 ? arredondar(vendaAtual + valor) : padrao.preco,
  };
}

// ---------------------------------------------------------------------------
// Histórico de serviços (fica nas observações do aparelho, como a manutenção)
// ---------------------------------------------------------------------------

export interface ServicoAparelho {
  data: string;
  descricao: string;
  valor: number;
  somouNoCusto: boolean;
}

function limpar(texto: string): string {
  return texto.replace(/[|\]\[\n\r]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function montarTagServico(servico: ServicoAparelho): string {
  return `[SERVICO:data=${limpar(servico.data)}|descricao=${limpar(servico.descricao)}|valor=${arredondar(numero(servico.valor))}|somou=${servico.somouNoCusto ? 1 : 0}]`;
}

export function listarServicos(observacoes: unknown): ServicoAparelho[] {
  if (typeof observacoes !== 'string') return [];
  return [...observacoes.matchAll(/\[SERVICO:([^\]]*)\]/g)].map((m) => {
    const campos = new Map(
      m[1].split('|').map((parte) => {
        const i = parte.indexOf('=');
        return [parte.slice(0, i), parte.slice(i + 1)] as [string, string];
      })
    );
    return {
      data: campos.get('data') || '',
      descricao: campos.get('descricao') || '',
      valor: numero(campos.get('valor')),
      somouNoCusto: campos.get('somou') === '1',
    };
  });
}

/** Observações do aparelho com o novo serviço anotado no fim. */
export function anotarServico(observacoes: unknown, servico: ServicoAparelho): string {
  const atual = typeof observacoes === 'string' ? observacoes.trimEnd() : '';
  const tag = montarTagServico(servico);
  return atual ? `${atual}\n${tag}` : tag;
}

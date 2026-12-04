/**
 * Contas das formas de pagamento do PDV.
 *
 * Antes cada tela somava por conta própria e ninguém preenchia o restante:
 *   - "Adicionar forma" criava a linha com R$ 0 e o vendedor tinha que subtrair de cabeça;
 *   - "Receber valor total" apagava o aparelho da troca;
 *   - a troca exigia valor maior que zero. Quando o vendedor só sabe a VOLTA
 *     (quanto o cliente pagou além do aparelho), a loja lançava R$ 1 para passar.
 *
 * Regras:
 *   - valor da troca pela volta = total da venda - volta (nunca negativo);
 *   - troca sem valor é permitida (R$ 0): o aparelho entra com custo pendente;
 *   - ao aplicar a troca, a outra forma (se for uma só) passa a valer o restante.
 */

export const METODO_TROCA = 'trade_in';

export interface PagamentoPdv {
  id: string;
  metodo: string;
  valor: number;
  parcelas: number;
}

function arredondar(valor: number): number {
  return Math.round((Number.isFinite(valor) ? valor : 0) * 100) / 100;
}

function valorDe(p: { valor?: unknown }): number {
  const n = Number(p.valor);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function ehTroca(p: { metodo?: unknown }): boolean {
  return p.metodo === METODO_TROCA;
}

export function somaPagamentos(pagamentos: Array<{ valor?: unknown }>): number {
  return arredondar(pagamentos.reduce((t, p) => t + valorDe(p), 0));
}

/** Quanto falta para fechar o total (0 se já fechou ou passou). */
export function restante(pagamentos: Array<{ valor?: unknown }>, total: number): number {
  return Math.max(0, arredondar(total - somaPagamentos(pagamentos)));
}

/** Valor do aparelho na troca quando só se sabe a volta paga pelo cliente. */
export function valorTrocaPelaVolta(total: number, volta: number): number {
  return Math.max(0, arredondar(total - Math.max(0, volta || 0)));
}

/** Nova forma já com o que falta pagar. */
export function adicionarForma<T extends PagamentoPdv>(pagamentos: T[], total: number, nova: T): T[] {
  return [...pagamentos, { ...nova, valor: restante(pagamentos, total) }];
}

/**
 * Grava (ou atualiza) a linha da troca. Se o cliente paga o resto de uma forma só,
 * essa forma passa a valer total - troca; com duas ou mais, ninguém mexe nos valores digitados.
 */
export function aplicarTroca<T extends PagamentoPdv>(pagamentos: T[], valorTroca: number, total: number, nova: T): T[] {
  const troca = Math.max(0, arredondar(valorTroca));
  const outras = pagamentos.filter((p) => !ehTroca(p));
  const linhaTroca = { ...(pagamentos.find(ehTroca) || nova), metodo: METODO_TROCA, valor: troca, parcelas: 1 } as T;
  const faltando = Math.max(0, arredondar(total - troca));

  if (outras.length === 1 && total > 0) return [linhaTroca, { ...outras[0], valor: faltando }];
  return [linhaTroca, ...outras];
}

/** "Receber valor total": mantém a troca e coloca o restante numa forma só. */
export function receberRestante<T extends PagamentoPdv>(pagamentos: T[], total: number, nova: T): T[] {
  const trocas = pagamentos.filter(ehTroca);
  const base = pagamentos.find((p) => !ehTroca(p)) || nova;
  return [...trocas, { ...base, valor: restante(trocas, total) }];
}

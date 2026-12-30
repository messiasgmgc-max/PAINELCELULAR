/**
 * Modo Lite: o painel só com o que uma loja pequena usa no dia a dia (vender, estoque,
 * OS, clientes e a calculadora de taxa). O Modo Completo mostra tudo.
 *
 * Nada é apagado nem bloqueado: é só o que aparece. A preferência é de cada usuário,
 * guardada no navegador.
 */

export const ABAS_LITE: readonly string[] = ['minha-area', 'dashboard', 'vendas', 'aparelhos', 'orders', 'clientes', 'taxas-maquininha', 'contador', 'configuracoes'];

const CONJUNTO_LITE = new Set(ABAS_LITE);

export function abaNoModoLite(aba: string): boolean {
  return CONJUNTO_LITE.has(aba);
}

/** Abas do menu no modo escolhido. No Lite, a aba aberta continua aparecendo mesmo sendo do Completo. */
export function abasDoModo<T extends { id: string }>(abas: T[], lite: boolean, abaAtual?: string): T[] {
  return lite ? abas.filter((a) => abaNoModoLite(a.id) || a.id === abaAtual) : abas;
}

/** Quantas abas o Modo Completo mostraria a mais. */
export function abasEscondidasNoLite(abas: Array<{ id: string }>): number {
  return abas.filter((a) => !abaNoModoLite(a.id)).length;
}

/** Chave antiga (do "Modo Simples") mantida para ninguém perder a preferência. */
export function chaveModoLite(usuarioId?: string | null): string {
  return usuarioId ? `phonecenter_modo_simples_${usuarioId}` : 'phonecenter_modo_simples_guest';
}

/** Sem preferência salva, o painel abre no Lite. */
export function lerModoLite(salvo: string | null | undefined): boolean {
  return salvo !== 'false';
}

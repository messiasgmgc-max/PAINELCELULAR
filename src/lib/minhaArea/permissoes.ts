/**
 * O que cada vendedor pode fazer com o estoque pela Minha Área. Fica em
 * lojas.configuracoes.minha_area.bloqueios: { [id da ficha]: ['transferir', ...] }.
 * Guardamos só o que foi tirado: ficha nova já nasce podendo tudo e o dono tira o que quiser.
 */

export const ACOES_MINHA_AREA = ['transferir', 'conferir', 'consultar', 'entrada', 'atacado'] as const;
export type AcaoMinhaArea = (typeof ACOES_MINHA_AREA)[number];

export const ROTULO_ACAO: Record<AcaoMinhaArea, string> = {
  transferir: 'Levar para outro cofre',
  conferir: 'Conferir cofre',
  consultar: 'Consultar estoque',
  entrada: 'Dar entrada de aparelho',
  atacado: 'Saída de atacado',
};

export const CHAVE_MINHA_AREA = 'minha_area';

export type Bloqueios = Record<string, AcaoMinhaArea[]>;

function comoObjeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};
}

function ehAcao(valor: unknown): valor is AcaoMinhaArea {
  return (ACOES_MINHA_AREA as readonly unknown[]).includes(valor);
}

export function lerBloqueios(configuracoes: unknown): Bloqueios {
  const salvo = comoObjeto(comoObjeto(comoObjeto(configuracoes)[CHAVE_MINHA_AREA]).bloqueios);
  const bloqueios: Bloqueios = {};
  for (const [id, lista] of Object.entries(salvo)) {
    const acoes = Array.isArray(lista) ? [...new Set(lista.filter(ehAcao))] : [];
    if (acoes.length > 0) bloqueios[id] = acoes;
  }
  return bloqueios;
}

/** Gestor pode sempre; vendedor pode tudo que o dono não tirou. */
export function podeUsar(bloqueios: Bloqueios, colaboradorId: string | null | undefined, acao: AcaoMinhaArea, gestor = false): boolean {
  if (gestor) return true;
  return !(colaboradorId && bloqueios[colaboradorId]?.includes(acao));
}

export function alternarAcao(bloqueios: Bloqueios, colaboradorId: string, acao: AcaoMinhaArea, liberado: boolean): Bloqueios {
  const atuais = (bloqueios[colaboradorId] || []).filter((a) => a !== acao);
  const novas = liberado ? atuais : [...atuais, acao];
  const copia = { ...bloqueios };
  if (novas.length > 0) copia[colaboradorId] = novas;
  else delete copia[colaboradorId];
  return copia;
}

/** `configuracoes` com os bloqueios novos, preservando as demais chaves. */
export function salvarBloqueios(configuracoes: unknown, bloqueios: Bloqueios): Record<string, unknown> {
  const base = comoObjeto(configuracoes);
  return { ...base, [CHAVE_MINHA_AREA]: { ...comoObjeto(base[CHAVE_MINHA_AREA]), bloqueios: lerBloqueios({ [CHAVE_MINHA_AREA]: { bloqueios } }) } };
}

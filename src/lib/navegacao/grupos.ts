/**
 * Grupos do menu. Com quase 20 abas, a lista corrida virou uma parede: o menu passa a
 * mostrar as abas por assunto. A ordem que a loja escolheu em Configurações continua
 * valendo, agora dentro de cada grupo.
 */

export interface GrupoMenu {
  id: string;
  rotulo: string;
  abas: string[];
}

export const GRUPOS_MENU: GrupoMenu[] = [
  { id: 'inicio', rotulo: 'Início', abas: ['minha-area', 'dashboard'] },
  { id: 'vendas', rotulo: 'Vendas', abas: ['vendas', 'atacado', 'crediario', 'clientes'] },
  { id: 'estoque', rotulo: 'Estoque', abas: ['aparelhos', 'pecas', 'compras', 'etiquetas'] },
  { id: 'assistencia', rotulo: 'Assistência', abas: ['orders', 'agendamentos', 'garantias'] },
  { id: 'financeiro', rotulo: 'Financeiro', abas: ['contador', 'relatorios'] },
  { id: 'ferramentas', rotulo: 'Calculadoras', abas: ['taxas-maquininha', 'calculadora-upgrade'] },
  { id: 'gestao', rotulo: 'Gestão', abas: ['tecnicos', 'logs', 'configuracoes', 'superadmin'] },
];

const OUTROS: Omit<GrupoMenu, 'abas'> = { id: 'outros', rotulo: 'Outros' };

const GRUPO_DA_ABA = new Map<string, GrupoMenu>();
for (const grupo of GRUPOS_MENU) for (const aba of grupo.abas) GRUPO_DA_ABA.set(aba, grupo);

export function grupoDaAba(aba: string): Omit<GrupoMenu, 'abas'> {
  return GRUPO_DA_ABA.get(aba) || OUTROS;
}

/** Ordem padrão das abas: grupo a grupo. */
export const ORDEM_PADRAO_ABAS: string[] = GRUPOS_MENU.flatMap((g) => g.abas);

/**
 * Distribui as abas visíveis nos grupos, mantendo entre elas a ordem recebida.
 * Grupo sem aba visível some; aba que não está em nenhum grupo vai para "Outros".
 */
export function agruparAbas<T extends { id: string }>(abas: T[]): Array<{ id: string; rotulo: string; abas: T[] }> {
  const porGrupo = new Map<string, T[]>();
  for (const aba of abas) {
    const grupo = grupoDaAba(aba.id).id;
    porGrupo.set(grupo, [...(porGrupo.get(grupo) || []), aba]);
  }
  return [...GRUPOS_MENU, OUTROS]
    .map((g) => ({ id: g.id, rotulo: g.rotulo, abas: porGrupo.get(g.id) || [] }))
    .filter((g) => g.abas.length > 0);
}

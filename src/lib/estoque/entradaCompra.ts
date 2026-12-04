import type { SupabaseClient } from '@supabase/supabase-js';
import { estaNoEstoque, patchSaida, type EstadoCicloAparelho } from './ciclo';
import { aplicarMudancaEstoque, registrarEntradaEstoque, type ContextoAuditoria } from './movimentacoes';

/**
 * Entrada (e estorno) de estoque de uma compra de fornecedor.
 *
 * Fica dentro de src/lib/estoque porque é escrita em `aparelhos`: toda linha
 * criada aqui ganha a movimentação de entrada no mesmo lote, e o estorno passa
 * por aplicarMudancaEstoque. O lote da compra fica em compras.lote_id.
 */

const TAMANHO_LOTE = 200;

function fatiar<T>(itens: T[], tamanho: number): T[][] {
  const partes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) partes.push(itens.slice(i, i + tamanho));
  return partes;
}

export interface DuplicadoNaCompra {
  identificador: string;
  descricao: string;
}

/** IMEIs/seriais da compra que já estão no estoque da loja. */
export async function procurarDuplicadosNoEstoque(
  supabase: SupabaseClient,
  lojaId: string,
  linhas: Array<Record<string, unknown>>
): Promise<DuplicadoNaCompra[]> {
  const duplicados: DuplicadoNaCompra[] = [];
  for (const coluna of ['imei', 'numeroSerie'] as const) {
    const valores = [...new Set(linhas.map((l) => l[coluna]).filter((v): v is string => typeof v === 'string' && v !== ''))];
    for (const parte of fatiar(valores, 100)) {
      const { data, error } = await supabase
        .from('aparelhos')
        .select(`id, marca, modelo, capacidade, ativo, status, condicao, ${coluna === 'imei' ? 'imei' : '"numeroSerie"'}`)
        .eq('loja_id', lojaId)
        .in(coluna, parte);
      if (error) throw new Error(`Falha ao conferir duplicidade no estoque: ${error.message}`);
      for (const a of (data || []) as unknown as Array<EstadoCicloAparelho & Record<string, unknown>>) {
        if (!estaNoEstoque(a)) continue;
        duplicados.push({
          identificador: String(a[coluna] || ''),
          descricao: [a.marca, a.modelo, a.capacidade].filter(Boolean).join(' '),
        });
      }
    }
  }
  return duplicados;
}

export interface ResultadoEntradaCompra {
  criados: number;
  auditoriaRegistrada: boolean;
}

/** Insere as linhas da compra em `aparelhos` e registra a entrada de cada uma. */
export async function darEntradaCompra(
  supabase: SupabaseClient,
  linhas: Array<Record<string, unknown>>,
  contexto: Required<Pick<ContextoAuditoria, 'loteId' | 'lojaId'>> & ContextoAuditoria
): Promise<ResultadoEntradaCompra> {
  if (linhas.length === 0) return { criados: 0, auditoriaRegistrada: true };

  const criados: EstadoCicloAparelho[] = [];
  for (const parte of fatiar(linhas, TAMANHO_LOTE)) {
    const { data, error } = await supabase
      .from('aparelhos')
      .insert(parte)
      .select('id, loja_id, ativo, status, condicao');
    if (error) {
      throw new Error(
        `Falha ao dar entrada no estoque (${criados.length} de ${linhas.length} itens entraram, lote ${contexto.loteId}): ${error.message}`
      );
    }
    criados.push(...((data || []) as unknown as EstadoCicloAparelho[]));
  }

  const entrada = await registrarEntradaEstoque(supabase, { ...contexto, aparelhos: criados, origem: 'compra' });
  return { criados: criados.length, auditoriaRegistrada: entrada.auditoriaRegistrada };
}

export interface ResultadoEstornoCompra {
  baixados: number;
  /** Itens da compra que já saíram do estoque (vendidos ou baixados) e ficaram como estão. */
  jaForaDoEstoque: number;
}

/** Cancelamento da compra: baixa o que ela criou e ainda está no estoque. O que já foi vendido não é tocado. */
export async function estornarEntradaCompra(
  supabase: SupabaseClient,
  contexto: Required<Pick<ContextoAuditoria, 'loteId' | 'lojaId'>> & ContextoAuditoria
): Promise<ResultadoEstornoCompra> {
  const { data, error } = await supabase
    .from('movimentacoes_estoque')
    .select('aparelho_id')
    .eq('loja_id', contexto.lojaId)
    .eq('lote_id', contexto.loteId)
    .eq('tipo', 'entrada')
    .eq('origem', 'compra');
  if (error) throw new Error(`Falha ao localizar os itens da compra: ${error.message}`);

  const ids = [...new Set(((data || []) as Array<{ aparelho_id: string | null }>).map((m) => m.aparelho_id).filter((id): id is string => !!id))];
  if (ids.length === 0) return { baixados: 0, jaForaDoEstoque: 0 };

  const resultado = await aplicarMudancaEstoque(supabase, {
    ids,
    patch: patchSaida('baixado', 'baixa_manual'),
    tipo: 'baixa',
    origem: 'compra',
    lojaId: contexto.lojaId,
    usuarioId: contexto.usuarioId,
    usuarioNome: contexto.usuarioNome,
    observacao: contexto.observacao || `Compra cancelada (lote ${contexto.loteId}).`,
    filtroElegivel: estaNoEstoque,
  });
  return { baixados: resultado.afetados, jaForaDoEstoque: ids.length - resultado.afetados };
}

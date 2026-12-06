import type { SupabaseClient } from '@supabase/supabase-js';
import { estaNoEstoque, patchRestauracao, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { aplicarMudancaEstoque } from '@/lib/estoque/movimentacoes';
import { limparObservacoesDeVenda } from '@/lib/vendasDevolucao';

/**
 * Devolve ao estoque o que saiu de uma venda na edição (item tirado ou quantidade reduzida).
 * A função do banco só baixa o que entra na venda; o que sai volta por aqui.
 *
 *  - celular (ou lote que tinha zerado): volta a ficar disponível;
 *  - lote que ainda tem unidade no estoque: só soma a quantidade de volta.
 */
export async function devolverUnidadesDaVenda(
  supabase: SupabaseClient,
  p: {
    devolver: Array<{ aparelhoId: string; quantidade: number; descricao: string }>;
    lojaId: string;
    numeroVenda: string;
    usuarioId?: string | null;
    usuarioNome?: string | null;
  }
): Promise<{ devolvidos: number; avisos: string[] }> {
  const avisos: string[] = [];
  let devolvidos = 0;

  for (const d of p.devolver) {
    try {
      const { data: atual, error } = await supabase
        .from('aparelhos')
        .select('id, loja_id, ativo, status, condicao, quantidade, observacoes, data_saida, motivo_saida')
        .eq('id', d.aparelhoId)
        .eq('loja_id', p.lojaId)
        .maybeSingle();
      if (error) throw error;
      if (!atual) {
        avisos.push(`${d.descricao}: não achei no estoque para devolver.`);
        continue;
      }

      const noEstoque = estaNoEstoque(atual as EstadoCicloAparelho);
      const quantidadeAtual = Math.max(0, Math.floor(Number(atual.quantidade)) || 0);
      const r = await aplicarMudancaEstoque(supabase, {
        ids: [d.aparelhoId],
        patch: noEstoque
          ? { quantidade: Math.max(1, quantidadeAtual) + d.quantidade }
          : { ...patchRestauracao(), quantidade: d.quantidade, cliente: null, clienteId: null, observacoes: limparObservacoesDeVenda(atual.observacoes) },
        tipo: noEstoque ? 'edicao' : 'restauracao',
        origem: 'devolucao',
        lojaId: p.lojaId,
        usuarioId: p.usuarioId || null,
        usuarioNome: p.usuarioNome || null,
        observacao: `Saiu da venda #${p.numeroVenda} na edição`,
        // Revalida na escrita: se o estado mudou no meio (outra tela), não aplica o patch errado.
        filtroElegivel: (estado: EstadoCicloAparelho) => estaNoEstoque(estado) === noEstoque,
      });
      if (r.afetados === 0) avisos.push(`${d.descricao}: o estoque mudou enquanto você editava. Confira esse item na aba Estoque.`);
      else devolvidos += d.quantidade;
    } catch (err) {
      avisos.push(`${d.descricao}: não voltou ao estoque (${err instanceof Error ? err.message : 'erro'}). Devolva pela aba Estoque.`);
    }
  }
  return { devolvidos, avisos };
}

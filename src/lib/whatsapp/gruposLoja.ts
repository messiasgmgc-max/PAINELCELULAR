import { supabaseAdmin } from '@/integrations/supabase/server';

export const canais = ['estoque', 'vendas', 'entradas', 'atacado'] as const;
export type Canal = typeof canais[number];
type Vinculo = { atualizado_em: string; loja_id: string; instancia: string; finalidade: Canal; jid: string; nome: string };

export async function grupoDaLoja(lojaId: string | null | undefined, canal: Canal, db = supabaseAdmin) {
  if (!lojaId) return null;
  const { data, error } = await db.from('whatsapp_grupos_loja')
    .select('*').eq('loja_id', lojaId).eq('finalidade', canal).maybeSingle();
  if (error || !data || data.loja_id !== lojaId || data.finalidade !== canal) return null;
  return data as Vinculo;
}

export async function vinculoGrupo(jid: string, filtro: { instancia: string } | { loja: string }, db = supabaseAdmin) {
  const valor = 'instancia' in filtro ? filtro.instancia : filtro.loja;
  if (!valor || !jid.endsWith('@g.us')) return null;
  const { data, error } = await db.from('whatsapp_grupos_loja')
    .select('*').eq('jid', jid).eq('instancia' in filtro ? 'instancia' : 'loja_id', valor).maybeSingle();
  if (error || !data || data.jid !== jid || ('instancia' in filtro ? data.instancia : data.loja_id) !== valor) return null;
  return data as Vinculo;
}

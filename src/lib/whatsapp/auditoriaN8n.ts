import { supabaseAdmin as db } from '@/integrations/supabase/server';

export async function auditarN8n(lojaId: string, fluxo: 'pos-venda' | 'estoque',
  resultado: 'enviado' | 'silenciado' | 'humano' | 'falha_n8n' | 'falha_envio' | 'sem_envio') {
  try {
    const { error } = await db.from('whatsapp_n8n_acoes').insert({ loja_id: lojaId, fluxo, resultado });
    if (error) console.warn('[n8n] Falha ao registrar histórico.', error.code);
  } catch {
    console.warn('[n8n] Histórico indisponível.');
  }
}

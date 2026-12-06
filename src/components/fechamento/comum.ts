import { supabase } from '@/lib/supabaseClient';
import type { Pendencia, ResumoFechamento, VendaFechamento } from '@/lib/fechamento/regras';
import type { AnexoVenda } from '@/lib/vendas/vendaSimples';

export type VendaComPendencias = VendaFechamento & { pendencias: Pendencia[] };

export interface DadosFechamento {
  hoje: string;
  dia: string;
  mesInteiro: boolean;
  semAnexos: boolean;
  semTabela: boolean;
  resumo: ResumoFechamento;
  vendas: VendaComPendencias[];
  fechamento: { conferido_por: string; conferido_em: string; total: number; quantidade: number; pendencias: number } | null;
}

async function cabecalhos(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : { 'Content-Type': 'application/json' };
}

/** Chamada às rotas do fechamento e dos anexos. Lança erro com a mensagem do servidor. */
export async function pedir<T>(url: string, corpo?: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, {
    method: corpo ? 'POST' : 'GET',
    headers: await cabecalhos(),
    credentials: 'include',
    cache: 'no-store',
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'Não foi possível concluir.');
  return json as T;
}

/** Abre as fotos da venda em novas abas (links assinados, valem 1 hora). */
export async function abrirFotos(vendaId: string): Promise<number> {
  const { anexos } = await pedir<{ anexos: Array<AnexoVenda & { url: string | null }> }>(`/api/vendas/anexos?vendaId=${vendaId}`);
  const comLink = anexos.filter((a) => a.url);
  for (const a of comLink) window.open(a.url as string, '_blank', 'noopener');
  return comLink.length;
}

export function numeroDaVenda(id: string): string {
  return id.replace(/-/g, '').slice(-6).toUpperCase();
}

export function horaDaVenda(iso?: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
}

import { vendaConta } from '@/lib/vendas/situacao';
export interface VendaParaRanking {
  vendedor?: string | null;
  valor?: unknown;
  lucro?: unknown;
  status?: unknown;
  ativo?: boolean | null;
}

export interface LinhaRankingVendedor {
  vendedor: string;
  vendas: number;
  faturamento: number;
  lucro: number;
  ticketMedio: number;
  progressoMeta: number;
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function calcularRankingVendedores(vendas: VendaParaRanking[], metaMensal = 50000): LinhaRankingVendedor[] {
  const mapa = new Map<string, { vendas: number; faturamento: number; lucro: number }>();

  for (const v of vendas) {
    const st = String(v.status || '').trim().toLowerCase();
    if (v.ativo === false || !vendaConta(v) || st.startsWith('devolv')) continue;
    const nome = String(v.vendedor || 'Sem vendedor').trim() || 'Sem vendedor';
    const atual = mapa.get(nome) || { vendas: 0, faturamento: 0, lucro: 0 };
    atual.vendas += 1;
    atual.faturamento += num(v.valor);
    atual.lucro += num(v.lucro);
    mapa.set(nome, atual);
  }

  return [...mapa.entries()]
    .map(([vendedor, d]) => ({
      vendedor,
      vendas: d.vendas,
      faturamento: Math.round(d.faturamento * 100) / 100,
      lucro: Math.round(d.lucro * 100) / 100,
      ticketMedio: d.vendas > 0 ? Math.round((d.faturamento / d.vendas) * 100) / 100 : 0,
      progressoMeta: metaMensal > 0 ? Math.min(100, Math.round((d.faturamento / metaMensal) * 100)) : 0,
    }))
    .sort((a, b) => b.faturamento - a.faturamento || b.vendas - a.vendas);
}

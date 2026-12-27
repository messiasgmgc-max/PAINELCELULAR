'use client';

import { useMemo } from 'react';
import { Trophy, TrendingUp } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { formatarReais } from '@/lib/dashboard/resumo';
import { vendaConta } from '@/lib/vendas/situacao';
import { cn } from '@/lib/utils';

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

const MEDALHAS = ['text-amber-400', 'text-slate-300', 'text-orange-400'];

export function RankingVendedoresCard({
  vendas,
  metaMensal = 50000,
  titulo = 'Ranking de Vendedores',
  mostrarLucro = true,
  limite = 5,
}: {
  vendas: VendaParaRanking[];
  metaMensal?: number;
  titulo?: string;
  mostrarLucro?: boolean;
  limite?: number;
}) {
  const ranking = useMemo(() => calcularRankingVendedores(vendas, metaMensal).slice(0, limite), [vendas, metaMensal, limite]);

  return (
    <GlassCard className="rounded-2xl p-0">
      <div className="space-y-3 min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
            <h3 className="font-bold text-sm sm:text-base text-foreground truncate">{titulo}</h3>
          </div>
          <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1 whitespace-nowrap shrink-0">
            <TrendingUp className="w-3.5 h-3.5" /> Meta {formatarReais(metaMensal)}
          </span>
        </div>

        {ranking.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sem vendas registradas no período.</p>
        ) : (
          <ul className="space-y-2.5">
            {ranking.map((item, idx) => (
              <li key={item.vendedor} className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs sm:text-sm">
                  <span className="min-w-0 flex items-center gap-2">
                    <span className={cn('font-black w-5 text-center tabular-nums shrink-0', MEDALHAS[idx] || 'text-muted-foreground')}>
                      {idx + 1}º
                    </span>
                    <span className="font-semibold text-foreground truncate">{item.vendedor}</span>
                    <span className="text-[11px] text-muted-foreground whitespace-nowrap shrink-0">
                      {item.vendas} un · TM {formatarReais(item.ticketMedio)}
                    </span>
                  </span>
                  <span className="font-bold tabular-nums text-foreground whitespace-nowrap shrink-0">
                    {formatarReais(item.faturamento)}
                    {mostrarLucro && (
                      <span className="ml-1.5 text-[11px] font-medium text-emerald-500">
                        (+{formatarReais(item.lucro)})
                      </span>
                    )}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-muted/60 overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      idx === 0 ? 'bg-amber-400' : idx === 1 ? 'bg-cyan-400' : 'bg-emerald-500'
                    )}
                    style={{ width: `${item.progressoMeta}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </GlassCard>
  );
}

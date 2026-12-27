'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, PackageOpen } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { pedir } from '@/components/fechamento/comum';
import { formatarReais } from '@/lib/dashboard/resumo';
import { resumoFinanceiroDaFila, type ResumoFilaAtacado, type SaidaAtacado } from '@/lib/atacado/saidas';

/**
 * Resumo enxuto da fila aberta de atacado para o Dashboard.
 * Só aparece quando existe pelo menos uma saída aguardando preço, foto ou fechamento.
 */
export function FilaAtacadoResumoCard({ veFinanceiro }: { veFinanceiro: boolean }) {
  const [resumo, setResumo] = useState<ResumoFilaAtacado | null>(null);

  useEffect(() => {
    let cancelado = false;
    pedir<{ saidas: SaidaAtacado[] }>('/api/atacado/saidas')
      .then((r) => {
        if (cancelado || !Array.isArray(r?.saidas)) return;
        setResumo(resumoFinanceiroDaFila(r.saidas));
      })
      .catch(() => {
        // Silencioso: se a migration não existir ou falhar, o Dashboard continua normal.
      });
    return () => {
      cancelado = true;
    };
  }, []);

  if (!resumo || resumo.saidasAbertas === 0) return null;

  return (
    <GlassCard className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-amber-500/15 text-amber-500 shrink-0">
            <PackageOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-foreground">Fila de Atacado aberta</h3>
            <p className="text-xs text-muted-foreground">
              {resumo.aparelhosFora} aparelho(s) em {resumo.saidasAbertas} saída(s)
              {resumo.semPreco > 0 ? ` · ${resumo.semPreco} sem preço` : ''}
              {resumo.paradas > 0 ? ` · ${resumo.paradas} parada(s) há +3d` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
          {resumo.paradas > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-500">
              <AlertTriangle className="w-3 h-3" /> {resumo.paradas} parada(s)
            </span>
          )}
          {veFinanceiro && resumo.custoEmRisco > 0 && (
            <span className="px-2.5 py-1 rounded-full border border-border bg-background/60 text-foreground">
              Custo em risco: {formatarReais(resumo.custoEmRisco)}
            </span>
          )}
        </div>
      </div>
    </GlassCard>
  );
}

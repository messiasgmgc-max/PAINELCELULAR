'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface TabelaScrollHorizontalProps {
  children: ReactNode;
  /** Ao mudar (ex.: troca de aba de relatório), reseta a rolagem horizontal para o início. */
  resetKey: string;
  /** Chave que muda quando o conteúdo da tabela altera largura/colunas/linhas. */
  contentVersion: string;
  className?: string;
}

interface ScrollState {
  hasOverflow: boolean;
  canScrollLeft: boolean;
  canScrollRight: boolean;
  contentWidth: number;
}

const ESTADO_INICIAL: ScrollState = {
  hasOverflow: false,
  canScrollLeft: false,
  canScrollRight: false,
  contentWidth: 0,
};

export function TabelaScrollHorizontal({
  children,
  resetKey,
  contentVersion,
  className,
}: TabelaScrollHorizontalProps) {
  const tableWrapRef = useRef<HTMLDivElement>(null);
  const topScrollRef = useRef<HTMLDivElement>(null);
  const topBarRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef<'top' | 'table' | null>(null);
  const [state, setState] = useState<ScrollState>(ESTADO_INICIAL);

  const atualizarEstado = useCallback(() => {
    const el = tableWrapRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const hasOverflow = maxScroll > 2;
    const canScrollLeft = hasOverflow && el.scrollLeft > 2;
    const canScrollRight = hasOverflow && el.scrollLeft < maxScroll - 2;
    const contentWidth = el.scrollWidth;

    setState((prev) => {
      if (
        prev.hasOverflow === hasOverflow &&
        prev.canScrollLeft === canScrollLeft &&
        prev.canScrollRight === canScrollRight &&
        prev.contentWidth === contentWidth
      ) {
        return prev;
      }
      return { hasOverflow, canScrollLeft, canScrollRight, contentWidth };
    });
  }, []);

  // Reseta rolagem ao trocar de relatório
  useEffect(() => {
    if (tableWrapRef.current) tableWrapRef.current.scrollLeft = 0;
    if (topScrollRef.current) topScrollRef.current.scrollLeft = 0;
    atualizarEstado();
  }, [resetKey, atualizarEstado]);

  // Recalcula overflow quando tamanho ou conteúdo mudam
  useEffect(() => {
    const el = tableWrapRef.current;
    if (!el) return;

    const raf = window.requestAnimationFrame(atualizarEstado);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => atualizarEstado()) : null;
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);

    window.addEventListener('resize', atualizarEstado);
    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', atualizarEstado);
    };
  }, [contentVersion, atualizarEstado]);

  // Traduz roda do mouse vertical -> horizontal na barra de navegação superior
  // e com Shift + roda do mouse sobre a tabela (sem jamais travar a rolagem vertical da página).
  useEffect(() => {
    const tableEl = tableWrapRef.current;
    const barEl = topBarRef.current;
    const topEl = topScrollRef.current;
    if (!tableEl) return;

    if (topEl && Math.abs(topEl.scrollLeft - tableEl.scrollLeft) > 1) {
      topEl.scrollLeft = tableEl.scrollLeft;
    }

    const aplicarWheelHorizontal = (e: WheelEvent, exigirShift: boolean) => {
      if (exigirShift && !e.shiftKey) return;
      const maxScroll = tableEl.scrollWidth - tableEl.clientWidth;
      if (maxScroll <= 2) return;

      const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (rawDelta === 0) return;

      const fator = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? Math.max(240, tableEl.clientWidth * 0.8) : 1;
      const delta = rawDelta * fator;

      const atStart = tableEl.scrollLeft <= 1;
      const atEnd = tableEl.scrollLeft >= maxScroll - 1;
      if ((delta < 0 && atStart) || (delta > 0 && atEnd)) {
        // Já chegou no limite lateral: deixa a rolagem vertical da página fluir normalmente.
        return;
      }

      e.preventDefault();
      tableEl.scrollLeft += delta;
    };

    const onTableWheel = (e: WheelEvent) => aplicarWheelHorizontal(e, true);
    const onBarWheel = (e: WheelEvent) => aplicarWheelHorizontal(e, false);

    tableEl.addEventListener('wheel', onTableWheel, { passive: false });
    barEl?.addEventListener('wheel', onBarWheel, { passive: false });

    return () => {
      tableEl.removeEventListener('wheel', onTableWheel);
      barEl?.removeEventListener('wheel', onBarWheel);
    };
  }, [state.hasOverflow]);

  const onTableScroll = () => {
    const tableEl = tableWrapRef.current;
    const topEl = topScrollRef.current;
    if (!tableEl) return;

    if (topEl && syncingRef.current !== 'top') {
      syncingRef.current = 'table';
      if (Math.abs(topEl.scrollLeft - tableEl.scrollLeft) > 1) {
        topEl.scrollLeft = tableEl.scrollLeft;
      }
      window.requestAnimationFrame(() => {
        if (syncingRef.current === 'table') syncingRef.current = null;
      });
    }
    atualizarEstado();
  };

  const onTopScroll = () => {
    const tableEl = tableWrapRef.current;
    const topEl = topScrollRef.current;
    if (!tableEl || !topEl) return;

    if (syncingRef.current !== 'table') {
      syncingRef.current = 'top';
      if (Math.abs(tableEl.scrollLeft - topEl.scrollLeft) > 1) {
        tableEl.scrollLeft = topEl.scrollLeft;
      }
      window.requestAnimationFrame(() => {
        if (syncingRef.current === 'top') syncingRef.current = null;
      });
    }
    atualizarEstado();
  };

  const rolarPasso = (direcao: -1 | 1) => {
    const el = tableWrapRef.current;
    if (!el) return;
    const passo = Math.max(240, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: direcao * passo, behavior: 'smooth' });
  };

  return (
    <div className={cn('min-w-0 w-full space-y-1.5', className)}>
      {state.hasOverflow && (
        <div
          ref={topBarRef}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 px-2.5 py-1.5"
        >
          <span className="text-[11px] text-muted-foreground">
            <span className="hidden sm:inline">
              Mais colunas na lateral · use as setas, a barra ou <kbd className="font-mono">Shift + scroll</kbd>
            </span>
            <span className="sm:hidden">Deslize ou use as setas para ver todas as colunas</span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => rolarPasso(-1)}
              disabled={!state.canScrollLeft}
              aria-label="Rolar tabela para a esquerda"
              className="inline-flex items-center justify-center h-7 w-7 rounded-lg border border-border bg-background/70 text-foreground hover:bg-muted transition-colors disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => rolarPasso(1)}
              disabled={!state.canScrollRight}
              aria-label="Rolar tabela para a direita"
              className="inline-flex items-center justify-center h-7 w-7 rounded-lg border border-border bg-background/70 text-foreground hover:bg-muted transition-colors disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div
            ref={topScrollRef}
            onScroll={onTopScroll}
            aria-label="Barra de rolagem horizontal da tabela"
            className="w-full overflow-x-auto overflow-y-hidden scrollbar-soft h-3"
          >
            <div style={{ width: state.contentWidth, height: 1 }} />
          </div>
        </div>
      )}

      <div className="relative min-w-0 w-full rounded-xl border border-border">
        {state.canScrollLeft && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 rounded-l-xl bg-gradient-to-r from-background/80 to-transparent"
          />
        )}
        {state.canScrollRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 rounded-r-xl bg-gradient-to-l from-background/80 to-transparent"
          />
        )}

        <div
          ref={tableWrapRef}
          onScroll={onTableScroll}
          className="w-full overflow-x-auto scrollbar-soft rounded-xl"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

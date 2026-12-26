'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bike, Loader2, LogOut, MapPin, ChevronRight, Store } from 'lucide-react';

const ROTULO_STATUS: Record<string, { label: string; cls: string }> = {
  aguardando_retirada: { label: 'Aguardando', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  retirado_fornecedor: { label: 'Retirado', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  em_rota: { label: 'Em rota', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  entregue: { label: 'Entregue', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  cancelada: { label: 'Cancelada', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

function fmtBRL(v: unknown): string {
  const n = Number(v) || 0;
  const [i, d] = n.toFixed(2).split('.');
  return `R$ ${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
}

export default function MotoboyPainelPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [dados, setDados] = useState<any>(null);
  const [lojaFiltro, setLojaFiltro] = useState<string>('todas');

  const carregar = useCallback(async () => {
    try {
      const res = await fetch('/api/motoboy/painel', { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/motoboy/login');
        return;
      }
      const json = await res.json();
      if (json?.ok) setDados(json);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const sair = async () => {
    await fetch('/api/motoboy/auth', { method: 'DELETE' });
    router.replace('/motoboy/login');
  };

  const entregasFiltradas = useMemo(() => {
    const todas: any[] = dados?.entregas || [];
    if (lojaFiltro === 'todas') return todas;
    return todas.filter((e) => e.loja_id === lojaFiltro);
  }, [dados, lojaFiltro]);

  const resumoFiltrado = useMemo(() => {
    let aReceber = 0;
    let recebido = 0;
    let total = 0;
    for (const e of entregasFiltradas) {
      if (e.status === 'cancelada') continue;
      total += 1;
      const v = Number(e.valor_corrida) || 0;
      if (e.status_pagamento_corrida === 'pago') recebido += v;
      else aReceber += v;
    }
    return { total, aReceber, recebido };
  }, [entregasFiltradas]);

  if (loading || !dados) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300">
        <Loader2 className="w-6 h-6 animate-spin mr-2 text-cyan-400" /> Carregando suas entregas...
      </div>
    );
  }

  const { motoboy, lojas = [] } = dados;

  return (
    <div
      className="min-h-screen text-white pb-12 px-3.5 pt-4"
      style={{
        backgroundColor: '#020617',
        backgroundImage:
          'radial-gradient(at 0% 0%, rgba(51,65,85,0.45) 0px, transparent 50%), radial-gradient(at 100% 0%, rgba(30,27,75,0.7) 0px, transparent 50%)',
      }}
    >
      <div className="max-w-md mx-auto space-y-4">
        <div className="rounded-3xl bg-slate-900/75 border border-white/10 p-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
              <Bike className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase text-cyan-400 truncate">
                {lojas.length > 1 ? `${lojas.length} lojas vinculadas` : lojas[0]?.nome || 'Phone Center'}
              </p>
              <h1 className="text-base font-extrabold text-white truncate">{motoboy?.nome}</h1>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void sair()}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-xs font-bold text-slate-300 cursor-pointer shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" /> Sair
          </button>
        </div>

        {/* Filtro por loja quando o motoboy atende mais de 1 loja */}
        {lojas.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setLojaFiltro('todas')}
              className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                lojaFiltro === 'todas'
                  ? 'bg-blue-600 text-white border-blue-400/50'
                  : 'bg-slate-900/70 text-slate-400 border-white/10'
              }`}
            >
              Todas ({dados.entregas.length})
            </button>
            {lojas.map((l: { id: string; nome: string }) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setLojaFiltro(l.id)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  lojaFiltro === l.id
                    ? 'bg-blue-600 text-white border-blue-400/50'
                    : 'bg-slate-900/70 text-slate-400 border-white/10'
                }`}
              >
                {l.nome}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-slate-900/70 border border-white/10 p-3">
            <p className="text-[10px] font-bold uppercase text-slate-400">Entregas</p>
            <p className="text-xl font-black text-white mt-0.5">{resumoFiltrado.total}</p>
          </div>
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3">
            <p className="text-[10px] font-bold uppercase text-amber-300">A receber</p>
            <p className="text-xs sm:text-sm font-black text-amber-300 mt-1 tabular-nums">{fmtBRL(resumoFiltrado.aReceber)}</p>
          </div>
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-3">
            <p className="text-[10px] font-bold uppercase text-emerald-300">Recebido</p>
            <p className="text-xs sm:text-sm font-black text-emerald-300 mt-1 tabular-nums">{fmtBRL(resumoFiltrado.recebido)}</p>
          </div>
        </div>

        <div className="space-y-2.5">
          {entregasFiltradas.length === 0 ? (
            <p className="text-center text-sm text-slate-400 py-10">Nenhuma entrega vinculada ainda.</p>
          ) : (
            entregasFiltradas.map((e: any) => {
              const badge = ROTULO_STATUS[e.status] || ROTULO_STATUS.aguardando_retirada;
              return (
                <Link
                  key={e.id}
                  href={`/entrega/${e.token}`}
                  className="block rounded-2xl bg-slate-900/70 hover:bg-slate-800/80 border border-white/10 p-3.5 space-y-1.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white truncate">
                      {e.cliente_nome || 'Cliente'}
                    </span>
                    <span className="text-xs font-black text-emerald-300 shrink-0 tabular-nums">
                      {fmtBRL(e.valor_corrida)}
                    </span>
                  </div>
                  <p className="text-[10.5px] font-semibold text-cyan-400 inline-flex items-center gap-1">
                    <Store className="w-3 h-3 shrink-0" /> {e.loja_nome}
                  </p>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 shrink-0" /> {e.endereco_entrega}
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="text-[10.5px] font-bold text-slate-300 inline-flex items-center gap-0.5">
                      {e.status_pagamento_corrida === 'pago' ? 'Corrida paga' : 'A receber'}
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

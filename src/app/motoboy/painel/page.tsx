'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Bike,
  ChevronRight,
  Loader2,
  LogOut,
  MapPin,
  RefreshCw,
  Repeat,
  Store,
  Volume2,
  VolumeX,
} from 'lucide-react';

const STORAGE_SOM = 'pc_motoboy_som_ativo';
const STORAGE_NOTIF = 'pc_motoboy_notif_ativa';
const POLL_INTERVAL_MS = 15000;

const ROTULO_STATUS: Record<string, { label: string; cls: string }> = {
  aguardando_retirada: { label: 'Aguardando', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  retirado_fornecedor: { label: 'Retirado', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  em_rota: { label: 'Em rota', cls: 'bg-blue-500/20 text-blue-200 border-blue-400/50' },
  entregue: { label: 'Entregue', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  cancelada: { label: 'Cancelada', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

function fmtBRL(v: unknown): string {
  const n = Number(v) || 0;
  const [i, d] = n.toFixed(2).split('.');
  return `R$ ${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
}

function tocarSomNovaRota(ctxRef: React.MutableRefObject<AudioContext | null>) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!ctxRef.current) ctxRef.current = new AudioCtx();
    const ctx = ctxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const agora = ctx.currentTime;
    const notas = [
      { freq: 659.25, inicio: 0, dur: 0.14 },
      { freq: 880, inicio: 0.15, dur: 0.16 },
      { freq: 1174.66, inicio: 0.32, dur: 0.28 },
    ];
    for (const n of notas) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, agora + n.inicio);
      gain.gain.setValueAtTime(0.001, agora + n.inicio);
      gain.gain.exponentialRampToValueAtTime(0.22, agora + n.inicio + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, agora + n.inicio + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(agora + n.inicio);
      osc.stop(agora + n.inicio + n.dur + 0.02);
    }
  } catch {
    // navegador pode bloquear áudio até o primeiro toque do usuário
  }
}

type FiltroStatus = 'todas' | 'pendentes' | 'em_rota' | 'entregues';

export default function MotoboyPainelPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [atualizando, setAtualizando] = useState(false);
  const [dados, setDados] = useState<any>(null);
  const [lojaFiltro, setLojaFiltro] = useState<string>('todas');
  const [statusFiltro, setStatusFiltro] = useState<FiltroStatus>('todas');
  const [somAtivo, setSomAtivo] = useState(true);
  const [notifAtiva, setNotifAtiva] = useState(false);
  const [painelAlertasAberto, setPainelAlertasAberto] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const idsConhecidosRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    try {
      const s = localStorage.getItem(STORAGE_SOM);
      if (s !== null) setSomAtivo(s === '1');
      const n = localStorage.getItem(STORAGE_NOTIF);
      if (n === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        setNotifAtiva(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const dispararAlertaNovaRota = useCallback(
    (novas: any[]) => {
      if (novas.length === 0) return;
      if (somAtivo) tocarSomNovaRota(audioCtxRef);
      try {
        navigator.vibrate?.([180, 90, 180]);
      } catch {
        // ignore
      }
      const primeira = novas[0];
      const titulo = novas.length === 1 ? 'Nova rota de entrega!' : `${novas.length} novas rotas de entrega!`;
      const corpo = `${primeira.cliente_nome || 'Cliente'} · ${primeira.endereco_entrega || 'Ver detalhes'}`;
      toast.success(titulo, {
        description: corpo,
        duration: 8000,
        action: {
          label: 'Abrir',
          onClick: () => router.push(`/entrega/${primeira.token}`),
        },
      });
      if (notifAtiva && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          const notif = new Notification(titulo, { body: corpo, tag: `rota-${primeira.id}` });
          notif.onclick = () => {
            window.focus();
            router.push(`/entrega/${primeira.token}`);
          };
        } catch {
          // ignore
        }
      }
    },
    [notifAtiva, router, somAtivo],
  );

  const carregar = useCallback(
    async (silencioso = false) => {
      if (!silencioso) setAtualizando(true);
      try {
        const res = await fetch('/api/motoboy/painel', { cache: 'no-store' });
        if (res.status === 401) {
          router.replace('/motoboy/login');
          return;
        }
        const json = await res.json();
        if (json?.ok) {
          const lista: any[] = json.entregas || [];
          if (idsConhecidosRef.current === null) {
            idsConhecidosRef.current = new Set(lista.map((e) => e.id));
          } else {
            const novas = lista.filter((e) => !idsConhecidosRef.current!.has(e.id));
            if (novas.length > 0) {
              for (const e of novas) idsConhecidosRef.current!.add(e.id);
              dispararAlertaNovaRota(novas);
            }
          }
          setDados(json);
        }
      } finally {
        setLoading(false);
        setAtualizando(false);
      }
    },
    [dispararAlertaNovaRota, router],
  );

  useEffect(() => {
    void carregar(true);
  }, [carregar]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void carregar(true);
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [carregar]);

  const alternarSom = () => {
    const proximo = !somAtivo;
    setSomAtivo(proximo);
    try {
      localStorage.setItem(STORAGE_SOM, proximo ? '1' : '0');
    } catch {
      // ignore
    }
    if (proximo) {
      tocarSomNovaRota(audioCtxRef);
      toast.success('Som de novas rotas ativado!');
    } else {
      toast.info('Som silenciado.');
    }
  };

  const alternarNotificacao = async () => {
    if (typeof Notification === 'undefined') {
      toast.error('Este navegador não suporta notificações push.');
      return;
    }
    if (notifAtiva) {
      setNotifAtiva(false);
      try {
        localStorage.setItem(STORAGE_NOTIF, '0');
      } catch {
        // ignore
      }
      toast.info('Notificações desativadas.');
      return;
    }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm === 'granted') {
      setNotifAtiva(true);
      try {
        localStorage.setItem(STORAGE_NOTIF, '1');
      } catch {
        // ignore
      }
      tocarSomNovaRota(audioCtxRef);
      toast.success('Notificações ativadas! Você será avisado quando chegar nova rota.');
    } else {
      toast.error('Permissão de notificação bloqueada no navegador.');
    }
  };

  const sair = async () => {
    await fetch('/api/motoboy/auth', { method: 'DELETE' });
    router.replace('/motoboy/login');
  };

  const entregasPorLoja = useMemo(() => {
    const todas: any[] = dados?.entregas || [];
    if (lojaFiltro === 'todas') return todas;
    return todas.filter((e) => e.loja_id === lojaFiltro);
  }, [dados, lojaFiltro]);

  const contadores = useMemo(() => {
    let pendentes = 0;
    let emRota = 0;
    let entregues = 0;
    let aReceber = 0;
    let recebido = 0;
    for (const e of entregasPorLoja) {
      if (e.status === 'cancelada') continue;
      if (e.status === 'em_rota') emRota += 1;
      else if (e.status === 'entregue') entregues += 1;
      else pendentes += 1;
      const v = Number(e.valor_corrida) || 0;
      if (e.status_pagamento_corrida === 'pago') recebido += v;
      else aReceber += v;
    }
    return { total: pendentes + emRota + entregues, pendentes, emRota, entregues, aReceber, recebido };
  }, [entregasPorLoja]);

  const entregasFiltradas = useMemo(() => {
    if (statusFiltro === 'todas') return entregasPorLoja;
    if (statusFiltro === 'em_rota') return entregasPorLoja.filter((e) => e.status === 'em_rota');
    if (statusFiltro === 'entregues') return entregasPorLoja.filter((e) => e.status === 'entregue');
    return entregasPorLoja.filter(
      (e) => e.status !== 'em_rota' && e.status !== 'entregue' && e.status !== 'cancelada',
    );
  }, [entregasPorLoja, statusFiltro]);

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
      <div className="max-w-md mx-auto space-y-3.5">
        {/* Top bar com voltar + alertas + atualizar */}
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/75 border border-white/10 text-xs font-bold text-slate-300 hover:text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Voltar
          </Link>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPainelAlertasAberto((v) => !v)}
              aria-label="Opções de notificações e som"
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                somAtivo || notifAtiva
                  ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                  : 'bg-slate-900/75 border-white/10 text-slate-400'
              }`}
            >
              {somAtivo || notifAtiva ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              Alertas
            </button>
            <button
              type="button"
              onClick={() => void carregar(false)}
              disabled={atualizando}
              aria-label="Atualizar entregas"
              className="w-9 h-9 rounded-xl bg-slate-900/75 border border-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${atualizando ? 'animate-spin text-cyan-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Painel de notificações e barulhinhos */}
        {painelAlertasAberto && (
          <div className="rounded-2xl bg-slate-900/85 border border-cyan-500/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-white">Alertas de novas rotas</p>
                <p className="text-[11px] text-slate-400">Verifica automaticamente a cada 15s</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  tocarSomNovaRota(audioCtxRef);
                  toast.success('Som testado! Tudo pronto para avisar novas rotas.');
                }}
                className="px-2.5 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-[11px] font-bold text-cyan-200 cursor-pointer"
              >
                Testar som
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={alternarSom}
                className={`h-10 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  somAtivo
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                    : 'bg-slate-950/60 border-white/10 text-slate-400'
                }`}
              >
                {somAtivo ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                Som: {somAtivo ? 'Ativo' : 'Mudo'}
              </button>
              <button
                type="button"
                onClick={() => void alternarNotificacao()}
                className={`h-10 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  notifAtiva
                    ? 'bg-blue-500/15 border-blue-400/40 text-blue-200'
                    : 'bg-slate-950/60 border-white/10 text-slate-400'
                }`}
              >
                {notifAtiva ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                Push: {notifAtiva ? 'Ativo' : 'Off'}
              </button>
            </div>
          </div>
        )}

        {/* Header do motoboy */}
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

        {/* Resumo financeiro */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-slate-900/70 border border-white/10 p-3">
            <p className="text-[10px] font-bold uppercase text-slate-400">Entregas</p>
            <p className="text-xl font-black text-white mt-0.5">{contadores.total}</p>
          </div>
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3">
            <p className="text-[10px] font-bold uppercase text-amber-300">A receber</p>
            <p className="text-xs sm:text-sm font-black text-amber-300 mt-1 tabular-nums">{fmtBRL(contadores.aReceber)}</p>
          </div>
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-3">
            <p className="text-[10px] font-bold uppercase text-emerald-300">Recebido</p>
            <p className="text-xs sm:text-sm font-black text-emerald-300 mt-1 tabular-nums">{fmtBRL(contadores.recebido)}</p>
          </div>
        </div>

        {/* Filtro rápido por status */}
        <div className="grid grid-cols-4 gap-1.5">
          {[
            { id: 'todas' as const, label: `Todas (${contadores.total})` },
            { id: 'pendentes' as const, label: `Abertas (${contadores.pendentes})` },
            { id: 'em_rota' as const, label: `Em rota (${contadores.emRota})` },
            { id: 'entregues' as const, label: `Feitas (${contadores.entregues})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFiltro(f.id)}
              className={`py-2 px-1 rounded-xl text-[10px] font-bold border transition-colors cursor-pointer truncate ${
                statusFiltro === f.id
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                  : 'bg-slate-900/70 text-slate-400 border-white/10'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Lista de rotas */}
        <div className="space-y-2.5">
          {entregasFiltradas.length === 0 ? (
            <p className="text-center text-sm text-slate-400 py-10">Nenhuma entrega nesse filtro.</p>
          ) : (
            entregasFiltradas.map((e: any) => {
              const badge = ROTULO_STATUS[e.status] || ROTULO_STATUS.aguardando_retirada;
              const emRota = e.status === 'em_rota';
              return (
                <Link
                  key={e.id}
                  href={`/entrega/${e.token}`}
                  className={`block rounded-2xl border p-3.5 space-y-1.5 transition-colors ${
                    emRota
                      ? 'bg-blue-600/15 border-blue-400/60 shadow-lg shadow-blue-900/30'
                      : 'bg-slate-900/70 hover:bg-slate-800/80 border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white truncate">
                      {e.cliente_nome || 'Cliente'}
                    </span>
                    <span className="text-xs font-black text-emerald-300 shrink-0 tabular-nums">
                      {fmtBRL(e.valor_corrida)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10.5px] font-semibold text-cyan-400 inline-flex items-center gap-1">
                      <Store className="w-3 h-3 shrink-0" /> {e.loja_nome}
                    </span>
                    {e.origem_aparelho === 'fornecedor' && (
                      <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        Fornecedor
                      </span>
                    )}
                    {e.tem_upgrade && (
                      <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/30 inline-flex items-center gap-0.5">
                        <Repeat className="w-2.5 h-2.5" /> Upgrade
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 shrink-0" /> {e.endereco_entrega}
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>
                      {emRota && <span className="w-1.5 h-1.5 rounded-full bg-blue-300 animate-pulse" />}
                      {emRota ? 'Em rota de entrega' : badge.label}
                    </span>
                    <span className="text-[10.5px] font-bold text-slate-300 inline-flex items-center gap-0.5">
                      {e.status_pagamento_corrida === 'pago' ? 'Corrida paga' : emRota ? 'Ver rota' : 'Abrir'}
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

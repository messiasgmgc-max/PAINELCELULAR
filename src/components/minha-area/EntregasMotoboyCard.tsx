'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Bike, CheckCircle2, Copy, ExternalLink, KeyRound, Plus, RefreshCw, X } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useMotoboys } from '@/hooks/useMotoboys';
import { formatarReais } from '@/lib/dashboard/resumo';

const ROTULO_STATUS: Record<string, { label: string; cls: string }> = {
  aguardando_retirada: { label: 'Aguardando', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  retirado_fornecedor: { label: 'Retirado', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  em_rota: { label: 'Em rota', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  entregue: { label: 'Entregue', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  cancelada: { label: 'Cancelada', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function EntregasMotoboyCard({ versao = 0 }: { versao?: number }) {
  const { usuario } = useAuth();
  const { motoboys, fetchMotoboys } = useMotoboys(usuario?.lojaId, true);
  const [entregas, setEntregas] = useState<any[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [migrationPendente, setMigrationPendente] = useState(false);
  const [aberta, setAberta] = useState(false);

  const [novoMotoOpen, setNovoMotoOpen] = useState(false);
  const [nmNome, setNmNome] = useState('');
  const [nmTel, setNmTel] = useState('');
  const [nmPin, setNmPin] = useState('');
  const [salvandoMoto, setSalvandoMoto] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const res = await fetch('/api/motoboy/entregas', {
        headers: await authHeaders(),
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (json?.migrationPendente) {
        setMigrationPendente(true);
        setEntregas([]);
        return;
      }
      setMigrationPendente(false);
      if (res.ok && json?.ok) setEntregas(json.entregas || []);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar, versao]);

  const motoboyNome = (id?: string | null) =>
    motoboys.find((m) => m.id === id)?.nome || 'Motoboy';

  const marcarPaga = async (id: string) => {
    const res = await fetch('/api/motoboy/entregas', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({ id, status_pagamento_corrida: 'pago' }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      toast.error(json?.error || 'Não foi possível marcar como paga.');
      return;
    }
    toast.success('Corrida marcada como paga!');
    void carregar();
  };

  const cadastrarMotoboy = async () => {
    if (!nmNome.trim() || nmTel.replace(/\D/g, '').length < 10 || nmPin.replace(/\D/g, '').length !== 4) {
      toast.error('Informe nome, WhatsApp com DDD e PIN de 4 dígitos.');
      return;
    }
    setSalvandoMoto(true);
    try {
      const res = await fetch('/api/motoboy/entregas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ acao: 'cadastrar_motoboy', nome: nmNome, telefone: nmTel, pin: nmPin }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || 'Não foi possível cadastrar o motoboy.');
        return;
      }
      toast.success(`Motoboy ${json.motoboy.nome} cadastrado!`);
      setNmNome('');
      setNmTel('');
      setNmPin('');
      setNovoMotoOpen(false);
      void fetchMotoboys();
    } finally {
      setSalvandoMoto(false);
    }
  };

  const redefinirPin = async (motoboyId: string, nome: string) => {
    const novo = window.prompt(`Novo PIN de 4 dígitos para ${nome}:`) || '';
    const pinLimpo = novo.replace(/\D/g, '');
    if (pinLimpo.length !== 4) return;
    const res = await fetch('/api/motoboy/auth', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({ motoboyId, pin: pinLimpo }),
    });
    if (res.ok) toast.success(`PIN de ${nome} atualizado!`);
    else toast.error('Não foi possível atualizar o PIN.');
  };

  const copiarLogin = () => {
    const url = `${window.location.origin}/motoboy/login`;
    navigator.clipboard?.writeText(url).catch(() => {});
    toast.success('Link de login do motoboy copiado!');
  };

  const ativas = entregas.filter((e) => e.status !== 'entregue' && e.status !== 'cancelada').length;

  return (
    <GlassCard className="rounded-2xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setAberta((v) => !v)}
          className="flex items-center gap-2 text-left cursor-pointer"
        >
          <span className="w-8 h-8 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-300 shrink-0">
            <Bike className="w-4 h-4" />
          </span>
          <div>
            <p className="text-sm font-extrabold text-white leading-tight">
              Entregas / Motoboys{' '}
              {ativas > 0 && (
                <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {ativas} ativa(s)
                </span>
              )}
            </p>
            <p className="text-[11px] text-slate-400">
              {migrationPendente
                ? 'Aguardando migration 20261226_integracao_motoboy.sql'
                : `${entregas.length} entrega(s) registrada(s)`}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={copiarLogin}
            className="h-8 px-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-white/10 text-[11px] font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
            title="Copiar link de login do motoboy"
          >
            <Copy className="w-3 h-3 text-cyan-400" /> Login
          </button>
          <button
            type="button"
            onClick={() => {
              setAberta(true);
              setNovoMotoOpen((v) => !v);
            }}
            className="h-8 px-2.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-[11px] font-bold text-blue-200 inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Motoboy
          </button>
          <button
            type="button"
            onClick={() => void carregar()}
            aria-label="Atualizar entregas"
            className="w-8 h-8 rounded-xl bg-slate-800/80 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {aberta && (
        <div className="space-y-3 pt-2 border-t border-white/10">
          {novoMotoOpen && (
            <div className="rounded-2xl bg-slate-950/70 border border-cyan-500/30 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-cyan-300">Novo Motoboy (login telefone + PIN 4 dígitos)</span>
                <button type="button" onClick={() => setNovoMotoOpen(false)} className="text-slate-400 cursor-pointer" aria-label="Fechar">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input value={nmNome} onChange={(e) => setNmNome(e.target.value)} placeholder="Nome" className="h-9 px-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs text-white" />
                <input value={nmTel} onChange={(e) => setNmTel(e.target.value)} placeholder="WhatsApp c/ DDD" className="h-9 px-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs text-white" />
                <input value={nmPin} onChange={(e) => setNmPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="PIN 4 dígitos" maxLength={4} inputMode="numeric" className="h-9 px-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs text-white" />
              </div>
              <button
                type="button"
                disabled={salvandoMoto}
                onClick={() => void cadastrarMotoboy()}
                className="w-full h-9 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
              >
                {salvandoMoto ? 'Salvando...' : 'Salvar motoboy'}
              </button>
            </div>
          )}

          {motoboys.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {motoboys.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void redefinirPin(m.id, m.nome)}
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-1 rounded-lg bg-slate-950/60 border border-white/10 text-slate-300 hover:border-cyan-500/40 cursor-pointer"
                  title="Toque para definir/trocar o PIN de 4 dígitos"
                >
                  <KeyRound className="w-3 h-3 text-cyan-400" /> {m.nome}
                </button>
              ))}
            </div>
          )}

          {migrationPendente ? (
            <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
              Rode <code className="font-mono">supabase/migrations/20261226_integracao_motoboy.sql</code> no Supabase para ativar as entregas em produção.
            </p>
          ) : entregas.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4">Nenhuma entrega cadastrada ainda.</p>
          ) : (
            <div className="space-y-2">
              {entregas.slice(0, 12).map((e) => {
                const badge = ROTULO_STATUS[e.status] || ROTULO_STATUS.aguardando_retirada;
                return (
                  <div key={e.id} className="rounded-xl bg-slate-950/60 border border-white/10 p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white truncate">
                        {e.cliente_nome || 'Cliente'} · {motoboyNome(e.motoboy_id)}
                      </span>
                      <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">
                      {e.aparelho_descricao} {e.imei_venda_confirmado ? `· IMEI ${e.imei_venda_confirmado.slice(-4)}` : '· Aguardando IMEI'}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="font-bold text-emerald-300 tabular-nums">
                        Corrida: {formatarReais(Number(e.valor_corrida) || 0)}{' '}
                        <span className="text-slate-400 font-normal">({e.status_pagamento_corrida})</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <a
                          href={`/entrega/${e.token}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-7 px-2 rounded-lg bg-slate-800 border border-white/10 text-[10.5px] font-bold text-slate-200 inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" /> Link
                        </a>
                        {e.status_pagamento_corrida === 'pendente' && (
                          <button
                            type="button"
                            onClick={() => void marcarPaga(e.id)}
                            className="h-7 px-2 rounded-lg bg-emerald-600/20 border border-emerald-500/30 text-[10.5px] font-bold text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Pagar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </GlassCard>
  );
}

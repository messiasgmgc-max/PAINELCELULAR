'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import { Bike, Copy, ExternalLink, KeyRound, Plus, Trash2 } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/hooks/useAuth';
import { useMotoboys } from '@/hooks/useMotoboys';

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function MotoboysSection() {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId || null;
  const { motoboys, fetchMotoboys, excluirMotoboy } = useMotoboys(lojaId, true);

  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [pin, setPin] = useState('');
  const [veiculo, setVeiculo] = useState('Moto');
  const [placa, setPlaca] = useState('');
  const [salvando, setSalvando] = useState(false);

  const cadastrar = async () => {
    const telLimpo = telefone.replace(/\D/g, '');
    const pinLimpo = pin.replace(/\D/g, '');
    if (!nome.trim() || telLimpo.length < 10) {
      toast.error('Informe nome e WhatsApp com DDD do motoboy.');
      return;
    }
    if (pinLimpo.length !== 4) {
      toast.error('Informe um PIN numérico de 4 dígitos para o login do motoboy.');
      return;
    }
    setSalvando(true);
    try {
      const res = await fetch('/api/motoboy/entregas', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({
          acao: 'cadastrar_motoboy',
          nome: nome.trim(),
          telefone: telLimpo,
          pin: pinLimpo,
          veiculo: veiculo.trim() || 'Moto',
          placa: placa.trim().toUpperCase(),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || 'Não foi possível cadastrar o motoboy.');
        return;
      }
      toast.success(`Motoboy ${json.motoboy.nome} cadastrado!`);
      setNome('');
      setTelefone('');
      setPin('');
      setPlaca('');
      void fetchMotoboys();
    } finally {
      setSalvando(false);
    }
  };

  const redefinirPin = async (motoboyId: string, motoboyNome: string) => {
    const novo = window.prompt(`Novo PIN de 4 dígitos para ${motoboyNome}:`) || '';
    const pinLimpo = novo.replace(/\D/g, '');
    if (pinLimpo.length !== 4) return;
    const res = await fetch('/api/motoboy/auth', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({ motoboyId, pin: pinLimpo }),
    });
    if (res.ok) toast.success(`PIN de ${motoboyNome} atualizado!`);
    else toast.error('Não foi possível atualizar o PIN.');
  };

  const copiarLink = (path: string, msg: string) => {
    if (typeof window === 'undefined') return;
    navigator.clipboard?.writeText(`${window.location.origin}${path}`).catch(() => {});
    toast.success(msg);
  };

  return (
    <GlassCard className="border border-cyan-500/30 bg-slate-900/65 rounded-3xl p-4 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/10">
        <div>
          <h3 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
            <Bike className="w-5 h-5 text-cyan-400" /> Motoboys da Equipe
          </h3>
          <p className="text-xs text-slate-400">
            Cadastre motoboys com WhatsApp + PIN de 4 dígitos. Se o mesmo telefone estiver em várias lojas, ele vê todas no portal.
          </p>
        </div>
        <Badge className="bg-cyan-500/15 text-cyan-300 border-cyan-500/30 text-xs font-bold w-fit">
          {motoboys.length} motoboy{motoboys.length !== 1 ? 's' : ''}
        </Badge>
      </div>

      {/* Links rápidos: Login do Portal & Coleta */}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => copiarLink('/motoboy/login', 'Link do Portal do Motoboy copiado!')}
          className="bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs rounded-xl gap-1.5 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" /> Copiar Login do Motoboy
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => copiarLink(`/coleta/${lojaId || 'principal'}`, 'Link de Coleta copiado!')}
          className="border-white/15 bg-slate-900/80 text-slate-200 hover:text-white rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5 text-cyan-400" /> Copiar Link de Coleta
        </Button>
      </div>

      {/* Formulário de cadastro */}
      <div className="bg-slate-950/60 p-3.5 rounded-2xl border border-white/10 space-y-2.5">
        <span className="text-xs font-bold text-slate-200 block">Cadastrar novo motoboy</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <input
            type="text"
            placeholder="Nome do motoboy"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="h-9 bg-slate-900 border border-white/10 rounded-xl px-3 text-xs text-white outline-none focus:border-cyan-500"
          />
          <input
            type="text"
            inputMode="tel"
            placeholder="WhatsApp c/ DDD"
            value={telefone}
            onChange={(e) => setTelefone(e.target.value)}
            className="h-9 bg-slate-900 border border-white/10 rounded-xl px-3 text-xs text-white outline-none focus:border-cyan-500"
          />
          <input
            type="text"
            inputMode="numeric"
            maxLength={4}
            placeholder="PIN (4 dígitos)"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            className="h-9 bg-slate-900 border border-white/10 rounded-xl px-3 text-xs text-white outline-none focus:border-cyan-500"
          />
          <input
            type="text"
            placeholder="Veículo (ex: Titan 160)"
            value={veiculo}
            onChange={(e) => setVeiculo(e.target.value)}
            className="h-9 bg-slate-900 border border-white/10 rounded-xl px-3 text-xs text-white outline-none focus:border-cyan-500"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              placeholder="Placa"
              value={placa}
              onChange={(e) => setPlaca(e.target.value)}
              className="min-w-0 flex-1 h-9 bg-slate-900 border border-white/10 rounded-xl px-2.5 text-xs text-white uppercase outline-none focus:border-cyan-500"
            />
            <Button
              type="button"
              size="sm"
              disabled={salvando}
              onClick={() => void cadastrar()}
              className="h-9 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs px-3 rounded-xl gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Salvar
            </Button>
          </div>
        </div>
      </div>

      {/* Lista */}
      {motoboys.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-2">Nenhum motoboy cadastrado na equipe.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {motoboys.map((m) => (
            <div
              key={m.id}
              className="p-3 rounded-2xl bg-slate-950/60 border border-white/10 flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-bold text-white truncate">{m.nome}</p>
                <p className="text-[11px] text-slate-400 truncate">
                  {m.telefone || 'Sem WhatsApp'} · {m.veiculo || 'Moto'} {m.placa ? `(${m.placa})` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void redefinirPin(m.id, m.nome)}
                  title="Definir / trocar PIN de 4 dígitos"
                  aria-label={`Definir PIN de ${m.nome}`}
                  className="w-8 h-8 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 flex items-center justify-center cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void excluirMotoboy(m.id)}
                  title="Remover motoboy"
                  aria-label={`Remover ${m.nome}`}
                  className="w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}

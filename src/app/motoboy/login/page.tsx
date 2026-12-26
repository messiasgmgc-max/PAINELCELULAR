'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Bike, Loader2 } from 'lucide-react';

export default function MotoboyLoginPage() {
  const router = useRouter();
  const [telefone, setTelefone] = useState('');
  const [pin, setPin] = useState('');
  const [entrando, setEntrando] = useState(false);

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setEntrando(true);
    try {
      const res = await fetch('/api/motoboy/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefone, pin }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Falha no login.');
      toast.success(`Bem-vindo, ${json.motoboy?.nome || 'Motoboy'}!`);
      router.replace('/motoboy/painel');
    } catch (err: any) {
      toast.error(err?.message || 'Telefone ou PIN incorretos.');
    } finally {
      setEntrando(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 text-white"
      style={{
        backgroundColor: '#020617',
        backgroundImage:
          'radial-gradient(at 0% 0%, rgba(51,65,85,0.45) 0px, transparent 50%), radial-gradient(at 100% 0%, rgba(30,27,75,0.7) 0px, transparent 50%)',
      }}
    >
      <form
        onSubmit={entrar}
        className="w-full max-w-sm rounded-3xl bg-slate-900/75 backdrop-blur-2xl border border-white/15 p-6 space-y-4 shadow-2xl"
      >
        <div className="text-center space-y-1.5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/30">
            <Bike className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-xl font-extrabold text-white">Portal do Motoboy</h1>
          <p className="text-xs text-slate-400">Entre com seu WhatsApp e PIN de 4 dígitos.</p>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-[11px] font-bold text-slate-400 block mb-1">WhatsApp com DDD</label>
            <input
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              inputMode="tel"
              placeholder="(31) 99999-9999"
              required
              className="w-full h-11 px-3.5 rounded-xl bg-slate-950/80 border border-white/10 text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-400 block mb-1">PIN (4 dígitos)</label>
            <input
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              inputMode="numeric"
              type="password"
              maxLength={4}
              placeholder="••••"
              required
              className="w-full h-11 px-3.5 rounded-xl bg-slate-950/80 border border-white/10 text-center text-lg tracking-[0.5em] font-black text-white focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={entrando}
          className="w-full h-12 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-extrabold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {entrando && <Loader2 className="w-4 h-4 animate-spin" />}
          Entrar no meu painel
        </button>
      </form>
    </div>
  );
}

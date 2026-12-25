'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CreditCard, MessageCircle, RotateCcw, Copy, Check } from 'lucide-react';
import { formatBRL } from './mockData';

type Maquininha = {
  id: string;
  nome: string;
  debito: number;
  taxas: Record<number, number>;
};

const MAQUININHAS: Maquininha[] = [
  {
    id: 'stone',
    nome: 'Stone / Ton',
    debito: 1.37,
    taxas: { 1: 3.15, 2: 4.59, 3: 5.39, 4: 6.19, 5: 6.99, 6: 7.79, 7: 8.59, 8: 9.39, 9: 10.19, 10: 10.99, 11: 11.79, 12: 12.49, 18: 16.99 },
  },
  {
    id: 'pagbank',
    nome: 'PagBank',
    debito: 1.99,
    taxas: { 1: 3.19, 2: 4.99, 3: 5.79, 4: 6.59, 5: 7.39, 6: 8.19, 7: 8.99, 8: 9.79, 9: 10.59, 10: 11.39, 11: 12.19, 12: 12.99, 18: 17.89 },
  },
  {
    id: 'mercadopago',
    nome: 'Mercado Pago',
    debito: 1.99,
    taxas: { 1: 3.03, 2: 4.64, 3: 5.45, 4: 6.26, 5: 7.06, 6: 7.85, 7: 8.64, 8: 9.42, 9: 10.2, 10: 10.96, 11: 11.72, 12: 12.46, 18: 17.15 },
  },
];

const PARCELAS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 18];

/** Aceita formato BR ("2.890,50") e decimal com ponto ("2890.50" ou "100.5") sem multiplicar por 100. */
function parseValorMonetario(raw: string): number {
  const limpo = raw.trim().replace(/[^\d.,]/g, '');
  if (!limpo) return 0;

  let normalizado = limpo;
  if (limpo.includes(',')) {
    const ultimaVirgula = limpo.lastIndexOf(',');
    const inteiros = limpo.slice(0, ultimaVirgula).replace(/[.,]/g, '');
    const decimais = limpo.slice(ultimaVirgula + 1).replace(/[.,]/g, '');
    normalizado = decimais ? `${inteiros}.${decimais}` : inteiros;
  } else if (limpo.includes('.')) {
    const partes = limpo.split('.');
    if (partes.length === 2 && partes[1].length <= 2) {
      normalizado = `${partes[0]}.${partes[1]}`;
    } else {
      normalizado = partes.join('');
    }
  }

  const n = Number(normalizado);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function copiarTextoSeguro(texto: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      // cai no fallback abaixo (ex.: HTTP local sem HTTPS)
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = texto;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export function TaxasTabPreview({
  hideValues,
  onNotify,
}: {
  hideValues: boolean;
  onNotify: (msg: string) => void;
}) {
  const [maquinaId, setMaquinaId] = useState(MAQUININHAS[0].id);
  const [valorTexto, setValorTexto] = useState('2890');
  const [repassar, setRepassar] = useState(true);
  const [copiado, setCopiado] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const maquina = useMemo(
    () => MAQUININHAS.find((m) => m.id === maquinaId) ?? MAQUININHAS[0],
    [maquinaId]
  );

  const valorBase = useMemo(() => parseValorMonetario(valorTexto), [valorTexto]);

  const linhas = useMemo(() => {
    return PARCELAS.map((p) => {
      const taxa = maquina.taxas[p] ?? 0;
      const divisor = Math.max(0.01, 1 - taxa / 100);
      const total = repassar && valorBase > 0 ? valorBase / divisor : valorBase;
      const liquido = repassar ? valorBase : valorBase * (1 - taxa / 100);
      const parcela = p > 0 ? total / p : 0;
      return { p, taxa, total, liquido, parcela };
    });
  }, [maquina, valorBase, repassar]);

  const debitoValor =
    repassar && valorBase > 0
      ? valorBase / Math.max(0.01, 1 - maquina.debito / 100)
      : valorBase * (1 - maquina.debito / 100);

  const copiarWhatsapp = async () => {
    if (valorBase <= 0) {
      onNotify('Digite um valor primeiro.');
      return;
    }
    const modo = repassar ? 'Cliente paga a taxa' : 'Loja absorve a taxa';
    const texto = [
      `*Simulação ${maquina.nome} — ${formatBRL(valorBase)}* (${modo})`,
      ...linhas
        .filter((l) => [1, 3, 6, 10, 12, 18].includes(l.p))
        .map((l) =>
          repassar
            ? `${l.p}x de ${formatBRL(l.parcela)} (Total: ${formatBRL(l.total)})`
            : `${l.p}x de ${formatBRL(l.parcela)} (Líquido loja: ${formatBRL(l.liquido)})`
        ),
    ].join('\n');

    const ok = await copiarTextoSeguro(texto);
    if (!ok) {
      onNotify('Não foi possível copiar automaticamente neste navegador.');
      return;
    }
    setCopiado(true);
    onNotify('Simulação copiada para o WhatsApp!');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiado(false), 2000);
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold tracking-tight text-white">Taxas</h1>
        <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 inline-flex items-center gap-1">
          <CreditCard className="w-3 h-3" /> {maquina.nome}
        </span>
      </div>

      {/* Seletor de maquininha */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {MAQUININHAS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMaquinaId(m.id)}
            className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
              m.id === maquinaId
                ? 'bg-cyan-600 text-white border-cyan-400 shadow-md shadow-cyan-600/25'
                : 'bg-slate-900/70 text-slate-400 border-white/10 hover:text-white'
            }`}
          >
            {m.nome}
          </button>
        ))}
      </div>

      {/* Card de valor */}
      <div className="relative rounded-3xl bg-slate-900/60 backdrop-blur-xl border border-white/10 p-4 space-y-3 overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent opacity-50 pointer-events-none" />
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="taxas-valor-venda"
            className="text-[11px] font-bold uppercase tracking-wider text-slate-400"
          >
            Valor da venda
          </label>
          <button
            type="button"
            onClick={() => setValorTexto('')}
            className="text-[11px] font-bold text-slate-400 hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Zerar
          </button>
        </div>

        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-cyan-400">
            R$
          </span>
          <input
            id="taxas-valor-venda"
            type="text"
            inputMode="decimal"
            value={valorTexto}
            onChange={(e) => setValorTexto(e.target.value)}
            placeholder="0,00"
            className="w-full h-12 pl-10 pr-4 rounded-2xl bg-slate-950/70 border border-white/10 text-xl font-black text-white focus:outline-none focus:border-cyan-500"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {['1500', '2890', '4490', '6190'].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setValorTexto(v)}
              className="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-white/10 text-[11px] font-bold text-slate-200 cursor-pointer"
            >
              R$ {Number(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
            </button>
          ))}
        </div>

        {/* Toggle repassar taxa */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/60 border border-white/10">
          <button
            type="button"
            onClick={() => setRepassar(true)}
            className={`h-8 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              repassar ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            Cliente paga taxa
          </button>
          <button
            type="button"
            onClick={() => setRepassar(false)}
            className={`h-8 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              !repassar ? 'bg-amber-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            Loja absorve taxa
          </button>
        </div>
      </div>

      {/* Débito rápido */}
      <div className="rounded-2xl bg-slate-900/60 border border-white/10 px-3.5 py-2.5 flex items-center justify-between text-xs">
        <span className="font-bold text-slate-300">Débito ({maquina.debito.toFixed(2).replace('.', ',')}%)</span>
        <span className="font-black text-emerald-300 tabular-nums">
          {formatBRL(debitoValor, hideValues)}
        </span>
      </div>

      {/* Tabela de parcelas */}
      <div className="rounded-2xl bg-slate-900/60 border border-white/10 overflow-hidden">
        <div className="grid grid-cols-[44px_1fr_1fr_48px] px-3 py-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 border-b border-white/10 bg-slate-950/50">
          <span>Parc.</span>
          <span>Parcela</span>
          <span className="text-right">{repassar ? 'Total' : 'Líquido'}</span>
          <span className="text-right">Taxa</span>
        </div>
        <div className="divide-y divide-white/5">
          {linhas.map((l) => (
            <div
              key={l.p}
              className="grid grid-cols-[44px_1fr_1fr_48px] px-3 py-2.5 items-center text-xs hover:bg-white/5 transition-colors"
            >
              <span className="font-extrabold text-cyan-300">{l.p}x</span>
              <span className="font-bold text-white tabular-nums">{formatBRL(l.parcela, hideValues)}</span>
              <span className="text-right font-bold text-emerald-300 tabular-nums">
                {formatBRL(repassar ? l.total : l.liquido, hideValues)}
              </span>
              <span className="text-right text-[10.5px] text-slate-400 tabular-nums">
                {l.taxa.toFixed(2).replace('.', ',')}%
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Copiar para WhatsApp */}
      <button
        type="button"
        onClick={copiarWhatsapp}
        className="w-full h-11 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 cursor-pointer"
      >
        {copiado ? <Check className="w-4 h-4" /> : <MessageCircle className="w-4 h-4" />}
        <span>{copiado ? 'Simulação copiada!' : 'Copiar simulação para WhatsApp'}</span>
        {!copiado && <Copy className="w-3.5 h-3.5 opacity-80" />}
      </button>
    </div>
  );
}

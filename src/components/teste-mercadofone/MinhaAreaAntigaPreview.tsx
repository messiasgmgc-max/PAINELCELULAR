'use client';

import React from 'react';
import {
  ShoppingCart,
  Plus,
  Target,
  ArrowRightLeft,
  ShieldCheck,
  Search,
  PackagePlus,
  PackageOpen,
  Settings2,
  FileText,
  Pencil,
  Camera,
  Send,
  Ban,
  Menu,
  Percent,
  DollarSign,
  Package,
  UserRound,
} from 'lucide-react';
import {
  MOCK_VENDAS,
  MOCK_PRODUTOS,
  MOCK_TRANSFERENCIAS_HOJE,
  ROTULO_PENDENCIA,
  formatBRL,
  type StoreOption,
} from './mockData';

const BARRAS_DIAS = [18, 0, 42, 65, 25, 0, 88, 52, 10, 74, 38, 95, 60, 0, 48, 82, 70, 35, 100, 62, 40, 28, 76, 54, 86];

/**
 * Representação fiel de COMO ERA a Minha Área em produção
 * (PainelColaborador + AcoesRapidas + MinhasVendasHoje + NotinhasRecentes + MobileNav antigo)
 */
export function MinhaAreaAntigaPreview({ store }: { store: StoreOption }) {
  const vendasHoje = MOCK_VENDAS.filter((v) => v.hoje);
  const ticketMedio = Math.round(store.vendasMes / Math.max(1, store.qtdMes));
  const metaPct = Math.min(100, Math.round((store.vendasMes / store.metaMes) * 100));
  const semCofreCount = MOCK_PRODUTOS.filter((p) => !p.cofre && (store.id === 'todas' || p.lojaId === store.id)).length;

  return (
    <div
      className="relative w-full flex flex-col overflow-hidden h-[calc(100dvh-45px)] md:h-[844px] md:max-w-[412px] md:rounded-[38px] md:border md:border-white/15 md:shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
      style={{
        backgroundColor: '#0f172a',
        backgroundImage:
          'radial-gradient(at 0% 0%, #1e293b 0px, transparent 52%), radial-gradient(at 100% 0%, #1e1b4b 0px, transparent 50%), radial-gradient(at 100% 100%, #312e81 0px, transparent 55%), radial-gradient(at 0% 100%, #0f172a 0px, transparent 50%)',
      }}
    >
      {/* Badge discreto no topo identificando a versão antiga */}
      <div className="shrink-0 px-4 h-12 flex items-center justify-between bg-slate-950/85 border-b border-white/10">
        <span className="text-xs font-extrabold text-slate-300 tracking-tight">
          Phone Center <span className="text-slate-500 font-medium">· Versão atual</span>
        </span>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-white/10">
          Como era
        </span>
      </div>

      {/* Conteúdo rolável fiel ao PainelColaborador.tsx */}
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-24 space-y-4">
        {/* Cabeçalho original */}
        <div className="space-y-2.5">
          <div>
            <h2 className="text-xl font-bold text-white">Olá, Ivan</h2>
            <p className="text-xs text-slate-400">
              Suas vendas, sua comissão e o que a loja tem a te pagar — Dezembro de 2026.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-600 text-white text-xs font-bold">
              <ShoppingCart className="w-3.5 h-3.5" /> Lançar venda
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-slate-200 text-xs font-bold">
              <Plus className="w-3.5 h-3.5" /> Novo pedido
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-slate-200 text-xs font-bold">
              <Target className="w-3.5 h-3.5" /> Metas da equipe
            </span>
          </div>
        </div>

        {/* 4 KPIs (grid 2x2) */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl border border-blue-500/25 bg-blue-500/10 p-3">
            <p className="text-[11px] font-semibold text-blue-300">Você vendeu</p>
            <p className="text-base font-extrabold text-white mt-0.5 tabular-nums">{formatBRL(store.vendasMes)}</p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              {store.qtdMes} vendas · ticket {formatBRL(ticketMedio)}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3">
            <p className="text-[11px] font-semibold text-emerald-300">Comissão prevista</p>
            <p className="text-base font-extrabold text-white mt-0.5 tabular-nums">{formatBRL(store.comissaoMes)}</p>
            <p className="text-[10px] text-slate-400 mt-0.5">3% sobre o faturamento</p>
          </div>
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3">
            <p className="text-[11px] font-semibold text-amber-300">A receber</p>
            <p className="text-base font-extrabold text-white mt-0.5 tabular-nums">R$ 1.250,00</p>
            <p className="text-[10px] text-slate-400 mt-0.5">Próximo: 05/01</p>
          </div>
          <div className="rounded-2xl border border-violet-500/25 bg-violet-500/10 p-3">
            <p className="text-[11px] font-semibold text-violet-300">Recebido no mês</p>
            <p className="text-base font-extrabold text-white mt-0.5 tabular-nums">R$ 2.400,00</p>
            <p className="text-[10px] text-slate-400 mt-0.5">1 pedido aguardando</p>
          </div>
        </div>

        {/* Gráfico de barras por dia + meta */}
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-white">Meta do mês</span>
            <span className="text-cyan-400 font-bold">{metaPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full bg-cyan-500 rounded-full" style={{ width: `${metaPct}%` }} />
          </div>
          <div className="flex items-end gap-[3px] h-16 pt-1">
            {BARRAS_DIAS.map((h, i) => (
              <div
                key={i}
                className={`flex-1 min-w-[3px] rounded-t-sm ${h > 0 ? 'bg-cyan-500' : 'bg-slate-700/40'}`}
                style={{ height: h > 0 ? `${Math.max(10, h)}%` : '5%' }}
              />
            ))}
          </div>
        </div>

        {/* AcoesRapidas (lista vertical empilhada 1 coluna no mobile) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Estoque</h3>
            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
              <Settings2 className="w-3 h-3" /> Quem pode usar
            </span>
          </div>
          <div className="space-y-2">
            {[
              { icon: ArrowRightLeft, title: 'Transferir', desc: 'Bipe os aparelhos e diga para onde vão' },
              { icon: ShieldCheck, title: 'Conferir', desc: 'Conte o que está em um cofre' },
              { icon: Search, title: 'Consultar', desc: 'Preço, bateria e onde está' },
              { icon: PackagePlus, title: 'Entrada', desc: 'Cadastre o celular que chegou' },
              { icon: PackageOpen, title: 'Atacado', desc: 'Lojista levou: bipe, diga quem e tire a foto' },
            ].map((a) => {
              const Icon = a.icon;
              return (
                <div
                  key={a.title}
                  className="rounded-2xl border border-white/10 bg-slate-900/60 p-3 flex items-center gap-3"
                >
                  <span className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">{a.title}</p>
                    <p className="text-[11px] text-slate-400 truncate">{a.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
          {semCofreCount > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-slate-100">
              <b>{semCofreCount}</b> {semCofreCount === 1 ? 'aparelho está' : 'aparelhos estão'} no estoque sem cofre.{' '}
              <span className="text-amber-300 font-bold">Guardar agora</span>
            </div>
          )}
          <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-2.5 text-xs text-slate-200 flex justify-between">
            <span>
              Hoje você levou <b>{MOCK_TRANSFERENCIAS_HOJE.length} itens</b> de um cofre para outro
            </span>
            <span className="text-cyan-400 font-bold">Ver</span>
          </div>
        </div>

        {/* MinhasVendasHoje */}
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-3.5 space-y-2.5">
          <div>
            <h3 className="text-sm font-bold text-white">Suas vendas de hoje</h3>
            <p className="text-[11px] text-slate-400">O que você lançou hoje e o que ainda falta.</p>
          </div>
          <div className="divide-y divide-white/10">
            {vendasHoje.map((v) => (
              <div key={v.id} className="py-2.5 space-y-1.5">
                <div className="flex justify-between gap-2 text-xs">
                  <span className="font-bold text-white truncate">{v.cliente}</span>
                  <span className="font-bold text-white tabular-nums shrink-0">{formatBRL(v.valor)}</span>
                </div>
                {v.pendencias.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {v.pendencias.map((p) => (
                      <span
                        key={p}
                        className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25"
                      >
                        {ROTULO_PENDENCIA[p]}
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-1 text-[10px] text-slate-300">
                  <span className="px-1.5 py-0.5 rounded border border-white/10 inline-flex items-center gap-1">
                    <Camera className="w-2.5 h-2.5" /> Foto
                  </span>
                  <span className="px-1.5 py-0.5 rounded border border-white/10 inline-flex items-center gap-1">
                    <Send className="w-2.5 h-2.5" /> Recibo
                  </span>
                  <span className="px-1.5 py-0.5 rounded border border-white/10 inline-flex items-center gap-1">
                    <Pencil className="w-2.5 h-2.5" /> Editar
                  </span>
                  <span className="px-1.5 py-0.5 rounded border border-white/10 inline-flex items-center gap-1">
                    <Ban className="w-2.5 h-2.5" /> Cancelar
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* NotinhasRecentes */}
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-3.5 space-y-2">
          <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-cyan-400" /> Últimas notinhas
          </h3>
          <div className="divide-y divide-white/10">
            {MOCK_VENDAS.slice(0, 3).map((n) => (
              <div key={n.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">{n.cliente}</p>
                  <p className="text-[10px] text-slate-400 truncate">{n.modelo}</p>
                </div>
                <span className="font-bold text-white tabular-nums shrink-0">{formatBRL(n.valor)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Dock antigo do MobileNav.tsx (Menu + Taxas + Vendas + Estoque + Minha Área) */}
      <div className="absolute bottom-0 left-0 right-0 z-20 p-2 flex justify-center bg-gradient-to-t from-slate-950 via-slate-950/90 to-transparent">
        <div className="w-full h-14 rounded-2xl bg-slate-900/95 border border-white/10 px-1 flex items-center justify-around text-slate-400">
          {[
            { label: 'Menu', icon: Menu, active: false },
            { label: 'Taxas', icon: Percent, active: false },
            { label: 'Vendas', icon: DollarSign, active: false },
            { label: 'Estoque', icon: Package, active: false },
            { label: 'Minha Área', icon: UserRound, active: true },
          ].map((slot) => {
            const Icon = slot.icon;
            return (
              <div
                key={slot.label}
                className={`flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-xl ${
                  slot.active ? 'text-cyan-400 bg-cyan-500/10' : ''
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[9px] font-semibold whitespace-nowrap">{slot.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

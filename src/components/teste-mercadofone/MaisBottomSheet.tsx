'use client';

import React from 'react';
import {
  X,
  Users,
  FileText,
  Trophy,
  Calculator,
  Percent,
  BarChart3,
  ArrowUpDown,
  Globe,
  Headphones,
  Settings,
  Boxes,
  Repeat,
  CalendarClock,
  MessageCircle,
  Sparkles,
  ScanBarcode,
  Tag,
  Wallet,
} from 'lucide-react';

interface MenuTile {
  id: string;
  label: string;
  icon: React.ReactNode;
  origem: 'ambos' | 'phonecenter';
  badge?: string;
}

const MENU_TILES: MenuTile[] = [
  { id: 'clientes', label: 'Clientes', icon: <Users className="w-[18px] h-[18px]" />, origem: 'ambos' },
  { id: 'orcamentos', label: 'Orçamentos', icon: <FileText className="w-[18px] h-[18px]" />, origem: 'ambos' },
  { id: 'minha-area', label: 'Minha Área', icon: <Trophy className="w-[18px] h-[18px]" />, origem: 'ambos' },
  { id: 'fechamento', label: 'Fechamento / Caixa', icon: <Wallet className="w-[18px] h-[18px]" />, origem: 'ambos' },
  { id: 'taxas', label: 'Calc. de Taxas', icon: <Percent className="w-[18px] h-[18px]" />, origem: 'ambos' },
  { id: 'relatorios', label: 'Relatórios', icon: <BarChart3 className="w-[18px] h-[18px]" />, origem: 'ambos' },
  { id: 'financeiro', label: 'Financeiro', icon: <ArrowUpDown className="w-[18px] h-[18px]" />, origem: 'ambos' },
  { id: 'acesso-web', label: 'Painel Web', icon: <Globe className="w-[18px] h-[18px]" />, origem: 'ambos' },
  { id: 'atacado', label: 'Atacado & Lotes', icon: <Boxes className="w-[18px] h-[18px]" />, origem: 'phonecenter', badge: 'PC' },
  { id: 'upgrade', label: 'Calc. Upgrade', icon: <Repeat className="w-[18px] h-[18px]" />, origem: 'phonecenter', badge: 'PC' },
  { id: 'crediario', label: 'Crediário / Fiado', icon: <CalendarClock className="w-[18px] h-[18px]" />, origem: 'phonecenter', badge: 'PC' },
  { id: 'whatsapp', label: 'Grupos WhatsApp', icon: <MessageCircle className="w-[18px] h-[18px]" />, origem: 'phonecenter', badge: 'PC' },
  { id: 'conferencia', label: 'Conferência IMEI', icon: <ScanBarcode className="w-[18px] h-[18px]" />, origem: 'phonecenter', badge: 'PC' },
  { id: 'crm-mcp', label: 'CRM & IA (MCP)', icon: <Sparkles className="w-[18px] h-[18px]" />, origem: 'phonecenter', badge: 'PC' },
  { id: 'etiquetas', label: 'Etiquetas', icon: <Tag className="w-[18px] h-[18px]" />, origem: 'phonecenter', badge: 'PC' },
  { id: 'contador', label: 'Contador', icon: <Calculator className="w-[18px] h-[18px]" />, origem: 'phonecenter', badge: 'PC' },
  { id: 'suporte', label: 'Suporte', icon: <Headphones className="w-[18px] h-[18px]" />, origem: 'ambos' },
  { id: 'configuracoes', label: 'Configurações', icon: <Settings className="w-[18px] h-[18px]" />, origem: 'ambos' },
];

interface MaisBottomSheetProps {
  open: boolean;
  onClose: () => void;
  onSelect: (id: string, label: string) => void;
  contained?: boolean;
}

export function MaisBottomSheet({ open, onClose, onSelect, contained = true }: MaisBottomSheetProps) {
  if (!open) return null;

  return (
    <div
      className={`${contained ? 'absolute' : 'fixed'} inset-0 z-50 flex items-end justify-center bg-slate-950/75 backdrop-blur-md`}
      onClick={onClose}
    >
      <div
        className="relative w-full max-h-[84%] flex flex-col rounded-t-3xl bg-slate-900/95 backdrop-blur-2xl border-t border-white/15 shadow-2xl shadow-black/80 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Reflexo de vidro no topo */}
        <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/50 to-transparent opacity-50 pointer-events-none" />

        {/* Drag handle */}
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-600/80" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-2 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white font-black text-xs shadow-md shadow-blue-600/30 shrink-0">
              PC
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white tracking-tight leading-tight">Todos os Módulos</h2>
              <p className="text-[11px] text-slate-400">
                Fluxo compacto + diferenciais{' '}
                <span className="inline-block px-1.5 py-0.5 ml-0.5 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/20 font-bold text-[9px]">
                  PC
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-white/10 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
            aria-label="Fechar menu Mais"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Grid 2 colunas com glass cards Phone Center */}
        <div className="overflow-y-auto px-4 pb-7 grid grid-cols-2 gap-2.5">
          {MENU_TILES.map((tile) => {
            const isPC = tile.origem === 'phonecenter';
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => onSelect(tile.id, tile.label)}
                className="group relative flex items-center gap-2.5 px-3 py-3 rounded-2xl bg-slate-800/50 hover:bg-slate-800/90 active:scale-[0.98] border border-white/10 hover:border-blue-500/40 transition-all text-left cursor-pointer"
              >
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                    isPC
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                  }`}
                >
                  {tile.icon}
                </span>
                <span className="text-[12.5px] font-bold text-slate-100 leading-tight pr-3">
                  {tile.label}
                </span>
                {tile.badge && (
                  <span className="absolute top-1.5 right-1.5 text-[8.5px] font-extrabold tracking-wide px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                    {tile.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

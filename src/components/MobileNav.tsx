'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  BarChart3, Users, Smartphone, Package, ListTodo, Wrench, Calendar,
  Shield, X, DollarSign, Settings, ChevronRight, Lock, Percent,
  ChevronLeft, Menu, Tag, FileText, Boxes, Layers, Repeat,
  Sparkles, SlidersHorizontal, Home, Search, Plus, CheckSquare, QrCode,
  Download, MessageCircle, RotateCcw, Eye, Truck, CalendarClock, FileSpreadsheet, Calculator, UserRound, LifeBuoy
} from 'lucide-react';
import { cn, checkIsSuperAdmin, checkIsVendedor } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { agruparAbas } from '@/lib/navegacao/grupos';
import { abasDoModo, abasEscondidasNoLite } from '@/lib/painel/modoLite';
import { useTabOrder } from '@/hooks/useTabOrder';
import { usePanelMode } from '@/hooks/usePanelMode';
import { toast } from 'sonner';

interface Tab {
  id: string;
  label: string;
  shortLabel?: string;
  icon: React.ReactNode;
}

const TABS: Tab[] = [
  { id: 'minha-area', label: 'Minha Área', shortLabel: 'Minha Área', icon: <UserRound className="w-5 h-5" /> },
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: <BarChart3 className="w-5 h-5" /> },
  { id: 'vendas', label: 'Vendas (PDV)', shortLabel: 'Vendas', icon: <DollarSign className="w-5 h-5" /> },
  { id: 'atacado', label: 'Atacado', shortLabel: 'Atacado', icon: <Boxes className="w-5 h-5" /> },
  { id: 'crediario', label: 'Crediário', shortLabel: 'Crediário', icon: <CalendarClock className="w-5 h-5" /> },
  { id: 'contador', label: 'Contador', shortLabel: 'Contador', icon: <Calculator className="w-5 h-5" /> },
  { id: 'relatorios', label: 'Relatórios', shortLabel: 'Relatórios', icon: <FileSpreadsheet className="w-5 h-5" /> },
  { id: 'compras', label: 'Compras', shortLabel: 'Compras', icon: <Truck className="w-5 h-5" /> },
  { id: 'taxas-maquininha', label: 'Calculadora de Taxa', shortLabel: 'Taxas', icon: <Percent className="w-5 h-5" /> },
  { id: 'calculadora-upgrade', label: 'Calculadora Upgrade', shortLabel: 'Upgrade', icon: <Repeat className="w-5 h-5" /> },
  { id: 'clientes', label: 'Clientes', shortLabel: 'Clientes', icon: <Users className="w-5 h-5" /> },
  { id: 'aparelhos', label: 'Estoque Geral', shortLabel: 'Estoque', icon: <Package className="w-5 h-5" /> },
  { id: 'pecas', label: 'Peças', shortLabel: 'Peças', icon: <Layers className="w-5 h-5" /> },
  { id: 'etiquetas', label: 'Etiquetas', shortLabel: 'Etiquetas', icon: <Tag className="w-5 h-5" /> },
  { id: 'orders', label: 'OS', shortLabel: 'OS', icon: <ListTodo className="w-5 h-5" /> },
  { id: 'tecnicos', label: 'Equipe', shortLabel: 'Equipe', icon: <Wrench className="w-5 h-5" /> },
  { id: 'agendamentos', label: 'Agenda', shortLabel: 'Agenda', icon: <Calendar className="w-5 h-5" /> },
  { id: 'garantias', label: 'Garantias', shortLabel: 'Garantias', icon: <Shield className="w-5 h-5" /> },
  { id: 'logs', label: 'Logs & Auditoria', shortLabel: 'Logs', icon: <FileText className="w-5 h-5" /> },
  { id: 'configuracoes', label: 'Configurações', shortLabel: 'Config', icon: <Settings className="w-5 h-5" /> },
];

const DOCK_DEFAULT_IDS = ['taxas-maquininha', 'vendas', 'aparelhos', 'minha-area'];

interface MobileNavProps {
  currentTab: string;
  onTabChange: (tabId: string) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function MobileNav({ currentTab, onTabChange, isCollapsed = false, onToggleCollapse }: MobileNavProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [hasModalOpen, setHasModalOpen] = useState(false);
  const [telaInicialPref, setTelaInicialPref] = useState('minha-area');
  const { usuario } = useAuth();
  const { tabOrder } = useTabOrder();

  useEffect(() => {
    if (typeof window !== 'undefined' && usuario?.id) {
      const saved = localStorage.getItem(`phonecenter_tela_inicial_${usuario.id}`);
      if (saved) setTelaInicialPref(saved);
    }
  }, [usuario?.id]);

  const handleSalvarTelaInicial = (novaTela: string) => {
    setTelaInicialPref(novaTela);
    if (typeof window !== 'undefined' && usuario?.id) {
      localStorage.setItem(`phonecenter_tela_inicial_${usuario.id}`, novaTela);
      toast.success(`Tela inicial definida para: ${novaTela.toUpperCase()}`);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(max-width: 767px)');
    let observer: MutationObserver | null = null;
    let rafId: number | null = null;

    const checkModal = () => {
      rafId = null;
      const modal = document.querySelector(
        '.modal-overlay, [role="dialog"], [data-radix-popper-content-wrapper], .pos-modal-overlay, .modal-panel'
      );
      setHasModalOpen(!!modal);
    };

    const scheduleCheck = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(checkModal);
      }
    };

    const syncObserver = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (!mediaQuery.matches) {
        setHasModalOpen(false);
        return;
      }
      checkModal();
      observer = new MutationObserver(scheduleCheck);
      observer.observe(document.body, { childList: true, subtree: true });
    };

    syncObserver();
    mediaQuery.addEventListener('change', syncObserver);

    return () => {
      mediaQuery.removeEventListener('change', syncObserver);
      if (observer) observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const isSuperAdmin = checkIsSuperAdmin(usuario);
  const { isModoLite, toggleModoLite } = usePanelMode();

  const tabsToRender = useMemo(() => {
    const map = new Map(TABS.map((t) => [t.id, t]));
    const list: Tab[] = [];

    tabOrder.forEach((id) => {
      const tab = map.get(id);
      if (tab) list.push(tab);
    });

    TABS.forEach((t) => {
      if (!list.some((it) => it.id === t.id)) {
        list.push(t);
      }
    });

    if (isSuperAdmin) {
      list.push({ id: 'superadmin', label: 'Super Admin', shortLabel: 'Admin', icon: <Lock className="w-5 h-5 text-amber-500" /> });
    }

    // Minha Área abre o menu, mesmo para quem já tinha uma ordem de abas salva.
    let filtered = [...list.filter(t => t.id === 'minha-area'), ...list.filter(t => t.id !== 'minha-area')];
    if (checkIsVendedor(usuario)) {
      // O Contador é a gestão da loja; o painel do vendedor é a Minha Área.
      filtered = filtered.filter(t => !['tecnicos', 'logs', 'superadmin', 'compras', 'relatorios', 'contador'].includes(t.id));
    }

    return { todas: filtered, visiveis: abasDoModo(filtered, isModoLite, currentTab) };
  }, [tabOrder, isSuperAdmin, usuario, isModoLite, currentTab]);
  const escondidasNoLite = abasEscondidasNoLite(tabsToRender.todas);

  const gruposDoMenu = useMemo(() => agruparAbas(tabsToRender.visiveis), [tabsToRender]);

  // Dock com no máximo 5 itens: Menu + 4 slots (garantindo que a aba ativa esteja sempre visível)
  const dockSlots = useMemo(() => {
    const tabMap = new Map(TABS.map((t) => [t.id, t]));
    let slotIds = [...DOCK_DEFAULT_IDS];

    // Se a aba atual não estiver entre as 4 padrões e não for 'menu', ela entra no 3º slot.
    // O último slot é sempre a Minha Área, para dar para voltar de qualquer aba.
    if (currentTab && !slotIds.includes(currentTab) && currentTab !== 'menu') {
      slotIds = [slotIds[0], slotIds[1], currentTab, slotIds[3]];
    }

    const items: Tab[] = [];
    slotIds.forEach((id) => {
      const tab = tabMap.get(id);
      if (tab) items.push(tab);
    });

    return items;
  }, [currentTab]);

  const openDrawer = () => setIsOpen(true);

  const triggerPhoneCenterAction = (action: string) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('phonecenter:action', { detail: { action } }));
    }
  };

  // Último botão do dock em todas as abas: volta para a Minha Área.
  const botaoMinhaArea = (
    <button
      type="button"
      onClick={() => onTabChange('minha-area')}
      className="h-12 min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-semibold text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer select-none"
    >
      <UserRound className="w-4 h-4" />
      <span className="truncate">Minha Área</span>
    </button>
  );

  return (
    <>
      {/* Sidebar Vertical - Desktop */}
      <aside 
        className={cn(
          "fixed left-0 top-0 h-dvh z-40 hidden md:flex flex-col transition-[width] duration-150 motion-reduce:transition-none",
          "bg-card text-card-foreground border-r border-border",
          isCollapsed ? "w-20" : "w-64"
        )}
      >
        <div className="px-4 py-3 flex items-center justify-between border-b border-white/10">
          {!isCollapsed && (
            <div className="flex flex-col">
              <span className="font-bold text-lg text-foreground">Phone Center</span>
              <span className="text-[10px] uppercase tracking-wider text-gray-500">Navegação</span>
            </div>
          )}
          <button 
            type="button"
            aria-label={isCollapsed ? "Expandir menu" : "Recolher menu"} onClick={onToggleCollapse}
            className={cn(
              "p-2 hover:bg-white/10 rounded-xl transition-colors text-gray-400 cursor-pointer",
              isCollapsed && "mx-auto"
            )}
          >
            {isCollapsed ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain py-3 px-3 scrollbar-soft">
          {gruposDoMenu.map((grupo, indice) => (
            <div key={grupo.id} className={cn(indice > 0 && (isModoLite ? "mt-0.5" : isCollapsed ? "mt-2 pt-2 border-t border-white/10" : "mt-4"))}>
              {!isCollapsed && !isModoLite && (
                <p className="px-3 mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground select-none">{grupo.rotulo}</p>
              )}
              <div className="space-y-0.5">
          {grupo.abas.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              aria-current={currentTab === tab.id ? "page" : undefined} aria-label={tab.label} title={isCollapsed ? tab.label : undefined}
              className={cn(
                "w-full flex items-center gap-3 px-3 py-2 rounded-xl transition-colors duration-150 motion-reduce:transition-none group relative overflow-hidden cursor-pointer",
                currentTab === tab.id
                  ? "bg-blue-600 text-white border border-blue-600 font-semibold"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground border border-transparent"
              )}
            >
              <div className={cn(
                "flex-shrink-0 ",
                currentTab === tab.id ? "text-white" : "text-muted-foreground group-hover:text-foreground"
              )}>
                {tab.icon}
              </div>
              {!isCollapsed && (
                <span className="text-sm text-left">{tab.label}</span>
              )}
              {!isCollapsed && currentTab === tab.id && (
                <div className="ml-auto w-1.5 h-1.5 rounded-full bg-cyan-300" />
              )}
            </button>
          ))}
              </div>
            </div>
          ))}
        </nav>

        {/* Modo Lite x Completo */}
        <div className="px-3 pb-2 pt-1 border-t border-white/10">
          <button
            type="button"
            onClick={toggleModoLite}
            className={cn(
              "w-full flex items-center justify-between p-2.5 rounded-2xl transition-all duration-200 cursor-pointer",
              isModoLite
                ? "bg-cyan-950/40 hover:bg-cyan-950/60 border border-cyan-500/30 text-cyan-300"
                : "bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800"
            )}
            title={isModoLite ? "Mostrar todas as abas e campos" : "Mostrar só o essencial"}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isModoLite ? <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" /> : <SlidersHorizontal className="w-4 h-4 text-slate-400 shrink-0" />}
              {!isCollapsed && (
                <span className="text-xs font-bold truncate">
                  {isModoLite ? `Modo Lite · ver tudo (+${escondidasNoLite})` : "Mudar para o Modo Lite"}
                </span>
              )}
            </div>
          </button>
        </div>

        {!isCollapsed && (
          <div className="p-4 border-t border-white/10">
            <p className="text-[10px] text-center text-gray-400 font-medium">
              Phone Center &copy; {new Date().getFullYear()}
            </p>
          </div>
        )}
      </aside>

      {/* Dock Mobile Oficial: 6 slots consistentes (Início, Vendas, OS, Estoque, Taxas, Mais) + barra contextual discreta */}
      {!hasModalOpen && (
        <div className="md:hidden fixed inset-x-0 bottom-0 z-[998] px-2 pb-[calc(env(safe-area-inset-bottom)+8px)] pointer-events-none mobile-nav-dock flex flex-col items-center gap-1.5">
          {/* Atalhos contextuais discretos acima do dock (mantém 100% das ações rápidas de Estoque, Vendas e Taxas) */}
          {currentTab === 'aparelhos' && (
            <div className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-900/90 backdrop-blur-xl border border-white/10 shadow-xl shadow-black/50">
              <button
                type="button"
                onClick={() => triggerPhoneCenterAction('scanner')}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-xl text-[10.5px] font-bold text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5 text-cyan-400" /> Scanner
              </button>
              <button
                type="button"
                onClick={() => triggerPhoneCenterAction('novo-aparelho')}
                className="inline-flex items-center gap-1 px-3 h-8 rounded-xl text-[10.5px] font-extrabold bg-blue-600 text-white shadow-md shadow-blue-600/30 active:scale-95 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.6]" /> Novo
              </button>
              <button
                type="button"
                onClick={() => triggerPhoneCenterAction('conferir-estoque')}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-xl text-[10.5px] font-bold text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5 text-blue-400" /> Conferir
              </button>
            </div>
          )}

          {currentTab === 'vendas' && (
            <div className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-900/90 backdrop-blur-xl border border-white/10 shadow-xl shadow-black/50">
              <button
                type="button"
                onClick={() => triggerPhoneCenterAction('importar-pedido')}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-xl text-[10.5px] font-bold text-cyan-300 bg-cyan-950/50 border border-cyan-500/25 cursor-pointer"
                title="Importar Pedido do WhatsApp c/ IA"
              >
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" /> Importar
              </button>
              <button
                type="button"
                onClick={() => triggerPhoneCenterAction('nova-venda')}
                className="inline-flex items-center gap-1 px-3 h-8 rounded-xl text-[10.5px] font-extrabold bg-gradient-to-r from-emerald-600 to-teal-500 text-white shadow-md shadow-emerald-600/30 active:scale-95 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.6]" /> Venda
              </button>
              <button
                type="button"
                onClick={() => triggerPhoneCenterAction('vincular-vendido')}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-xl text-[10.5px] font-bold text-slate-200 hover:bg-white/10 cursor-pointer"
                title="Vincular Aparelho Já Vendido"
              >
                <Repeat className="w-3.5 h-3.5 text-blue-400" /> Vincular
              </button>
            </div>
          )}

          {currentTab === 'taxas-maquininha' && (
            <div className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-900/90 backdrop-blur-xl border border-white/10 shadow-xl shadow-black/50">
              <button
                type="button"
                onClick={() => triggerPhoneCenterAction('toggle-modo')}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-xl text-[10.5px] font-bold text-amber-300 bg-amber-950/40 border border-amber-500/25 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-amber-400" /> Margens
              </button>
              <button
                type="button"
                onClick={() => triggerPhoneCenterAction('copiar-whatsapp')}
                className="inline-flex items-center gap-1 px-3 h-8 rounded-xl text-[10.5px] font-extrabold bg-gradient-to-r from-emerald-600 to-teal-500 text-white shadow-md shadow-emerald-600/30 active:scale-95 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </button>
              <button
                type="button"
                onClick={() => triggerPhoneCenterAction('baixar-png')}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-xl text-[10.5px] font-bold text-cyan-300 bg-cyan-950/40 border border-cyan-500/25 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" /> PNG
              </button>
            </div>
          )}

          {/* Dock flutuante Glassmorphism (6 slots consistentes em todas as abas) */}
          <nav className="pointer-events-auto w-full max-w-md h-[64px] rounded-2xl bg-slate-900/90 backdrop-blur-2xl border border-white/10 shadow-2xl shadow-black/75 px-1 flex items-center justify-around gap-0.5">
            {([
              { id: 'minha-area', label: 'Início', icon: Home },
              { id: 'vendas', label: 'Vendas', icon: DollarSign },
              { id: 'orders', label: 'OS', icon: Wrench },
              { id: 'aparelhos', label: 'Estoque', icon: Package },
              { id: 'taxas-maquininha', label: 'Taxas', icon: Percent },
            ] as const).map((item) => {
              const Icon = item.icon;
              const isActive = currentTab === item.id && !isOpen;
              return (
                <button
                  key={item.id} aria-current={isActive ? "page" : undefined}
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    onTabChange(item.id);
                  }}
                  className={cn(
                    'flex flex-col items-center justify-center gap-0.5 flex-1 min-w-0 h-12 min-h-[44px] rounded-xl transition-colors motion-reduce:transition-none cursor-pointer select-none',
                    isActive
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/60 font-semibold'
                  )}
                >
                  <Icon className="w-[17px] h-[17px]" />
                  <span className="text-[11px] whitespace-nowrap truncate max-w-full px-0.5">
                    {item.label}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              aria-expanded={isOpen} onClick={openDrawer}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 flex-1 min-w-0 h-12 min-h-[44px] rounded-xl transition-colors motion-reduce:transition-none cursor-pointer select-none',
                isOpen
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/60 font-semibold'
              )}
              aria-label="Abrir mais módulos"
            >
              <Menu className="w-[17px] h-[17px]" />
              <span className="text-[11px]">Mais</span>
            </button>
          </nav>
        </div>
      )}

      {/* Bottom Sheet "Mais" (Mobile) */}
      {isOpen && (
        <div className="fixed inset-0 z-[1000] flex items-end justify-center md:justify-start">
          <div
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-md transition-opacity animate-in fade-in duration-200"
            onClick={() => setIsOpen(false)}
          />

          <div className="nav-surface relative w-full md:w-[86%] md:max-w-[340px] max-h-[85dvh] md:max-h-none md:h-full rounded-t-3xl md:rounded-t-none shadow-2xl flex flex-col animate-in slide-in-from-bottom md:slide-in-from-left duration-300 border-t md:border-t-0 md:border-r border-white/15 bg-slate-900/95 backdrop-blur-2xl text-white overflow-hidden">
            {/* Reflexo de vidro + drag handle mobile */}
            <div className="md:hidden absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/50 to-transparent opacity-50 pointer-events-none" />
            <div className="md:hidden flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-slate-600/80" />
            </div>

            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white font-black text-xs shadow-md shadow-blue-600/30 shrink-0">
                  PC
                </div>
                <div>
                  <h2 className="font-extrabold text-base text-white leading-tight">Todos os Módulos</h2>
                  <p className="text-[11px] text-slate-400">Navegação e Ferramentas</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Configurações e temas"
                className="ml-auto flex size-11 items-center justify-center rounded-xl text-foreground hover:bg-muted"
                onClick={() => {
                  onTabChange('configuracoes');
                  setIsOpen(false);
                }}
              >
                <Settings aria-hidden className="size-5" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="w-9 h-9 bg-slate-800/80 hover:bg-slate-700 border border-white/10 rounded-xl transition-colors text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                aria-label="Fechar menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-3 px-3 pb-4 scrollbar-soft">
              {gruposDoMenu.map((grupo) => (
                <div key={grupo.id} className={isModoLite ? "mb-1.5" : "mb-3.5"}>
                  {!isModoLite && (
                    <p className="px-1.5 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 select-none">
                      {grupo.rotulo}
                    </p>
                  )}
                  <div className="grid grid-cols-2 md:grid-cols-1 gap-2 md:gap-0.5">
                    {grupo.abas.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          onTabChange(tab.id);
                          setIsOpen(false);
                        }}
                        className={cn(
                          "w-full flex items-center gap-2.5 px-3 py-2.5 rounded-2xl md:rounded-xl text-left transition-all cursor-pointer border",
                          currentTab === tab.id
                            ? "bg-blue-600 text-white font-bold shadow-md shadow-blue-900/35 border-blue-400/40"
                            : "bg-slate-800/50 md:bg-transparent border-white/10 md:border-transparent text-slate-200 md:text-slate-400 hover:bg-slate-800/90 hover:text-white"
                        )}
                      >
                        <span className={cn("shrink-0", currentTab === tab.id ? "text-white" : "text-blue-400")}>
                          {tab.icon}
                        </span>
                        <span className="flex-1 text-xs md:text-sm font-bold md:font-medium leading-tight truncate">
                          {tab.shortLabel || tab.label}
                        </span>
                        {currentTab === tab.id && <ChevronRight className="hidden md:block w-4 h-4 opacity-70" />}
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('phonecenter:abrir-chat-suporte'));
                  }
                }}
                className="md:hidden mt-2 w-full flex items-center gap-2.5 px-3.5 py-3 rounded-2xl text-left text-xs font-bold border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 transition-colors cursor-pointer"
              >
                <LifeBuoy className="w-4 h-4 text-cyan-400 shrink-0" />
                <span className="flex-1">Suporte ao vivo</span>
                <ChevronRight className="w-4 h-4 text-cyan-400/70 shrink-0" />
              </button>

              <button
                type="button"
                onClick={toggleModoLite}
                className={cn(
                  "mt-2 w-full flex items-center gap-2.5 px-3.5 py-3 rounded-xl text-left text-xs font-bold border transition-colors cursor-pointer",
                  isModoLite ? "bg-cyan-950/40 border-cyan-500/30 text-cyan-300" : "bg-slate-900 border-white/10 text-slate-300"
                )}
              >
                {isModoLite ? <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" /> : <SlidersHorizontal className="w-4 h-4 text-slate-400 shrink-0" />}
                <span className="flex-1">
                  {isModoLite ? `Modo Lite · ver tudo (+${escondidasNoLite})` : "Mudar para o Modo Lite"}
                </span>
              </button>
            </div>
            
            {/* Seletor de Tela Inicial e Atalhos PWA */}
            <div className="p-4 border-t border-slate-800 space-y-2.5 bg-slate-900/50">
              {/* Preferência de Tela Inicial */}
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                  <Home className="w-3.5 h-3.5 text-cyan-400" /> Tela Inicial ao Abrir:
                </label>
                <select
                  value={telaInicialPref}
                  onChange={(e) => handleSalvarTelaInicial(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white outline-none focus:border-cyan-500 cursor-pointer"
                >
                  <option value="minha-area">Minha Área</option>
                  <option value="dashboard">Dashboard</option>
                  <option value="taxas-maquininha">Simulador de Taxas</option>
                  <option value="vendas">Vendas / PDV</option>
                  <option value="aparelhos">Estoque de Celulares</option>
                </select>
              </div>

              {/* Botões de Instalação PWA */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    const btn = document.querySelector('button[title="Instalar App"]') as HTMLButtonElement;
                    if (btn) btn.click();
                    else {
                      alert('Para instalar o Painel: no Safari toque em Compartilhar -> "Adicionar à Tela de Início". No Chrome, toque nos 3 pontinhos -> "Instalar Aplicativo".');
                    }
                  }}
                  className="py-2 px-2 bg-white/10 hover:bg-white/15 text-white font-bold text-[10px] rounded-xl border border-white/10 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5 text-cyan-400" /> App Completo
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    onTabChange('taxas-maquininha');
                    alert('Para instalar o Simulador de Taxas como app próprio: no navegador acesse a rota /taxas-maquininha e toque em Compartilhar -> "Adicionar à Tela de Início" (Safari) ou Menu -> "Instalar" (Chrome).');
                  }}
                  className="py-2 px-2 bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 font-bold text-[10px] rounded-xl border border-cyan-500/30 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Percent className="w-3.5 h-3.5 text-cyan-400" /> Só o Simulador
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Home,
  ShoppingCart,
  Wrench,
  Package,
  Menu,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Calendar,
  Settings,
  Search,
  SlidersHorizontal,
  Plus,
  ShoppingBag,
  Smartphone,
  CreditCard,
  QrCode,
  Repeat,
  Wallet,
  BatteryCharging,
  Info,
  User,
  MessageCircle,
  CheckCircle2,
  FileText,
  ScanBarcode,
  Sparkles,
  Paperclip,
  Monitor,
  X,
  ArrowRight,
  ArrowRightLeft,
  ShieldCheck,
  PackagePlus,
  PackageOpen,
  Settings2,
  Camera,
  Send,
  Pencil,
  Ban,
  Copy,
  Target,
  AlertTriangle,
  Vault,
  Percent,
} from 'lucide-react';
import {
  STORES,
  MOCK_VENDAS,
  MOCK_OS,
  MOCK_PRODUTOS,
  MOCK_TRANSFERENCIAS_HOJE,
  MOCK_METAS_EQUIPE,
  ROTULO_PENDENCIA,
  formatBRL,
  formatNumberBR,
  type PaymentMethod,
  type VendaItem,
  type OrdemServicoItem,
  type ProdutoItem,
} from '@/components/teste-mercadofone/mockData';
import { MaisBottomSheet } from '@/components/teste-mercadofone/MaisBottomSheet';
import { MinhaAreaAntigaPreview } from '@/components/teste-mercadofone/MinhaAreaAntigaPreview';
import { TaxasTabPreview } from '@/components/teste-mercadofone/TaxasTabPreview';

type TabId = 'inicio' | 'vendas' | 'os' | 'estoque' | 'taxas';
type PeriodId = 'hoje' | 'semana' | 'mes';

/** Superfície GlassCard oficial do Phone Center */
function PcGlass({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`relative rounded-3xl bg-slate-900/60 backdrop-blur-xl border border-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.32)] overflow-hidden ${className}`}
    >
      <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent opacity-50 pointer-events-none" />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

function PaymentIcon({ method }: { method: PaymentMethod }) {
  switch (method) {
    case 'cartao':
      return <CreditCard className="w-3.5 h-3.5 text-blue-400" />;
    case 'pix':
      return <QrCode className="w-3.5 h-3.5 text-emerald-400" />;
    case 'troca':
      return <Repeat className="w-3.5 h-3.5 text-amber-400" />;
    case 'fiado':
      return <Wallet className="w-3.5 h-3.5 text-rose-400" />;
    default:
      return <Wallet className="w-3.5 h-3.5 text-slate-400" />;
  }
}

function OsStatusBadge({ status }: { status: OrdemServicoItem['status'] }) {
  const styles: Record<OrdemServicoItem['status'], string> = {
    Aprovado: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    Finalizado: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    'Em bancada': 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    'Aguardando peça': 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  };
  return (
    <span className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold border ${styles[status]}`}>
      {status}
    </span>
  );
}

export default function TesteMercadoFonePage() {
  const [activeTab, setActiveTab] = useState<TabId>('inicio');
  const [maisOpen, setMaisOpen] = useState(false);
  const [hideValues, setHideValues] = useState(false);
  const [period, setPeriod] = useState<PeriodId>('mes');
  const [storeId, setStoreId] = useState(STORES[0].id);
  const [storeMenuOpen, setStoreMenuOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'phone' | 'wide'>('phone');
  const [compareMode, setCompareMode] = useState<'lado-a-lado' | 'novo' | 'antigo'>('lado-a-lado');

  // Estados reais da Minha Área preservados
  const [transferenciasAbertas, setTransferenciasAbertas] = useState(false);
  const [metasAbertas, setMetasAbertas] = useState(false);
  const [consultaRapidaOpen, setConsultaRapidaOpen] = useState(false);
  const [consultaBusca, setConsultaBusca] = useState('');

  // Search & filters
  const [searchVendas, setSearchVendas] = useState('');
  const [filtroVenda, setFiltroVenda] = useState<'Todas' | 'Varejo' | 'Atacado' | 'Upgrade' | 'Pendente'>('Todas');
  const [searchOS, setSearchOS] = useState('');
  const [showOsFilters, setShowOsFilters] = useState(false);
  const [filtroOS, setFiltroOS] = useState<'Todas' | OrdemServicoItem['status']>('Todas');
  const [searchProd, setSearchProd] = useState('');
  const [filtroCat, setFiltroCat] = useState<'Todos' | ProdutoItem['categoria']>('Todos');

  // Modais / sheets interativos
  const [selectedVenda, setSelectedVenda] = useState<VendaItem | null>(null);
  const [selectedOS, setSelectedOS] = useState<OrdemServicoItem | null>(null);
  const [selectedProd, setSelectedProd] = useState<ProdutoItem | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setStoreMenuOpen(false);
      setMaisOpen(false);
      setConsultaRapidaOpen(false);
      setMetasAbertas(false);
      setSelectedVenda(null);
      setSelectedOS(null);
      setSelectedProd(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 2800);
  };

  const copiarImei = async (imei: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(imei);
        showToast('IMEI copiado!');
        return;
      } catch {
        // fallback abaixo
      }
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = imei;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(ok ? 'IMEI copiado!' : 'Não foi possível copiar o IMEI.');
    } catch {
      showToast('Não foi possível copiar o IMEI.');
    }
  };

  const store = useMemo(() => STORES.find((s) => s.id === storeId) ?? STORES[0], [storeId]);

  const vendasHoje = useMemo(() => MOCK_VENDAS.filter((v) => v.hoje), []);
  const qtdOrganico = useMemo(() => vendasHoje.filter((v) => v.origem === 'organico').length, [vendasHoje]);
  const qtdTrafego = useMemo(() => vendasHoje.filter((v) => v.origem === 'trafego_pago').length, [vendasHoje]);
  const semCofreCount = useMemo(
    () => MOCK_PRODUTOS.filter((p) => !p.cofre && (storeId === 'todas' || p.lojaId === storeId)).length,
    [storeId]
  );

  const vendasFiltradas = useMemo(() => {
    const q = searchVendas.trim().toLowerCase();
    return MOCK_VENDAS.filter((v) => {
      if (filtroVenda === 'Pendente' && v.pendencias.length === 0) return false;
      if (filtroVenda !== 'Todas' && filtroVenda !== 'Pendente' && v.tipo !== filtroVenda) return false;
      if (!q) return true;
      return (
        v.cliente.toLowerCase().includes(q) ||
        v.id.toLowerCase().includes(q) ||
        v.modelo.toLowerCase().includes(q)
      );
    });
  }, [searchVendas, filtroVenda]);

  const osFiltradas = useMemo(() => {
    const q = searchOS.trim().toLowerCase();
    return MOCK_OS.filter((o) => {
      if (filtroOS !== 'Todas' && o.status !== filtroOS) return false;
      if (!q) return true;
      return (
        o.cliente.toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q) ||
        o.aparelho.toLowerCase().includes(q) ||
        o.tecnico.toLowerCase().includes(q)
      );
    });
  }, [searchOS, filtroOS]);

  const produtosFiltrados = useMemo(() => {
    const q = searchProd.trim().toLowerCase();
    return MOCK_PRODUTOS.filter((p) => {
      if (storeId !== 'todas' && p.lojaId !== storeId) return false;
      if (filtroCat !== 'Todos' && p.categoria !== filtroCat) return false;
      if (!q) return true;
      return (
        p.modelo.toLowerCase().includes(q) ||
        p.codigo.toLowerCase().includes(q) ||
        p.imei.toLowerCase().includes(q) ||
        p.cor.toLowerCase().includes(q) ||
        (p.cofre || '').toLowerCase().includes(q)
      );
    });
  }, [searchProd, filtroCat, storeId]);

  const consultaAchados = useMemo(() => {
    const q = consultaBusca.trim().toLowerCase();
    if (q.length < 2) return [];
    return MOCK_PRODUTOS.filter(
      (p) =>
        (storeId === 'todas' || p.lojaId === storeId) &&
        (p.modelo.toLowerCase().includes(q) ||
          p.cor.toLowerCase().includes(q) ||
          p.imei.toLowerCase().includes(q) ||
          p.capacidade.toLowerCase().includes(q))
    );
  }, [consultaBusca, storeId]);

  const cyclePeriod = () => {
    setPeriod((p) => (p === 'mes' ? 'hoje' : p === 'hoje' ? 'semana' : 'mes'));
  };

  const periodLabel = period === 'hoje' ? 'Hoje' : period === 'semana' ? '7 dias' : 'Este mês';
  const valorPeriodo = period === 'hoje' ? store.vendasHoje : period === 'semana' ? store.vendasSemana : store.vendasMes;
  const qtdPeriodo = period === 'hoje' ? store.qtdHoje : period === 'semana' ? store.qtdSemana : store.qtdMes;
  const metaPct = Math.min(100, Math.round((store.vendasMes / store.metaMes) * 100));

  const osAbertasCount = MOCK_OS.filter((o) => o.status !== 'Finalizado').length;
  const osAprovadoCount = MOCK_OS.filter((o) => o.status === 'Aprovado').length;
  const osBancadaCount = MOCK_OS.filter((o) => o.status === 'Em bancada').length;
  const osPecaCount = MOCK_OS.filter((o) => o.status === 'Aguardando peça').length;

  const isWide = viewMode === 'wide';

  const fabStyle =
    activeTab === 'vendas'
      ? 'from-emerald-600 to-teal-500 shadow-emerald-600/35'
      : activeTab === 'os'
        ? 'from-blue-600 to-indigo-500 shadow-blue-600/35'
        : 'from-blue-600 to-cyan-500 shadow-cyan-600/30';

  return (
    <div
      className="min-h-screen w-full text-white flex flex-col"
      style={{
        backgroundColor: '#020617',
        backgroundImage:
          'radial-gradient(at 0% 0%, rgba(51,65,85,0.45) 0px, transparent 50%), radial-gradient(at 100% 0%, rgba(30,27,75,0.7) 0px, transparent 50%), radial-gradient(at 100% 100%, rgba(49,46,129,0.5) 0px, transparent 50%), radial-gradient(at 0% 100%, rgba(15,23,42,0.9) 0px, transparent 50%)',
      }}
    >
      {/* Barra superior discreta (desktop) */}
      <header className="hidden md:flex items-center justify-between px-6 py-3 border-b border-white/10 bg-slate-950/75 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white font-black text-xs shadow-lg shadow-blue-600/30">
            PC
          </div>
          <div>
            <p className="text-sm font-extrabold text-white tracking-tight leading-tight">
              Phone Center — Minha Área Evoluída (100% dos recursos preservados)
            </p>
            <p className="text-[11px] text-slate-400">
              Preview isolado (<code className="text-cyan-400">/teste-mercadofone</code>) · mesma estrutura enxuta + tudo da Minha Área
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-xl bg-slate-900/90 border border-white/10 p-0.5 mr-2">
            {([
              { id: 'lado-a-lado', label: 'Lado a lado' },
              { id: 'novo', label: 'Só Novo' },
              { id: 'antigo', label: 'Só Como era' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setCompareMode(opt.id);
                  if (opt.id === 'lado-a-lado') setViewMode('phone');
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  compareMode === opt.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setViewMode('phone');
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
              !isWide
                ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/30'
                : 'bg-slate-900/80 text-slate-400 border-white/10 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" /> Mobile (412px)
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('wide');
              setCompareMode('novo');
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
              isWide
                ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/30'
                : 'bg-slate-900/80 text-slate-400 border-white/10 hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" /> Tela cheia / Web
          </button>
        </div>
      </header>

      {/* Switcher compacto no celular para alternar Novo / Como era / Lado a lado */}
      <div className="flex md:hidden items-center justify-center gap-1.5 px-3 py-2 bg-slate-950/90 border-b border-white/10">
        {([
          { id: 'novo', label: 'Novo' },
          { id: 'antigo', label: 'Como era' },
          { id: 'lado-a-lado', label: 'Lado a lado' },
        ] as const).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setCompareMode(opt.id)}
            className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
              compareMode === opt.id
                ? 'bg-blue-600 text-white border-blue-400/50'
                : 'bg-slate-900 text-slate-400 border-white/10'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <main
        className={`flex-1 flex ${
          isWide
            ? 'w-full justify-center'
            : compareMode === 'lado-a-lado'
              ? 'flex-col lg:flex-row items-center lg:items-start justify-center gap-6 md:py-6 md:px-6'
              : 'flex-col items-center justify-start md:py-6 md:px-6'
        }`}
      >
        {/* Container do App (NOVO) */}
        {(compareMode === 'novo' || compareMode === 'lado-a-lado') && (
        <div className={`w-full flex flex-col items-center gap-2 ${isWide ? 'max-w-5xl' : 'md:max-w-[412px]'}`}>
          {compareMode === 'lado-a-lado' && (
            <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-600/20 border border-blue-500/40 text-blue-300 text-xs font-extrabold">
              <Sparkles className="w-3.5 h-3.5" /> Novo (Minha Área + estrutura compacta)
            </span>
          )}
        <div
          className={`relative w-full flex flex-col overflow-hidden ${
            isWide
              ? 'h-[calc(100vh-61px)] max-w-5xl md:border-x md:border-white/10'
              : 'h-[calc(100dvh-45px)] md:h-[844px] md:max-w-[412px] md:rounded-[38px] md:border md:border-white/15 md:shadow-[0_24px_80px_rgba(0,0,0,0.75)]'
          }`}
          style={{
            backgroundColor: '#0f172a',
            backgroundImage:
              'radial-gradient(at 0% 0%, #1e293b 0px, transparent 52%), radial-gradient(at 100% 0%, #1e1b4b 0px, transparent 50%), radial-gradient(at 100% 100%, #312e81 0px, transparent 55%), radial-gradient(at 0% 100%, #0f172a 0px, transparent 50%)',
          }}
        >
          {/* Header oficial Phone Center */}
          <div className="shrink-0 px-4 h-14 flex items-center justify-between gap-2 bg-slate-950/75 backdrop-blur-xl border-b border-white/10">
            <div className="relative flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white font-black text-xs shadow-md shadow-blue-600/35 shrink-0">
                PC
              </div>
              <button
                type="button"
                onClick={() => setStoreMenuOpen((v) => !v)}
                className="min-w-0 text-left cursor-pointer group"
              >
                <div className="flex items-center gap-1">
                  <span className="font-extrabold text-[14px] text-white tracking-tight truncate group-hover:text-blue-400 transition-colors">
                    {store.nome}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </div>
                <p className="text-[10px] text-blue-400 font-semibold leading-none">
                  Minha Área · Gestão Inteligente
                </p>
              </button>

              {storeMenuOpen && (
                <div className="absolute left-0 top-11 z-40 w-64 rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-white/15 shadow-2xl overflow-hidden">
                  {STORES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setStoreId(s.id);
                        setStoreMenuOpen(false);
                        showToast(`Loja alterada para ${s.nome}`);
                      }}
                      className={`w-full px-4 py-3 text-left flex items-center justify-between hover:bg-slate-800/80 transition-colors cursor-pointer ${
                        s.id === storeId ? 'bg-blue-600/15' : ''
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold text-white">{s.nome}</p>
                        <p className="text-[11px] text-slate-400">{s.cidade}</p>
                      </div>
                      {s.id === storeId && <CheckCircle2 className="w-4 h-4 text-blue-400" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1.5 text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Online
              </span>
              <button
                type="button"
                onClick={() => setHideValues((v) => !v)}
                className="w-8 h-8 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-white/10 flex items-center justify-center text-slate-300 transition-colors cursor-pointer"
                title={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
                aria-label={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
              >
                {hideValues ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Toast */}
          {toastMsg && (
            <div className="absolute top-16 left-4 right-4 z-[60] flex justify-center pointer-events-none">
              <div className="px-3.5 py-2 rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-blue-500/40 text-xs font-bold text-white shadow-2xl flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{toastMsg}</span>
              </div>
            </div>
          )}

          {/* Conteúdo rolável */}
          <div className="flex-1 overflow-y-auto px-4 pt-4 pb-28">
            {/* ==================== ABA 1: MINHA ÁREA (TUDO PRESERVADO + NOVA ESTRUTURA) ==================== */}
            {activeTab === 'inicio' && (
              <div className="space-y-4">
                {/* Saudação + Período + Config */}
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h1 className="text-xl font-extrabold tracking-tight text-white">Boa tarde, Ivan</h1>
                    <p className="text-xs text-slate-400 mt-0.5">Sexta-feira, 25 de dezembro · {store.cidade}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={cyclePeriod}
                      className="h-9 px-3 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 flex items-center gap-1.5 text-xs font-bold text-blue-300 transition-colors cursor-pointer"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{periodLabel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => showToast('Abrir Configurações & Grupos WhatsApp por loja')}
                      className="w-9 h-9 rounded-xl bg-slate-900/70 hover:bg-slate-800 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                      aria-label="Configurações"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* HERO: Desempenho + Meta + Comissão + Origem (agrega estrutura do Mercado Fone) */}
                <PcGlass className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Vendido ({periodLabel})
                    </span>
                    <button
                      type="button"
                      onClick={() => setMetasAbertas(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-400 hover:text-blue-300 cursor-pointer"
                    >
                      <Target className="w-3.5 h-3.5" /> Metas da equipe
                    </button>
                  </div>
                  <div className="flex items-baseline justify-between mt-1.5">
                    <p className="text-[30px] font-black tracking-tight text-white">
                      {hideValues ? (
                        'R$ •••••'
                      ) : (
                        <>
                          <span className="text-base font-bold text-emerald-400 mr-1">R$</span>
                          {formatNumberBR(valorPeriodo)}
                        </>
                      )}
                    </p>
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] font-bold text-emerald-300">
                      {qtdPeriodo} vendas
                    </span>
                  </div>

                  {/* Origem + comissão */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
                    <span className="px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                      {qtdOrganico} orgânico
                    </span>
                    <span className="px-2 py-0.5 rounded-full border border-violet-500/30 bg-violet-500/10 text-violet-300">
                      {qtdTrafego} tráfego pago
                    </span>
                    <span className="ml-auto text-slate-300">
                      Comissão est.: <span className="text-emerald-400">{formatBRL(store.comissaoMes, hideValues)}</span>
                    </span>
                  </div>

                  {/* Barra de meta mensal */}
                  <div className="mt-3 pt-3 border-t border-white/10">
                    <div className="flex items-center justify-between text-[11px] font-bold mb-1.5">
                      <span className="text-slate-400">Meta do mês ({metaPct}%)</span>
                      <span className="text-slate-200">{formatBRL(store.metaMes, hideValues)}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-950/80 border border-white/5 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-blue-600 via-cyan-500 to-emerald-400 transition-all duration-300"
                        style={{ width: `${metaPct}%` }}
                      />
                    </div>
                  </div>
                </PcGlass>

                {/* ====== AÇÕES RÁPIDAS DA MINHA ÁREA (AcoesRapidas.tsx — 100% PRESERVADO!) ====== */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-0.5">
                    <h2 className="text-sm font-extrabold text-white tracking-tight">Estoque · Ações rápidas</h2>
                    <button
                      type="button"
                      onClick={() => showToast('Configurar permissões: quem pode usar cada ação na Minha Área')}
                      className="text-[11px] font-bold text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Settings2 className="w-3.5 h-3.5" /> Quem pode usar
                    </button>
                  </div>

                  {/* Alerta real: aparelhos sem cofre */}
                  {semCofreCount > 0 && (
                    <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <p className="text-xs text-slate-100 leading-snug">
                          <b>{semCofreCount}</b> aparelhos estão no estoque <b>sem cofre</b>. Ninguém sabe onde eles estão.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => showToast('Abrir transferência para guardar aparelhos sem cofre')}
                        className="text-[11px] font-extrabold text-amber-300 hover:underline shrink-0 cursor-pointer"
                      >
                        Guardar agora
                      </button>
                    </div>
                  )}

                  {/* Grade compacta com TODAS as 5 ações reais + venda rápida */}
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      {
                        label: 'Transferir cofres',
                        sub: 'Bipe e diga p/ onde vão',
                        icon: ArrowRightLeft,
                        tone: 'cyan',
                        onClick: () => showToast('Abrir transferência entre cofres (leitor IMEI)'),
                      },
                      {
                        label: 'Conferir cofre',
                        sub: 'Conte o que está lá',
                        icon: ShieldCheck,
                        tone: 'blue',
                        onClick: () => showToast('Abrir conferência de cofre'),
                      },
                      {
                        label: 'Consultar estoque',
                        sub: 'Preço, bateria e cofre',
                        icon: Search,
                        tone: 'cyan',
                        onClick: () => setConsultaRapidaOpen(true),
                      },
                      {
                        label: 'Entrada aparelho',
                        sub: 'Cadastre sem preço + IMEI',
                        icon: PackagePlus,
                        tone: 'emerald',
                        onClick: () => showToast('Abrir EntradaAparelho (câmera IMEI, bateria, cofre sugerido)'),
                      },
                      {
                        label: 'Saída de Atacado',
                        sub: 'Bipe, lojista e foto',
                        icon: PackageOpen,
                        tone: 'amber',
                        onClick: () => showToast('Abrir NovaSaidaAtacado'),
                      },
                      {
                        label: 'Lançar Venda',
                        sub: 'Notinha + Zap automático',
                        icon: ShoppingBag,
                        tone: 'emerald',
                        onClick: () => setActiveTab('vendas'),
                      },
                    ].map((a) => {
                      const Icon = a.icon;
                      const iconColors: Record<string, string> = {
                        cyan: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/20',
                        blue: 'bg-blue-500/15 text-blue-400 border-blue-500/20',
                        emerald: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20',
                        amber: 'bg-amber-500/15 text-amber-400 border-amber-500/20',
                      };
                      return (
                        <button
                          key={a.label}
                          type="button"
                          onClick={a.onClick}
                          className="rounded-2xl border border-white/10 bg-slate-900/60 hover:bg-slate-800/80 hover:border-cyan-500/40 active:scale-[0.98] transition-all p-3 flex items-start gap-2.5 text-left cursor-pointer"
                        >
                          <span className={`w-9 h-9 shrink-0 rounded-xl border flex items-center justify-center ${iconColors[a.tone]}`}>
                            <Icon className="w-4 h-4" />
                          </span>
                          <span className="min-w-0">
                            <span className="block font-bold text-[12.5px] text-white leading-tight">{a.label}</span>
                            <span className="block text-[10.5px] text-slate-400 leading-tight mt-0.5">{a.sub}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Minhas transferências de hoje (expansível igual ao real) */}
                  <div className="rounded-2xl border border-white/10 bg-slate-900/60 backdrop-blur-xl p-3">
                    <button
                      type="button"
                      onClick={() => setTransferenciasAbertas((v) => !v)}
                      className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <span className="text-xs text-slate-200 flex items-center gap-2">
                        <Vault className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>
                          Hoje você levou <b>{MOCK_TRANSFERENCIAS_HOJE.length} itens</b> de um cofre para outro
                        </span>
                      </span>
                      <span className="text-[11px] font-bold text-cyan-400 shrink-0">
                        {transferenciasAbertas ? 'Esconder' : 'Ver'}
                      </span>
                    </button>
                    {transferenciasAbertas && (
                      <ul className="mt-2.5 pt-2 border-t border-white/10 space-y-2">
                        {MOCK_TRANSFERENCIAS_HOJE.map((t) => (
                          <li key={t.id} className="text-[11px] flex flex-col gap-0.5">
                            <span className="font-bold text-white">{t.aparelho}</span>
                            <span className="text-slate-400 inline-flex items-center gap-1">
                              {t.de} <ArrowRight className="w-3 h-3 text-cyan-400" /> {t.para} · {t.hora}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {/* ====== SUAS VENDAS DE HOJE (MinhasVendasHoje.tsx — 100% PRESERVADO!) ====== */}
                <PcGlass className="p-4">
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div>
                      <h3 className="text-sm font-extrabold text-white">Suas vendas de hoje</h3>
                      <p className="text-[11px] text-slate-400">O que você lançou e o que ainda falta em cada venda.</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] font-bold text-emerald-300 shrink-0">
                      {vendasHoje.length} hoje
                    </span>
                  </div>

                  <div className="divide-y divide-white/10">
                    {vendasHoje.map((v) => (
                      <div key={v.id} className="py-3 first:pt-1 last:pb-0 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[13px] font-bold text-white truncate">
                              {v.cliente} <span className="font-normal text-slate-400">· #{v.id}</span>
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {v.modelo} · {v.hora}
                            </p>
                          </div>
                          <span className="text-xs font-black text-emerald-300 shrink-0 tabular-nums">
                            {formatBRL(v.valor, hideValues)}
                          </span>
                        </div>

                        {/* Pendências reais */}
                        {v.pendencias.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {v.pendencias.map((p) => (
                              <span
                                key={p}
                                className="px-2 py-0.5 rounded-lg text-[10px] font-bold border border-amber-500/30 bg-amber-500/10 text-amber-300"
                              >
                                {ROTULO_PENDENCIA[p]}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-400">
                            <ShieldCheck className="w-3.5 h-3.5" /> Completa e assinada
                          </span>
                        )}

                        {/* Ações diretas de 1 toque preservadas da Minha Área */}
                        <div className="flex flex-wrap gap-1.5">
                          {v.pendencias.some((p) => p === 'sem_termo' || p === 'sem_comprovante') && (
                            <button
                              type="button"
                              onClick={() => showToast(`Tirar foto da pendência da venda #${v.id}`)}
                              className="text-[10.5px] font-bold px-2 py-1 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Camera className="w-3 h-3" /> Mandar foto
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => showToast(`Reenviando recibo #${v.id} no WhatsApp...`)}
                            className="text-[10.5px] font-semibold px-2 py-1 rounded-lg border border-white/10 text-slate-300 hover:border-cyan-500/50 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Send className="w-3 h-3" /> Reenviar recibo
                          </button>
                          {v.pendencias.includes('sem_assinatura') && (
                            <button
                              type="button"
                              onClick={() => showToast(`Lembrete de ativação enviado no WhatsApp (#${v.id})`)}
                              className="text-[10.5px] font-semibold px-2 py-1 rounded-lg border border-emerald-500/30 text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <MessageCircle className="w-3 h-3" /> Lembrete Zap
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedVenda(v)}
                            className="text-[10.5px] font-semibold px-2 py-1 rounded-lg border border-white/10 text-slate-300 hover:border-cyan-500/50 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" /> Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => showToast(`Pedido de cancelamento da venda #${v.id}`)}
                            className="text-[10.5px] font-semibold px-2 py-1 rounded-lg border border-white/10 text-slate-400 hover:border-rose-500/40 hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Ban className="w-3 h-3" /> Cancelar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </PcGlass>

                {/* ====== ÚLTIMAS NOTINHAS (NotinhasRecentes.tsx — 100% PRESERVADO!) ====== */}
                <PcGlass className="p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="flex items-center gap-2 text-sm font-extrabold text-white">
                      <FileText className="w-4 h-4 text-cyan-400" /> Últimas notinhas
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('vendas')}
                      className="text-[11px] font-bold text-blue-400 hover:text-blue-300 cursor-pointer"
                    >
                      Ver vendas
                    </button>
                  </div>
                  <div className="divide-y divide-white/10">
                    {MOCK_VENDAS.slice(0, 4).map((n) => (
                      <div key={n.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-bold text-white truncate">
                            {n.cliente} <span className="font-normal text-slate-400">· #{n.id}</span>
                          </p>
                          <p className="text-[10.5px] text-slate-400 truncate">
                            {n.modelo} · por {n.vendedor} · {n.data}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {n.status === 'Assinado' && (
                            <span title="Assinada" className="text-emerald-400">
                              <ShieldCheck className="w-3.5 h-3.5" />
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => showToast(`Abrindo recibo /recibo/${n.id}`)}
                            className="text-[10.5px] font-bold px-2 py-1 rounded-lg border border-white/10 text-slate-200 hover:border-cyan-500/50 cursor-pointer"
                          >
                            Abrir
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedVenda(n)}
                            className="p-1.5 rounded-lg border border-white/10 text-slate-300 hover:border-cyan-500/50 cursor-pointer"
                            aria-label={`Editar notinha ${n.id}`}
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </PcGlass>

                {/* ====== OS ABERTAS (estrutura limpa do Mercado Fone) ====== */}
                <PcGlass className="p-4">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-extrabold text-white">OS abertas</h2>
                      <span className="px-2 py-0.5 rounded-lg bg-blue-500/15 border border-blue-500/25 text-[10.5px] font-bold text-blue-300">
                        {osAbertasCount}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFiltroOS('Todas');
                        setActiveTab('os');
                      }}
                      className="text-[11px] font-bold text-blue-400 hover:text-blue-300 cursor-pointer"
                    >
                      Ver todas
                    </button>
                  </div>
                  <div className="divide-y divide-white/10">
                    {[
                      { label: 'Aprovado', count: osAprovadoCount, status: 'Aprovado' as const, dot: 'bg-blue-400' },
                      { label: 'Em bancada', count: osBancadaCount, status: 'Em bancada' as const, dot: 'bg-amber-400' },
                      { label: 'Aguardando peça', count: osPecaCount, status: 'Aguardando peça' as const, dot: 'bg-rose-400' },
                    ].map((row) => (
                      <button
                        key={row.label}
                        type="button"
                        onClick={() => {
                          setFiltroOS(row.status);
                          setActiveTab('os');
                        }}
                        className="w-full py-2 flex items-center justify-between text-left hover:bg-white/5 -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2 text-xs font-medium text-slate-200">
                          <span className={`w-2 h-2 rounded-full ${row.dot}`} />
                          {row.label}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-white">
                          {row.count}
                          <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                        </span>
                      </button>
                    ))}
                  </div>
                </PcGlass>
              </div>
            )}

            {/* ==================== ABA 2: VENDAS ==================== */}
            {activeTab === 'vendas' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h1 className="text-2xl font-extrabold tracking-tight text-white">Vendas</h1>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    {vendasFiltradas.length} registros
                  </span>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchVendas}
                    onChange={(e) => setSearchVendas(e.target.value)}
                    placeholder="Buscar clientes, ID ou modelo..."
                    className="w-full h-11 pl-10 pr-4 rounded-2xl bg-slate-900/70 backdrop-blur-xl border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {(['Todas', 'Varejo', 'Atacado', 'Upgrade', 'Pendente'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFiltroVenda(f)}
                      className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        filtroVenda === f
                          ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/30'
                          : 'bg-slate-900/70 text-slate-400 border-white/10 hover:text-white'
                      }`}
                    >
                      {f === 'Pendente' ? 'Com pendência' : f}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5">
                  {vendasFiltradas.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVenda(v)}
                      className="w-full text-left rounded-2xl bg-slate-900/65 hover:bg-slate-900/90 backdrop-blur-xl border border-white/10 hover:border-blue-500/40 p-3.5 transition-all cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
                            <ShoppingBag className="w-4 h-4 text-emerald-400" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-bold text-white truncate">{v.cliente}</p>
                            <p className="text-[11px] text-slate-400 truncate">ID: {v.id} · {v.modelo}</p>
                          </div>
                        </div>
                        <span className="shrink-0 px-2.5 py-1 rounded-xl bg-slate-950/70 border border-white/10 text-xs font-black text-emerald-300">
                          {formatBRL(v.valor, hideValues)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-white/10 gap-2">
                        <div className="flex items-center gap-3 text-[11px] text-slate-400 min-w-0">
                          <span className="inline-flex items-center gap-1 shrink-0">
                            <Calendar className="w-3 h-3" /> {v.data}
                          </span>
                          <span className="inline-flex items-center gap-1 truncate">
                            <User className="w-3 h-3 shrink-0" /> {v.vendedor}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center gap-1">
                            {v.pagamentos.map((m) => (
                              <PaymentIcon key={m} method={m} />
                            ))}
                          </div>
                          {v.anexos > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 font-bold">
                              <Paperclip className="w-3 h-3" /> {v.anexos}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                              v.pendencias.length > 0
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                : v.status === 'Assinado'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : 'bg-blue-500/15 text-blue-300 border-blue-500/25'
                            }`}
                          >
                            {v.pendencias.length > 0 ? `${v.pendencias.length} pend.` : v.status}
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* ==================== ABA 3: OS ==================== */}
            {activeTab === 'os' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h1 className="text-2xl font-extrabold tracking-tight text-white">Ordens de Serviço</h1>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-blue-500/15 text-blue-300 border border-blue-500/25">
                    {osAbertasCount} abertas
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchOS}
                      onChange={(e) => setSearchOS(e.target.value)}
                      placeholder="Buscar OS..."
                      className="w-full h-11 pl-10 pr-4 rounded-2xl bg-slate-900/70 backdrop-blur-xl border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowOsFilters((v) => !v)}
                    aria-label="Filtrar ordens de serviço"
                    className={`w-11 h-11 rounded-2xl border flex items-center justify-center transition-colors cursor-pointer ${
                      showOsFilters || filtroOS !== 'Todas'
                        ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/30'
                        : 'bg-slate-900/70 text-slate-300 border-white/10'
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                  </button>
                </div>

                {(showOsFilters || filtroOS !== 'Todas') && (
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {(['Todas', 'Aprovado', 'Em bancada', 'Aguardando peça', 'Finalizado'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setFiltroOS(s)}
                        className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          filtroOS === s
                            ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/30'
                            : 'bg-slate-900/70 text-slate-400 border-white/10'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-2.5">
                  {osFiltradas.map((os) => (
                    <button
                      key={os.id}
                      type="button"
                      onClick={() => setSelectedOS(os)}
                      className="w-full text-left rounded-2xl bg-slate-900/65 hover:bg-slate-900/90 backdrop-blur-xl border border-white/10 hover:border-blue-500/40 p-3.5 transition-all cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0">
                            <Wrench className="w-4 h-4 text-blue-400" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-bold text-white truncate">{os.cliente}</p>
                            <p className="text-[11px] text-slate-400 truncate">ID: {os.id} · {os.aparelho}</p>
                          </div>
                        </div>
                        <span className="shrink-0 px-2.5 py-1 rounded-xl bg-slate-950/70 border border-white/10 text-xs font-black text-white">
                          {formatBRL(os.valor, hideValues)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-white/10 gap-2">
                        <div className="flex items-center gap-3 text-[11px] text-slate-400 min-w-0">
                          <span className="inline-flex items-center gap-1 shrink-0">
                            <Calendar className="w-3 h-3" /> {os.data}
                          </span>
                          <span className="inline-flex items-center gap-1 truncate">
                            <User className="w-3 h-3 shrink-0" /> {os.tecnico}
                          </span>
                        </div>
                        <OsStatusBadge status={os.status} />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* ==================== ABA 4: ESTOQUE (COM COFRE + IMEI + BATERIA) ==================== */}
            {activeTab === 'estoque' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h1 className="text-2xl font-extrabold tracking-tight text-white">Estoque</h1>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                    {produtosFiltrados.length} itens
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchProd}
                      onChange={(e) => setSearchProd(e.target.value)}
                      placeholder="Modelo, cor, cofre ou IMEI..."
                      className="w-full h-11 pl-10 pr-4 rounded-2xl bg-slate-900/70 backdrop-blur-xl border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => showToast('Scanner IMEI / código de barras aberto')}
                    className="w-11 h-11 rounded-2xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-300 cursor-pointer"
                    title="Ler IMEI / Código"
                    aria-label="Ler IMEI ou código de barras"
                  >
                    <ScanBarcode className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {(['Todos', 'Seminovos', 'Lacrados', 'Atacado'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setFiltroCat(cat)}
                      className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        filtroCat === cat
                          ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/30'
                          : 'bg-slate-900/70 text-slate-400 border-white/10'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5">
                  {produtosFiltrados.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedProd(p)}
                      className="w-full text-left rounded-2xl bg-slate-900/65 hover:bg-slate-900/90 backdrop-blur-xl border border-white/10 hover:border-cyan-500/40 p-3.5 transition-all cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0">
                            <Smartphone className="w-4 h-4 text-blue-400" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13px] font-bold text-white truncate">
                              {p.codigo} - {p.modelo} - {p.cor} - {p.capacidade}
                            </p>
                            <p className={`text-[11px] font-semibold ${p.cofre ? 'text-cyan-400' : 'text-amber-400'}`}>
                              {p.cofre ? `Cofre: ${p.cofre}` : '⚠ Sem cofre definido'}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 pl-[52px] text-[11.5px] text-slate-400">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Package className="w-3 h-3 text-blue-400" /> {p.quantidade}
                        </span>
                        <span className="font-black text-white">{formatBRL(p.precoVarejo, hideValues)}</span>
                        {p.bateria !== null && (
                          <span
                            className={`inline-flex items-center gap-0.5 font-bold ${
                              p.bateria >= 85 ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            <BatteryCharging className="w-3.5 h-3.5" /> {p.bateria}%
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <Info className="w-3 h-3" /> {p.status}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* ==================== ABA 5: TAXAS ==================== */}
            {activeTab === 'taxas' && (
              <TaxasTabPreview hideValues={hideValues} onNotify={showToast} />
            )}
          </div>

          {/* FAB contextual */}
          {activeTab !== 'inicio' && activeTab !== 'taxas' && !maisOpen && (
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'vendas') showToast('Abrir fluxo rápido: Nova Venda + Notinha Zap');
                if (activeTab === 'os') showToast('Abrir abertura rápida de Ordem de Serviço');
                if (activeTab === 'estoque') showToast('Abrir EntradaAparelho (IMEI + câmera + cofre)');
              }}
              className={`absolute right-4 bottom-[86px] z-30 h-12 px-5 rounded-2xl bg-gradient-to-tr ${fabStyle} hover:brightness-110 active:scale-95 text-white font-extrabold text-[13.5px] shadow-xl border border-white/15 flex items-center gap-2 transition-all cursor-pointer`}
            >
              <span>
                {activeTab === 'vendas'
                  ? 'Nova Venda'
                  : activeTab === 'os'
                    ? 'Nova OS'
                    : 'Dar Entrada'}
              </span>
              <Plus className="w-4 h-4 stroke-[2.8]" />
            </button>
          )}

          {/* Dock flutuante Glassmorphism (5 abas) */}
          <div className="absolute bottom-0 left-0 right-0 z-40 p-2.5 pointer-events-none flex justify-center">
            <nav className="pointer-events-auto w-full max-w-md h-[66px] rounded-2xl bg-slate-900/90 backdrop-blur-2xl border border-white/10 shadow-2xl shadow-black/75 px-1 flex items-center justify-around gap-0.5">
              {[
                { id: 'inicio' as const, label: 'Início', icon: Home },
                { id: 'vendas' as const, label: 'Vendas', icon: ShoppingCart },
                { id: 'os' as const, label: 'OS', icon: Wrench },
                { id: 'estoque' as const, label: 'Estoque', icon: Package },
                { id: 'taxas' as const, label: 'Taxas', icon: Percent },
              ].map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id && !maisOpen;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMaisOpen(false);
                      setActiveTab(item.id);
                    }}
                    className={`flex flex-col items-center justify-center gap-0.5 flex-1 min-w-0 h-12 rounded-xl transition-all active:scale-95 cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/35 border border-blue-400/40'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <Icon className="w-[17px] h-[17px]" />
                    <span className="text-[9px] font-bold tracking-tight whitespace-nowrap truncate max-w-full px-0.5">{item.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setMaisOpen((v) => !v)}
                className={`flex flex-col items-center justify-center gap-0.5 flex-1 min-w-0 h-12 rounded-xl transition-all active:scale-95 cursor-pointer ${
                  maisOpen
                    ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/35 border border-blue-400/40'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <Menu className="w-[17px] h-[17px]" />
                <span className="text-[9px] font-bold tracking-tight">Mais</span>
              </button>
            </nav>
          </div>

          {/* Bottom sheet "Mais" */}
          <MaisBottomSheet
            open={maisOpen}
            onClose={() => setMaisOpen(false)}
            onSelect={(_id, label) => {
              setMaisOpen(false);
              showToast(`Módulo selecionado: ${label}`);
            }}
          />

          {/* Modal: Consulta Rápida de Estoque (igual AcoesRapidas.tsx) */}
          {consultaRapidaOpen && (
            <div
              className="absolute inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-end"
              onClick={() => setConsultaRapidaOpen(false)}
            >
              <div
                className="relative w-full max-h-[75%] flex flex-col rounded-t-3xl bg-slate-900/95 border-t border-white/15 p-5 space-y-3 overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-extrabold text-white">Consultar estoque</h3>
                  <button
                    type="button"
                    onClick={() => setConsultaRapidaOpen(false)}
                    className="w-8 h-8 rounded-xl bg-slate-800 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <input
                  autoFocus
                  value={consultaBusca}
                  onChange={(e) => setConsultaBusca(e.target.value)}
                  placeholder="Modelo, cor, capacidade ou final do IMEI"
                  className="w-full h-11 px-3.5 rounded-2xl bg-slate-950/70 border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                <div className="overflow-y-auto space-y-2 pb-2">
                  {consultaBusca.trim().length < 2 ? (
                    <p className="text-xs text-slate-400 text-center py-6">
                      {MOCK_PRODUTOS.length} itens no estoque. Digite ao menos 2 letras para procurar.
                    </p>
                  ) : consultaAchados.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">
                      Nada no estoque com &ldquo;{consultaBusca.trim()}&rdquo;.
                    </p>
                  ) : (
                    consultaAchados.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-2xl border border-white/10 bg-slate-800/40 p-3 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-white truncate">
                            {a.modelo} {a.capacidade} {a.cor}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {a.bateria !== null ? `Bateria ${a.bateria}% · ` : ''}IMEI final {a.imei.slice(-4)}
                          </p>
                          <p className={`text-[11px] font-bold ${a.cofre ? 'text-cyan-400' : 'text-amber-400'}`}>
                            {a.cofre ? `Está em: ${a.cofre}` : 'Sem cofre definido'}
                          </p>
                        </div>
                        <p className="shrink-0 font-black text-sm text-emerald-400">
                          {formatBRL(a.precoVarejo, hideValues)}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Modal: Metas da Equipe (igual MetasDaEquipe.tsx) */}
          {metasAbertas && (
            <div
              className="absolute inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-end"
              onClick={() => setMetasAbertas(false)}
            >
              <div
                className="relative w-full rounded-t-3xl bg-slate-900/95 border-t border-white/15 p-5 space-y-3"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-extrabold text-white">Metas da equipe · Dez/2026</h3>
                    <p className="text-[11px] text-slate-400">Quanto cada pessoa precisa vender no mês.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMetasAbertas(false)}
                    className="w-8 h-8 rounded-xl bg-slate-800 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-2">
                  {MOCK_METAS_EQUIPE.map((m) => {
                    const pct = Math.min(100, Math.round((m.vendido / m.meta) * 100));
                    return (
                      <div key={m.id} className="rounded-2xl border border-white/10 bg-slate-800/40 p-3 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-white">{m.nome}</span>
                          <span className="font-bold text-blue-300">{pct}%</span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Vendeu {formatBRL(m.vendido, hideValues)} de {formatBRL(m.meta, hideValues)}
                        </p>
                        <div className="h-1.5 rounded-full bg-slate-950/80 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-blue-600 to-emerald-400"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMetasAbertas(false);
                    showToast('Abrir edição das metas em Contador › Equipe');
                  }}
                  className="w-full h-11 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs cursor-pointer"
                >
                  Editar metas da equipe
                </button>
              </div>
            </div>
          )}

          {/* Detail sheet: Venda */}
          {selectedVenda && (
            <div
              className="absolute inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-end"
              onClick={() => setSelectedVenda(null)}
            >
              <div
                className="relative w-full rounded-t-3xl bg-slate-900/95 border-t border-white/15 p-5 space-y-4 overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-white/50 to-transparent opacity-50" />
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-emerald-400 font-extrabold">VENDA #{selectedVenda.id}</p>
                    <h3 className="text-lg font-extrabold text-white leading-snug">{selectedVenda.cliente}</h3>
                    <p className="text-xs text-slate-400">{selectedVenda.modelo}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedVenda(null)}
                    className="w-8 h-8 rounded-xl bg-slate-800 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3">
                    <p className="text-slate-400 font-bold">Valor</p>
                    <p className="text-base font-black text-white mt-0.5">{formatBRL(selectedVenda.valor, hideValues)}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3">
                    <p className="text-slate-400 font-bold">Status recibo</p>
                    <p className="text-base font-black text-emerald-400 mt-0.5">{selectedVenda.status}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      showToast('Notinha + link de assinatura enviado no WhatsApp');
                      setSelectedVenda(null);
                    }}
                    className="h-11 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" /> Enviar Notinha Zap
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      showToast('PDF A4 / Termo de Garantia gerado');
                      setSelectedVenda(null);
                    }}
                    className="h-11 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-blue-400" /> Abrir Recibo PDF
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Detail sheet: OS */}
          {selectedOS && (
            <div
              className="absolute inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-end"
              onClick={() => setSelectedOS(null)}
            >
              <div
                className="relative w-full rounded-t-3xl bg-slate-900/95 border-t border-white/15 p-5 space-y-4 overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-blue-400 font-extrabold">OS #{selectedOS.id}</p>
                    <h3 className="text-lg font-extrabold text-white">{selectedOS.cliente}</h3>
                    <p className="text-xs text-slate-400">
                      {selectedOS.aparelho} · {selectedOS.servico}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedOS(null)}
                    className="w-8 h-8 rounded-xl bg-slate-800 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center justify-between rounded-2xl bg-slate-950/60 border border-white/10 p-3">
                  <div>
                    <p className="text-[11px] text-slate-400">Técnico: {selectedOS.tecnico}</p>
                    <p className="text-base font-black text-white">{formatBRL(selectedOS.valor, hideValues)}</p>
                  </div>
                  <OsStatusBadge status={selectedOS.status} />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    showToast(`Aviso de status enviado para ${selectedOS.telefone}`);
                    setSelectedOS(null);
                  }}
                  className="w-full h-11 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" /> Avisar cliente no WhatsApp
                </button>
              </div>
            </div>
          )}

          {/* Detail sheet: Produto */}
          {selectedProd && (
            <div
              className="absolute inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-end"
              onClick={() => setSelectedProd(null)}
            >
              <div
                className="relative w-full rounded-t-3xl bg-slate-900/95 border-t border-white/15 p-5 space-y-4 overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-cyan-400 font-extrabold">
                      COD. {selectedProd.codigo} · {selectedProd.cofre || 'SEM COFRE'}
                    </p>
                    <h3 className="text-base font-extrabold text-white">
                      {selectedProd.modelo} {selectedProd.capacidade} — {selectedProd.cor}
                    </h3>
                    <button
                      type="button"
                      onClick={() => void copiarImei(selectedProd.imei)}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-cyan-300 cursor-pointer"
                      aria-label="Copiar IMEI"
                    >
                      IMEI: {selectedProd.imei} <Copy className="w-3 h-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedProd(null)}
                    className="w-8 h-8 rounded-xl bg-slate-800 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-2.5">
                    <p className="text-slate-400 text-[10px] font-bold">Varejo</p>
                    <p className="font-black text-white mt-0.5">{formatBRL(selectedProd.precoVarejo, hideValues)}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-2.5">
                    <p className="text-slate-400 text-[10px] font-bold">Atacado</p>
                    <p className="font-black text-blue-400 mt-0.5">{formatBRL(selectedProd.precoAtacado, hideValues)}</p>
                  </div>
                  <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/20 p-2.5">
                    <p className="text-emerald-400 text-[10px] font-bold">Margem est.</p>
                    <p className="font-black text-emerald-300 mt-0.5">
                      {formatBRL(selectedProd.precoVarejo - selectedProd.custo, hideValues)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      showToast('Abrir transferência de cofre para este aparelho');
                      setSelectedProd(null);
                    }}
                    className="h-11 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowRightLeft className="w-4 h-4 text-cyan-400" /> Mover cofre
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProd(null);
                      setActiveTab('vendas');
                      showToast('Aparelho selecionado para nova venda');
                    }}
                    className="h-11 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-blue-600/30 cursor-pointer"
                  >
                    Vender agora <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        </div>
        )}

        {/* Versão antiga ("Como era") lado a lado */}
        {!isWide && (compareMode === 'antigo' || compareMode === 'lado-a-lado') && (
          <div className="w-full flex flex-col items-center gap-2 md:max-w-[412px]">
            {compareMode === 'lado-a-lado' && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/90 border border-white/15 text-slate-300 text-xs font-extrabold mt-4 lg:mt-0">
                Como era (Minha Área atual)
              </span>
            )}
            <MinhaAreaAntigaPreview store={store} />
          </div>
        )}
      </main>
    </div>
  );
}

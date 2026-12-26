'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bike,
  CheckCircle2,
  Camera,
  MapPin,
  MessageCircle,
  Package,
  Repeat,
  ShoppingBag,
  Store,
  UserPlus,
  Copy,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Wallet,
  Clock,
  Navigation,
  ExternalLink,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import {
  ENTREGAS_INICIAIS,
  MOTOBOYS_INICIAIS,
  ROTULO_STATUS,
  formatBRL,
  gerarMsgCliente,
  gerarMsgMotoboy,
  mapsUrl,
  waUrl,
  type EntregaTeste,
  type MotoboyTeste,
  type OrigemAparelho,
} from '@/components/teste-motoboy/types';

type AbaTeste = 'vender' | 'link-motoboy' | 'portal' | 'gestor';

const STORAGE_MOTOBOYS = 'pc_teste_motoboys_v1';
const STORAGE_ENTREGAS = 'pc_teste_entregas_v1';

function horaAgora(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function TesteMotoboyPage() {
  const [aba, setAba] = useState<AbaTeste>('vender');
  const [motoboys, setMotoboys] = useState<MotoboyTeste[]>(MOTOBOYS_INICIAIS);
  const [entregas, setEntregas] = useState<EntregaTeste[]>(ENTREGAS_INICIAIS);
  const [entregaAtivaId, setEntregaAtivaId] = useState<string>(ENTREGAS_INICIAIS[0].id);
  const [toast, setToast] = useState<string | null>(null);
  const toastRef = useRef<number | null>(null);

  // Carrega persistência local após hidratação
  useEffect(() => {
    try {
      const m = window.localStorage.getItem(STORAGE_MOTOBOYS);
      const e = window.localStorage.getItem(STORAGE_ENTREGAS);
      if (m) setMotoboys(JSON.parse(m));
      if (e) {
        const parsed = JSON.parse(e) as EntregaTeste[];
        if (parsed.length > 0) {
          setEntregas(parsed);
          setEntregaAtivaId(parsed[0].id);
        }
      }
    } catch {
      // ignora erro
    }
    return () => {
      if (toastRef.current !== null) window.clearTimeout(toastRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_MOTOBOYS, JSON.stringify(motoboys));
      window.localStorage.setItem(STORAGE_ENTREGAS, JSON.stringify(entregas));
    } catch {
      // ignora erro
    }
  }, [motoboys, entregas]);

  const notify = (msg: string) => {
    setToast(msg);
    if (toastRef.current !== null) window.clearTimeout(toastRef.current);
    toastRef.current = window.setTimeout(() => setToast(null), 2600);
  };

  // ==================== ESTADO: LANÇAR VENDA ====================
  const [clienteNome, setClienteNome] = useState('Ana Paula Mendes');
  const [clienteTelefone, setClienteTelefone] = useState('31995556677');
  const [enderecoEntrega, setEnderecoEntrega] = useState('Rua Rio Negro, 520 - Brasileia, Betim/MG');
  const [referenciaEntrega, setReferenciaEntrega] = useState('Casa de esquina, portão branco');
  const [aparelhoDescricao, setAparelhoDescricao] = useState('iPhone 16 Pro 256GB Titânio Preto');
  const [valorVenda, setValorVenda] = useState('6890');
  const [origem, setOrigem] = useState<OrigemAparelho>('fornecedor');
  const [imeiEstoque, setImeiEstoque] = useState('359104829104811');
  const [fornecedorNome, setFornecedorNome] = useState('Fornecedor Centro BH');
  const [fornecedorEndereco, setFornecedorEndereco] = useState('Av. Afonso Pena, 950 - Centro, BH/MG');
  const [fornecedorTelefone, setFornecedorTelefone] = useState('31993334455');
  const [motoboyId, setMotoboyId] = useState('moto-1');
  const [valorCorrida, setValorCorrida] = useState('35');
  const [temUpgrade, setTemUpgrade] = useState(true);
  const [upgradeModelo, setUpgradeModelo] = useState('iPhone 13 128GB Azul');
  const [ultimaCriada, setUltimaCriada] = useState<EntregaTeste | null>(null);

  // Cadastro rápido de novo motoboy inline
  const [novoMotoOpen, setNovoMotoOpen] = useState(false);
  const [nmNome, setNmNome] = useState('');
  const [nmTel, setNmTel] = useState('');
  const [nmPin, setNmPin] = useState('0000');
  const [nmTaxa, setNmTaxa] = useState('25');

  // ==================== ESTADO: PORTAL LOGIN DO MOTOBOY ====================
  const [loginTel, setLoginTel] = useState('31999112233');
  const [loginPin, setLoginPin] = useState('1234');
  const [motoboyLogadoId, setMotoboyLogadoId] = useState<string | null>(null);

  const entregaAtiva = useMemo(
    () => entregas.find((e) => e.id === entregaAtivaId) ?? entregas[0],
    [entregas, entregaAtivaId]
  );

  const motoboyNome = (id: string) => motoboys.find((m) => m.id === id)?.nome || 'Não atribuído';

  const cadastrarNovoMotoboy = () => {
    if (!nmNome.trim() || nmTel.replace(/\D/g, '').length < 10) {
      notify('Informe nome e WhatsApp com DDD do motoboy.');
      return;
    }
    const novo: MotoboyTeste = {
      id: `moto-${Date.now()}`,
      nome: nmNome.trim(),
      telefone: nmTel.replace(/\D/g, ''),
      pin: nmPin.trim() || '1234',
      veiculo: 'Moto',
      placa: '—',
      taxaPadrao: Number(nmTaxa) || 25,
      chavePix: nmTel.replace(/\D/g, ''),
    };
    setMotoboys((prev) => [...prev, novo]);
    setMotoboyId(novo.id);
    setValorCorrida(String(novo.taxaPadrao));
    setNovoMotoOpen(false);
    setNmNome('');
    setNmTel('');
    notify(`Motoboy ${novo.nome} cadastrado e selecionado!`);
  };

  const lancarVendaComEntrega = () => {
    if (!clienteNome.trim() || !enderecoEntrega.trim() || !aparelhoDescricao.trim()) {
      notify('Preencha cliente, aparelho e endereço de entrega.');
      return;
    }
    const num = String(4822 + entregas.length);
    const token = `pc-${Math.random().toString(36).slice(2, 8)}`;
    const agora = horaAgora();
    const nova: EntregaTeste = {
      id: `ent-${Date.now()}`,
      token,
      vendaNumero: num,
      clienteNome: clienteNome.trim(),
      clienteTelefone: clienteTelefone.replace(/\D/g, ''),
      enderecoEntrega: enderecoEntrega.trim(),
      referenciaEntrega: referenciaEntrega.trim(),
      aparelhoDescricao: aparelhoDescricao.trim(),
      valorVenda: Number(valorVenda) || 0,
      origemAparelho: origem,
      imeiVenda: origem === 'estoque' ? imeiEstoque.trim() : '',
      fornecedorNome: origem === 'fornecedor' ? fornecedorNome.trim() : '',
      fornecedorEndereco: origem === 'fornecedor' ? fornecedorEndereco.trim() : '',
      fornecedorTelefone: origem === 'fornecedor' ? fornecedorTelefone.replace(/\D/g, '') : '',
      fotoRetirada: null,
      fotoComprovante: null,
      temUpgrade,
      upgradeDados: {
        modelo: temUpgrade ? upgradeModelo.trim() : '',
        capacidade: '',
        cor: '',
        imei: '',
        bateria: '',
        estado: 'A conferir pelo motoboy',
        observacoes: '',
        fotos: [],
        enviadoParaFila: false,
      },
      motoboyId,
      valorCorrida: Number(valorCorrida) || 0,
      statusPagamentoCorrida: 'pendente',
      status: 'aguardando_retirada',
      criadoEm: `Hoje ${agora}`,
      eventos: [
        {
          id: `ev-${Date.now()}-1`,
          acao: `Venda #${num} lançada (${origem === 'fornecedor' ? 'Fornecedor' : 'Estoque'}${temUpgrade ? ' + Upgrade' : ''})`,
          autor: 'Vendedor',
          em: agora,
        },
        {
          id: `ev-${Date.now()}-2`,
          acao: `WhatsApp enviado p/ cliente (notinha) e motoboy (${motoboyNome(motoboyId)})`,
          autor: 'Sistema',
          em: agora,
        },
      ],
    };
    setEntregas((prev) => [nova, ...prev]);
    setEntregaAtivaId(nova.id);
    setUltimaCriada(nova);
    notify(`Venda #${num} lançada! Link único gerado para ${motoboyNome(motoboyId)}.`);
  };

  const atualizarEntrega = (id: string, fn: (e: EntregaTeste) => EntregaTeste) => {
    setEntregas((prev) => prev.map((e) => (e.id === id ? fn(e) : e)));
  };

  const lerFotoDataUrl = (file: File, cb: (url: string) => void) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') cb(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const fazerLoginMotoboy = () => {
    const tel = loginTel.replace(/\D/g, '');
    const achado = motoboys.find((m) => m.telefone.replace(/\D/g, '') === tel && m.pin === loginPin.trim());
    if (!achado) {
      notify('Telefone ou PIN inválidos. Confira a lista de teste abaixo.');
      return;
    }
    setMotoboyLogadoId(achado.id);
    notify(`Bem-vindo, ${achado.nome}!`);
  };

  const resetarDemo = () => {
    setMotoboys(MOTOBOYS_INICIAIS);
    setEntregas(ENTREGAS_INICIAIS);
    setEntregaAtivaId(ENTREGAS_INICIAIS[0].id);
    setUltimaCriada(null);
    setMotoboyLogadoId(null);
    window.localStorage.removeItem(STORAGE_MOTOBOYS);
    window.localStorage.removeItem(STORAGE_ENTREGAS);
    notify('Dados de teste restaurados.');
  };

  const copiar = async (texto: string, label: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      notify(`${label} copiado!`);
    } catch {
      notify('Não foi possível copiar automaticamente.');
    }
  };

  const motoboyLogado = motoboys.find((m) => m.id === motoboyLogadoId) || null;
  const entregasDoLogado = useMemo(
    () => (motoboyLogadoId ? entregas.filter((e) => e.motoboyId === motoboyLogadoId) : []),
    [entregas, motoboyLogadoId]
  );

  return (
    <div
      className="min-h-screen w-full text-white pb-16"
      style={{
        backgroundColor: '#020617',
        backgroundImage:
          'radial-gradient(at 0% 0%, rgba(51,65,85,0.45) 0px, transparent 50%), radial-gradient(at 100% 0%, rgba(30,27,75,0.7) 0px, transparent 50%), radial-gradient(at 100% 100%, rgba(49,46,129,0.5) 0px, transparent 50%)',
      }}
    >
      {/* Toast */}
      {toast && (
        <div className="fixed top-4 left-4 right-4 z-50 flex justify-center pointer-events-none">
          <div className="px-4 py-2.5 rounded-2xl bg-slate-900/95 border border-cyan-500/40 text-xs font-bold text-white shadow-2xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {toast}
          </div>
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/85 backdrop-blur-xl px-4 py-3">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/30 shrink-0">
              <Bike className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold text-white truncate">
                Teste Funcional — Vendas × Motoboy
              </h1>
              <p className="text-[11px] text-slate-400 truncate">
                Rota isolada (<code className="text-cyan-400">/teste-motoboy</code>) · salva no navegador (localStorage)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetarDemo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-white/10 text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restaurar demo
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-3.5 sm:px-6 pt-5 space-y-5">
        {/* Navegação das 4 etapas */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {([
            { id: 'vender', label: '1. Lançar Venda', icon: ShoppingBag },
            { id: 'link-motoboy', label: '2. Link Motoboy', icon: Navigation },
            { id: 'portal', label: '3. Login Motoboy', icon: Bike },
            { id: 'gestor', label: '4. Visão Gestor', icon: ShieldCheck },
          ] as const).map((t) => {
            const Icon = t.icon;
            const ativo = aba === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setAba(t.id)}
                className={`flex items-center justify-center gap-1.5 h-11 px-2.5 rounded-2xl text-xs font-bold border transition-all cursor-pointer ${
                  ativo
                    ? 'bg-blue-600 text-white border-blue-400/50 shadow-lg shadow-blue-600/30'
                    : 'bg-slate-900/60 text-slate-300 border-white/10 hover:bg-slate-800/80'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* ==================== ABA 1: LANÇAR VENDA ==================== */}
        {aba === 'vender' && (
          <div className="space-y-4">
            <div className="rounded-3xl bg-slate-900/60 backdrop-blur-xl border border-white/10 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-400" /> Nova Venda com Entrega
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Minha Área
                </span>
              </div>

              {/* Origem do aparelho */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  De onde sai o aparelho vendido?
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOrigem('estoque')}
                    className={`h-11 rounded-2xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                      origem === 'estoque'
                        ? 'bg-cyan-600/20 text-cyan-200 border-cyan-500/50'
                        : 'bg-slate-950/60 text-slate-400 border-white/10'
                    }`}
                  >
                    <Package className="w-4 h-4" /> Estoque da loja
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrigem('fornecedor')}
                    className={`h-11 rounded-2xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                      origem === 'fornecedor'
                        ? 'bg-amber-500/20 text-amber-200 border-amber-500/50'
                        : 'bg-slate-950/60 text-slate-400 border-white/10'
                    }`}
                  >
                    <Store className="w-4 h-4" /> Retirar em Fornecedor
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-400 block mb-1">Aparelho vendido</label>
                  <input
                    value={aparelhoDescricao}
                    onChange={(e) => setAparelhoDescricao(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-400 block mb-1">Valor da venda (R$)</label>
                  <input
                    value={valorVenda}
                    onChange={(e) => setValorVenda(e.target.value)}
                    inputMode="decimal"
                    className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white"
                  />
                </div>
              </div>

              {origem === 'estoque' ? (
                <div>
                  <label className="text-[11px] font-bold text-cyan-300 block mb-1">IMEI (já vem do estoque)</label>
                  <input
                    value={imeiEstoque}
                    onChange={(e) => setImeiEstoque(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-cyan-500/30 text-sm font-mono text-white"
                  />
                </div>
              ) : (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-2.5">
                  <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Parada 1 — Dados do fornecedor (o motoboy preenche o IMEI na hora!)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      value={fornecedorNome}
                      onChange={(e) => setFornecedorNome(e.target.value)}
                      placeholder="Nome do fornecedor"
                      className="h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
                    />
                    <input
                      value={fornecedorTelefone}
                      onChange={(e) => setFornecedorTelefone(e.target.value)}
                      placeholder="WhatsApp fornecedor"
                      className="h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
                    />
                  </div>
                  <input
                    value={fornecedorEndereco}
                    onChange={(e) => setFornecedorEndereco(e.target.value)}
                    placeholder="Endereço de retirada do fornecedor"
                    className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
                  />
                </div>
              )}

              {/* Cliente & Endereço */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/10">
                <div>
                  <label className="text-[11px] font-bold text-slate-400 block mb-1">Cliente</label>
                  <input
                    value={clienteNome}
                    onChange={(e) => setClienteNome(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-400 block mb-1">WhatsApp do cliente</label>
                  <input
                    value={clienteTelefone}
                    onChange={(e) => setClienteTelefone(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold text-slate-400 block mb-1">Endereço de entrega</label>
                  <input
                    value={enderecoEntrega}
                    onChange={(e) => setEnderecoEntrega(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold text-slate-400 block mb-1">Referência (opcional)</label>
                  <input
                    value={referenciaEntrega}
                    onChange={(e) => setReferenciaEntrega(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white"
                  />
                </div>
              </div>

              {/* Motoboy & Corrida */}
              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Motoboy e valor da corrida
                  </label>
                  <button
                    type="button"
                    onClick={() => setNovoMotoOpen((v) => !v)}
                    className="text-xs font-bold text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Novo motoboy
                  </button>
                </div>

                {novoMotoOpen && (
                  <div className="rounded-2xl bg-slate-950/70 border border-cyan-500/30 p-3 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={nmNome}
                        onChange={(e) => setNmNome(e.target.value)}
                        placeholder="Nome"
                        className="h-9 px-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
                      />
                      <input
                        value={nmTel}
                        onChange={(e) => setNmTel(e.target.value)}
                        placeholder="WhatsApp c/ DDD"
                        className="h-9 px-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
                      />
                      <input
                        value={nmPin}
                        onChange={(e) => setNmPin(e.target.value)}
                        placeholder="PIN login (4 díg.)"
                        className="h-9 px-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
                      />
                      <input
                        value={nmTaxa}
                        onChange={(e) => setNmTaxa(e.target.value)}
                        placeholder="Taxa padrão R$"
                        className="h-9 px-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={cadastrarNovoMotoboy}
                      className="w-full h-9 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white cursor-pointer"
                    >
                      Cadastrar e selecionar
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={motoboyId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setMotoboyId(id);
                      const m = motoboys.find((x) => x.id === id);
                      if (m) setValorCorrida(String(m.taxaPadrao));
                    }}
                    className="sm:col-span-2 h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white"
                  >
                    {motoboys.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nome} ({m.telefone}) — padrão {formatBRL(m.taxaPadrao)}
                      </option>
                    ))}
                  </select>
                  <input
                    value={valorCorrida}
                    onChange={(e) => setValorCorrida(e.target.value)}
                    placeholder="Corrida R$"
                    inputMode="decimal"
                    className="h-10 px-3 rounded-xl bg-slate-950/70 border border-emerald-500/30 text-sm font-bold text-emerald-300"
                  />
                </div>
              </div>

              {/* Upgrade na entrega */}
              <div className="rounded-2xl bg-slate-950/50 border border-white/10 p-3 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={temUpgrade}
                    onChange={(e) => setTemUpgrade(e.target.checked)}
                    className="w-4 h-4 accent-blue-500"
                  />
                  <Repeat className="w-4 h-4 text-amber-400" />
                  Tem aparelho de Upgrade / Troca para o motoboy recolher
                </label>
                {temUpgrade && (
                  <input
                    value={upgradeModelo}
                    onChange={(e) => setUpgradeModelo(e.target.value)}
                    placeholder="Modelo previsto (ex: iPhone 13 128GB Azul)"
                    className="w-full h-9 px-3 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
                  />
                )}
              </div>

              <button
                type="button"
                onClick={lancarVendaComEntrega}
                className="w-full h-12 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 text-white font-extrabold text-sm shadow-lg shadow-emerald-600/30 cursor-pointer"
              >
                Lançar venda e disparar notificações
              </button>
            </div>

            {/* Resultado imediato: Mensagens WhatsApp geradas */}
            {ultimaCriada && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-2xl bg-slate-900/70 border border-cyan-500/30 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-cyan-300 flex items-center gap-1.5">
                      <Bike className="w-4 h-4" /> WhatsApp p/ Motoboy
                    </span>
                    <button
                      type="button"
                      onClick={() => copiar(gerarMsgMotoboy(ultimaCriada), 'Mensagem do motoboy')}
                      className="text-[11px] font-bold text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copiar
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap text-[11px] text-slate-200 bg-slate-950/70 rounded-xl p-3 border border-white/5 font-sans leading-relaxed">
                    {gerarMsgMotoboy(ultimaCriada)}
                  </pre>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAba('link-motoboy')}
                      className="flex-1 h-9 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white cursor-pointer"
                    >
                      Abrir link do motoboy →
                    </button>
                    <a
                      href={waUrl(
                        motoboys.find((m) => m.id === ultimaCriada.motoboyId)?.telefone || '',
                        gerarMsgMotoboy(ultimaCriada)
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> WA
                    </a>
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-900/70 border border-emerald-500/30 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-emerald-300 flex items-center gap-1.5">
                      <MessageCircle className="w-4 h-4" /> WhatsApp p/ Cliente (Notinha)
                    </span>
                    <button
                      type="button"
                      onClick={() => copiar(gerarMsgCliente(ultimaCriada), 'Mensagem do cliente')}
                      className="text-[11px] font-bold text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copiar
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap text-[11px] text-slate-200 bg-slate-950/70 rounded-xl p-3 border border-white/5 font-sans leading-relaxed">
                    {gerarMsgCliente(ultimaCriada)}
                  </pre>
                  <a
                    href={waUrl(ultimaCriada.clienteTelefone, gerarMsgCliente(ultimaCriada))}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-9 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Testar abertura no WhatsApp
                  </a>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== ABA 2: LINK ÚNICO DO MOTOBOY (/entrega/[token]) ==================== */}
        {aba === 'link-motoboy' && entregaAtiva && (
          <div className="space-y-4 max-w-md mx-auto">
            {/* Seletor rápido de entrega para testar */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {entregas.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setEntregaAtivaId(e.id)}
                  className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer ${
                    e.id === entregaAtiva.id
                      ? 'bg-cyan-600 text-white border-cyan-400'
                      : 'bg-slate-900/70 text-slate-400 border-white/10'
                  }`}
                >
                  #{e.vendaNumero} · {e.origemAparelho === 'fornecedor' ? 'Fornec.' : 'Estoque'}
                </button>
              ))}
            </div>

            {/* Simulação mobile do /entrega/[token] */}
            <div className="rounded-[32px] border border-white/15 bg-slate-900/80 backdrop-blur-2xl shadow-2xl overflow-hidden">
              <div className="px-4 py-3.5 bg-slate-950/80 border-b border-white/10 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-mono text-cyan-400">/entrega/{entregaAtiva.token}</p>
                  <h2 className="text-base font-extrabold text-white">Venda #{entregaAtiva.vendaNumero}</h2>
                </div>
                <div className="text-right">
                  <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${ROTULO_STATUS[entregaAtiva.status].cls}`}>
                    {ROTULO_STATUS[entregaAtiva.status].label}
                  </span>
                  <p className="text-xs font-black text-emerald-400 mt-0.5">{formatBRL(entregaAtiva.valorCorrida)}</p>
                </div>
              </div>

              <div className="p-4 space-y-4">
                {/* PARADA 1: FORNECEDOR */}
                {entregaAtiva.origemAparelho === 'fornecedor' && (
                  <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-amber-300">Parada 1 · Fornecedor</p>
                        <p className="text-sm font-bold text-white">{entregaAtiva.fornecedorNome}</p>
                        <p className="text-xs text-slate-300">{entregaAtiva.fornecedorEndereco}</p>
                      </div>
                      <a
                        href={mapsUrl(entregaAtiva.fornecedorEndereco)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0"
                        aria-label="Abrir fornecedor no mapa"
                      >
                        <MapPin className="w-4 h-4" />
                      </a>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-amber-500/20">
                      <label className="text-[11px] font-bold text-amber-200 block">
                        IMEI do aparelho retirado (obrigatório)
                      </label>
                      <input
                        value={entregaAtiva.imeiVenda}
                        onChange={(ev) =>
                          atualizarEntrega(entregaAtiva.id, (cur) => ({ ...cur, imeiVenda: ev.target.value }))
                        }
                        placeholder="Digite ou escaneie os 15 dígitos"
                        className="w-full h-10 px-3 rounded-xl bg-slate-950/80 border border-amber-500/40 text-sm font-mono text-white"
                      />
                      <label className="flex items-center justify-center gap-1.5 h-10 rounded-xl bg-slate-950/70 border border-dashed border-amber-400/50 text-xs font-bold text-amber-200 cursor-pointer">
                        <Camera className="w-4 h-4" />
                        {entregaAtiva.fotoRetirada ? 'Trocar foto da retirada' : 'Tirar foto do aparelho/etiqueta'}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          onChange={(ev) => {
                            const f = ev.target.files?.[0];
                            if (!f) return;
                            lerFotoDataUrl(f, (url) => {
                              atualizarEntrega(entregaAtiva.id, (cur) => ({
                                ...cur,
                                fotoRetirada: url,
                                eventos: [
                                  ...cur.eventos,
                                  { id: `ev-${Date.now()}`, acao: 'Foto da retirada anexada', autor: motoboyNome(cur.motoboyId), em: horaAgora() },
                                ],
                              }));
                              notify('Foto da retirada salva!');
                            });
                          }}
                        />
                      </label>
                      {entregaAtiva.fotoRetirada && (
                        <img
                          src={entregaAtiva.fotoRetirada}
                          alt="Foto da retirada"
                          className="w-full h-28 object-cover rounded-xl border border-white/10"
                        />
                      )}
                      {entregaAtiva.status === 'aguardando_retirada' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (entregaAtiva.imeiVenda.replace(/\D/g, '').length < 8) {
                              notify('Informe o IMEI do aparelho retirado primeiro.');
                              return;
                            }
                            atualizarEntrega(entregaAtiva.id, (cur) => ({
                              ...cur,
                              status: 'retirado_fornecedor',
                              eventos: [
                                ...cur.eventos,
                                {
                                  id: `ev-${Date.now()}`,
                                  acao: `Retirado no fornecedor (IMEI ${cur.imeiVenda})`,
                                  autor: motoboyNome(cur.motoboyId),
                                  em: horaAgora(),
                                },
                              ],
                            }));
                            notify('Retirada no fornecedor registrada!');
                          }}
                          className="w-full h-10 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                        >
                          Confirmar retirada no fornecedor
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* VENDA COMUM (IMEI já preenchido) */}
                {entregaAtiva.origemAparelho === 'estoque' && (
                  <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 p-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-cyan-300">Aparelho do estoque</p>
                      <p className="text-xs font-bold text-white">{entregaAtiva.aparelhoDescricao}</p>
                      <p className="text-xs font-mono text-cyan-200 mt-0.5">IMEI: {entregaAtiva.imeiVenda}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copiar(entregaAtiva.imeiVenda, 'IMEI')}
                      className="p-2 rounded-xl bg-cyan-500/20 text-cyan-200 cursor-pointer"
                      aria-label="Copiar IMEI"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* PARADA 2: CLIENTE */}
                <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-3.5 space-y-2">
                  <p className="text-[10px] font-extrabold uppercase text-blue-300">
                    {entregaAtiva.origemAparelho === 'fornecedor' ? 'Parada 2 · Entregar ao cliente' : 'Destino · Cliente'}
                  </p>
                  <p className="text-sm font-bold text-white">{entregaAtiva.clienteNome}</p>
                  <p className="text-xs text-slate-300">{entregaAtiva.enderecoEntrega}</p>
                  {entregaAtiva.referenciaEntrega && (
                    <p className="text-[11px] text-slate-400">Ref.: {entregaAtiva.referenciaEntrega}</p>
                  )}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <a
                      href={mapsUrl(entregaAtiva.enderecoEntrega)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 rounded-xl bg-blue-600/20 border border-blue-500/30 text-blue-200 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <MapPin className="w-3.5 h-3.5" /> Abrir Mapa
                    </a>
                    <a
                      href={waUrl(entregaAtiva.clienteTelefone, `Olá! Estou a caminho com sua entrega da loja.`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                    </a>
                  </div>
                </div>

                {/* UPGRADE / TROCA */}
                {entregaAtiva.temUpgrade && (
                  <div className="rounded-2xl border border-violet-500/35 bg-violet-500/10 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-extrabold text-violet-200 flex items-center gap-1.5">
                        <Repeat className="w-4 h-4" /> Aparelho de Upgrade / Troca
                      </p>
                      {entregaAtiva.upgradeDados.enviadoParaFila && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                          Na fila!
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={entregaAtiva.upgradeDados.modelo}
                        onChange={(ev) =>
                          atualizarEntrega(entregaAtiva.id, (cur) => ({
                            ...cur,
                            upgradeDados: { ...cur.upgradeDados, modelo: ev.target.value },
                          }))
                        }
                        placeholder="Modelo"
                        className="h-9 px-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
                      />
                      <input
                        value={entregaAtiva.upgradeDados.bateria}
                        onChange={(ev) =>
                          atualizarEntrega(entregaAtiva.id, (cur) => ({
                            ...cur,
                            upgradeDados: { ...cur.upgradeDados, bateria: ev.target.value },
                          }))
                        }
                        placeholder="Bateria %"
                        className="h-9 px-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
                      />
                    </div>
                    <input
                      value={entregaAtiva.upgradeDados.imei}
                      onChange={(ev) =>
                        atualizarEntrega(entregaAtiva.id, (cur) => ({
                          ...cur,
                          upgradeDados: { ...cur.upgradeDados, imei: ev.target.value },
                        }))
                      }
                      placeholder="IMEI do aparelho de troca"
                      className="w-full h-9 px-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-xs font-mono text-white"
                    />
                    <input
                      value={entregaAtiva.upgradeDados.estado}
                      onChange={(ev) =>
                        atualizarEntrega(entregaAtiva.id, (cur) => ({
                          ...cur,
                          upgradeDados: { ...cur.upgradeDados, estado: ev.target.value },
                        }))
                      }
                      placeholder="Estado físico (ex: tela ok, detalhe na lateral)"
                      className="w-full h-9 px-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
                    />
                    <label className="flex items-center justify-center gap-1.5 h-9 rounded-xl bg-slate-950/70 border border-dashed border-violet-400/50 text-xs font-bold text-violet-200 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" /> Adicionar foto do upgrade
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(ev) => {
                          const f = ev.target.files?.[0];
                          if (!f) return;
                          lerFotoDataUrl(f, (url) => {
                            atualizarEntrega(entregaAtiva.id, (cur) => ({
                              ...cur,
                              upgradeDados: {
                                ...cur.upgradeDados,
                                fotos: [...cur.upgradeDados.fotos, url],
                              },
                            }));
                            notify('Foto do upgrade adicionada!');
                          });
                        }}
                      />
                    </label>
                    {entregaAtiva.upgradeDados.fotos.length > 0 && (
                      <div className="grid grid-cols-3 gap-1.5">
                        {entregaAtiva.upgradeDados.fotos.map((src, i) => (
                          <img key={i} src={src} alt={`Upgrade ${i + 1}`} className="h-16 w-full object-cover rounded-lg" />
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!entregaAtiva.upgradeDados.modelo.trim()) {
                          notify('Informe o modelo do upgrade.');
                          return;
                        }
                        atualizarEntrega(entregaAtiva.id, (cur) => ({
                          ...cur,
                          upgradeDados: { ...cur.upgradeDados, enviadoParaFila: true },
                          eventos: [
                            ...cur.eventos,
                            {
                              id: `ev-${Date.now()}`,
                              acao: `Upgrade (${cur.upgradeDados.modelo}) enviado para fila_upgrades`,
                              autor: motoboyNome(cur.motoboyId),
                              em: horaAgora(),
                            },
                          ],
                        }));
                        notify('Upgrade registrado e enviado para a fila do gestor!');
                      }}
                      className="w-full h-9 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
                    >
                      Enviar Upgrade p/ Fila da Loja
                    </button>
                  </div>
                )}

                {/* Botões de progresso */}
                {entregaAtiva.status !== 'entregue' && (
                  <div className="space-y-2 pt-1">
                    {entregaAtiva.status !== 'em_rota' && (
                      <button
                        type="button"
                        onClick={() => {
                          atualizarEntrega(entregaAtiva.id, (cur) => ({
                            ...cur,
                            status: 'em_rota',
                            eventos: [
                              ...cur.eventos,
                              { id: `ev-${Date.now()}`, acao: 'Saiu em rota para o cliente', autor: motoboyNome(cur.motoboyId), em: horaAgora() },
                            ],
                          }));
                          notify('Status atualizado: Em rota!');
                        }}
                        className="w-full h-11 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-extrabold cursor-pointer"
                      >
                        Iniciar entrega (Em rota)
                      </button>
                    )}
                    <label className="flex items-center justify-center gap-1.5 h-9 rounded-xl bg-slate-950/70 border border-dashed border-emerald-400/40 text-xs font-bold text-emerald-300 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" />
                      {entregaAtiva.fotoComprovante ? 'Trocar comprovante' : 'Foto do comprovante / termo (opcional)'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(ev) => {
                          const f = ev.target.files?.[0];
                          if (!f) return;
                          lerFotoDataUrl(f, (url) => {
                            atualizarEntrega(entregaAtiva.id, (cur) => ({ ...cur, fotoComprovante: url }));
                            notify('Comprovante anexado!');
                          });
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        atualizarEntrega(entregaAtiva.id, (cur) => ({
                          ...cur,
                          status: 'entregue',
                          eventos: [
                            ...cur.eventos,
                            { id: `ev-${Date.now()}`, acao: 'Entrega confirmada e concluída!', autor: motoboyNome(cur.motoboyId), em: horaAgora() },
                          ],
                        }));
                        notify('Entrega concluída! Corrida liberada no painel do motoboy.');
                      }}
                      className="w-full h-11 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 text-white text-xs font-extrabold cursor-pointer"
                    >
                      Confirmar entrega concluída
                    </button>
                  </div>
                )}

                {/* Timeline */}
                <div className="pt-3 border-t border-white/10 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Histórico da entrega</p>
                  {entregaAtiva.eventos.map((ev) => (
                    <div key={ev.id} className="text-[11px] flex items-start gap-2 text-slate-300">
                      <Clock className="w-3 h-3 text-cyan-400 mt-0.5 shrink-0" />
                      <span>
                        <strong className="text-white">{ev.em}</strong> · {ev.acao} <span className="text-slate-500">({ev.autor})</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== ABA 3: PORTAL / LOGIN DO MOTOBOY ==================== */}
        {aba === 'portal' && (
          <div className="max-w-md mx-auto space-y-4">
            {!motoboyLogado ? (
              <div className="rounded-3xl bg-slate-900/70 backdrop-blur-xl border border-white/10 p-5 space-y-4">
                <div className="text-center space-y-1">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-300">
                    <Bike className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg font-extrabold text-white">Portal do Motoboy</h2>
                  <p className="text-xs text-slate-400">Acesso vinculado à loja para acompanhar entregas e ganhos.</p>
                </div>

                <div className="space-y-2.5">
                  <input
                    value={loginTel}
                    onChange={(e) => setLoginTel(e.target.value)}
                    placeholder="WhatsApp (só números)"
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white"
                  />
                  <input
                    value={loginPin}
                    onChange={(e) => setLoginPin(e.target.value)}
                    placeholder="PIN de acesso"
                    type="password"
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={fazerLoginMotoboy}
                    className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-extrabold text-white cursor-pointer"
                  >
                    Entrar no meu painel
                  </button>
                </div>

                <div className="rounded-xl bg-slate-950/50 border border-white/5 p-3 text-[11px] text-slate-400 space-y-1">
                  <p className="font-bold text-slate-300">Contas de teste disponíveis:</p>
                  {motoboys.map((m) => (
                    <p key={m.id}>
                      • {m.nome}: <code className="text-cyan-300">{m.telefone}</code> / PIN{' '}
                      <code className="text-cyan-300">{m.pin}</code>
                    </p>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-3xl bg-slate-900/70 border border-white/10 p-4 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-cyan-400 font-bold">Motoboy conectado</p>
                    <h2 className="text-lg font-extrabold text-white">{motoboyLogado.nome}</h2>
                    <p className="text-[11px] text-slate-400">
                      {motoboyLogado.veiculo} · Pix: {motoboyLogado.chavePix}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMotoboyLogadoId(null)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-xs font-bold text-slate-300 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sair
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-2xl bg-slate-900/70 border border-white/10 p-3">
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Entregas</p>
                    <p className="text-xl font-black text-white mt-0.5">{entregasDoLogado.length}</p>
                  </div>
                  <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3">
                    <p className="text-[10px] font-bold text-amber-300 uppercase">A receber</p>
                    <p className="text-sm sm:text-base font-black text-amber-300 mt-1">
                      {formatBRL(
                        entregasDoLogado
                          .filter((e) => e.statusPagamentoCorrida === 'pendente')
                          .reduce((a, e) => a + e.valorCorrida, 0)
                      )}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-3">
                    <p className="text-[10px] font-bold text-emerald-300 uppercase">Recebido</p>
                    <p className="text-sm sm:text-base font-black text-emerald-300 mt-1">
                      {formatBRL(
                        entregasDoLogado
                          .filter((e) => e.statusPagamentoCorrida === 'pago')
                          .reduce((a, e) => a + e.valorCorrida, 0)
                      )}
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {entregasDoLogado.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => {
                        setEntregaAtivaId(e.id);
                        setAba('link-motoboy');
                      }}
                      className="w-full text-left rounded-2xl bg-slate-900/65 hover:bg-slate-800/80 border border-white/10 p-3.5 space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-white">
                          #{e.vendaNumero} · {e.clienteNome}
                        </span>
                        <span className="text-xs font-black text-emerald-300">{formatBRL(e.valorCorrida)}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">{e.enderecoEntrega}</p>
                      <div className="flex items-center justify-between pt-1">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${ROTULO_STATUS[e.status].cls}`}>
                          {ROTULO_STATUS[e.status].label}
                        </span>
                        <span
                          className={`text-[10px] font-bold ${
                            e.statusPagamentoCorrida === 'pago' ? 'text-emerald-400' : 'text-amber-300'
                          }`}
                        >
                          Corrida: {e.statusPagamentoCorrida === 'pago' ? 'Paga' : 'Pendente'}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== ABA 4: VISÃO GESTOR (MINHA ÁREA) ==================== */}
        {aba === 'gestor' && (
          <div className="space-y-4">
            <div className="rounded-3xl bg-slate-900/60 border border-white/10 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-400" /> Entregas da Loja
                </h2>
                <span className="text-xs font-bold text-cyan-300">{entregas.length} entregas</span>
              </div>

              <div className="space-y-2.5">
                {entregas.map((e) => (
                  <div
                    key={e.id}
                    className="rounded-2xl bg-slate-950/60 border border-white/10 p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-white">
                          Venda #{e.vendaNumero} — {e.clienteNome}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {e.aparelhoDescricao} · Motoboy: <strong className="text-white">{motoboyNome(e.motoboyId)}</strong>
                        </p>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${ROTULO_STATUS[e.status].cls}`}>
                        {ROTULO_STATUS[e.status].label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                      <span>IMEI venda: <strong className="font-mono text-cyan-300">{e.imeiVenda || 'Aguardando motoboy'}</strong></span>
                      {e.upgradeDados.enviadoParaFila && (
                        <span className="px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300 font-bold">
                          Upgrade na fila: {e.upgradeDados.modelo}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <span className="text-xs font-black text-emerald-300">
                        Corrida: {formatBRL(e.valorCorrida)} ({e.statusPagamentoCorrida})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEntregaAtivaId(e.id);
                            setAba('link-motoboy');
                          }}
                          className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-200 cursor-pointer"
                        >
                          Ver link
                        </button>
                        {e.statusPagamentoCorrida === 'pendente' && (
                          <button
                            type="button"
                            onClick={() => {
                              atualizarEntrega(e.id, (cur) => ({ ...cur, statusPagamentoCorrida: 'pago' }));
                              notify(`Corrida de ${motoboyNome(e.motoboyId)} marcada como PAGA!`);
                            }}
                            className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-bold text-white cursor-pointer"
                          >
                            Marcar paga
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import { MessageCircle, Search, Smartphone, ShieldCheck, Sparkles, Wrench, ArrowUpDown } from 'lucide-react';

interface VitrineItem {
  id: string;
  marca: string;
  modelo: string;
  capacidade: string;
  cor: string;
  condicao: string;
  saudeBateria: string;
  preco: number;
  categoria?: string;
  parcelasDestaque?: number | null;
  valorParcelaDestaque?: number | null;
}

type OrdenacaoVitrine = 'padrao' | 'menor_preco' | 'maior_preco';

const formatBRL = (v: number) =>
  (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function LinkNaBioVitrinePage() {
  const [lojaNome, setLojaNome] = useState('PhoneCenter');
  const [whatsappNum, setWhatsappNum] = useState('');
  const [busca, setBusca] = useState('');
  const [condicao, setCondicao] = useState('');
  const [marcaFiltro, setMarcaFiltro] = useState('');
  const [ordenacao, setOrdenacao] = useState<OrdenacaoVitrine>('padrao');
  const [itens, setItens] = useState<VitrineItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const lojaId = sp.get('loja_id') || '';
    const waUrl = (sp.get('wa') || '').replace(/\D/g, '');
    if (waUrl) setWhatsappNum(waUrl);

    const qs = new URLSearchParams();
    if (lojaId) qs.set('loja_id', lojaId);
    if (busca.trim()) qs.set('q', busca.trim());
    if (condicao) qs.set('condicao', condicao);

    setLoading(true);
    fetch(`/api/publico/vitrine?${qs.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) {
          if (d.loja?.nome) setLojaNome(d.loja.nome);
          if (!waUrl && d.loja?.whatsapp) setWhatsappNum(String(d.loja.whatsapp));
          setItens(d.itens || []);
        }
      })
      .finally(() => setLoading(false));
  }, [busca, condicao]);

  const marcasDisponiveis = useMemo(() => {
    const set = new Set<string>();
    for (const i of itens) {
      const m = String(i.marca || '').trim();
      if (m) set.add(m);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [itens]);

  const itensExibidos = useMemo(() => {
    const filtrados = marcaFiltro
      ? itens.filter((i) => String(i.marca || '').trim().toLowerCase() === marcaFiltro.toLowerCase())
      : itens;
    const copia = [...filtrados];
    if (ordenacao === 'menor_preco') copia.sort((a, b) => (a.preco || 0) - (b.preco || 0));
    else if (ordenacao === 'maior_preco') copia.sort((a, b) => (b.preco || 0) - (a.preco || 0));
    return copia;
  }, [itens, marcaFiltro, ordenacao]);

  const abrirWhatsApp = (msg: string) => {
    const numero = whatsappNum.replace(/\D/g, '');
    const base = numero ? `https://wa.me/${numero}` : 'https://wa.me/';
    window.open(`${base}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-white px-4 py-6">
      <div className="max-w-xl mx-auto space-y-5">
        {/* Cabeçalho da Loja */}
        <div className="text-center space-y-2">
          <img
            src="/logosnome.png"
            alt={lojaNome}
            className="w-16 h-16 mx-auto rounded-2xl bg-[#0f172a] p-2 border border-[#0066FF]/50 shadow-lg shadow-[#0066FF]/20"
          />
          <h1 className="text-xl font-bold tracking-tight">{lojaNome}</h1>
          <p className="text-xs text-slate-400 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#007BFF]" />
            Estoque atualizado em tempo real • Garantia &amp; Procedência
          </p>
        </div>

        {/* Botões rápidos de setor */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            onClick={() =>
              abrirWhatsApp(`Olá ${lojaNome}! Vim pelo Link na Bio e quero ver os aparelhos disponíveis.`)
            }
            className="py-3 px-4 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#0066FF]/25 cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" /> Falar com Vendas
          </button>
          <button
            onClick={() =>
              abrirWhatsApp(`Olá ${lojaNome}! Quero simular a troca/upgrade do meu aparelho.`)
            }
            className="py-3 px-4 rounded-xl bg-[#0f172a] hover:bg-slate-800 border border-white/15 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#007BFF]" /> Simular Troca
          </button>
          <button
            onClick={() =>
              abrirWhatsApp(`Olá ${lojaNome}! Preciso de assistência técnica / garantia para meu aparelho.`)
            }
            className="py-3 px-4 rounded-xl bg-[#0f172a] hover:bg-slate-800 border border-white/15 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Wrench className="w-4 h-4 text-amber-400" /> Assistência / OS
          </button>
        </div>

        {/* Busca e filtros */}
        <div className="space-y-2.5">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Procurar modelo (ex: iPhone 15 Pro, 256GB...)"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#0f172a] border border-white/10 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#0066FF]"
              />
            </div>
            <label className="relative flex items-center shrink-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Ordenar aparelhos"
                value={ordenacao}
                onChange={(e) => setOrdenacao(e.target.value as OrdenacaoVitrine)}
                className="h-full pl-8 pr-3 py-2.5 rounded-xl bg-[#0f172a] border border-white/10 text-xs text-slate-200 outline-none focus:border-[#0066FF]"
              >
                <option value="padrao">Relevância</option>
                <option value="menor_preco">Menor preço</option>
                <option value="maior_preco">Maior preço</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { val: '', label: 'Todos' },
              { val: 'novo', label: 'Lacrados' },
              { val: 'seminovo', label: 'Seminovos' },
            ].map((f) => (
              <button
                key={f.val}
                onClick={() => setCondicao(f.val)}
                className={`px-3 py-1 rounded-full text-xs border cursor-pointer ${
                  condicao === f.val
                    ? 'bg-[#0066FF]/20 border-[#0066FF] text-blue-300'
                    : 'bg-[#0f172a] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
            {marcasDisponiveis.length > 1 && (
              <>
                <span className="h-4 w-px bg-white/10 mx-1" />
                {marcasDisponiveis.slice(0, 6).map((marca) => (
                  <button
                    key={marca}
                    onClick={() => setMarcaFiltro(marcaFiltro === marca ? '' : marca)}
                    className={`px-2.5 py-1 rounded-full text-xs border cursor-pointer ${
                      marcaFiltro === marca
                        ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                        : 'bg-[#0f172a] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {marca}
                  </button>
                ))}
              </>
            )}
          </div>
          {!loading && (
            <p className="text-[11px] text-slate-500">
              {itensExibidos.length} {itensExibidos.length === 1 ? 'aparelho disponível' : 'aparelhos disponíveis'}
            </p>
          )}
        </div>

        {/* Vitrine */}
        <div className="space-y-2.5">
          {loading ? (
            <div className="text-center py-10 text-slate-400 text-sm">Carregando estoque...</div>
          ) : itensExibidos.length === 0 ? (
            <div className="text-center py-10 text-slate-500 text-sm">
              Nenhum aparelho encontrado com esse filtro.
            </div>
          ) : (
            itensExibidos.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-2xl bg-[#0f172a] border border-white/10 flex items-center justify-between gap-3 hover:border-[#0066FF]/40 transition"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold text-sm text-white flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-[#007BFF] shrink-0" />
                    <span className="truncate">
                      {item.modelo} {item.capacidade}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap gap-2">
                    {item.cor && <span>{item.cor}</span>}
                    <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-white/5">
                      {item.condicao === 'novo' ? 'Lacrado' : 'Seminovo'}
                    </span>
                    {item.saudeBateria && (
                      <span className="text-emerald-400">🔋 {item.saudeBateria}</span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0 space-y-1">
                  <div className="font-bold text-emerald-400 text-sm">{formatBRL(item.preco)}</div>
                  {item.parcelasDestaque && item.valorParcelaDestaque ? (
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      ou {item.parcelasDestaque}x de {formatBRL(item.valorParcelaDestaque)}
                    </div>
                  ) : null}
                  <button
                    onClick={() =>
                      abrirWhatsApp(
                        `Olá ${lojaNome}! Tenho interesse no *${item.modelo} ${item.capacidade} ${item.cor}* (${formatBRL(item.preco)}${
                          item.parcelasDestaque && item.valorParcelaDestaque
                            ? ` ou ${item.parcelasDestaque}x de ${formatBRL(item.valorParcelaDestaque)}`
                            : ''
                        }). Ainda está disponível?`
                      )
                    }
                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Quero este
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <footer className="text-center text-[11px] text-slate-500 pt-4">
          Powered by <span className="text-[#007BFF] font-semibold">PhoneCenterCRM</span>
        </footer>
      </div>
    </div>
  );
}

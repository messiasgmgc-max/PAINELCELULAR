'use client';

import React, { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Bike,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  RefreshCw,
  Repeat,
  Save,
  Smartphone,
  Store,
} from 'lucide-react';
import { reduzirImagemParaEnvio } from '@/lib/imagens/reduzirImagem';

const ROTULO_STATUS: Record<string, { label: string; cls: string }> = {
  aguardando_retirada: { label: 'Aguardando retirada', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  retirado_fornecedor: { label: 'Retirado no fornecedor', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  em_rota: { label: 'Em rota de entrega', cls: 'bg-blue-500/20 text-blue-200 border-blue-400/50' },
  entregue: { label: 'Entregue', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  cancelada: { label: 'Cancelada', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

type FotoEntrega = { tipo: string; caminho: string; em: string; url?: string | null };

function fmtBRL(v: unknown): string {
  const n = Number(v) || 0;
  const [i, d] = n.toFixed(2).split('.');
  return `R$ ${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
}

function fmtHora(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

function mapsUrl(endereco: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endereco || '')}`;
}

function waUrl(tel: string, msg: string): string {
  const dig = String(tel || '').replace(/\D/g, '');
  if (dig.length < 10) return '#';
  const norm = dig.length <= 11 ? `55${dig}` : dig;
  return `https://wa.me/${norm}?text=${encodeURIComponent(msg)}`;
}

async function comprimirFoto(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const dataUrl = await reduzirImagemParaEnvio(file, 1600, 0.8);
    const blob = await (await fetch(dataUrl)).blob();
    if (blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

function GaleriaFotos({ fotos }: { fotos: FotoEntrega[] }) {
  if (fotos.length === 0) return null;
  return (
    <div className="grid grid-cols-3 gap-2 pt-1">
      {fotos.map((f, i) => (
        <div
          key={`${f.caminho}-${i}`}
          className="aspect-square rounded-xl overflow-hidden bg-slate-950/70 border border-white/10 flex items-center justify-center"
        >
          {f.url ? (
            <a href={f.url} target="_blank" rel="noopener noreferrer" className="w-full h-full block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f.url} alt={`Foto ${f.tipo}`} className="w-full h-full object-cover" />
            </a>
          ) : (
            <span className="text-[10px] text-slate-400 text-center px-1">Foto salva</span>
          )}
        </div>
      ))}
    </div>
  );
}

export default function EntregaMotoboyPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [entrega, setEntrega] = useState<any>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const [imeiRetirada, setImeiRetirada] = useState('');
  const [upModelo, setUpModelo] = useState('');
  const [upCapacidade, setUpCapacidade] = useState('');
  const [upCor, setUpCor] = useState('');
  const [upImei, setUpImei] = useState('');
  const [upBateria, setUpBateria] = useState('');
  const [upEstado, setUpEstado] = useState('');

  const mesclarFotos = (antigas: FotoEntrega[] = [], novas: FotoEntrega[] = []): FotoEntrega[] => {
    const mapaUrl = new Map<string, string>();
    for (const f of antigas) if (f.caminho && f.url) mapaUrl.set(f.caminho, f.url);
    return novas.map((f) => ({ ...f, url: f.url || mapaUrl.get(f.caminho) || null }));
  };

  const carregar = useCallback(async () => {
    try {
      setErro('');
      const res = await fetch(`/api/motoboy/entrega/${encodeURIComponent(token)}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Entrega não encontrada.');
      setEntrega(json.entrega);
      setImeiRetirada(json.entrega.imei_venda_confirmado || '');
      if (json.entrega.upgrade_dados) {
        const u = json.entrega.upgrade_dados;
        setUpModelo(u.modelo || '');
        setUpCapacidade(u.capacidade || '');
        setUpCor(u.cor || '');
        setUpImei(u.imei || '');
        setUpBateria(String(u.saude_bateria || '').replace(/\D/g, ''));
        setUpEstado(u.observacoes || '');
      }
    } catch (e: any) {
      setErro(e?.message || 'Erro ao carregar entrega.');
    } finally {
      setCarregando(false);
    }
  }, [token]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const executar = async (payload: Record<string, any>, msgOk: string) => {
    setOcupado(true);
    try {
      const res = await fetch(`/api/motoboy/entrega/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Erro ao salvar.');
      setEntrega((prev: any) => ({
        ...prev,
        ...json.entrega,
        fotos: mesclarFotos(prev?.fotos, json.entrega?.fotos || prev?.fotos),
      }));
      toast.success(msgOk);
      if (json?.avisoCliente?.enviado) {
        toast.success('Cliente avisado no WhatsApp que você está em rota de entrega!');
      }
    } catch (e: any) {
      toast.error(e?.message || 'Falha na ação.');
    } finally {
      setOcupado(false);
    }
  };

  const subirFoto = async (tipo: 'retirada' | 'upgrade' | 'comprovante', arquivo: File | undefined) => {
    if (!arquivo) return;
    const previewLocal = URL.createObjectURL(arquivo);
    setOcupado(true);
    try {
      const form = new FormData();
      form.append('tipo', tipo);
      form.append('arquivo', await comprimirFoto(arquivo));
      const res = await fetch(`/api/motoboy/entrega/${encodeURIComponent(token)}`, {
        method: 'POST',
        body: form,
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Erro ao enviar foto.');
      setEntrega((prev: any) => {
        const novas: FotoEntrega[] = (json.entrega?.fotos || []).map((f: FotoEntrega) => ({
          ...f,
          url: f.url || (f.caminho === json.foto?.caminho ? previewLocal : null),
        }));
        return {
          ...prev,
          ...json.entrega,
          fotos: mesclarFotos(prev?.fotos, novas),
        };
      });
      toast.success('Foto enviada!');
    } catch (e: any) {
      URL.revokeObjectURL(previewLocal);
      toast.error(e?.message || 'Falha no envio da foto.');
    } finally {
      setOcupado(false);
    }
  };

  if (carregando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300">
        <Loader2 className="w-6 h-6 animate-spin mr-2 text-cyan-400" /> Carregando entrega...
      </div>
    );
  }

  if (erro || !entrega) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white p-6">
        <div className="max-w-sm w-full rounded-3xl bg-slate-900/80 border border-white/10 p-6 text-center space-y-3">
          <p className="text-lg font-extrabold">Link inválido</p>
          <p className="text-xs text-slate-400">{erro || 'Esta entrega não foi encontrada.'}</p>
          <Link
            href="/motoboy/painel"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-xs font-bold text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Ir para minhas rotas
          </Link>
        </div>
      </div>
    );
  }

  const badge = ROTULO_STATUS[entrega.status] || ROTULO_STATUS.aguardando_retirada;
  const fotos: FotoEntrega[] = Array.isArray(entrega.fotos) ? entrega.fotos : [];
  const fotosRetirada = fotos.filter((f) => f.tipo === 'retirada');
  const fotosUpgrade = fotos.filter((f) => f.tipo === 'upgrade');
  const fotosComprovante = fotos.filter((f) => f.tipo === 'comprovante');
  const eventos: Array<{ acao: string; autor: string; em: string }> = Array.isArray(entrega.eventos) ? entrega.eventos : [];
  const numeroVenda = String(entrega.venda_id || '').slice(-4);
  const emRota = entrega.status === 'em_rota';

  return (
    <div
      className="min-h-screen text-white pb-14 px-3.5 pt-4"
      style={{
        backgroundColor: '#020617',
        backgroundImage:
          'radial-gradient(at 0% 0%, rgba(51,65,85,0.45) 0px, transparent 50%), radial-gradient(at 100% 0%, rgba(30,27,75,0.7) 0px, transparent 50%)',
      }}
    >
      <div className="max-w-md mx-auto space-y-3.5">
        {/* Navegação topo: Voltar + Atualizar */}
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/motoboy/painel"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/75 border border-white/10 text-xs font-bold text-slate-200 hover:text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Minhas rotas
          </Link>
          <button
            type="button"
            onClick={() => void carregar()}
            aria-label="Atualizar entrega"
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900/75 border border-white/10 text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Atualizar
          </button>
        </div>

        {/* Header */}
        <div className="rounded-3xl bg-slate-900/75 backdrop-blur-xl border border-white/10 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
              <Bike className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase text-cyan-400 truncate">{entrega.loja_nome || 'Phone Center'}</p>
              <h1 className="text-base font-extrabold text-white truncate">Venda #{numeroVenda}</h1>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>
              {emRota && <span className="w-1.5 h-1.5 rounded-full bg-blue-300 animate-pulse" />}
              {badge.label}
            </span>
            <p className="text-sm font-black text-emerald-400 mt-0.5">{fmtBRL(entrega.valor_corrida)}</p>
          </div>
        </div>

        {/* BANNER EM ROTA DE ENTREGA */}
        {emRota && (
          <div className="rounded-3xl bg-gradient-to-r from-blue-600/30 to-cyan-600/20 border border-blue-400/50 p-4 space-y-2 shadow-lg shadow-blue-900/30">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-300 animate-pulse shrink-0" />
              <p className="text-xs font-extrabold uppercase tracking-wider text-blue-100">
                Em rota de entrega
              </p>
              {entrega.em_rota_em && (
                <span className="ml-auto text-[10px] font-semibold text-blue-200/80">
                  Saída às {fmtHora(entrega.em_rota_em)}
                </span>
              )}
            </div>
            <p className="text-xs text-blue-100/90">
              Siga para o endereço do cliente abaixo e finalize assim que entregar o aparelho.
            </p>
          </div>
        )}

        {/* PARADA 1: FORNECEDOR */}
        {entrega.origem_aparelho === 'fornecedor' && (
          <div className="rounded-3xl bg-amber-500/10 border border-amber-500/35 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase text-amber-300 flex items-center gap-1">
                  <Store className="w-3.5 h-3.5" /> Parada 1 · Retirar no fornecedor
                </p>
                <p className="text-sm font-bold text-white mt-0.5">{entrega.fornecedor_nome || 'Fornecedor da loja'}</p>
                {entrega.fornecedor_endereco && (
                  <p className="text-xs text-slate-300">{entrega.fornecedor_endereco}</p>
                )}
              </div>
              {entrega.fornecedor_endereco && (
                <a
                  href={mapsUrl(entrega.fornecedor_endereco)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0"
                  aria-label="Abrir fornecedor no mapa"
                >
                  <MapPin className="w-4 h-4" />
                </a>
              )}
            </div>

            {entrega.fornecedor_telefone && (
              <a
                href={waUrl(entrega.fornecedor_telefone, `Olá! Estou a caminho para retirar o aparelho (${entrega.aparelho_descricao}).`)}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-9 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Chamar fornecedor no WhatsApp
              </a>
            )}

            <div className="space-y-2 pt-2 border-t border-amber-500/20">
              <label className="text-[11px] font-bold text-amber-200 block">
                IMEI do aparelho retirado
              </label>
              <input
                value={imeiRetirada}
                onChange={(e) => setImeiRetirada(e.target.value)}
                placeholder="Digite os dígitos do IMEI"
                inputMode="numeric"
                className="w-full h-11 px-3 rounded-xl bg-slate-950/80 border border-amber-500/40 text-sm font-mono text-white"
              />
              <label className="flex items-center justify-center gap-1.5 h-10 rounded-xl bg-slate-950/70 border border-dashed border-amber-400/50 text-xs font-bold text-amber-200 cursor-pointer">
                <Camera className="w-4 h-4" />
                {fotosRetirada.length > 0 ? `Adicionar outra foto (${fotosRetirada.length})` : 'Foto do aparelho retirado'}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => void subirFoto('retirada', e.target.files?.[0])}
                />
              </label>
              <GaleriaFotos fotos={fotosRetirada} />
              {entrega.status === 'aguardando_retirada' ? (
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => void executar({ acao: 'registrar_retirada_fornecedor', imei: imeiRetirada }, 'Retirada confirmada!')}
                  className="w-full h-11 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs cursor-pointer"
                >
                  Confirmar retirada no fornecedor
                </button>
              ) : (
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => void executar({ acao: 'atualizar_imei_retirada', imei: imeiRetirada }, 'IMEI atualizado!')}
                  className="w-full h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 hover:bg-amber-500/30 disabled:opacity-50 text-amber-200 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Salvar IMEI
                </button>
              )}
            </div>
          </div>
        )}

        {/* APARELHO DO ESTOQUE (agora também permite foto e confirmar IMEI!) */}
        {entrega.origem_aparelho === 'estoque' && (
          <div className="rounded-3xl bg-cyan-500/10 border border-cyan-500/30 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase text-cyan-300 flex items-center gap-1">
                  <Smartphone className="w-3.5 h-3.5" /> Aparelho do estoque
                </p>
                <p className="text-sm font-bold text-white truncate">{entrega.aparelho_descricao}</p>
              </div>
              {entrega.imei_venda_confirmado && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(entrega.imei_venda_confirmado).catch(() => {});
                    toast.success('IMEI copiado!');
                  }}
                  className="p-2.5 rounded-xl bg-cyan-500/20 text-cyan-200 cursor-pointer shrink-0"
                  aria-label="Copiar IMEI"
                >
                  <Copy className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <input
                value={imeiRetirada}
                onChange={(e) => setImeiRetirada(e.target.value)}
                placeholder="IMEI do aparelho retirado"
                inputMode="numeric"
                className="flex-1 h-10 px-3 rounded-xl bg-slate-950/70 border border-cyan-500/30 text-xs font-mono text-white"
              />
              <button
                type="button"
                disabled={ocupado}
                onClick={() => void executar({ acao: 'atualizar_imei_retirada', imei: imeiRetirada }, 'IMEI salvo!')}
                className="px-3 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-xs font-bold text-cyan-200 cursor-pointer shrink-0"
              >
                Salvar
              </button>
            </div>

            <label className="flex items-center justify-center gap-1.5 h-10 rounded-xl bg-slate-950/70 border border-dashed border-cyan-400/45 text-xs font-bold text-cyan-200 cursor-pointer">
              <Camera className="w-4 h-4" />
              {fotosRetirada.length > 0 ? `Adicionar outra foto (${fotosRetirada.length})` : 'Foto do telefone retirado'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void subirFoto('retirada', e.target.files?.[0])}
              />
            </label>
            <GaleriaFotos fotos={fotosRetirada} />
          </div>
        )}

        {/* DESTINO: CLIENTE */}
        <div className="rounded-3xl bg-slate-900/70 border border-white/10 p-4 space-y-2.5">
          <p className="text-[10px] font-extrabold uppercase text-blue-300 flex items-center gap-1">
            <Navigation className="w-3.5 h-3.5" />
            {entrega.origem_aparelho === 'fornecedor' ? 'Parada 2 · Entregar ao cliente' : 'Destino · Cliente'}
          </p>
          <p className="text-base font-bold text-white">{entrega.cliente_nome || 'Cliente'}</p>
          <p className="text-xs text-slate-300">{entrega.endereco_entrega}</p>
          {entrega.referencia_entrega && (
            <p className="text-[11px] text-slate-400">Ref.: {entrega.referencia_entrega}</p>
          )}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <a
              href={entrega.maps_url || mapsUrl(entrega.endereco_entrega)}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 rounded-xl bg-blue-600/20 border border-blue-500/30 text-blue-200 text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              <MapPin className="w-4 h-4" /> Abrir Mapa
            </a>
            {entrega.cliente_telefone && (
              <a
                href={waUrl(entrega.cliente_telefone, 'Olá! Estou a caminho com sua entrega da loja.')}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" /> WhatsApp
              </a>
            )}
          </div>
        </div>

        {/* UPGRADE / TROCA */}
        {entrega.tem_upgrade && (
          <div className="rounded-3xl bg-violet-500/10 border border-violet-500/35 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold text-violet-200 flex items-center gap-1.5">
                <Repeat className="w-4 h-4" /> Upgrade / Troca
              </p>
              {entrega.upgrade_fila_id && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                  Na fila da loja
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input value={upModelo} onChange={(e) => setUpModelo(e.target.value)} placeholder="Modelo" className="h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white" />
              <input value={upCapacidade} onChange={(e) => setUpCapacidade(e.target.value)} placeholder="Capacidade" className="h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white" />
              <input value={upCor} onChange={(e) => setUpCor(e.target.value)} placeholder="Cor" className="h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white" />
              <input value={upBateria} onChange={(e) => setUpBateria(e.target.value)} placeholder="Bateria %" inputMode="numeric" className="h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white" />
            </div>
            <input value={upImei} onChange={(e) => setUpImei(e.target.value)} placeholder="IMEI do aparelho de troca" inputMode="numeric" className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs font-mono text-white" />
            <input value={upEstado} onChange={(e) => setUpEstado(e.target.value)} placeholder="Estado físico / observações" className="w-full h-10 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white" />
            <label className="flex items-center justify-center gap-1.5 h-10 rounded-xl bg-slate-950/70 border border-dashed border-violet-400/50 text-xs font-bold text-violet-200 cursor-pointer">
              <Camera className="w-4 h-4" />
              {fotosUpgrade.length > 0 ? `Adicionar outra foto do upgrade (${fotosUpgrade.length})` : 'Adicionar foto do upgrade'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void subirFoto('upgrade', e.target.files?.[0])}
              />
            </label>
            <GaleriaFotos fotos={fotosUpgrade} />
            <button
              type="button"
              disabled={ocupado}
              onClick={() =>
                void executar(
                  { acao: 'registrar_upgrade', modelo: upModelo, capacidade: upCapacidade, cor: upCor, imei: upImei, bateria: upBateria, estado: upEstado },
                  'Upgrade salvo e enviado para conferência da loja!',
                )
              }
              className="w-full h-10 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
            >
              Enviar Upgrade p/ Fila da Loja
            </button>
          </div>
        )}

        {/* BOTÕES DE PROGRESSO */}
        {entrega.status !== 'entregue' && entrega.status !== 'cancelada' && (
          <div className="space-y-2.5">
            {!emRota && (
              <button
                type="button"
                disabled={ocupado}
                onClick={() => void executar({ acao: 'iniciar_rota' }, 'Você está em rota de entrega!')}
                className="w-full h-12 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-extrabold text-white shadow-lg shadow-blue-600/30 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Navigation className="w-4 h-4" /> Iniciar rota de entrega (+ avisar cliente)
              </button>
            )}
            <label className="flex items-center justify-center gap-1.5 h-10 rounded-xl bg-slate-900/70 border border-dashed border-emerald-400/40 text-xs font-bold text-emerald-300 cursor-pointer">
              <Camera className="w-4 h-4" />
              {fotosComprovante.length > 0 ? `Adicionar outro comprovante (${fotosComprovante.length})` : 'Foto do comprovante / termo (opcional)'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void subirFoto('comprovante', e.target.files?.[0])}
              />
            </label>
            <GaleriaFotos fotos={fotosComprovante} />
            <button
              type="button"
              disabled={ocupado}
              onClick={() => void executar({ acao: 'concluir_entrega' }, 'Entrega concluída!')}
              className="w-full h-12 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 disabled:opacity-50 text-sm font-extrabold text-white shadow-lg shadow-emerald-600/25 cursor-pointer"
            >
              Confirmar entrega concluída
            </button>
          </div>
        )}

        {entrega.status === 'entregue' && (
          <div className="rounded-3xl bg-emerald-500/15 border border-emerald-500/30 p-4 text-center space-y-1">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
            <p className="text-sm font-extrabold text-white">Entrega concluída!</p>
            <p className="text-xs text-emerald-200">Corrida registrada: {fmtBRL(entrega.valor_corrida)}</p>
          </div>
        )}

        {/* HISTÓRICO */}
        {eventos.length > 0 && (
          <div className="rounded-3xl bg-slate-900/60 border border-white/10 p-4 space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Histórico</p>
            {eventos.map((ev, i) => (
              <div key={i} className="text-[11px] flex items-start gap-2 text-slate-300">
                <Clock className="w-3 h-3 text-cyan-400 mt-0.5 shrink-0" />
                <span>
                  <strong className="text-white">{ev.acao}</strong> <span className="text-slate-500">({ev.autor})</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

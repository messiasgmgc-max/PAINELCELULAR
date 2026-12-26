'use client';

import React, { use, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Bike,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Repeat,
  Store,
} from 'lucide-react';
import { reduzirImagemParaEnvio } from '@/lib/imagens/reduzirImagem';

const ROTULO_STATUS: Record<string, { label: string; cls: string }> = {
  aguardando_retirada: { label: 'Aguardando retirada', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  retirado_fornecedor: { label: 'Retirado no fornecedor', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  em_rota: { label: 'Em rota', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  entregue: { label: 'Entregue', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  cancelada: { label: 'Cancelada', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

function fmtBRL(v: unknown): string {
  const n = Number(v) || 0;
  const [i, d] = n.toFixed(2).split('.');
  return `R$ ${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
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
      setEntrega((prev: any) => ({ ...prev, ...json.entrega }));
      toast.success(msgOk);
      if (json?.avisoCliente?.enviado) {
        toast.success('Cliente avisado no WhatsApp que saiu para entrega!');
      }
    } catch (e: any) {
      toast.error(e?.message || 'Falha na ação.');
    } finally {
      setOcupado(false);
    }
  };

  const subirFoto = async (tipo: 'retirada' | 'upgrade' | 'comprovante', arquivo: File | undefined) => {
    if (!arquivo) return;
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
      setEntrega((prev: any) => ({ ...prev, ...json.entrega }));
      toast.success('Foto enviada!');
    } catch (e: any) {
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
        <div className="max-w-sm w-full rounded-3xl bg-slate-900/80 border border-white/10 p-6 text-center space-y-2">
          <p className="text-lg font-extrabold">Link inválido</p>
          <p className="text-xs text-slate-400">{erro || 'Esta entrega não foi encontrada.'}</p>
        </div>
      </div>
    );
  }

  const badge = ROTULO_STATUS[entrega.status] || ROTULO_STATUS.aguardando_retirada;
  const fotos: Array<{ tipo: string; caminho: string; em: string }> = Array.isArray(entrega.fotos) ? entrega.fotos : [];
  const eventos: Array<{ acao: string; autor: string; em: string }> = Array.isArray(entrega.eventos) ? entrega.eventos : [];
  const numeroVenda = String(entrega.venda_id || '').slice(-4);

  return (
    <div
      className="min-h-screen text-white pb-14 px-3.5 pt-4"
      style={{
        backgroundColor: '#020617',
        backgroundImage:
          'radial-gradient(at 0% 0%, rgba(51,65,85,0.45) 0px, transparent 50%), radial-gradient(at 100% 0%, rgba(30,27,75,0.7) 0px, transparent 50%)',
      }}
    >
      <div className="max-w-md mx-auto space-y-4">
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
            <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>
              {badge.label}
            </span>
            <p className="text-sm font-black text-emerald-400 mt-0.5">{fmtBRL(entrega.valor_corrida)}</p>
          </div>
        </div>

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
                {fotos.some((f) => f.tipo === 'retirada') ? 'Adicionar outra foto da retirada' : 'Foto do aparelho/etiqueta'}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => void subirFoto('retirada', e.target.files?.[0])}
                />
              </label>
              {entrega.status === 'aguardando_retirada' && (
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => void executar({ acao: 'registrar_retirada_fornecedor', imei: imeiRetirada }, 'Retirada confirmada!')}
                  className="w-full h-11 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs cursor-pointer"
                >
                  Confirmar retirada no fornecedor
                </button>
              )}
            </div>
          </div>
        )}

        {/* APARELHO DO ESTOQUE */}
        {entrega.origem_aparelho === 'estoque' && (
          <div className="rounded-3xl bg-cyan-500/10 border border-cyan-500/30 p-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase text-cyan-300">Aparelho do estoque</p>
              <p className="text-sm font-bold text-white truncate">{entrega.aparelho_descricao}</p>
              {entrega.imei_venda_confirmado && (
                <p className="text-xs font-mono text-cyan-200 mt-0.5">IMEI: {entrega.imei_venda_confirmado}</p>
              )}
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
              <Camera className="w-4 h-4" /> Adicionar foto do upgrade
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void subirFoto('upgrade', e.target.files?.[0])}
              />
            </label>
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
            {entrega.status !== 'em_rota' && (
              <button
                type="button"
                disabled={ocupado}
                onClick={() => void executar({ acao: 'iniciar_rota' }, 'Status: Em rota!')}
                className="w-full h-12 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-extrabold text-white shadow-lg shadow-blue-600/30 cursor-pointer"
              >
                Iniciar entrega (Em rota + avisar cliente)
              </button>
            )}
            <label className="flex items-center justify-center gap-1.5 h-10 rounded-xl bg-slate-900/70 border border-dashed border-emerald-400/40 text-xs font-bold text-emerald-300 cursor-pointer">
              <Camera className="w-4 h-4" /> Foto do comprovante / termo (opcional)
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void subirFoto('comprovante', e.target.files?.[0])}
              />
            </label>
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

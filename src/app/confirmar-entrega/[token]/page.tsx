'use client';

import React, { use, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertCircle,
  Bike,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserCheck,
  X,
} from 'lucide-react';
import {
  gerarLinkMapsCoordenadas,
  type EntregaPublicaCliente,
} from '@/lib/motoboy/confirmacao';
import { AutocompleteEndereco } from '@/components/endereco/AutocompleteEndereco';
import type { SugestaoEndereco } from '@/lib/endereco/sugestoes';

const ROTULO_STATUS: Record<string, { label: string; cls: string }> = {
  aguardando_retirada: {
    label: 'Preparando entrega',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  retirado_fornecedor: {
    label: 'Aparelho retirado',
    cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  },
  em_rota: {
    label: 'Em rota de entrega',
    cls: 'bg-blue-500/20 text-blue-200 border-blue-400/50',
  },
  entregue: {
    label: 'Entregue',
    cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  cancelada: {
    label: 'Cancelada',
    cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  },
};

function fmtDataHora(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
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

export default function ConfirmarEntregaClientePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);

  const [entrega, setEntrega] = useState<EntregaPublicaCliente | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [salvandoEndereco, setSalvandoEndereco] = useState(false);
  const [salvandoEntrega, setSalvandoEntrega] = useState(false);

  // Bloco 1: Endereço e GPS
  const [endereco, setEndereco] = useState('');
  const [referencia, setReferencia] = useState('');
  const [gpsLat, setGpsLat] = useState<number | null>(null);
  const [gpsLng, setGpsLng] = useState<number | null>(null);
  const [gpsPrecisao, setGpsPrecisao] = useState<number | null>(null);
  const [gpsOrigem, setGpsOrigem] = useState<'gps' | 'sugestao' | null>(null);
  const [buscandoGps, setBuscandoGps] = useState(false);
  const [erroGps, setErroGps] = useState('');

  // Bloco 2: Confirmação de recebimento
  const [recebidoPor, setRecebidoPor] = useState('');
  const [observacao, setObservacao] = useState('');

  const aplicarDadosEntrega = useCallback((dados: EntregaPublicaCliente, preencherCampos: boolean) => {
    setEntrega(dados);
    if (preencherCampos) {
      setEndereco(dados.endereco_entrega || '');
      setReferencia(dados.referencia_entrega || '');
      setGpsLat(dados.confirmacao.endereco?.lat ?? null);
      setGpsLng(dados.confirmacao.endereco?.lng ?? null);
      setGpsPrecisao(dados.confirmacao.endereco?.precisao_metros ?? null);
      setGpsOrigem(
        dados.confirmacao.endereco?.lat != null && dados.confirmacao.endereco?.lng != null
          ? 'gps'
          : null,
      );
      setRecebidoPor(
        dados.confirmacao.entrega?.recebido_por ||
          (dados.cliente_nome && dados.cliente_nome !== 'Cliente' ? dados.cliente_nome : ''),
      );
      setObservacao(dados.confirmacao.entrega?.observacao || '');
    }
  }, []);

  const carregar = useCallback(
    async (preencherCampos = true) => {
      try {
        setErro('');
        const res = await fetch(`/api/motoboy/confirmar/${encodeURIComponent(token)}`, {
          cache: 'no-store',
        });
        const json = await res.json();
        if (!res.ok || !json?.ok || !json?.entrega) {
          throw new Error(json?.error || 'Entrega não encontrada.');
        }
        aplicarDadosEntrega(json.entrega as EntregaPublicaCliente, preencherCampos);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : 'Erro ao carregar entrega.';
        setErro(msg);
      } finally {
        setCarregando(false);
      }
    },
    [token, aplicarDadosEntrega],
  );

  useEffect(() => {
    void carregar(true);
  }, [carregar]);

  const capturarLocalizacaoGps = () => {
    setErroGps('');
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      const msg = 'Seu navegador não suporta localização GPS automática.';
      setErroGps(msg);
      toast.error(msg);
      return;
    }

    setBuscandoGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1_000_000) / 1_000_000;
        const lng = Math.round(pos.coords.longitude * 1_000_000) / 1_000_000;
        const precisao = Number.isFinite(pos.coords.accuracy)
          ? Math.round(pos.coords.accuracy)
          : null;
        setGpsLat(lat);
        setGpsLng(lng);
        setGpsPrecisao(precisao);
        setGpsOrigem('gps');
        setBuscandoGps(false);
        toast.success('Localização GPS capturada! Clique em confirmar para salvar.');
      },
      (err) => {
        setBuscandoGps(false);
        let msg = 'Não foi possível obter sua localização agora.';
        if (err.code === err.PERMISSION_DENIED) {
          msg = 'Permissão de localização negada. Ative o GPS do navegador ou confirme apenas o endereço.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          msg = 'Sinal de GPS indisponível no momento. Tente novamente em um local aberto.';
        } else if (err.code === err.TIMEOUT) {
          msg = 'Tempo esgotado ao buscar o GPS. Tente novamente.';
        }
        setErroGps(msg);
        toast.error(msg);
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 30000,
      },
    );
  };

  const limparGps = () => {
    setGpsLat(null);
    setGpsLng(null);
    setGpsPrecisao(null);
    setGpsOrigem(null);
    setErroGps('');
  };

  const aoSelecionarSugestaoEndereco = (sugestao: SugestaoEndereco) => {
    if (
      typeof sugestao.lat === 'number' &&
      typeof sugestao.lng === 'number' &&
      Number.isFinite(sugestao.lat) &&
      Number.isFinite(sugestao.lng) &&
      gpsOrigem !== 'gps'
    ) {
      setGpsLat(Math.round(sugestao.lat * 1_000_000) / 1_000_000);
      setGpsLng(Math.round(sugestao.lng * 1_000_000) / 1_000_000);
      setGpsPrecisao(null);
      setGpsOrigem('sugestao');
      setErroGps('');
    }
  };

  const confirmarEndereco = async (e: React.FormEvent) => {
    e.preventDefault();
    if (endereco.trim().length < 5) {
      toast.error('Informe o endereço completo para a entrega.');
      return;
    }

    setSalvandoEndereco(true);
    try {
      const res = await fetch(`/api/motoboy/confirmar/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          acao: 'confirmar_endereco',
          endereco: endereco.trim(),
          referencia: referencia.trim(),
          lat: gpsLat,
          lng: gpsLng,
          precisao_metros: gpsPrecisao,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.entrega) {
        throw new Error(json?.error || 'Não foi possível confirmar o endereço.');
      }
      aplicarDadosEntrega(json.entrega as EntregaPublicaCliente, true);
      toast.success('Endereço e localização confirmados! O entregador já vê atualizado.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar endereço.';
      toast.error(msg);
    } finally {
      setSalvandoEndereco(false);
    }
  };

  const confirmarRecebimento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recebidoPor.trim().length < 2) {
      toast.error('Informe o nome de quem recebeu o aparelho.');
      return;
    }

    setSalvandoEntrega(true);
    try {
      const res = await fetch(`/api/motoboy/confirmar/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          acao: 'confirmar_entrega',
          recebido_por: recebidoPor.trim(),
          observacao: observacao.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.entrega) {
        throw new Error(json?.error || 'Não foi possível confirmar o recebimento.');
      }
      aplicarDadosEntrega(json.entrega as EntregaPublicaCliente, true);
      toast.success('Recebimento confirmado com sucesso! Obrigado pela confiança.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao confirmar recebimento.';
      toast.error(msg);
    } finally {
      setSalvandoEntrega(false);
    }
  };

  if (carregando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300 px-4">
        <Loader2 className="w-6 h-6 animate-spin mr-2 text-cyan-400" />
        <span className="text-sm font-medium">Carregando sua entrega...</span>
      </div>
    );
  }

  if (erro || !entrega) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white p-6">
        <div className="max-w-sm w-full rounded-3xl bg-slate-900/80 backdrop-blur-xl border border-white/10 p-6 text-center space-y-3">
          <AlertCircle className="w-9 h-9 text-rose-400 mx-auto" />
          <p className="text-lg font-extrabold">Link indisponível</p>
          <p className="text-xs text-slate-400">
            {erro || 'Não encontramos esta entrega. Confira o link enviado pela loja.'}
          </p>
        </div>
      </div>
    );
  }

  const badge = ROTULO_STATUS[entrega.status] || ROTULO_STATUS.aguardando_retirada;
  const emRota = entrega.status === 'em_rota';
  const cancelada = entrega.status === 'cancelada';
  const entregue = entrega.status === 'entregue';
  const temGps = gpsLat !== null && gpsLng !== null;
  const linkMapaGps = temGps ? gerarLinkMapsCoordenadas(gpsLat, gpsLng) : null;
  const enderecoConfirmado = entrega.confirmacao.endereco_confirmado;
  const entregaConfirmada = entrega.confirmacao.entrega_confirmada;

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
        {/* Topo */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/75 border border-white/10 text-[11px] font-bold text-cyan-300 truncate">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{entrega.loja_nome}</span>
          </div>
          <button
            type="button"
            onClick={() => void carregar(false)}
            aria-label="Atualizar status da entrega"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900/75 border border-white/10 text-xs font-bold text-slate-300 hover:text-white cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Atualizar
          </button>
        </div>

        {/* Card Resumo da Entrega */}
        <div className="rounded-3xl bg-slate-900/75 backdrop-blur-xl border border-white/10 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center shrink-0 shadow-lg shadow-blue-900/30">
                <Bike className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-400">
                  Olá, <span className="text-white font-bold">{entrega.cliente_primeiro_nome}</span>
                </p>
                <h1 className="text-base font-extrabold text-white truncate">
                  {entrega.numero_venda ? `Entrega #${entrega.numero_venda}` : 'Sua entrega'}
                </h1>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${badge.cls}`}
            >
              {emRota && <span className="w-1.5 h-1.5 rounded-full bg-blue-300 animate-pulse" />}
              {badge.label}
            </span>
          </div>

          <div className="rounded-2xl bg-slate-950/60 border border-white/5 p-3 space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-slate-200">
              <Smartphone className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="font-bold truncate">{entrega.aparelho_descricao}</span>
            </div>
            {entrega.motoboy_nome && (
              <p className="text-[11px] text-slate-400 pl-6">
                Entregador: <strong className="text-slate-200">{entrega.motoboy_nome}</strong>
                {entrega.em_rota_em ? ` · saiu às ${fmtHora(entrega.em_rota_em)}` : ''}
              </p>
            )}
          </div>

          {/* Progresso das confirmações */}
          <div className="grid grid-cols-2 gap-2">
            <div
              className={`rounded-2xl border px-3 py-2 flex items-center gap-2 ${
                enderecoConfirmado
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
              }`}
            >
              <MapPin className="w-4 h-4 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wide truncate">Endereço</p>
                <p className="text-[11px] font-semibold truncate">
                  {enderecoConfirmado ? 'Confirmado' : 'Pendente'}
                </p>
              </div>
            </div>
            <div
              className={`rounded-2xl border px-3 py-2 flex items-center gap-2 ${
                entregaConfirmada
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-slate-950/60 border-white/10 text-slate-300'
              }`}
            >
              <PackageCheck className="w-4 h-4 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wide truncate">Recebimento</p>
                <p className="text-[11px] font-semibold truncate">
                  {entregaConfirmada ? 'Confirmado' : 'Aguardando'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Banner se cancelada */}
        {cancelada && (
          <div className="rounded-3xl bg-rose-500/15 border border-rose-500/35 p-5 text-center space-y-2">
            <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
            <p className="text-sm font-extrabold text-white">Entrega cancelada</p>
            <p className="text-xs text-rose-200/90">
              Esta entrega foi cancelada pela loja. Caso tenha dúvidas, fale com {entrega.loja_nome}.
            </p>
          </div>
        )}

        {/* BLOCO 1 — Confirmar Endereço e Localização */}
        {!cancelada && (
          <form
            onSubmit={confirmarEndereco}
            className="rounded-3xl bg-slate-900/75 backdrop-blur-xl border border-white/10 p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-full bg-blue-600/25 border border-blue-400/40 text-blue-200 text-xs font-extrabold flex items-center justify-center shrink-0">
                  1
                </span>
                <h2 className="text-sm font-extrabold text-white truncate">
                  Confirmar endereço e localização
                </h2>
              </div>
              {enderecoConfirmado && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                  <CheckCircle2 className="w-3 h-3" /> Confirmado
                </span>
              )}
            </div>

            {enderecoConfirmado && entrega.endereco_confirmado_em && (
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[11px] text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Confirmado em <strong>{fmtDataHora(entrega.endereco_confirmado_em)}</strong>.
                  {!entregue && ' Se precisar, você ainda pode ajustar abaixo.'}
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="campo-endereco-cliente" className="text-xs font-bold text-slate-200 block">
                Endereço de entrega
              </label>
              <AutocompleteEndereco
                id="campo-endereco-cliente"
                value={endereco}
                onChange={setEndereco}
                onSelect={aoSelecionarSugestaoEndereco}
                disabled={entregue || salvandoEndereco}
                placeholder="Digite rua, número, bairro ou CEP"
                ariaLabel="Endereço de entrega"
                className="h-11 px-3 rounded-2xl bg-slate-950/80 border-white/15 focus:border-cyan-400/60 text-sm text-white placeholder:text-slate-500 disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="campo-referencia-cliente" className="text-xs font-bold text-slate-200 block">
                Ponto de referência <span className="text-slate-500 font-normal">(opcional)</span>
              </label>
              <input
                id="campo-referencia-cliente"
                type="text"
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
                disabled={entregue || salvandoEndereco}
                placeholder="Ex.: Portão preto, apto 302, em frente à padaria"
                className="w-full h-11 px-3 rounded-2xl bg-slate-950/80 border border-white/15 focus:border-cyan-400/60 focus:outline-none text-sm text-white placeholder:text-slate-500 disabled:opacity-60"
              />
            </div>

            {/* GPS */}
            <div className="space-y-2">
              {!entregue && (
                <button
                  type="button"
                  disabled={buscandoGps || salvandoEndereco}
                  onClick={capturarLocalizacaoGps}
                  className="w-full h-11 rounded-2xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 disabled:opacity-50 text-cyan-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {buscandoGps ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Obtendo localização GPS...
                    </>
                  ) : (
                    <>
                      <Crosshair className="w-4 h-4" />
                      {gpsOrigem === 'gps'
                        ? 'Atualizar minha localização atual (GPS)'
                        : 'Usar minha localização atual (GPS)'}
                    </>
                  )}
                </button>
              )}

              {erroGps && (
                <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                  {erroGps}
                </p>
              )}

              {temGps && linkMapaGps && (
                <div className="rounded-2xl bg-slate-950/75 border border-cyan-500/30 p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-cyan-300 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      {gpsOrigem === 'sugestao'
                        ? 'Localização aproximada do endereço'
                        : 'Localização GPS pronta'}
                    </p>
                    <p className="text-[11px] font-mono text-slate-300 truncate">
                      {gpsLat.toFixed(6)}, {gpsLng.toFixed(6)}
                      {gpsPrecisao !== null ? ` (±${gpsPrecisao}m)` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={linkMapaGps}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-600/25 border border-blue-400/40 text-[11px] font-bold text-blue-200 hover:text-white"
                    >
                      Mapa <ExternalLink className="w-3 h-3" />
                    </a>
                    {!entregue && (
                      <button
                        type="button"
                        onClick={limparGps}
                        aria-label="Remover localização GPS"
                        className="p-1.5 rounded-xl bg-slate-800/80 border border-white/10 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {!entregue && (
              <button
                type="submit"
                disabled={salvandoEndereco}
                className="w-full h-12 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-extrabold text-white shadow-lg shadow-blue-600/30 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                {salvandoEndereco ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Salvando...
                  </>
                ) : (
                  <>
                    <MapPin className="w-4 h-4" />
                    {enderecoConfirmado
                      ? 'Atualizar endereço e localização'
                      : 'Confirmar endereço e localização'}
                  </>
                )}
              </button>
            )}
          </form>
        )}

        {/* BLOCO 2 — Confirmar Recebimento da Entrega */}
        {!cancelada && (
          <div className="rounded-3xl bg-slate-900/75 backdrop-blur-xl border border-white/10 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-extrabold flex items-center justify-center shrink-0">
                  2
                </span>
                <h2 className="text-sm font-extrabold text-white truncate">
                  Confirmar recebimento da entrega
                </h2>
              </div>
              {entregaConfirmada && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                  <CheckCircle2 className="w-3 h-3" /> Recebido
                </span>
              )}
            </div>

            {entregaConfirmada && entrega.confirmacao.entrega ? (
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-4 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                <p className="text-base font-extrabold text-white">Recebimento confirmado!</p>
                <p className="text-xs text-emerald-100">
                  Recebido por <strong>{entrega.confirmacao.entrega.recebido_por}</strong>
                  {entrega.entrega_confirmada_cliente_em
                    ? ` em ${fmtDataHora(entrega.entrega_confirmada_cliente_em)}`
                    : ''}
                  .
                </p>
                {entrega.confirmacao.entrega.observacao && (
                  <p className="text-[11px] text-emerald-200/80 bg-slate-950/40 rounded-xl px-3 py-2">
                    “{entrega.confirmacao.entrega.observacao}”
                  </p>
                )}
              </div>
            ) : (
              <form onSubmit={confirmarRecebimento} className="space-y-3">
                <p className="text-xs text-slate-400">
                  Confirme abaixo somente quando estiver com o seu aparelho em mãos.
                </p>

                <div className="space-y-1.5">
                  <label htmlFor="campo-recebido-por" className="text-xs font-bold text-slate-200 block">
                    Nome de quem recebeu
                  </label>
                  <input
                    id="campo-recebido-por"
                    type="text"
                    value={recebidoPor}
                    onChange={(e) => setRecebidoPor(e.target.value)}
                    disabled={salvandoEntrega}
                    placeholder="Seu nome completo"
                    className="w-full h-11 px-3 rounded-2xl bg-slate-950/80 border border-white/15 focus:border-emerald-400/60 focus:outline-none text-sm text-white placeholder:text-slate-500 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="campo-obs-recebimento" className="text-xs font-bold text-slate-200 block">
                    Observação <span className="text-slate-500 font-normal">(opcional)</span>
                  </label>
                  <textarea
                    id="campo-obs-recebimento"
                    rows={2}
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value)}
                    disabled={salvandoEntrega}
                    placeholder="Ex.: Aparelho conferido e tudo certinho"
                    className="w-full px-3 py-2.5 rounded-2xl bg-slate-950/80 border border-white/15 focus:border-emerald-400/60 focus:outline-none text-sm text-white placeholder:text-slate-500 disabled:opacity-60 resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={salvandoEntrega}
                  className="w-full h-12 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 disabled:opacity-50 text-sm font-extrabold text-white shadow-lg shadow-emerald-600/25 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {salvandoEntrega ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Confirmando...
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-4 h-4" /> Confirmar que recebi meu aparelho
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        )}

        <p className="text-center text-[11px] text-slate-500 pt-1">
          Confirmação segura de entrega · {entrega.loja_nome}
        </p>
      </div>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Ban, Camera, Check, Clock, Copy, FileText, Image as ImageIcon, Pencil, Send, ShieldCheck, Undo2 } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { formatarReais } from '@/lib/dashboard/resumo';
import { ehTroca } from '@/lib/pdv/pagamentos';
import { ROTULO_PENDENCIA, pedidoDeCancelamento, type Pendencia } from '@/lib/fechamento/regras';
import { ROTULO_ORIGEM_VENDA, origemVendaValida, type TipoAnexo } from '@/lib/vendas/vendaSimples';
import { vendaCancelada } from '@/lib/vendas/situacao';
import { Vazio, erroTexto } from '@/components/contador/comum';
import { enviarFoto, enviarRecibo } from '@/components/vendas/LancarVenda';
import { EditarVenda } from '@/components/vendas/EditarVenda';
import { ModalAnexosVenda, contarAnexosVisuais } from '@/components/vendas/ModalAnexosVenda';
import { horaDaVenda, numeroDaVenda, pedir, type VendaComPendencias } from './comum';

const FOTO_DA_PENDENCIA: Partial<Record<Pendencia, TipoAnexo>> = { sem_termo: 'termo', sem_comprovante: 'comprovante' };
const ACAO = 'text-[11px] font-semibold px-2 py-1 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:border-cyan-500/50 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50';

/**
 * As vendas de hoje de quem está logado: o que falta em cada uma (com atalho para mandar a foto),
 * o recibo e o pedido de cancelamento para o gestor.
 */
export function MinhasVendasHoje({ versao, gestor = false, onEditou }: { versao?: number; gestor?: boolean; onEditou?: () => void }) {
  const [editando, setEditando] = useState<string | null>(null);
  const [vendoAnexos, setVendoAnexos] = useState<{ id: string; cliente?: string | null } | null>(null);
  const [vendas, setVendas] = useState<VendaComPendencias[] | null>(null);
  const [cancelando, setCancelando] = useState<{ id: string; motivo: string } | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await pedir<{ vendas: VendaComPendencias[] }>('/api/fechamento?meu=1');
      // Venda cancelada não entra: não é mais venda do dia nem soma no total.
      setVendas(r.vendas.filter((v) => !vendaCancelada(v)));
    } catch {
      setVendas([]);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar, versao]);

  const mandar = async (vendaId: string, tipo: TipoAnexo, arquivo: File | undefined) => {
    if (!arquivo) return;
    const erro = await enviarFoto(vendaId, tipo, arquivo).catch(() => 'Não foi possível guardar a foto.');
    if (erro) toast.error(erro);
    else {
      toast.success('Foto guardada.');
      carregar();
    }
  };

  const verFotos = (vendaId: string, cliente?: string | null) => {
    setVendoAnexos({ id: vendaId, cliente });
  };

  const reenviarRecibo = async (vendaId: string) => {
    setOcupada(vendaId);
    const r = await enviarRecibo(vendaId);
    setOcupada(null);
    if (r.fase !== 'pronto') return toast.error('Não foi possível gerar o recibo agora.');
    const enviados = [r.whatsapp === 'enviado' ? 'WhatsApp' : '', r.email === 'enviado' ? 'e-mail' : ''].filter(Boolean);
    if (enviados.length > 0) toast.success(`Recibo enviado por ${enviados.join(' e ')}.`);
    else toast.warning('O cliente não tem telefone nem e-mail válidos no cadastro. Abra o recibo e entregue.');
  };

  const enviarLembreteAtivacao = async (vendaId: string, telefoneSugerido?: string | null) => {
    const telefone =
      (telefoneSugerido && telefoneSugerido.replace(/\D/g, '').length >= 10
        ? telefoneSugerido
        : window.prompt('WhatsApp do cliente com DDD para enviar o lembrete:', telefoneSugerido || '')) || '';
    if (telefone.replace(/\D/g, '').length < 10) return;
    setOcupada(vendaId);
    try {
      await pedir('/api/vendas/enviar-link-ativacao', { vendaId, telefone, lembrete: true });
      toast.success('Lembrete com link de ativação enviado no WhatsApp!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível enviar o lembrete.');
    } finally {
      setOcupada(null);
    }
  };

  const pedirCancelamento = async (vendaId: string, corpo: { motivo: string } | { desistir: true }) => {
    setOcupada(vendaId);
    try {
      await pedir('/api/vendas/cancelamento', { vendaId, ...corpo });
      toast.success('desistir' in corpo ? 'Pedido retirado.' : 'Pedido enviado. O gestor vê no Fechamento.');
      setCancelando(null);
      await carregar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível registrar o pedido.');
    } finally {
      setOcupada(null);
    }
  };

  const total = (vendas || []).reduce((t, v) => t + (Number(v.valor) || 0), 0);
  const qtdOrganico = (vendas || []).filter((v) => origemVendaValida(v.origem_venda) === 'organico').length;
  const qtdTrafego = (vendas || []).filter((v) => origemVendaValida(v.origem_venda) === 'trafego_pago').length;
  const temOrigem = qtdOrganico > 0 || qtdTrafego > 0;

  return (
    <GlassCard className="rounded-2xl p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-foreground">Suas vendas de hoje</h3>
          <p className="text-xs text-muted-foreground">O que você lançou hoje e o que ainda falta em cada venda.</p>
          {temOrigem && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              <span className="px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                {qtdOrganico} orgânico
              </span>
              <span className="px-2 py-0.5 rounded-full border border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400">
                {qtdTrafego} tráfego pago
              </span>
            </div>
          )}
        </div>
        {vendas && vendas.length > 0 && <span className="text-sm font-bold tabular-nums text-foreground whitespace-nowrap">{formatarReais(total)}</span>}
      </div>
      {!vendas ? (
        <Vazio>Carregando...</Vazio>
      ) : vendas.length === 0 ? (
        <Vazio>Você ainda não lançou venda hoje.</Vazio>
      ) : (
        <ul className="mt-2 divide-y divide-border/60">
          {vendas.map((v) => {
            const pedido = pedidoDeCancelamento(v);
            const pendencias = v.pendencias.filter((p) => p !== 'cancelamento_pedido');
            const origem = origemVendaValida(v.origem_venda);
            const temUpgrade = Array.isArray(v.pagamentos) && v.pagamentos.some((p) => ehTroca(p as { metodo?: unknown }));
            const anexos = Array.isArray(v.anexos)
              ? (v.anexos as Array<{ tipo?: unknown; caminho?: unknown; telefone_sugerido?: string | null }>)
              : [];
            const resumoAnexos = contarAnexosVisuais(v.anexos);
            const temFoto = resumoAnexos.total > 0;
            const temFotoUpgrade = resumoAnexos.temUpgrade;
            const garantiaAtivada = anexos.some((a) => a?.tipo === 'termo_assinado');
            const marcadorAguardando = anexos.find((a) => a?.tipo === 'aguardando_ativacao');
            const aguardandoCliente = !garantiaAtivada && Boolean(marcadorAguardando);
            return (
              <li key={v.id} className="py-3 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-semibold text-foreground truncate">
                        {v.clienteNome || 'Cliente'} <span className="font-normal text-muted-foreground">· #{numeroDaVenda(v.id)} · {horaDaVenda(v.dataPagamento)}</span>
                      </p>
                      {origem && (
                        <span
                          className={
                            origem === 'organico'
                              ? 'text-[10px] font-semibold px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : 'text-[10px] font-semibold px-2 py-0.5 rounded-full border border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400'
                          }
                        >
                          {ROTULO_ORIGEM_VENDA[origem]}
                        </span>
                      )}
                      {garantiaAtivada && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-500 inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" /> Garantia ativada
                        </span>
                      )}
                      {aguardandoCliente && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 text-amber-500 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Aguardando cliente
                        </span>
                      )}
                    </div>
                    {aguardandoCliente && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className={ACAO}
                          onClick={() => {
                            const link = `${window.location.origin}/recibo/${v.id}`;
                            void navigator.clipboard?.writeText(link);
                            toast.success('Link de ativação copiado!');
                          }}
                        >
                          <Copy className="w-3 h-3" /> Copiar link
                        </button>
                        <button
                          type="button"
                          disabled={ocupada === v.id}
                          className={ACAO}
                          onClick={() => void enviarLembreteAtivacao(v.id, marcadorAguardando?.telefone_sugerido)}
                        >
                          <Send className="w-3 h-3" /> Lembrar no WhatsApp
                        </button>
                      </div>
                    )}
                    {pendencias.length === 0 ? (
                      <p className="text-[11px] text-emerald-500 inline-flex items-center gap-1">
                        <Check className="w-3 h-3" /> Tudo certo
                      </p>
                    ) : (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {pendencias.map((p) => {
                          const tipo = FOTO_DA_PENDENCIA[p];
                          const classe = 'text-[10px] font-semibold px-2 py-1 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400';
                          return tipo ? (
                            <label key={p} className={`${classe} inline-flex items-center gap-1 cursor-pointer hover:bg-amber-500/20`}>
                              <Camera className="w-3 h-3" /> {ROTULO_PENDENCIA[p]}: enviar
                              <input type="file" accept="image/*,application/pdf" capture="environment" className="sr-only" onChange={(e) => mandar(v.id, tipo, e.target.files?.[0])} />
                            </label>
                          ) : (
                            <span key={p} className={classe}>
                              {ROTULO_PENDENCIA[p]}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <span className="text-sm font-bold tabular-nums text-foreground whitespace-nowrap">{formatarReais(Number(v.valor) || 0)}</span>
                </div>

                {pedido && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">Você pediu o cancelamento: {pedido.motivo}. Aguardando o gestor.</p>
                )}

                <div className="flex flex-wrap gap-1.5">
                  <button className={ACAO} onClick={() => setEditando(v.id)}>
                    <Pencil className="w-3 h-3" /> Editar
                  </button>
                  {temUpgrade && !temFotoUpgrade && (
                    <label className={ACAO}>
                      <Camera className="w-3 h-3" /> Foto do upgrade
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          void mandar(v.id, 'upgrade', e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                  <button className={ACAO} onClick={() => verFotos(v.id, v.clienteNome)}>
                    <ImageIcon className="w-3 h-3" /> {temFoto ? `Anexos (${resumoAnexos.total})` : 'Anexos'}
                  </button>
                  <a className={ACAO} href={`/recibo/${v.id}`} target="_blank" rel="noreferrer">
                    <FileText className="w-3 h-3" /> Abrir recibo
                  </a>
                  <button className={ACAO} disabled={ocupada === v.id} onClick={() => reenviarRecibo(v.id)}>
                    <Send className="w-3 h-3" /> Reenviar recibo
                  </button>
                  {pedido ? (
                    <button className={ACAO} disabled={ocupada === v.id} onClick={() => pedirCancelamento(v.id, { desistir: true })}>
                      <Undo2 className="w-3 h-3" /> Desistir do cancelamento
                    </button>
                  ) : (
                    <button className={ACAO} onClick={() => setCancelando({ id: v.id, motivo: '' })}>
                      <Ban className="w-3 h-3" /> Pedir cancelamento
                    </button>
                  )}
                </div>

                {cancelando?.id === v.id && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      className="flex-1 h-9 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-cyan-500"
                      placeholder="Por que cancelar? (ex.: cliente desistiu, lancei errado)"
                      value={cancelando.motivo}
                      onChange={(e) => setCancelando({ id: v.id, motivo: e.target.value })}
                      autoFocus
                    />
                    <div className="flex gap-2">
                      <button className={ACAO} disabled={ocupada === v.id || cancelando.motivo.trim().length < 3} onClick={() => pedirCancelamento(v.id, { motivo: cancelando.motivo })}>
                        Enviar pedido
                      </button>
                      <button className={ACAO} onClick={() => setCancelando(null)}>
                        Voltar
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editando && <EditarVenda vendaId={editando} gestor={gestor} editarNotinha={Boolean(onEditou)} onFechar={() => setEditando(null)} onSalva={onEditou || carregar} />}
      {vendoAnexos && (
        <ModalAnexosVenda
          vendaId={vendoAnexos.id}
          clienteNome={vendoAnexos.cliente}
          onClose={() => setVendoAnexos(null)}
          onAtualizado={carregar}
        />
      )}
    </GlassCard>
  );
}

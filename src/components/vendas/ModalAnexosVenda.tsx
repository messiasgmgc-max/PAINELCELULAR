'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  PenLine,
  ShieldCheck,
} from 'lucide-react';
import { Modal } from '@/components/contador/comum';
import { numeroDaVenda, pedir } from '@/components/fechamento/comum';
import { enviarFoto } from '@/components/vendas/LancarVenda';
import type { TipoAnexo } from '@/lib/vendas/vendaSimples';

export interface AnexoVisualItem {
  tipo: 'comprovante' | 'termo' | 'upgrade' | 'termo_assinado' | string;
  caminho?: string;
  url: string | null;
  em?: string;
  ativado_em?: string;
  adicionado_em?: string;
  enviado_por?: string | null;
  cliente_nome?: string | null;
  cliente_cpf_mascarado?: string | null;
}

export function contarAnexosVisuais(anexos: unknown): {
  total: number;
  temAssinatura: boolean;
  temComprovante: boolean;
  temTermo: boolean;
  temUpgrade: boolean;
} {
  const lista = Array.isArray(anexos) ? (anexos as Array<Record<string, unknown>>) : [];
  let total = 0;
  let temAssinatura = false;
  let temComprovante = false;
  let temTermo = false;
  let temUpgrade = false;

  for (const a of lista) {
    if (!a || typeof a !== 'object') continue;
    const tipo = String(a.tipo || '');
    const temCaminho = typeof a.caminho === 'string' && a.caminho.trim().length > 0;
    const temUrl = typeof a.url === 'string' && a.url.trim().length > 0;

    if (tipo === 'termo_assinado' && (temUrl || temCaminho)) {
      temAssinatura = true;
      total += 1;
    } else if (tipo === 'comprovante' && temCaminho) {
      temComprovante = true;
      total += 1;
    } else if (tipo === 'termo' && temCaminho) {
      temTermo = true;
      total += 1;
    } else if (tipo === 'aparelho' && temCaminho) {
      total += 1;
    } else if (tipo === 'upgrade' && temCaminho) {
      temUpgrade = true;
      total += 1;
    }
  }

  return { total, temAssinatura, temComprovante, temTermo, temUpgrade };
}

const META_TIPO: Record<string, { titulo: string; badge: string }> = {
  termo_assinado: {
    titulo: 'Assinatura digital do cliente',
    badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  comprovante: {
    titulo: 'Comprovante de pagamento',
    badge: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  },
  termo: {
    titulo: 'Termo de garantia',
    badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  aparelho: { titulo: 'Foto do aparelho vendido', badge: 'text-cyan-300' },
  upgrade: {
    titulo: 'Foto do aparelho (Upgrade)',
    badge: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
  },
};

function formatarDataHora(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
}

function ehArquivoPdf(item: AnexoVisualItem): boolean {
  const c = String(item.caminho || item.url || '').toLowerCase();
  return c.endsWith('.pdf') || c.includes('.pdf?') || c.startsWith('data:application/pdf');
}

export function ModalAnexosVenda({
  vendaId,
  clienteNome,
  podeEnviar = true,
  onClose,
  onAtualizado,
}: {
  vendaId: string;
  clienteNome?: string | null;
  podeEnviar?: boolean;
  onClose: () => void;
  onAtualizado?: () => void;
}) {
  const [anexos, setAnexos] = useState<AnexoVisualItem[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviandoTipo, setEnviandoTipo] = useState<TipoAnexo | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const res = await pedir<{ anexos: AnexoVisualItem[] }>(`/api/vendas/anexos?vendaId=${vendaId}`);
      setAnexos(Array.isArray(res.anexos) ? res.anexos.filter((a) => Boolean(a?.url)) : []);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível carregar os anexos.');
      setAnexos([]);
    }
  }, [vendaId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const subir = async (tipo: TipoAnexo, arquivo?: File) => {
    if (!arquivo) return;
    setEnviandoTipo(tipo);
    try {
      const erroEnvio = await enviarFoto(vendaId, tipo, arquivo);
      if (erroEnvio) {
        toast.error(erroEnvio);
      } else {
        toast.success('Anexo salvo com sucesso.');
        await carregar();
        onAtualizado?.();
      }
    } catch {
      toast.error('Não foi possível salvar o anexo.');
    } finally {
      setEnviandoTipo(null);
    }
  };

  const codigo = numeroDaVenda(vendaId);

  return (
    <Modal titulo={`Anexos e Assinatura · #${codigo}`} onClose={onClose}>
      {clienteNome && (
        <p className="text-xs text-slate-400 -mt-2">
          Cliente: <strong className="text-slate-200">{clienteNome}</strong>
        </p>
      )}

      {anexos === null ? (
        <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
          <span className="text-xs">Carregando comprovantes, fotos e assinatura...</span>
        </div>
      ) : erro ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200">{erro}</div>
      ) : anexos.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-6 text-center space-y-2">
          <ImageIcon className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-200">Nenhum anexo nesta venda ainda</p>
          <p className="text-xs text-slate-400">
            Envie o comprovante de pagamento, o termo de garantia ou a foto do aparelho abaixo.
          </p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[58vh] overflow-y-auto pr-1">
          {anexos.map((item, idx) => {
            const meta = META_TIPO[item.tipo] || {
              titulo: 'Anexo da venda',
              badge: 'border-slate-700 bg-slate-800 text-slate-300',
            };
            const ehAssinatura = item.tipo === 'termo_assinado';
            const pdf = ehArquivoPdf(item);
            const quando = formatarDataHora(item.ativado_em || item.em || item.adicionado_em);

            return (
              <div
                key={`${item.tipo}-${item.caminho || idx}`}
                className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border ${meta.badge}`}
                    >
                      {ehAssinatura ? <PenLine className="w-3 h-3" /> : <ImageIcon className="w-3 h-3" />}
                      {meta.titulo}
                    </span>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {item.cliente_nome || item.enviado_por || 'Sistema'}
                      {item.cliente_cpf_mascarado ? ` · CPF ${item.cliente_cpf_mascarado}` : ''}
                      {quando ? ` · ${quando}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.url && !item.url.startsWith('data:') && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200"
                      >
                        <ExternalLink className="w-3 h-3" /> Abrir
                      </a>
                    )}
                    {item.url && (
                      <a
                        href={item.url}
                        download={`${item.tipo}-${codigo}.${pdf ? 'pdf' : 'png'}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200"
                      >
                        <Download className="w-3 h-3" /> Baixar
                      </a>
                    )}
                  </div>
                </div>

                {pdf ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-slate-300">
                      <FileText className="w-5 h-5 text-cyan-400 shrink-0" />
                      <span>Documento PDF anexado</span>
                    </div>
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold text-cyan-400 hover:underline"
                      >
                        Visualizar PDF
                      </a>
                    )}
                  </div>
                ) : ehAssinatura ? (
                  <div className="space-y-2">
                    <div className="bg-white rounded-xl p-3 border border-slate-200 flex items-center justify-center">
                      {item.url && (
                        <img
                          src={item.url}
                          alt="Assinatura digital do cliente"
                          className="max-h-28 w-auto object-contain"
                        />
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-400">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Termo de garantia assinado e incluído no PDF
                      </span>
                      <a
                        href={`/recibo/${vendaId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-cyan-400 hover:underline font-semibold inline-flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" /> Ver recibo
                      </a>
                    </div>
                  </div>
                ) : (
                  item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-xl overflow-hidden border border-slate-800 bg-slate-900 hover:border-cyan-500/50 transition-colors"
                    >
                      <img
                        src={item.url}
                        alt={meta.titulo}
                        className="w-full max-h-72 object-contain bg-slate-950"
                      />
                    </a>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}

      {podeEnviar && (
        <div className="pt-3 border-t border-slate-800 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Adicionar foto ou comprovante
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { tipo: 'comprovante', rotulo: 'Comprovante' },
                { tipo: 'termo', rotulo: 'Termo de garantia' },
                { tipo: 'aparelho', rotulo: 'Aparelho vendido' },
                { tipo: 'upgrade', rotulo: 'Foto do upgrade' },
              ] as Array<{ tipo: TipoAnexo; rotulo: string }>
            ).map(({ tipo, rotulo }) => (
              <label
                key={tipo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                {enviandoTipo === tipo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                ) : (
                  <Camera className="w-3.5 h-3.5 text-cyan-400" />
                )}
                {rotulo}
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  className="sr-only"
                  disabled={enviandoTipo !== null}
                  onChange={(e) => {
                    void subir(tipo, e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

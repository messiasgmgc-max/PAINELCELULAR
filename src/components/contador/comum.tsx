'use client';

import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Check, X } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { ModalPortal } from '@/components/ModalPortal';
import { cn } from '@/lib/utils';
import { formatarReais, numeroSeguro } from '@/lib/dashboard/resumo';
import { FORMAS_PAGAMENTO_CONTA, lerValorDigitado } from '@/lib/financeiro/regras';
import {
  ROTULO_TIPO,
  TIPOS_DO_COLABORADOR,
  TIPOS_DO_GESTOR,
  situacaoSolicitacao,
  type Colaborador,
  type SituacaoSolicitacao,
  type Solicitacao,
  type TipoSolicitacao,
} from '@/lib/contador/regras';
import type { Contador } from '@/hooks/useContador';

export const BOTAO_PRIMARIO =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 border border-cyan-400/30 shadow-md transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
export const BOTAO_SECUNDARIO =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border border-border bg-background/60 hover:bg-muted text-foreground transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
export const BOTAO_PERIGO =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border border-red-500/40 text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
export const CAMPO =
  'w-full h-10 rounded-xl border border-slate-700 bg-slate-800 px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-cyan-500';
export const AREA = cn(CAMPO, 'h-24 py-2 resize-none');
export const ROTULO_CAMPO = 'block text-xs font-semibold text-slate-400 mb-1';

const ROTULO_FORMA: Record<string, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_credito: 'Cartão de crédito',
  cartao_debito: 'Cartão de débito',
  boleto: 'Boleto',
  transferencia: 'Transferência',
};

const ROTULO_SITUACAO: Record<SituacaoSolicitacao, { texto: string; classe: string }> = {
  aguardando: { texto: 'Aguardando resposta', classe: 'bg-violet-500/15 text-violet-500 border-violet-500/30' },
  vencida: { texto: 'Atrasada', classe: 'bg-red-500/15 text-red-500 border-red-500/30' },
  vence_hoje: { texto: 'Pagar hoje', classe: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  a_pagar: { texto: 'A pagar', classe: 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30' },
  paga: { texto: 'Paga', classe: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' },
  recusada: { texto: 'Recusada', classe: 'bg-slate-500/15 text-muted-foreground border-slate-500/30' },
  cancelada: { texto: 'Cancelada', classe: 'bg-slate-500/15 text-muted-foreground border-slate-500/30' },
};

export function dataBr(dia?: string | null): string {
  if (!dia) return '—';
  const [a, m, d] = dia.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function nomeDoMes(mes: string): string {
  const [ano, m] = mes.split('-').map(Number);
  const nome = new Date(Date.UTC(ano, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' });
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${ano}`;
}

export function erroTexto(err: unknown): string {
  return err instanceof Error ? err.message : 'Não foi possível concluir.';
}

/** Roda uma ação mostrando o resultado em toast. Devolve true se deu certo. */
export async function comAviso(acao: () => Promise<unknown>, sucesso: string): Promise<boolean> {
  try {
    await acao();
    toast.success(sucesso);
    return true;
  } catch (err) {
    toast.error(erroTexto(err));
    return false;
  }
}

export function Modal({ titulo, onClose, children }: { titulo: string; onClose: () => void; children: ReactNode }) {
  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[9999] flex items-start justify-center p-2 sm:p-4 pt-3 sm:pt-10 bg-black/85 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
        <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-2xl text-white space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h3 className="font-bold text-base sm:text-lg">{titulo}</h3>
            <button onClick={onClose} aria-label="Fechar" className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          {children}
        </div>
      </div>
    </ModalPortal>
  );
}

export function Kpi({ titulo, valor, detalhe, tom }: { titulo: string; valor: string; detalhe?: string; tom: 'verde' | 'vermelho' | 'azul' | 'ambar' | 'violeta' }) {
  const cores = {
    verde: 'border-l-emerald-500 text-emerald-500',
    vermelho: 'border-l-red-500 text-red-500',
    azul: 'border-l-cyan-500 text-cyan-500',
    ambar: 'border-l-amber-500 text-amber-500',
    violeta: 'border-l-violet-500 text-violet-500',
  }[tom];
  return (
    <GlassCard className={cn('p-4 border-l-4 rounded-2xl', cores.split(' ')[0])}>
      <p className="text-xs sm:text-sm text-muted-foreground">{titulo}</p>
      <p className={cn('text-xl sm:text-2xl font-bold tabular-nums', cores.split(' ')[1])}>{valor}</p>
      {detalhe && <p className="text-[11px] text-muted-foreground mt-0.5">{detalhe}</p>}
    </GlassCard>
  );
}

export function Vazio({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground py-6 text-center">{children}</p>;
}

/** Uma cobrança na lista: quem, o quê, por quê, quanto e a situação. As ações vêm de quem usa. */
export function LinhaCobranca({ s, hoje, nome, acoes }: { s: Solicitacao; hoje: string; nome?: string; acoes?: ReactNode }) {
  const situacao = ROTULO_SITUACAO[situacaoSolicitacao(s, hoje)];
  const valor = numeroSeguro(s.valor);
  const concluido = s.tipo === 'pedido' && valor === 0 && s.status === 'pago';
  return (
    <div className="py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 border-b border-border/60 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-sm text-foreground truncate">{s.titulo}</span>
          <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap', situacao.classe)}>{concluido ? 'Concluído' : situacao.texto}</span>
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">
          {nome ? `${nome} · ` : ''}
          {ROTULO_TIPO[s.tipo]} · {s.status === 'pago' ? `pago em ${dataBr(s.pago_em)}${s.forma_pagamento ? ` (${ROTULO_FORMA[s.forma_pagamento] || s.forma_pagamento})` : ''}` : `para ${dataBr(s.vencimento)}`}
          {s.numero ? ` · nº ${s.numero}` : ''}
        </p>
        {s.descricao && s.origem !== 'automatico' && <p className="text-xs text-foreground/80 mt-1 break-words">Motivo: {s.descricao}</p>}
        {s.resposta && (
          <p className="text-xs text-amber-600 dark:text-amber-400 mt-1 break-words">
            Resposta{s.decidido_por ? ` de ${s.decidido_por}` : ''}: {s.resposta}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2 sm:justify-end shrink-0">
        {valor > 0 && <span className="font-bold tabular-nums text-sm text-foreground mr-1">{formatarReais(valor)}</span>}
        {acoes}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modais compartilhados
// ---------------------------------------------------------------------------

const AJUDA_TIPO: Partial<Record<TipoSolicitacao, string>> = {
  reembolso: 'Você pagou algo da loja do seu bolso (Uber, peça, frete).',
  adiantamento: 'Pedir parte do salário antes do dia.',
  pedido: 'Pedir algo que não é dinheiro: material, folga, troca de horário.',
  outro: 'Qualquer outro valor que a loja deve a você.',
  bonus: 'Prêmio por meta ou resultado.',
};

/**
 * Pedido novo. Sem `colaboradores` é o próprio colaborador pedindo (fica aguardando
 * resposta); com a lista é o gestor lançando um pagamento para alguém (já aprovado).
 */
export function ModalNovoPedido({ contador, hoje, colaboradores, onClose }: { contador: Contador; hoje: string; colaboradores?: Colaborador[]; onClose: () => void }) {
  const gestor = !!colaboradores;
  const tipos = gestor ? TIPOS_DO_GESTOR : TIPOS_DO_COLABORADOR;
  const [form, setForm] = useState({ colaborador_id: colaboradores?.[0]?.id || '', tipo: tipos[0], titulo: '', descricao: '', valor: '', vencimento: hoje });
  const [salvando, setSalvando] = useState(false);
  const semValor = form.tipo === 'pedido';

  const salvar = async () => {
    const valor = semValor && !form.valor.trim() ? 0 : lerValorDigitado(form.valor);
    if (gestor && !form.colaborador_id) return toast.error('Escolha o colaborador.');
    if (!form.titulo.trim()) return toast.error('Dê um título ao pedido.');
    if (valor === null || (!semValor && valor <= 0)) return toast.error('Informe o valor.');
    setSalvando(true);
    const ok = await comAviso(
      () =>
        contador.executar('nova_solicitacao', {
          ...(gestor ? { colaborador_id: form.colaborador_id } : {}),
          tipo: form.tipo,
          titulo: form.titulo,
          descricao: form.descricao,
          valor,
          vencimento: form.vencimento || hoje,
        }),
      gestor ? 'Pagamento lançado e enviado ao Financeiro.' : 'Pedido enviado. Você será avisado aqui quando for respondido.'
    );
    setSalvando(false);
    if (ok) onClose();
  };

  return (
    <Modal titulo={gestor ? 'Lançar pagamento para colaborador' : 'Novo pedido'} onClose={onClose}>
      <div className="space-y-3">
        {gestor && (
          <div>
            <label className={ROTULO_CAMPO}>Colaborador</label>
            <select className={CAMPO} value={form.colaborador_id} onChange={(e) => setForm({ ...form, colaborador_id: e.target.value })}>
              {colaboradores!.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={ROTULO_CAMPO}>Tipo</label>
          <select className={CAMPO} value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as TipoSolicitacao })}>
            {tipos.map((t) => (
              <option key={t} value={t}>
                {ROTULO_TIPO[t]}
              </option>
            ))}
          </select>
          {AJUDA_TIPO[form.tipo] && <p className="text-[11px] text-slate-400 mt-1">{AJUDA_TIPO[form.tipo]}</p>}
        </div>
        <div>
          <label className={ROTULO_CAMPO}>Título</label>
          <input className={CAMPO} maxLength={120} placeholder="Ex.: Uber para entregar o aparelho" value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={ROTULO_CAMPO}>Valor (R$){semValor ? ' — opcional' : ''}</label>
            <input className={CAMPO} inputMode="decimal" placeholder="0,00" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} />
          </div>
          <div>
            <label className={ROTULO_CAMPO}>{gestor ? 'Pagar em' : 'Para quando'}</label>
            <input type="date" className={CAMPO} value={form.vencimento} onChange={(e) => setForm({ ...form, vencimento: e.target.value })} />
          </div>
        </div>
        <div>
          <label className={ROTULO_CAMPO}>{gestor ? 'Motivo (opcional)' : 'Motivo'}</label>
          <textarea className={AREA} maxLength={1000} placeholder="Explique o que é e por quê." value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className={BOTAO_SECUNDARIO} onClick={onClose} disabled={salvando}>
            Voltar
          </button>
          <button className={BOTAO_PRIMARIO} onClick={salvar} disabled={salvando}>
            <Check className="w-4 h-4" /> {gestor ? 'Lançar' : 'Enviar pedido'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ModalPagar({ contador, s, nome, hoje, onClose }: { contador: Contador; s: Solicitacao; nome: string; hoje: string; onClose: () => void }) {
  const [forma, setForma] = useState('pix');
  const [pagoEm, setPagoEm] = useState(hoje);
  const [salvando, setSalvando] = useState(false);
  const valor = numeroSeguro(s.valor);

  const pagar = async () => {
    setSalvando(true);
    const ok = await comAviso(() => contador.executar('pagar', { id: s.id, forma_pagamento: forma, pago_em: pagoEm }), valor > 0 ? 'Pagamento registrado e baixado no Financeiro.' : 'Pedido concluído.');
    setSalvando(false);
    if (ok) onClose();
  };

  return (
    <Modal titulo={valor > 0 ? 'Registrar pagamento' : 'Concluir pedido'} onClose={onClose}>
      <div className="space-y-3">
        <div className="rounded-2xl bg-slate-800/70 border border-slate-700 p-3">
          <p className="text-sm font-semibold">{s.titulo}</p>
          <p className="text-xs text-slate-400">
            {nome} · {ROTULO_TIPO[s.tipo]}
          </p>
          {valor > 0 && <p className="text-2xl font-bold tabular-nums text-emerald-400 mt-1">{formatarReais(valor)}</p>}
        </div>
        {valor > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={ROTULO_CAMPO}>Como pagou</label>
              <select className={CAMPO} value={forma} onChange={(e) => setForma(e.target.value)}>
                {FORMAS_PAGAMENTO_CONTA.map((f) => (
                  <option key={f} value={f}>
                    {ROTULO_FORMA[f] || f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={ROTULO_CAMPO}>Data do pagamento</label>
              <input type="date" className={CAMPO} max={hoje} value={pagoEm} onChange={(e) => setPagoEm(e.target.value)} />
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button className={BOTAO_SECUNDARIO} onClick={onClose} disabled={salvando}>
            Voltar
          </button>
          <button className={BOTAO_PRIMARIO} onClick={pagar} disabled={salvando}>
            <Check className="w-4 h-4" /> {valor > 0 ? 'Confirmar pagamento' : 'Concluir'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

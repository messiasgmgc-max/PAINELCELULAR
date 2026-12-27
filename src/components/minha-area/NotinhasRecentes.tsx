'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileText, Pencil, ShieldCheck } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { numeroDaVenda, pedir } from '@/components/fechamento/comum';
import { EditarVenda } from '@/components/vendas/EditarVenda';
import { formatarReais } from '@/lib/dashboard/resumo';
import { useAuth } from '@/hooks/useAuth';

interface Notinha {
  id: string;
  cliente: string | null;
  vendedor: string | null;
  data: string | null;
  valor: number;
  itens: string[];
  assinada: boolean;
}

const dataVenda = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
});
const acao = 'inline-flex min-h-11 items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:border-cyan-500/50 hover:text-foreground';

export function NotinhasRecentes({ versao, gestor, onEditou }: { versao: number; gestor: boolean; onEditou: () => void }) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId;
  const [lista, setLista] = useState<Notinha[] | null>(null);
  const [erro, setErro] = useState('');
  const [editando, setEditando] = useState<string | null>(null);
  const [revisao, setRevisao] = useState(0);
  const atualizar = useCallback(() => setRevisao(v => v + 1), []);

  useEffect(() => {
    if (!lojaId) return;
    let ativo = true;
    setErro('');
    void pedir<{ notinhas: Notinha[] }>(`/api/fechamento?notinhas=1&loja_id=${encodeURIComponent(lojaId)}`)
      .then(r => { if (ativo) setLista(r.notinhas); })
      .catch(err => { if (ativo) setErro(err instanceof Error ? err.message : 'Não foi possível carregar as notinhas.'); });
    return () => { ativo = false; };
  }, [lojaId, revisao, versao]);

  return (
    <GlassCard className="rounded-xl border border-border">
      <h3 className="flex items-center gap-2 font-bold text-foreground"><FileText className="size-4 text-cyan-500" aria-hidden /> Últimas notinhas</h3>
      {erro ? (
        <div className="mt-3 flex w-full flex-wrap items-center gap-2 sm:w-auto text-sm text-muted-foreground" role="alert">
          {erro} <button className={acao} onClick={atualizar}>Tentar novamente</button>
        </div>
      ) : !lista ? (
        <p className="mt-3 text-sm text-muted-foreground">Carregando notinhas…</p>
      ) : !lista.length ? (
        <p className="mt-3 text-sm text-muted-foreground">Nenhuma notinha recente.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {lista.map(n => (
            <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 basis-52">
                <p className="text-sm font-semibold text-foreground">{n.cliente || 'Cliente a confirmar'} <span className="font-normal text-muted-foreground">· #{numeroDaVenda(n.id)}</span></p>
                {n.itens.length > 0 && <p className="break-words text-sm text-muted-foreground">{n.itens.join(' · ')}</p>}
                <p className="text-xs text-muted-foreground">
                  {n.vendedor ? `Por ${n.vendedor}` : 'Vendedor não registrado'}
                  {n.data && Number.isFinite(Date.parse(n.data)) ? ` · ${dataVenda.format(new Date(n.data))}` : ''}
                </p>
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <span className="mr-auto text-sm font-bold tabular-nums">{formatarReais(n.valor)}</span>
                <a className={acao} href={`/recibo/${n.id}`} target="_blank" rel="noopener noreferrer" aria-label={`Abrir notinha ${numeroDaVenda(n.id)}`}>Abrir</a>
                {n.assinada && (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"><ShieldCheck className="size-3.5" aria-hidden /> Assinada</span>
                )}
                <button className={acao} onClick={() => setEditando(n.id)} aria-label={`Editar notinha ${numeroDaVenda(n.id)}`}><Pencil className="size-3.5" aria-hidden /> Editar</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editando && <EditarVenda vendaId={editando} gestor={gestor} editarNotinha onFechar={() => setEditando(null)} onSalva={onEditou} />}
    </GlassCard>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, Users } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { supabase } from '@/lib/supabaseClient';
import { formatarReais, numeroSeguro } from '@/lib/dashboard/resumo';
import { ROTULO_TIPO, type Solicitacao } from '@/lib/contador/regras';

type Aberta = Solicitacao & { colaborador_nome: string };

function dataCurta(dia: string): string {
  const [, m, d] = dia.slice(0, 10).split('-');
  return `${d}/${m}`;
}

/**
 * Dashboard do dono: o que a equipe pediu e o que a loja tem a pagar a ela nos
 * próximos dias, com o motivo. Some quando não há nada (ou o módulo não foi instalado).
 */
export function CartaoPagamentosEquipe() {
  const [hoje, setHoje] = useState('');
  const [abertas, setAbertas] = useState<Aberta[]>([]);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch('/api/contador?resumo=1', { credentials: 'include', cache: 'no-store', headers: token ? { Authorization: `Bearer ${token}` } : {} });
        const json = await res.json().catch(() => null);
        if (!cancelado && res.ok && json?.ok) {
          setHoje(json.hoje);
          setAbertas(json.abertas || []);
        }
      } catch {
        // O Dashboard não depende deste cartão.
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  const pedidos = abertas.filter((s) => s.status === 'pendente');
  const limite = hoje ? new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1, Number(hoje.slice(8)) + 7)).toISOString().slice(0, 10) : '';
  const aPagar = abertas.filter((s) => s.status === 'aprovado' && s.vencimento <= limite);
  if (pedidos.length === 0 && aPagar.length === 0) return null;

  const total = aPagar.reduce((t, s) => t + numeroSeguro(s.valor), 0);
  const linhas = [...pedidos, ...aPagar].slice(0, 5);

  return (
    <GlassCard className="rounded-2xl">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="w-5 h-5 text-cyan-500 shrink-0" />
          <div className="min-w-0">
            <h3 className="font-bold text-foreground">Pagamentos da equipe</h3>
            <p className="text-xs text-muted-foreground">
              {pedidos.length > 0 ? `${pedidos.length} pedido(s) aguardando sua decisão · ` : ''}
              {formatarReais(total)} a pagar até {limite ? dataCurta(limite) : '—'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('phonecenter:abrir-contador'))}
          className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-500 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Abrir Contador <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <ul className="mt-3 divide-y divide-border/60">
        {linhas.map((s) => (
          <li key={s.id} className="py-2 flex items-center justify-between gap-3 text-sm">
            <div className="min-w-0">
              <p className="text-foreground truncate">
                <span className="font-semibold">{s.colaborador_nome || 'Colaborador'}</span> · {s.titulo}
              </p>
              <p className="text-xs text-muted-foreground truncate">
                {s.status === 'pendente' ? 'Pedido' : s.vencimento < hoje ? 'Atrasado' : 'Para'} {dataCurta(s.vencimento)} · {s.origem === 'automatico' || !s.descricao ? ROTULO_TIPO[s.tipo] : s.descricao}
              </p>
            </div>
            <span className="font-semibold tabular-nums text-foreground whitespace-nowrap">{numeroSeguro(s.valor) > 0 ? formatarReais(numeroSeguro(s.valor)) : '—'}</span>
          </li>
        ))}
      </ul>
      {pedidos.length + aPagar.length > linhas.length && <p className="text-xs text-muted-foreground mt-2">e mais {pedidos.length + aPagar.length - linhas.length}.</p>}
    </GlassCard>
  );
}

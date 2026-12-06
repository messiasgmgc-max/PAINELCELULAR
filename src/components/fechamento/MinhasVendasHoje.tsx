'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Camera, Check } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { formatarReais } from '@/lib/dashboard/resumo';
import { ROTULO_PENDENCIA, type Pendencia } from '@/lib/fechamento/regras';
import type { TipoAnexo } from '@/lib/vendas/vendaSimples';
import { Vazio } from '@/components/contador/comum';
import { enviarFoto } from '@/components/vendas/LancarVenda';
import { horaDaVenda, numeroDaVenda, pedir, type VendaComPendencias } from './comum';

const FOTO_DA_PENDENCIA: Partial<Record<Pendencia, TipoAnexo>> = { sem_termo: 'termo', sem_comprovante: 'comprovante' };

/** As vendas de hoje de quem está logado, com o que falta em cada uma e o atalho para mandar a foto. */
export function MinhasVendasHoje({ versao }: { versao?: number }) {
  const [vendas, setVendas] = useState<VendaComPendencias[] | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await pedir<{ vendas: VendaComPendencias[] }>('/api/fechamento?meu=1');
      setVendas(r.vendas);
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

  const total = (vendas || []).reduce((t, v) => t + (Number(v.valor) || 0), 0);

  return (
    <GlassCard className="rounded-2xl p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-foreground">Suas vendas de hoje</h3>
          <p className="text-xs text-muted-foreground">O que você lançou hoje e o que ainda falta em cada venda.</p>
        </div>
        {vendas && vendas.length > 0 && <span className="text-sm font-bold tabular-nums text-foreground whitespace-nowrap">{formatarReais(total)}</span>}
      </div>
      {!vendas ? (
        <Vazio>Carregando...</Vazio>
      ) : vendas.length === 0 ? (
        <Vazio>Você ainda não lançou venda hoje.</Vazio>
      ) : (
        <ul className="mt-2 divide-y divide-border/60">
          {vendas.map((v) => (
            <li key={v.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground truncate">
                  {v.clienteNome || 'Cliente'} <span className="font-normal text-muted-foreground">· #{numeroDaVenda(v.id)} · {horaDaVenda(v.dataPagamento)}</span>
                </p>
                {v.pendencias.length === 0 ? (
                  <p className="text-[11px] text-emerald-500 inline-flex items-center gap-1">
                    <Check className="w-3 h-3" /> Tudo certo
                  </p>
                ) : (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {v.pendencias.map((p) => {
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
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
}

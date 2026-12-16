'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Image as ImageIcon, Pencil, RotateCcw, ShieldCheck } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { cn } from '@/lib/utils';
import { formatarReais, rotuloFormaPagamento } from '@/lib/dashboard/resumo';
import { somarDias } from '@/lib/financeiro/regras';
import { ROTULO_ORIGEM_RESUMO, ROTULO_PENDENCIA, pedidoDeCancelamento } from '@/lib/fechamento/regras';
import { ROTULO_CATEGORIA, ROTULO_ORIGEM_VENDA, origemVendaValida } from '@/lib/vendas/vendaSimples';
import { vendaCancelada } from '@/lib/vendas/situacao';
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO, Kpi, Vazio, dataBr, erroTexto, nomeDoMes } from '@/components/contador/comum';
import { EditarVenda } from '@/components/vendas/EditarVenda';
import { ModalAnexosVenda, contarAnexosVisuais } from '@/components/vendas/ModalAnexosVenda';
import { horaDaVenda, numeroDaVenda, pedir, type DadosFechamento, type VendaComPendencias } from './comum';

function Quebra({ titulo, linhas }: { titulo: string; linhas: Array<{ nome: string; detalhe?: string; valor: number }> }) {
  return (
    <GlassCard className="rounded-2xl p-4 sm:p-5">
      <h3 className="font-bold text-foreground text-sm">{titulo}</h3>
      {linhas.length === 0 ? (
        <Vazio>Nada no período.</Vazio>
      ) : (
        <ul className="mt-2 divide-y divide-border/60">
          {linhas.map((l) => (
            <li key={l.nome} className="py-2 flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block font-semibold text-foreground truncate">{l.nome}</span>
                {l.detalhe && <span className="block text-[11px] text-muted-foreground">{l.detalhe}</span>}
              </span>
              <span className="font-bold tabular-nums text-foreground whitespace-nowrap">{formatarReais(l.valor)}</span>
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
}

function LinhaVenda({
  venda,
  onEditar,
  onVerAnexos,
}: {
  venda: VendaComPendencias;
  onEditar: () => void;
  onVerAnexos: () => void;
}) {
  const cancelada = vendaCancelada(venda);
  const resumoAnexos = contarAnexosVisuais(venda.anexos);
  const pedido = pedidoDeCancelamento(venda);
  const origem = origemVendaValida(venda.origem_venda);
  return (
    <li className={cn('py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4', cancelada && 'opacity-50')}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="text-sm font-semibold text-foreground truncate">
            {venda.clienteNome || 'Cliente'} <span className="font-normal text-muted-foreground">· #{numeroDaVenda(venda.id)}</span>
          </p>
          {origem && (
            <span
              className={
                origem === 'organico'
                  ? 'text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400'
              }
            >
              {ROTULO_ORIGEM_VENDA[origem]}
            </span>
          )}
          {resumoAnexos.temAssinatura && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-500 inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" /> Assinado
            </span>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground truncate">
          {horaDaVenda(venda.dataPagamento)} · {String(venda.vendedor || '').trim() || 'sem vendedor'}
          {cancelada ? ' · cancelada' : ''}
        </p>
        {venda.pendencias.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {venda.pendencias.map((p) => (
              <span key={p} className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                {ROTULO_PENDENCIA[p]}
              </span>
            ))}
          </div>
        )}
        {pedido && !cancelada && (
          <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
            {pedido.enviado_por} pediu para cancelar: {pedido.motivo}. Cancele pela aba Vendas.
          </p>
        )}
      </div>
      <div className="flex items-center gap-3 sm:justify-end">
        {!cancelada && (
          <button className={cn(BOTAO_SECUNDARIO, 'h-8 px-2.5')} onClick={onEditar}>
            <Pencil className="w-3.5 h-3.5" /> Editar
          </button>
        )}
        <button className={cn(BOTAO_SECUNDARIO, 'h-8 px-2.5')} onClick={onVerAnexos}>
          <ImageIcon className="w-3.5 h-3.5" /> {resumoAnexos.total > 0 ? `Anexos (${resumoAnexos.total})` : 'Anexos'}
        </button>
        <span className="text-sm font-bold tabular-nums text-foreground whitespace-nowrap">{formatarReais(Number(venda.valor) || 0)}</span>
      </div>
    </li>
  );
}

/** Fechamento do dia (ou do mês): totais por vendedor, categoria e forma, e as vendas com o que falta. */
export function SecaoFechamento() {
  const [dia, setDia] = useState('');
  const [mesInteiro, setMesInteiro] = useState(false);
  const [dados, setDados] = useState<DadosFechamento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [soPendentes, setSoPendentes] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [vendoAnexos, setVendoAnexos] = useState<{ id: string; cliente?: string | null } | null>(null);
  const pedido = useRef(0);

  const carregar = useCallback(async () => {
    const atual = ++pedido.current;
    setErro(null);
    try {
      const parametros = new URLSearchParams();
      if (dia) parametros.set('dia', dia);
      if (mesInteiro) parametros.set('mes', '1');
      const r = await pedir<DadosFechamento>(`/api/fechamento?${parametros}`);
      if (atual === pedido.current) setDados(r);
    } catch (err) {
      if (atual === pedido.current) setErro(erroTexto(err));
    }
  }, [dia, mesInteiro]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  if (erro) {
    return (
      <GlassCard className="rounded-2xl border border-red-500/40">
        <div className="flex items-center gap-3 text-red-500">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <p className="text-sm flex-1">{erro}</p>
          <button className={BOTAO_SECUNDARIO} onClick={carregar}>
            <RotateCcw className="w-4 h-4" /> Tentar de novo
          </button>
        </div>
      </GlassCard>
    );
  }
  if (!dados) {
    return (
      <div className="flex items-center justify-center min-h-[30vh]">
        <div className="h-8 w-8 animate-spin rounded-full border-3 border-primary border-t-transparent" />
      </div>
    );
  }

  const { resumo, fechamento, hoje } = dados;
  const diaAtual = dados.dia;
  const vendas = soPendentes ? dados.vendas.filter((v) => v.pendencias.length > 0) : dados.vendas;

  const gravar = async (acao: 'fechar' | 'reabrir') => {
    setGravando(true);
    try {
      await pedir('/api/fechamento', { acao, dia: diaAtual });
      toast.success(acao === 'fechar' ? `Dia ${dataBr(diaAtual)} conferido e fechado.` : 'Dia reaberto.');
      await carregar();
    } catch (err) {
      toast.error(erroTexto(err));
    } finally {
      setGravando(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2">
          <button onClick={() => setDia(somarDias(diaAtual, mesInteiro ? -Number(diaAtual.slice(8)) : -1))} aria-label="Anterior" className={cn(BOTAO_SECUNDARIO, 'px-2.5')}>
            <ChevronLeft className="w-4 h-4" />
          </button>
          {mesInteiro ? (
            <span className="min-w-[10.5rem] text-center text-sm font-bold text-foreground">{nomeDoMes(diaAtual.slice(0, 7))}</span>
          ) : (
            <input
              type="date"
              aria-label="Dia do fechamento"
              value={diaAtual}
              max={hoje}
              onChange={(e) => e.target.value && setDia(e.target.value)}
              className="h-10 rounded-xl border border-border bg-background/60 px-3 text-sm font-semibold text-foreground"
            />
          )}
          <button onClick={() => setDia(mesInteiro ? hoje : somarDias(diaAtual, 1))} disabled={diaAtual >= hoje} aria-label="Próximo" className={cn(BOTAO_SECUNDARIO, 'px-2.5')}>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          {(['Dia', 'Mês'] as const).map((rotulo, i) => (
            <button
              key={rotulo}
              onClick={() => setMesInteiro(i === 1)}
              className={cn(
                'h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border cursor-pointer',
                mesInteiro === (i === 1) ? 'bg-cyan-500/15 text-cyan-500 border-cyan-500/40' : 'bg-background/40 text-muted-foreground border-border hover:text-foreground'
              )}
            >
              {rotulo}
            </button>
          ))}
        </div>
      </div>

      {dados.semAnexos && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          As fotos das vendas ainda não estão sendo guardadas: falta rodar <code className="font-mono">supabase/migrations/20261206_fechamento_loja.sql</code> no Supabase.
        </p>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Kpi titulo="Vendido" valor={formatarReais(resumo.faturamento)} detalhe={`${resumo.quantidade} venda(s)${resumo.canceladas ? ` · ${resumo.canceladas} cancelada(s)` : ''}`} tom="azul" />
        <Kpi titulo="Lucro" valor={formatarReais(resumo.lucro)} detalhe={resumo.faturamento > 0 ? `${Math.round((resumo.lucro / resumo.faturamento) * 100)}% do vendido` : undefined} tom="verde" />
        <Kpi titulo="Com pendência" valor={String(resumo.comPendencia)} detalhe={resumo.comPendencia > 0 ? 'Foto, vendedor ou pagamento faltando' : 'Tudo conferido'} tom={resumo.comPendencia > 0 ? 'ambar' : 'verde'} />
        <Kpi
          titulo={mesInteiro ? 'Período' : 'Situação do dia'}
          valor={mesInteiro ? nomeDoMes(diaAtual.slice(0, 7)).split(' ')[0] : fechamento ? 'Fechado' : 'Aberto'}
          detalhe={mesInteiro ? 'Do dia 1 até hoje' : fechamento ? `Conferido por ${fechamento.conferido_por}` : 'Ainda não conferido'}
          tom="violeta"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-4">
        <Quebra titulo="Por vendedor" linhas={resumo.porVendedor.map((v) => ({ nome: v.vendedor, detalhe: `${v.quantidade} venda(s)`, valor: v.faturamento }))} />
        <Quebra
          titulo="Orgânico x tráfego pago"
          linhas={resumo.porOrigem.map((o) => {
            const pct = resumo.quantidade > 0 ? Math.round((o.quantidade / resumo.quantidade) * 100) : 0;
            return {
              nome: ROTULO_ORIGEM_RESUMO[o.origem],
              detalhe: `${o.quantidade} venda(s) · ${pct}%`,
              valor: o.faturamento,
            };
          })}
        />
        <Quebra titulo="Celulares x acessórios" linhas={resumo.porCategoria.map((c) => ({ nome: ROTULO_CATEGORIA[c.categoria], detalhe: `${c.unidades} unidade(s)`, valor: c.faturamento }))} />
        <Quebra titulo="Por forma de pagamento" linhas={resumo.porForma.map((f) => ({ nome: rotuloFormaPagamento(f.forma), valor: f.valor }))} />
      </div>

      <GlassCard className="rounded-2xl p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="font-bold text-foreground">Vendas {mesInteiro ? 'do mês' : `de ${dataBr(diaAtual)}`}</h3>
            <label className="mt-1 inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input type="checkbox" checked={soPendentes} onChange={(e) => setSoPendentes(e.target.checked)} /> Só as que têm pendência
            </label>
          </div>
          {!mesInteiro &&
            (fechamento ? (
              <button className={BOTAO_SECUNDARIO} onClick={() => gravar('reabrir')} disabled={gravando}>
                <RotateCcw className="w-4 h-4" /> Reabrir o dia
              </button>
            ) : (
              <button className={BOTAO_PRIMARIO} onClick={() => gravar('fechar')} disabled={gravando || resumo.quantidade === 0}>
                <Check className="w-4 h-4" /> {gravando ? 'Fechando...' : 'Conferir e fechar o dia'}
              </button>
            ))}
        </div>
        {vendas.length === 0 ? (
          <Vazio>{soPendentes ? 'Nenhuma venda com pendência.' : 'Nenhuma venda no período.'}</Vazio>
        ) : (
          <ul className="mt-2 divide-y divide-border/60">
            {vendas.map((v) => (
              <LinhaVenda
                key={v.id}
                venda={v}
                onEditar={() => setEditando(v.id)}
                onVerAnexos={() => setVendoAnexos({ id: v.id, cliente: v.clienteNome })}
              />
            ))}
          </ul>
        )}
      </GlassCard>
      {editando && <EditarVenda vendaId={editando} gestor onFechar={() => setEditando(null)} onSalva={carregar} />}
      {vendoAnexos && (
        <ModalAnexosVenda
          vendaId={vendoAnexos.id}
          clienteNome={vendoAnexos.cliente}
          onClose={() => setVendoAnexos(null)}
          onAtualizado={carregar}
        />
      )}
    </div>
  );
}

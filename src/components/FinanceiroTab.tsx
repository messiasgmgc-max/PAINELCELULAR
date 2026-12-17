'use client';

import { OperacaoLoja } from './OperacaoLoja';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  Check,
  Database,
  Lock,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useFinanceiro, type NovoLancamento } from '@/hooks/useFinanceiro';
import { GlassCard } from '@/components/GlassCard';
import { ModalPortal } from '@/components/ModalPortal';
import { cn } from '@/lib/utils';
import { formatarReais } from '@/lib/dashboard/resumo';
import {
  CATEGORIAS_DESPESA,
  CATEGORIAS_RECEITA,
  FORMAS_PAGAMENTO_CONTA,
  SEM_VENDEDOR,
  calcularComissoes,
  calcularDre,
  conferirCaixa,
  diferencaCaixa,
  fluxoProjetado,
  lerValorDigitado,
  limitesDoMes,
  resumirRegraComissao,
  resumoContas,
  situacaoLancamento,
  valorEfetivo,
  type BaseComissao,
  type Lancamento,
  type SituacaoLancamento,
  type TipoCalculoComissao,
  type TipoLancamento,
} from '@/lib/financeiro/regras';

export type SecaoFinanceiro = 'resumo' | 'contas' | 'caixa' | 'comissoes';
export type Financeiro = ReturnType<typeof useFinanceiro>;

const ROTULO_FORMA: Record<string, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_credito: 'Cartão de crédito',
  cartao_debito: 'Cartão de débito',
  boleto: 'Boleto',
  transferencia: 'Transferência',
};

const ROTULO_SITUACAO: Record<SituacaoLancamento, { texto: string; classe: string }> = {
  pago: { texto: 'Pago', classe: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' },
  vencido: { texto: 'Vencido', classe: 'bg-red-500/15 text-red-500 border-red-500/30' },
  vence_hoje: { texto: 'Vence hoje', classe: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  a_vencer: { texto: 'A vencer', classe: 'bg-slate-500/15 text-muted-foreground border-slate-500/30' },
};

const BOTAO_PRIMARIO =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 border border-cyan-400/30 shadow-md transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
const BOTAO_SECUNDARIO =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border border-border bg-background/60 hover:bg-muted text-foreground transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
const CAMPO =
  'w-full h-10 rounded-xl border border-slate-700 bg-slate-800 px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-cyan-500';
const ROTULO_CAMPO = 'block text-xs font-semibold text-slate-400 mb-1';

function dataBr(dia?: string | null): string {
  if (!dia) return '—';
  const [a, m, d] = dia.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

function dataHoraBr(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function nomeDoMes(mes: string): string {
  const [ano, m] = mes.split('-').map(Number);
  const nome = new Date(Date.UTC(ano, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' });
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${ano}`;
}

function erroTexto(err: unknown): string {
  return err instanceof Error ? err.message : ((err as { message?: string })?.message ?? 'Não foi possível concluir.');
}

function Modal({ titulo, onClose, children }: { titulo: string; onClose: () => void; children: ReactNode }) {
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

function Kpi({ titulo, valor, detalhe, tom }: { titulo: string; valor: string; detalhe?: string; tom: 'verde' | 'vermelho' | 'azul' | 'ambar' }) {
  const cores = {
    verde: 'border-l-emerald-500 text-emerald-500',
    vermelho: 'border-l-red-500 text-red-500',
    azul: 'border-l-cyan-500 text-cyan-500',
    ambar: 'border-l-amber-500 text-amber-500',
  }[tom];
  return (
    <GlassCard className={cn('p-4 border-l-4 rounded-2xl', cores.split(' ')[0])}>
      <p className="text-xs sm:text-sm text-muted-foreground">{titulo}</p>
      <p className={cn('text-xl sm:text-2xl font-bold tabular-nums', cores.split(' ')[1])}>{valor}</p>
      {detalhe && <p className="text-[11px] text-muted-foreground mt-0.5">{detalhe}</p>}
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Seções (quem escolhe a seção e o mês é o ContadorTab)
// ---------------------------------------------------------------------------

export function FinanceiroSecoes({
  fin,
  secao,
  mes,
  onMudarSecao,
  acaoComissoes,
  avisoVendedor,
}: {
  fin: Financeiro;
  secao: SecaoFinanceiro;
  mes: string;
  onMudarSecao: (secao: SecaoFinanceiro) => void;
  /** Botão extra no topo de Comissões (fechar o mês). */
  acaoComissoes?: ReactNode;
  /** Aviso embaixo do nome do vendedor em Comissões (ex.: sem ficha). */
  avisoVendedor?: (vendedor: string) => string | null;
}) {
  const [conciliacaoAberta, setConciliacaoAberta] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('op') === 'conciliacao') setConciliacaoAberta(true);
  }, []);
  return (
    <>
      <button type="button" aria-expanded={conciliacaoAberta} aria-controls="financeiro-conciliacao"
        onClick={() => setConciliacaoAberta(a => !a)} className={BOTAO_SECUNDARIO}>
        {conciliacaoAberta ? 'Recolher conciliação' : 'Conciliar Pix e cartão'}
      </button>
      <div id="financeiro-conciliacao" hidden={!conciliacaoAberta}>
        {conciliacaoAberta && <OperacaoLoja inicial="pix-cartao" />}
      </div>
      {fin.migrationPendente ? (
        <GlassCard className="rounded-2xl border border-amber-500/40">
          <div className="flex items-start gap-3">
            <Database className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-foreground">Falta criar as tabelas do Financeiro</p>
              <p className="text-sm text-muted-foreground">
                Rode o arquivo <code className="font-mono text-xs">supabase/migrations/20261204_financeiro.sql</code> no SQL Editor do Supabase e
                recarregue esta aba.
              </p>
              <button onClick={fin.recarregar} className={cn(BOTAO_SECUNDARIO, 'mt-2')}>
                <RotateCcw className="w-4 h-4" /> Tentar de novo
              </button>
            </div>
          </div>
        </GlassCard>
      ) : fin.error ? (
        <GlassCard className="rounded-2xl border border-red-500/40">
          <div className="flex items-center gap-3 text-red-500">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <p className="text-sm">{fin.error}</p>
            <button onClick={fin.recarregar} className={cn(BOTAO_SECUNDARIO, 'ml-auto')}>
              Tentar de novo
            </button>
          </div>
        </GlassCard>
      ) : fin.loading && fin.lancamentos.length === 0 && fin.sessoes.length === 0 && fin.vendasMes.length === 0 ? (
        <div className="flex items-center justify-center min-h-[30vh]">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-primary border-t-transparent" />
        </div>
      ) : (
        <>
          {secao === 'resumo' && <SecaoResumo fin={fin} mes={mes} onVerContas={() => onMudarSecao('contas')} />}
          {secao === 'contas' && <SecaoContas fin={fin} />}
          {secao === 'caixa' && <SecaoCaixa fin={fin} />}
          {secao === 'comissoes' && <SecaoComissoes fin={fin} mes={mes} acao={acaoComissoes} avisoVendedor={avisoVendedor} />}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Resumo & DRE
// ---------------------------------------------------------------------------

function LinhaDre({ rotulo, valor, sinal, forte, sub }: { rotulo: string; valor: number; sinal?: '+' | '-'; forte?: boolean; sub?: boolean }) {
  return (
    <div className={cn('flex items-center justify-between gap-3 py-2', forte && 'border-t border-border font-bold', sub && 'pl-4 py-1')}>
      <span className={cn('text-sm', sub ? 'text-muted-foreground text-xs' : 'text-foreground')}>
        {sinal && <span className="inline-block w-4 text-muted-foreground">{sinal === '-' ? '−' : '+'}</span>}
        {rotulo}
      </span>
      <span className={cn('tabular-nums text-sm', sub && 'text-xs text-muted-foreground', forte && (valor < 0 ? 'text-red-500' : 'text-emerald-500'))}>
        {formatarReais(valor)}
      </span>
    </div>
  );
}

function SecaoResumo({ fin, mes, onVerContas }: { fin: Financeiro; mes: string; onVerContas: () => void }) {
  const { inicio, fim } = limitesDoMes(mes);
  const dre = useMemo(() => calcularDre(fin.vendasMes, fin.lancamentos, inicio, fim, fin.ordensMes), [fin.vendasMes, fin.lancamentos, inicio, fim, fin.ordensMes]);
  // Contas + parcelas do crediário em aberto. O DRE acima não usa isto: a venda no crediário já entrou como receita.
  const aPagarEReceber = useMemo(
    () => [...fin.lancamentos, ...fin.recebiveisCrediario, ...fin.recebiveisFiado],
    [fin.lancamentos, fin.recebiveisCrediario, fin.recebiveisFiado]
  );
  const contas = useMemo(() => resumoContas(aPagarEReceber, fin.hoje), [aPagarEReceber, fin.hoje]);
  const fluxo = useMemo(() => fluxoProjetado(aPagarEReceber, fin.hoje, 30), [aPagarEReceber, fin.hoje]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Kpi
          titulo="Resultado do mês"
          valor={formatarReais(dre.resultado)}
          detalhe={dre.margem === null ? 'Sem vendas no mês' : `Margem de ${dre.margem.toLocaleString('pt-BR')}% sobre a receita`}
          tom={dre.resultado < 0 ? 'vermelho' : 'verde'}
        />
        <Kpi titulo="Despesas pagas" valor={formatarReais(dre.despesas)} detalhe={`${dre.despesasPorCategoria.length} categoria(s)`} tom="ambar" />
        <Kpi
          titulo="A pagar em aberto"
          valor={formatarReais(contas.pagarAberto)}
          detalhe={contas.pagarVencido > 0 ? `${formatarReais(contas.pagarVencido)} vencido` : `${formatarReais(contas.pagarProximos7Dias)} até 7 dias`}
          tom={contas.pagarVencido > 0 ? 'vermelho' : 'azul'}
        />
        <Kpi
          titulo="A receber em aberto"
          valor={formatarReais(contas.receberAberto)}
          detalhe={contas.receberVencido > 0 ? `${formatarReais(contas.receberVencido)} atrasado` : 'Contas lançadas aqui'}
          tom="azul"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GlassCard className="rounded-2xl p-4 sm:p-6">
          <h3 className="font-bold text-foreground">DRE — {nomeDoMes(mes)}</h3>
          <p className="text-xs text-muted-foreground mb-2">
            {dre.quantidadeVendas} venda(s) e {dre.quantidadeOs} OS entregue(s); despesas pela data em que foram pagas.
          </p>
          <LinhaDre rotulo="Receita de vendas" valor={dre.receitaVendas} />
          <LinhaDre rotulo="Custo dos produtos vendidos" valor={dre.custoMercadoria} sinal="-" />
          <LinhaDre rotulo="Lucro bruto" valor={dre.lucroBruto} forte />
          <LinhaDre rotulo="Taxas de cartão" valor={dre.taxasCartao} sinal="-" />
          <LinhaDre rotulo="Lucro dos serviços (OS)" valor={dre.lucroServicos} sinal="+" />
          {dre.quantidadeOs > 0 && (
            <LinhaDre rotulo={`Receita ${formatarReais(dre.receitaServicos)} − peças e custos ${formatarReais(dre.custoServicos)}`} valor={dre.lucroServicos} sub />
          )}
          <LinhaDre rotulo="Outras receitas" valor={dre.outrasReceitas} sinal="+" />
          <LinhaDre rotulo="Despesas" valor={dre.despesas} sinal="-" />
          {dre.despesasPorCategoria.map((c) => (
            <LinhaDre key={c.categoria} rotulo={c.categoria} valor={c.valor} sub />
          ))}
          <LinhaDre rotulo="Resultado líquido" valor={dre.resultado} forte />
          {dre.comprasPagas > 0 && (
            <p className="text-xs text-muted-foreground mt-2">
              {formatarReais(dre.comprasPagas)} pagos a fornecedores no mês não entram como despesa: viram custo quando o produto é vendido.
            </p>
          )}
        </GlassCard>

        <GlassCard className="rounded-2xl p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-bold text-foreground">Próximos 30 dias</h3>
              <p className="text-xs text-muted-foreground mb-2">Contas em aberto pelo vencimento. O saldo parte de zero.</p>
            </div>
            <button onClick={onVerContas} className={cn(BOTAO_SECUNDARIO, 'h-8 px-3 text-xs')}>
              Ver contas
            </button>
          </div>
          {fluxo.primeiroDiaNegativo && (
            <div className="flex items-center gap-2 text-xs text-amber-500 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 mb-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              As saídas passam das entradas lançadas a partir de {dataBr(fluxo.primeiroDiaNegativo)}.
            </div>
          )}
          {fluxo.dias.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">Nenhuma conta em aberto para os próximos 30 dias.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground text-left">
                    <th className="py-1.5 font-medium">Dia</th>
                    <th className="py-1.5 font-medium text-right">Entradas</th>
                    <th className="py-1.5 font-medium text-right">Saídas</th>
                    <th className="py-1.5 font-medium text-right">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {fluxo.dias.map((d) => (
                    <tr key={d.dia} className="border-t border-border/60">
                      <td className="py-1.5 text-foreground whitespace-nowrap">
                        {dataBr(d.dia)}
                        {d.incluiVencidas && <span className="ml-1.5 text-[10px] text-red-500">+ vencidas</span>}
                      </td>
                      <td className="py-1.5 text-right tabular-nums text-emerald-500">{d.entradas ? formatarReais(d.entradas) : '—'}</td>
                      <td className="py-1.5 text-right tabular-nums text-red-500">{d.saidas ? formatarReais(d.saidas) : '—'}</td>
                      <td className={cn('py-1.5 text-right tabular-nums font-semibold', d.saldo < 0 ? 'text-red-500' : 'text-foreground')}>
                        {formatarReais(d.saldo)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Contas a pagar e a receber
// ---------------------------------------------------------------------------

type FiltroContas = 'abertas' | 'vencidas' | 'pagas' | 'todas';

const FORM_VAZIO = { descricao: '', categoria: 'Outros', pessoa: '', valor: '', vencimento: '', recorrencia: 'nenhuma' as 'nenhuma' | 'mensal', observacao: '' };

function SecaoContas({ fin }: { fin: Financeiro }) {
  const [tipo, setTipo] = useState<TipoLancamento>('pagar');
  const [filtro, setFiltro] = useState<FiltroContas>('abertas');
  const [busca, setBusca] = useState('');
  const [form, setForm] = useState<(typeof FORM_VAZIO & { id?: string }) | null>(null);
  const [baixa, setBaixa] = useState<{ conta: Lancamento; pagoEm: string; valor: string; forma: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return fin.lancamentos
      .filter((l) => l.tipo === tipo)
      .map((l) => ({ l, situacao: situacaoLancamento(l, fin.hoje) }))
      .filter(({ l, situacao }) => {
        if (filtro === 'abertas' && situacao === 'pago') return false;
        if (filtro === 'vencidas' && situacao !== 'vencido') return false;
        if (filtro === 'pagas' && situacao !== 'pago') return false;
        if (!termo) return true;
        return [l.descricao, l.categoria, l.pessoa].some((c) => (c || '').toLowerCase().includes(termo));
      })
      .sort((a, b) =>
        filtro === 'pagas' ? (b.l.pago_em || '').localeCompare(a.l.pago_em || '') : a.l.vencimento.localeCompare(b.l.vencimento)
      );
  }, [fin.lancamentos, fin.hoje, tipo, filtro, busca]);

  const total = useMemo(() => lista.reduce((t, { l }) => t + valorEfetivo(l), 0), [lista]);
  const categorias = tipo === 'pagar' ? CATEGORIAS_DESPESA : CATEGORIAS_RECEITA;

  const executar = async (acao: () => Promise<void>, sucesso: string) => {
    setSalvando(true);
    try {
      await acao();
      toast.success(sucesso);
      return true;
    } catch (err) {
      toast.error(erroTexto(err));
      return false;
    } finally {
      setSalvando(false);
    }
  };

  const salvarForm = async () => {
    if (!form) return;
    const valor = lerValorDigitado(form.valor);
    if (!form.descricao.trim()) return toast.error('Informe a descrição.');
    if (valor === null || valor <= 0) return toast.error('Informe um valor maior que zero.');
    if (!form.vencimento) return toast.error('Informe o vencimento.');
    const dados: NovoLancamento = {
      tipo,
      descricao: form.descricao.trim(),
      categoria: form.categoria,
      pessoa: form.pessoa.trim(),
      valor,
      vencimento: form.vencimento,
      recorrencia: form.recorrencia,
      observacao: form.observacao.trim(),
    };
    const ok = await executar(
      () => (form.id ? fin.atualizarLancamento(form.id, dados) : fin.criarLancamento(dados)),
      form.id ? 'Conta atualizada.' : 'Conta lançada.'
    );
    if (ok) setForm(null);
  };

  const confirmarBaixa = async () => {
    if (!baixa) return;
    const valor = lerValorDigitado(baixa.valor);
    if (valor === null || valor <= 0) return toast.error('Informe o valor pago.');
    if (!baixa.pagoEm) return toast.error('Informe a data.');
    const ok = await executar(
      () => fin.darBaixa(baixa.conta, { pagoEm: baixa.pagoEm, valorPago: valor, forma: baixa.forma }),
      baixa.conta.recorrencia === 'mensal' ? 'Baixa registrada. A do próximo mês já foi lançada.' : 'Baixa registrada.'
    );
    if (ok) setBaixa(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col md:flex-row gap-2 md:items-center">
        <div className="flex rounded-xl border border-border overflow-hidden shrink-0 self-start">
          {(['pagar', 'receber'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTipo(t)}
              className={cn(
                'h-10 px-4 text-xs sm:text-sm font-semibold transition-colors cursor-pointer',
                tipo === t ? (t === 'pagar' ? 'bg-red-500/15 text-red-500' : 'bg-emerald-500/15 text-emerald-500') : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t === 'pagar' ? 'A pagar' : 'A receber'}
            </button>
          ))}
        </div>
        <select value={filtro} onChange={(e) => setFiltro(e.target.value as FiltroContas)} className="input-glass h-10 py-0 md:w-40" aria-label="Filtrar contas">
          <option value="abertas">Em aberto</option>
          <option value="vencidas">Vencidas</option>
          <option value="pagas">{tipo === 'pagar' ? 'Pagas' : 'Recebidas'}</option>
          <option value="todas">Todas</option>
        </select>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por descrição, categoria ou pessoa" className="input-glass h-10 flex-1" />
        <button onClick={() => setForm({ ...FORM_VAZIO, vencimento: fin.hoje })} className={BOTAO_PRIMARIO}>
          <Plus className="w-4 h-4" /> {tipo === 'pagar' ? 'Nova conta a pagar' : 'Nova conta a receber'}
        </button>
      </div>

      <GlassCard className="rounded-2xl p-0">
        {lista.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-10 px-4">
            {fin.lancamentos.some((l) => l.tipo === tipo)
              ? 'Nenhuma conta neste filtro.'
              : tipo === 'pagar'
                ? 'Lance aluguel, salários e fornecedores para ver o lucro real da loja.'
                : 'Lance aqui o que a loja tem a receber fora das vendas (serviços, reembolsos, aportes).'}
          </p>
        ) : (
          <>
            <ul className="divide-y divide-border/60">
              {lista.map(({ l, situacao }) => (
                <li key={l.id} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-foreground break-words">{l.descricao}</span>
                      <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full border', ROTULO_SITUACAO[situacao].classe)}>
                        {ROTULO_SITUACAO[situacao].texto}
                      </span>
                      {l.recorrencia === 'mensal' && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-cyan-500">
                          <Repeat className="w-3 h-3" /> mensal
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {l.categoria}
                      {l.pessoa ? ` · ${l.pessoa}` : ''} · vence {dataBr(l.vencimento)}
                      {situacao === 'pago' ? ` · ${tipo === 'pagar' ? 'pago' : 'recebido'} em ${dataBr(l.pago_em)}${l.forma_pagamento ? ` (${ROTULO_FORMA[l.forma_pagamento] || l.forma_pagamento})` : ''}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-2">
                    <span className={cn('font-bold tabular-nums text-sm', tipo === 'pagar' ? 'text-red-500' : 'text-emerald-500')}>
                      {formatarReais(valorEfetivo(l))}
                    </span>
                    <div className="flex items-center gap-1">
                      {situacao === 'pago' ? (
                        <button
                          onClick={() => executar(() => fin.desfazerBaixa(l.id), 'Baixa desfeita.')}
                          disabled={salvando}
                          title="Desfazer baixa"
                          aria-label="Desfazer baixa"
                          className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => setBaixa({ conta: l, pagoEm: fin.hoje, valor: String(l.valor).replace('.', ','), forma: 'pix' })}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" /> {tipo === 'pagar' ? 'Pagar' : 'Receber'}
                          </button>
                          <button
                            onClick={() =>
                              setForm({
                                id: l.id,
                                descricao: l.descricao,
                                categoria: l.categoria,
                                pessoa: l.pessoa || '',
                                valor: String(l.valor).replace('.', ','),
                                vencimento: l.vencimento,
                                recorrencia: l.recorrencia,
                                observacao: l.observacao || '',
                              })
                            }
                            title="Editar"
                            aria-label="Editar conta"
                            className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => {
                          if (window.confirm(`Excluir "${l.descricao}"?`)) executar(() => fin.excluirLancamento(l.id), 'Conta excluída.');
                        }}
                        disabled={salvando}
                        title="Excluir"
                        aria-label="Excluir conta"
                        className="p-2 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between px-4 py-3 border-t border-border text-sm">
              <span className="text-muted-foreground">{lista.length} conta(s)</span>
              <span className="font-bold tabular-nums text-foreground">{formatarReais(total)}</span>
            </div>
          </>
        )}
      </GlassCard>

      {form && (
        <Modal titulo={`${form.id ? 'Editar' : 'Nova'} conta a ${tipo}`} onClose={() => setForm(null)}>
          <div className="space-y-3">
            <div>
              <label className={ROTULO_CAMPO}>Descrição</label>
              <input autoFocus value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} placeholder={tipo === 'pagar' ? 'Ex.: Aluguel da loja' : 'Ex.: Conserto do João'} className={CAMPO} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={ROTULO_CAMPO}>Valor (R$)</label>
                <input inputMode="decimal" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} placeholder="0,00" className={CAMPO} />
              </div>
              <div>
                <label className={ROTULO_CAMPO}>Vencimento</label>
                <input type="date" value={form.vencimento} onChange={(e) => setForm({ ...form, vencimento: e.target.value })} className={CAMPO} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={ROTULO_CAMPO}>Categoria</label>
                <select value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })} className={CAMPO}>
                  {[...new Set([...categorias, form.categoria])].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={ROTULO_CAMPO}>{tipo === 'pagar' ? 'Fornecedor / favorecido' : 'Quem paga'}</label>
                <input value={form.pessoa} onChange={(e) => setForm({ ...form, pessoa: e.target.value })} placeholder="Opcional" className={CAMPO} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.recorrencia === 'mensal'}
                onChange={(e) => setForm({ ...form, recorrencia: e.target.checked ? 'mensal' : 'nenhuma' })}
                className="w-4 h-4 accent-cyan-500"
              />
              Repete todo mês (ao dar baixa, a do mês seguinte é lançada)
            </label>
            <div>
              <label className={ROTULO_CAMPO}>Observação</label>
              <input value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} placeholder="Opcional" className={CAMPO} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setForm(null)} className="h-10 px-4 rounded-xl text-sm font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer">
                Cancelar
              </button>
              <button onClick={salvarForm} disabled={salvando} className={BOTAO_PRIMARIO}>
                {salvando ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {baixa && (
        <Modal titulo={baixa.conta.tipo === 'pagar' ? 'Registrar pagamento' : 'Registrar recebimento'} onClose={() => setBaixa(null)}>
          <div className="space-y-3">
            <p className="text-sm text-slate-300">
              {baixa.conta.descricao} · vence {dataBr(baixa.conta.vencimento)}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={ROTULO_CAMPO}>Valor (R$)</label>
                <input autoFocus inputMode="decimal" value={baixa.valor} onChange={(e) => setBaixa({ ...baixa, valor: e.target.value })} className={CAMPO} />
              </div>
              <div>
                <label className={ROTULO_CAMPO}>Data</label>
                <input type="date" value={baixa.pagoEm} max={fin.hoje} onChange={(e) => setBaixa({ ...baixa, pagoEm: e.target.value })} className={CAMPO} />
              </div>
            </div>
            <div>
              <label className={ROTULO_CAMPO}>Forma</label>
              <select value={baixa.forma} onChange={(e) => setBaixa({ ...baixa, forma: e.target.value })} className={CAMPO}>
                {FORMAS_PAGAMENTO_CONTA.map((f) => (
                  <option key={f} value={f}>
                    {ROTULO_FORMA[f]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setBaixa(null)} className="h-10 px-4 rounded-xl text-sm font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer">
                Cancelar
              </button>
              <button onClick={confirmarBaixa} disabled={salvando} className={BOTAO_PRIMARIO}>
                {salvando ? 'Salvando...' : 'Confirmar'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Caixa do balcão
// ---------------------------------------------------------------------------

function SecaoCaixa({ fin }: { fin: Financeiro }) {
  const aberta = fin.sessoes.find((s) => !s.fechado_em) || null;
  const fechadas = fin.sessoes.filter((s) => s.fechado_em);
  const movimentosAbertos = useMemo(() => fin.movimentos.filter((m) => aberta && m.sessao_id === aberta.id), [fin.movimentos, aberta]);
  const conferencia = useMemo(
    () => (aberta ? conferirCaixa(aberta, fin.vendasCaixa, movimentosAbertos, new Date(), fin.recebimentosCaixa) : null),
    [aberta, fin.vendasCaixa, movimentosAbertos, fin.recebimentosCaixa]
  );

  const [abertura, setAbertura] = useState('');
  const [movimento, setMovimento] = useState<{ tipo: 'sangria' | 'suprimento'; valor: string; motivo: string } | null>(null);
  const [fechamento, setFechamento] = useState<{ contado: string; observacao: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const executar = async (acao: () => Promise<void>, sucesso: string) => {
    setSalvando(true);
    try {
      await acao();
      toast.success(sucesso);
      return true;
    } catch (err) {
      toast.error(erroTexto(err));
      return false;
    } finally {
      setSalvando(false);
    }
  };

  const abrir = async () => {
    const valor = abertura.trim() === '' ? 0 : lerValorDigitado(abertura);
    if (valor === null) return toast.error('Valor de abertura inválido.');
    if (await executar(() => fin.abrirCaixa(valor), 'Caixa aberto.')) setAbertura('');
  };

  const salvarMovimento = async () => {
    if (!movimento || !aberta || !conferencia) return;
    const valor = lerValorDigitado(movimento.valor);
    if (valor === null || valor <= 0) return toast.error('Informe um valor maior que zero.');
    if (movimento.tipo === 'sangria' && valor > conferencia.esperado) {
      return toast.error(`Só há ${formatarReais(conferencia.esperado)} em dinheiro no caixa.`);
    }
    if (!movimento.motivo.trim()) return toast.error('Informe o motivo.');
    const ok = await executar(
      () => fin.registrarMovimento(aberta.id, movimento.tipo, valor, movimento.motivo.trim()),
      movimento.tipo === 'sangria' ? 'Sangria registrada.' : 'Suprimento registrado.'
    );
    if (ok) setMovimento(null);
  };

  const contado = fechamento ? lerValorDigitado(fechamento.contado) : null;
  const diferenca = conferencia && contado !== null ? diferencaCaixa(conferencia.esperado, contado) : null;

  const fechar = async () => {
    if (!fechamento || !aberta || !conferencia) return;
    if (contado === null || diferenca === null) return toast.error('Informe o valor contado na gaveta.');
    if (diferenca !== 0 && !fechamento.observacao.trim()) return toast.error('Explique a diferença na observação.');
    const ok = await executar(
      () => fin.fecharCaixa(aberta.id, { esperado: conferencia.esperado, contado, diferenca, observacao: fechamento.observacao.trim() }),
      'Caixa fechado.'
    );
    if (ok) setFechamento(null);
  };

  return (
    <div className="space-y-4">
      {!aberta || !conferencia ? (
        <GlassCard className="rounded-2xl p-4 sm:p-6">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center border border-cyan-500/30">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-foreground">Caixa fechado</h3>
              <p className="text-xs text-muted-foreground">Abra o caixa informando o troco que está na gaveta.</p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
            <div className="sm:w-56">
              <label className="block text-xs font-semibold text-muted-foreground mb-1">Troco inicial (R$)</label>
              <input inputMode="decimal" value={abertura} onChange={(e) => setAbertura(e.target.value)} placeholder="0,00" className="input-glass h-10" />
            </div>
            <button onClick={abrir} disabled={salvando} className={BOTAO_PRIMARIO}>
              <Unlock className="w-4 h-4" /> Abrir caixa
            </button>
          </div>
        </GlassCard>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <Kpi titulo="Dinheiro esperado na gaveta" valor={formatarReais(conferencia.esperado)} detalhe={`Aberto ${dataHoraBr(aberta.aberto_em)}${aberta.aberto_por ? ` por ${aberta.aberto_por}` : ''}`} tom="verde" />
            <Kpi titulo="Vendas em dinheiro" valor={formatarReais(conferencia.vendasDinheiro)} detalhe={`${conferencia.quantidadeVendasDinheiro} venda(s) no turno${conferencia.crediarioDinheiro > 0 ? ` · + ${formatarReais(conferencia.crediarioDinheiro)} de crediário` : ''}`} tom="azul" />
            <Kpi titulo="Suprimentos" valor={formatarReais(conferencia.suprimentos)} detalhe={`Troco inicial ${formatarReais(conferencia.abertura)}`} tom="azul" />
            <Kpi titulo="Sangrias" valor={formatarReais(conferencia.sangrias)} tom="ambar" />
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={() => setMovimento({ tipo: 'sangria', valor: '', motivo: '' })} className={BOTAO_SECUNDARIO}>
              <ArrowUpCircle className="w-4 h-4 text-amber-500" /> Sangria
            </button>
            <button onClick={() => setMovimento({ tipo: 'suprimento', valor: '', motivo: '' })} className={BOTAO_SECUNDARIO}>
              <ArrowDownCircle className="w-4 h-4 text-emerald-500" /> Suprimento
            </button>
            <button onClick={fin.recarregar} disabled={fin.loading} className={BOTAO_SECUNDARIO}>
              <RotateCcw className={cn('w-4 h-4', fin.loading && 'animate-spin')} /> Atualizar
            </button>
            <button onClick={() => setFechamento({ contado: '', observacao: '' })} className={cn(BOTAO_PRIMARIO, 'sm:ml-auto')}>
              <Lock className="w-4 h-4" /> Fechar caixa
            </button>
          </div>

          <GlassCard className="rounded-2xl p-4 sm:p-6">
            <h3 className="font-bold text-foreground mb-2">Movimentos do turno</h3>
            {movimentosAbertos.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma sangria ou suprimento neste turno.</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {movimentosAbertos.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="text-foreground break-words">
                        {m.tipo === 'sangria' ? 'Sangria' : 'Suprimento'} · {m.motivo || 'Sem motivo'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {dataHoraBr(m.created_at)}
                        {m.criado_por ? ` · ${m.criado_por}` : ''}
                      </p>
                    </div>
                    <span className={cn('font-bold tabular-nums shrink-0', m.tipo === 'sangria' ? 'text-amber-500' : 'text-emerald-500')}>
                      {m.tipo === 'sangria' ? '−' : '+'} {formatarReais(Number(m.valor))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </GlassCard>
        </>
      )}

      <GlassCard className="rounded-2xl p-4 sm:p-6">
        <h3 className="font-bold text-foreground mb-2">Últimos fechamentos</h3>
        {fechadas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum caixa fechado ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[34rem]">
              <thead>
                <tr className="text-xs text-muted-foreground text-left">
                  <th className="py-1.5 font-medium">Aberto</th>
                  <th className="py-1.5 font-medium">Fechado</th>
                  <th className="py-1.5 font-medium text-right">Esperado</th>
                  <th className="py-1.5 font-medium text-right">Contado</th>
                  <th className="py-1.5 font-medium text-right">Diferença</th>
                </tr>
              </thead>
              <tbody>
                {fechadas.map((s) => {
                  const dif = Number(s.diferenca) || 0;
                  return (
                    <tr key={s.id} className="border-t border-border/60" title={s.observacao || undefined}>
                      <td className="py-1.5 text-foreground whitespace-nowrap">{dataHoraBr(s.aberto_em)}</td>
                      <td className="py-1.5 text-foreground whitespace-nowrap">
                        {dataHoraBr(s.fechado_em)}
                        {s.fechado_por ? <span className="text-xs text-muted-foreground"> · {s.fechado_por}</span> : null}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{formatarReais(Number(s.valor_esperado) || 0)}</td>
                      <td className="py-1.5 text-right tabular-nums">{formatarReais(Number(s.valor_contado) || 0)}</td>
                      <td className={cn('py-1.5 text-right tabular-nums font-semibold', dif === 0 ? 'text-emerald-500' : dif < 0 ? 'text-red-500' : 'text-amber-500')}>
                        {dif === 0 ? 'Bateu' : `${dif > 0 ? '+' : '−'} ${formatarReais(Math.abs(dif))}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {movimento && (
        <Modal titulo={movimento.tipo === 'sangria' ? 'Sangria (retirada de dinheiro)' : 'Suprimento (entrada de dinheiro)'} onClose={() => setMovimento(null)}>
          <div className="space-y-3">
            <div>
              <label className={ROTULO_CAMPO}>Valor (R$)</label>
              <input autoFocus inputMode="decimal" value={movimento.valor} onChange={(e) => setMovimento({ ...movimento, valor: e.target.value })} placeholder="0,00" className={CAMPO} />
            </div>
            <div>
              <label className={ROTULO_CAMPO}>Motivo</label>
              <input value={movimento.motivo} onChange={(e) => setMovimento({ ...movimento, motivo: e.target.value })} placeholder={movimento.tipo === 'sangria' ? 'Ex.: Depósito no banco' : 'Ex.: Reforço de troco'} className={CAMPO} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setMovimento(null)} className="h-10 px-4 rounded-xl text-sm font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer">
                Cancelar
              </button>
              <button onClick={salvarMovimento} disabled={salvando} className={BOTAO_PRIMARIO}>
                {salvando ? 'Salvando...' : 'Registrar'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {fechamento && conferencia && (
        <Modal titulo="Fechar caixa" onClose={() => setFechamento(null)}>
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-800/70 border border-slate-700 p-3 text-sm space-y-1">
              <div className="flex justify-between"><span className="text-slate-400">Troco inicial</span><span className="tabular-nums">{formatarReais(conferencia.abertura)}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">+ Vendas em dinheiro</span><span className="tabular-nums">{formatarReais(conferencia.vendasDinheiro)}</span></div>
              {conferencia.crediarioDinheiro > 0 && (
                <div className="flex justify-between"><span className="text-slate-400">+ Crediário em dinheiro ({conferencia.quantidadeCrediario})</span><span className="tabular-nums">{formatarReais(conferencia.crediarioDinheiro)}</span></div>
              )}
              <div className="flex justify-between"><span className="text-slate-400">+ Suprimentos</span><span className="tabular-nums">{formatarReais(conferencia.suprimentos)}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">− Sangrias</span><span className="tabular-nums">{formatarReais(conferencia.sangrias)}</span></div>
              <div className="flex justify-between font-bold border-t border-slate-700 pt-1"><span>Esperado</span><span className="tabular-nums">{formatarReais(conferencia.esperado)}</span></div>
            </div>
            <div>
              <label className={ROTULO_CAMPO}>Dinheiro contado na gaveta (R$)</label>
              <input autoFocus inputMode="decimal" value={fechamento.contado} onChange={(e) => setFechamento({ ...fechamento, contado: e.target.value })} placeholder="0,00" className={CAMPO} />
            </div>
            {diferenca !== null && (
              <p className={cn('text-sm font-bold', diferenca === 0 ? 'text-emerald-400' : diferenca < 0 ? 'text-red-400' : 'text-amber-400')}>
                {diferenca === 0 ? 'O caixa bateu.' : diferenca < 0 ? `Faltam ${formatarReais(Math.abs(diferenca))}.` : `Sobram ${formatarReais(diferenca)}.`}
              </p>
            )}
            <div>
              <label className={ROTULO_CAMPO}>Observação{diferenca ? ' (obrigatória quando há diferença)' : ''}</label>
              <input value={fechamento.observacao} onChange={(e) => setFechamento({ ...fechamento, observacao: e.target.value })} className={CAMPO} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setFechamento(null)} className="h-10 px-4 rounded-xl text-sm font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer">
                Cancelar
              </button>
              <button onClick={fechar} disabled={salvando} className={BOTAO_PRIMARIO}>
                {salvando ? 'Fechando...' : 'Fechar caixa'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Comissões
// ---------------------------------------------------------------------------

function SecaoComissoes({ fin, mes, acao, avisoVendedor }: { fin: Financeiro; mes: string; acao?: ReactNode; avisoVendedor?: (vendedor: string) => string | null }) {
  const { inicio, fim } = limitesDoMes(mes);
  const comissoes = useMemo(() => calcularComissoes(fin.vendasMes, fin.regras, inicio, fim), [fin.vendasMes, fin.regras, inicio, fim]);
  const total = comissoes.reduce((t, c) => t + c.comissao, 0);
  const [regra, setRegra] = useState<{
    vendedor: string;
    tipo_calculo: TipoCalculoComissao;
    percentual: string;
    base: BaseComissao;
    valor_fixo_venda: string;
    acessorio_percentual: string;
    acessorio_base: BaseComissao;
    incluir_atacado: boolean;
  } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const salvarRegra = async () => {
    if (!regra) return;
    const percentual = regra.tipo_calculo === 'percentual' ? lerValorDigitado(regra.percentual) : 0;
    if (regra.tipo_calculo === 'percentual' && (percentual === null || percentual < 0 || percentual > 100)) {
      return toast.error('Informe um percentual entre 0 e 100.');
    }
    const valorFixo = regra.tipo_calculo === 'valor_fixo_venda' ? lerValorDigitado(regra.valor_fixo_venda) : 0;
    if (regra.tipo_calculo === 'valor_fixo_venda' && (valorFixo === null || valorFixo < 0)) {
      return toast.error('Informe um valor fixo válido por venda (ex: 30,00).');
    }
    const acessorioPctRaw = regra.acessorio_percentual.trim();
    const acessorioPct = acessorioPctRaw ? lerValorDigitado(acessorioPctRaw) : 0;
    if (acessorioPct === null || acessorioPct < 0 || acessorioPct > 100) {
      return toast.error('Informe um percentual de acessórios entre 0 e 100.');
    }
    setSalvando(true);
    try {
      await fin.salvarRegraComissao(regra.vendedor, percentual ?? 0, regra.base, {
        tipo_calculo: regra.tipo_calculo,
        valor_fixo_venda: valorFixo ?? 0,
        acessorio_percentual: acessorioPct,
        acessorio_base: regra.acessorio_base,
        incluir_atacado: regra.incluir_atacado,
      });
      toast.success('Comissão atualizada.');
      setRegra(null);
    } catch (err) {
      toast.error(erroTexto(err));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:max-w-xl flex-1">
          <Kpi titulo="Comissões do mês" valor={formatarReais(total)} tom="azul" />
          <Kpi titulo="Vendedores com venda" valor={String(comissoes.filter((c) => c.vendedor !== SEM_VENDEDOR).length)} tom="verde" />
        </div>
        {acao}
      </div>

      <GlassCard className="rounded-2xl p-0">
        {comissoes.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-10 px-4">Nenhuma venda em {nomeDoMes(mes)}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[44rem]">
              <thead>
                <tr className="text-xs text-muted-foreground text-left">
                  <th className="px-4 py-2.5 font-medium">Vendedor</th>
                  <th className="px-2 py-2.5 font-medium text-right">Vendas</th>
                  <th className="px-2 py-2.5 font-medium text-right">Faturamento</th>
                  <th className="px-2 py-2.5 font-medium text-right">Lucro líquido</th>
                  <th className="px-2 py-2.5 font-medium text-right">Regra</th>
                  <th className="px-4 py-2.5 font-medium text-right">Comissão</th>
                </tr>
              </thead>
              <tbody>
                {comissoes.map((c) => {
                  const semVendedor = c.vendedor === SEM_VENDEDOR;
                  const aviso = semVendedor ? null : avisoVendedor?.(c.vendedor);
                  const temDetalheSeparado =
                    !semVendedor && (c.comissaoAcessorios > 0 || (c.tipo_calculo === 'valor_fixo_venda' && c.vendasEletronicos > 0));
                  return (
                    <tr key={c.vendedor} className="border-t border-border/60">
                      <td className={cn('px-4 py-2.5 font-semibold', semVendedor ? 'text-muted-foreground' : 'text-foreground')}>
                        {c.vendedor}
                        {aviso && <span className="block text-[11px] font-normal text-amber-600 dark:text-amber-400">{aviso}</span>}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{c.quantidade}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatarReais(c.faturamento)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatarReais(c.lucro)}</td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap">
                        {semVendedor ? (
                          '—'
                        ) : (
                          <button
                            onClick={() =>
                              setRegra({
                                vendedor: c.vendedor,
                                tipo_calculo: c.tipo_calculo,
                                percentual: String(c.percentual).replace('.', ','),
                                base: c.base,
                                valor_fixo_venda: String(c.valor_fixo_venda || 0).replace('.', ','),
                                acessorio_percentual: String(c.acessorio_percentual || 0).replace('.', ','),
                                acessorio_base: c.acessorio_base,
                                incluir_atacado: c.incluir_atacado !== false,
                              })
                            }
                            className="inline-flex items-center gap-1 text-cyan-500 hover:underline cursor-pointer"
                          >
                            {resumirRegraComissao(c)}
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-foreground">
                        {formatarReais(c.comissao)}
                        {temDetalheSeparado && (
                          <span className="block text-[11px] font-normal text-muted-foreground">
                            {c.vendasEletronicos} eletr. ({formatarReais(c.comissaoEletronicos)})
                            {c.comissaoAcessorios > 0 ? ` + acess. (${formatarReais(c.comissaoAcessorios)})` : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
      <p className="text-xs text-muted-foreground flex items-start gap-1.5">
        <Banknote className="w-4 h-4 shrink-0" />
        Lucro líquido = lucro da venda menos a taxa do cartão. Você pode combinar comissão fixa por celular/eletrônico (ex: R$ 30/venda) com percentual separado para acessórios (ex: 5%).
      </p>

      {regra && (
        <Modal titulo={`Comissão de ${regra.vendedor}`} onClose={() => setRegra(null)}>
          <div className="space-y-4">
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Celulares e Eletrônicos</p>
              <div>
                <label className={ROTULO_CAMPO}>Estilo de comissão</label>
                <select
                  value={regra.tipo_calculo}
                  onChange={(e) => setRegra({ ...regra, tipo_calculo: e.target.value as TipoCalculoComissao })}
                  className={CAMPO}
                >
                  <option value="percentual">Percentual (%) sobre venda</option>
                  <option value="valor_fixo_venda">Valor fixo por venda (R$ — ex: R$ 30/celular)</option>
                </select>
              </div>

              {regra.tipo_calculo === 'valor_fixo_venda' ? (
                <div>
                  <label className={ROTULO_CAMPO}>Valor fixo por celular/eletrônico vendido (R$)</label>
                  <input
                    autoFocus
                    inputMode="decimal"
                    placeholder="Ex: 30,00"
                    value={regra.valor_fixo_venda}
                    onChange={(e) => setRegra({ ...regra, valor_fixo_venda: e.target.value })}
                    className={CAMPO}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={ROTULO_CAMPO}>Percentual (%)</label>
                    <input
                      autoFocus
                      inputMode="decimal"
                      value={regra.percentual}
                      onChange={(e) => setRegra({ ...regra, percentual: e.target.value })}
                      className={CAMPO}
                    />
                  </div>
                  <div>
                    <label className={ROTULO_CAMPO}>Calculada sobre</label>
                    <select value={regra.base} onChange={(e) => setRegra({ ...regra, base: e.target.value as BaseComissao })} className={CAMPO}>
                      <option value="faturamento">Faturamento</option>
                      <option value="lucro">Lucro líquido</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Acessórios (capinhas, películas, fontes, fones...)</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={ROTULO_CAMPO}>Percentual em acessórios (%)</label>
                  <input
                    inputMode="decimal"
                    placeholder="Ex: 5"
                    value={regra.acessorio_percentual}
                    onChange={(e) => setRegra({ ...regra, acessorio_percentual: e.target.value })}
                    className={CAMPO}
                  />
                </div>
                <div>
                  <label className={ROTULO_CAMPO}>Calculada sobre</label>
                  <select
                    value={regra.acessorio_base}
                    onChange={(e) => setRegra({ ...regra, acessorio_base: e.target.value as BaseComissao })}
                    className={CAMPO}
                  >
                    <option value="faturamento">Faturamento</option>
                    <option value="lucro">Lucro líquido</option>
                  </select>
                </div>
              </div>
              <p className="text-[11px] text-slate-400">Deixe 0 para não aplicar regra separada em acessórios.</p>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2.5 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-slate-100">Contar vendas de atacado</p>
                <p className="text-[11px] text-slate-400">Desmarque para calcular comissão apenas sobre vendas de varejo.</p>
              </div>
              <input
                type="checkbox"
                checked={regra.incluir_atacado}
                onChange={(e) => setRegra({ ...regra, incluir_atacado: e.target.checked })}
                className="h-4 w-4 accent-cyan-500 cursor-pointer"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setRegra(null)} className="h-10 px-4 rounded-xl text-sm font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer">
                Cancelar
              </button>
              <button onClick={salvarRegra} disabled={salvando} className={BOTAO_PRIMARIO}>
                {salvando ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

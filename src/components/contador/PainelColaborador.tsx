'use client';

import { NotinhasRecentes } from '@/components/minha-area/NotinhasRecentes';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Eye,
  EyeOff,
  Lightbulb,
  Plus,
  ShoppingCart,
  Target,
  ThumbsUp,
  Trophy,
  X,
  TrendingUp,
  Wallet,
  Sparkles,
  LayoutGrid,
} from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { cn } from '@/lib/utils';
import { formatarReais, numeroSeguro } from '@/lib/dashboard/resumo';
import { DIAS_DA_SEMANA, nomeNasVendas, type Beneficio, type Dica, type Solicitacao } from '@/lib/contador/regras';
import { LancarVenda } from '@/components/vendas/LancarVenda';
import { MinhasVendasHoje } from '@/components/fechamento/MinhasVendasHoje';
import { AcoesRapidas } from '@/components/minha-area/AcoesRapidas';
import { EntregasMotoboyCard } from '@/components/minha-area/EntregasMotoboyCard';
import { MetasDaEquipe } from '@/components/minha-area/MetasDaEquipe';
import type { Contador, DadosColaborador } from '@/hooks/useContador';
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO, Kpi, LinhaCobranca, ModalNovoPedido, Vazio, comAviso, dataBr, nomeDoMes } from './comum';

const ICONE_DICA: Record<Dica['tom'], { icone: typeof Lightbulb; classe: string }> = {
  bom: { icone: ThumbsUp, classe: 'text-emerald-500' },
  atencao: { icone: AlertTriangle, classe: 'text-amber-500' },
  ideia: { icone: Lightbulb, classe: 'text-cyan-500' },
};

const LAYOUT_KEY = 'phonecenter_minha_area_layout';

function quandoPaga(b: Beneficio): string {
  if (b.recorrencia === 'semanal') return `toda ${DIAS_DA_SEMANA[b.dia_semana ?? 5].toLowerCase()}`;
  if (b.recorrencia === 'mensal') return `todo dia ${b.dia_mes ?? 1}`;
  if (b.recorrencia === 'quinzenal') return `a cada 14 dias, desde ${dataBr(b.data_inicio)}`;
  return `em ${dataBr(b.data_inicio)}`;
}

/** Barras do faturamento por dia, do dia 1 até hoje. */
function GraficoDias({ porDia, mes, hoje }: { porDia: Array<{ dia: string; faturamento: number }>; mes: string; hoje: string }) {
  const dias = useMemo(() => {
    const ultimo = hoje.startsWith(mes) ? Number(hoje.slice(8)) : new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0)).getUTCDate();
    const mapa = new Map(porDia.map((p) => [p.dia, p.faturamento]));
    return Array.from({ length: ultimo }, (_, i) => {
      const dia = `${mes}-${String(i + 1).padStart(2, '0')}`;
      return { dia, valor: mapa.get(dia) || 0 };
    });
  }, [porDia, mes, hoje]);
  const maximo = Math.max(1, ...dias.map((d) => d.valor));

  return (
    <div className="flex items-end gap-[2px] sm:gap-[3px] h-24 w-full min-w-0 overflow-hidden" role="img" aria-label="Faturamento por dia no mês">
      {dias.map((d) => (
        <div
          key={d.dia}
          title={`${dataBr(d.dia)}: ${formatarReais(d.valor)}`}
          className={cn('flex-1 min-w-0 rounded-t-sm', d.valor > 0 ? 'bg-cyan-500' : 'bg-muted-foreground/20')}
          style={{ height: d.valor > 0 ? `${Math.max(8, (d.valor / maximo) * 100)}%` : '4%' }}
        />
      ))}
    </div>
  );
}

type SecaoNova = 'operacao' | 'desempenho' | 'financeiro' | 'tudo';

/** `acoes`: botões extras ao lado de "Novo pedido" (ex.: "Gerenciar loja" para o dono). */
export function PainelColaborador({ contador, dados, acoes, gestor = false }: { contador: Contador; dados: DadosColaborador; acoes?: ReactNode; gestor?: boolean }) {
  const [novoPedido, setNovoPedido] = useState(false);
  const [verTodos, setVerTodos] = useState(false);
  const [lancando, setLancando] = useState(false);
  const [vendasLancadas, setVendasLancadas] = useState(0);
  const [definindoMetas, setDefinindoMetas] = useState(false);
  const [ocultarValores, setOcultarValores] = useState(false);
  const [modoLayout, setModoLayout] = useState<'novo' | 'classico'>('novo');
  const [secaoNova, setSecaoNova] = useState<SecaoNova>('operacao');

  useEffect(() => {
    try {
      const salvo = window.localStorage.getItem(LAYOUT_KEY);
      if (salvo === 'classico' || salvo === 'novo') setModoLayout(salvo);
    } catch {
      // ignora erro de localStorage
    }
  }, []);

  const alternarLayout = () => {
    const proximo = modoLayout === 'novo' ? 'classico' : 'novo';
    setModoLayout(proximo);
    try {
      window.localStorage.setItem(LAYOUT_KEY, proximo);
    } catch {
      // ignora erro de localStorage
    }
  };

  if (dados.semFicha || !dados.colaborador || !dados.desempenho) {
    return (
      <GlassCard className="rounded-2xl text-center">
        <p className="font-semibold text-foreground">Você ainda não tem ficha de colaborador</p>
        <p className="text-sm text-muted-foreground">Cadastre-se em Equipe usando o e-mail do seu login para ver suas vendas, comissão e pagamentos.</p>
      </GlassCard>
    );
  }

  const { colaborador: c, desempenho: d, hoje, mes } = dados;
  const solicitacoes = dados.solicitacoes || [];
  const beneficios = (dados.beneficios || []).filter((b) => b.ativo !== false);
  const aReceber = solicitacoes.filter((s) => s.status === 'aprovado').sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const totalAReceber = aReceber.reduce((t, s) => t + numeroSeguro(s.valor), 0);
  const aguardando = solicitacoes.filter((s) => s.status === 'pendente');
  const historico = solicitacoes.filter((s) => s.status !== 'aprovado' && s.status !== 'pendente');
  const recebidoNoMes = solicitacoes.filter((s) => s.status === 'pago' && (s.pago_em || '').startsWith(mes)).reduce((t, s) => t + numeroSeguro(s.valor), 0);
  const salario = numeroSeguro(c.salario);
  const metaLargura = Math.min(100, Math.max(0, d.percentualMeta || 0));
  const valor = (n: number) => (ocultarValores ? 'R$ •••••' : formatarReais(n));

  const cancelar = (s: Solicitacao) => comAviso(() => contador.executar('cancelar', { id: s.id }), 'Pedido cancelado.');

  const modaisReais = (
    <>
      {novoPedido && <ModalNovoPedido contador={contador} hoje={hoje} onClose={() => setNovoPedido(false)} />}
      {definindoMetas && <MetasDaEquipe mes={mes} onFechar={() => setDefinindoMetas(false)} onSalvo={() => contador.recarregar()} />}
      {lancando && (
        <LancarVenda
          vendedor={nomeNasVendas(c)}
          comissao={{ percentual: d.percentualComissao, base: d.baseComissao }}
          onClose={() => setLancando(false)}
          onLancada={() => {
            setVendasLancadas((n) => n + 1);
            contador.recarregar();
          }}
        />
      )}
    </>
  );

  // ==================== MODO CLÁSSICO (REVERSÍVEL 1 CLIQUE) ====================
  if (modoLayout === 'classico') {
    return (
      <div className="space-y-4 w-full max-w-full overflow-x-hidden min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold text-foreground truncate">Olá, {c.nome.split(' ')[0]}</h2>
            <p className="text-sm text-muted-foreground">Suas vendas, sua comissão e o que a loja tem a te pagar — {nomeDoMes(mes)}.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button className={BOTAO_SECUNDARIO} onClick={alternarLayout} title="Voltar para o novo layout compacto">
              <Sparkles className="w-4 h-4 text-blue-400" /> Novo visual
            </button>
            <button className={BOTAO_PRIMARIO} onClick={() => setLancando(true)}>
              <ShoppingCart className="w-4 h-4" /> Lançar venda
            </button>
            <button className={BOTAO_SECUNDARIO} onClick={() => setNovoPedido(true)}>
              <Plus className="w-4 h-4" /> Novo pedido
            </button>
            {gestor && (
              <button className={BOTAO_SECUNDARIO} onClick={() => setDefinindoMetas(true)}>
                <Target className="w-4 h-4" /> Metas da equipe
              </button>
            )}
            {acoes}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Kpi titulo="Você vendeu" valor={formatarReais(d.faturamento)} detalhe={`${d.quantidade} venda(s) · ticket médio ${formatarReais(d.ticketMedio)}`} tom="azul" />
          <Kpi
            titulo="Comissão prevista"
            valor={formatarReais(d.comissaoPrevista)}
            detalhe={d.percentualComissao > 0 ? `${d.percentualComissao}% sobre ${d.baseComissao === 'lucro' ? 'o lucro' : 'o faturamento'}` : 'Sem percentual definido'}
            tom="verde"
          />
          <Kpi titulo="A receber" valor={formatarReais(totalAReceber)} detalhe={aReceber[0] ? `Próximo: ${dataBr(aReceber[0].vencimento)}` : 'Nada agendado'} tom="ambar" />
          <Kpi titulo="Recebido no mês" valor={formatarReais(recebidoNoMes)} detalhe={aguardando.length > 0 ? `${aguardando.length} pedido(s) aguardando resposta` : 'Nenhum pedido pendente'} tom="violeta" />
        </div>

        <AcoesRapidas colaboradorId={c.id} gestor={gestor} mes={mes} />
        <EntregasMotoboyCard versao={vendasLancadas} />
        <NotinhasRecentes versao={vendasLancadas} gestor={gestor} onEditou={() => setVendasLancadas((v) => v + 1)} />
        <MinhasVendasHoje versao={vendasLancadas} gestor={gestor} onEditou={() => setVendasLancadas((v) => v + 1)} />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <GlassCard className="rounded-2xl p-4 sm:p-6 lg:col-span-2">
            <h3 className="font-bold text-foreground">Como você está indo</h3>
            <p className="text-xs text-muted-foreground">Faturamento por dia. Mesmo período do mês passado: {formatarReais(d.faturamentoMesPassado)}.</p>
            <div className="mt-4">
              <GraficoDias porDia={d.porDia} mes={mes} hoje={hoje} />
            </div>
          </GlassCard>
          <GlassCard className="rounded-2xl p-4 sm:p-6">
            <h3 className="font-bold text-foreground">Dicas para você</h3>
            {(dados.dicas || []).length === 0 ? (
              <Vazio>Sem dicas por enquanto. Continue vendendo.</Vazio>
            ) : (
              <ul className="mt-3 space-y-3">
                {(dados.dicas || []).map((dica, i) => {
                  const { icone: Icone, classe } = ICONE_DICA[dica.tom];
                  return (
                    <li key={i} className="flex items-start gap-2.5 text-sm text-foreground/90">
                      <Icone className={cn('w-4 h-4 shrink-0 mt-0.5', classe)} />
                      <span>{dica.texto}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </GlassCard>
        </div>

        <GlassCard className="rounded-2xl p-4 sm:p-6">
          <h3 className="font-bold text-foreground">A loja vai te pagar</h3>
          {aReceber.length === 0 ? <Vazio>Nenhum pagamento agendado.</Vazio> : aReceber.map((s) => <LinhaCobranca key={s.id} s={s} hoje={hoje} />)}
        </GlassCard>

        {modaisReais}
      </div>
    );
  }

  // ==================== NOVO VISUAL COMPACTO (PADRÃO — 100% REAL + MINI POP-UPS) ====================
  const mostraOperacao = secaoNova === 'operacao' || secaoNova === 'tudo';
  const mostraDesempenho = secaoNova === 'desempenho' || secaoNova === 'tudo';
  const mostraFinanceiro = secaoNova === 'financeiro' || secaoNova === 'tudo';

  return (
    <div className="space-y-4 w-full max-w-full overflow-x-hidden min-w-0">
      {/* Cabeçalho compacto + privacidade + toggle reversível */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-white truncate">
            Olá, {c.nome.split(' ')[0]}
          </h2>
          <p className="text-xs text-slate-400 truncate">
            Minha Área · {nomeDoMes(mes)}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setOcultarValores((v) => !v)}
            className="size-11 rounded-xl bg-slate-900/75 hover:bg-slate-800 border border-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
            title={ocultarValores ? 'Mostrar valores' : 'Ocultar valores'}
            aria-label={ocultarValores ? 'Mostrar valores' : 'Ocultar valores'}
          >
            {ocultarValores ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={alternarLayout}
            className="h-11 px-3 rounded-xl bg-slate-900/75 hover:bg-slate-800 border border-white/10 inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-300 hover:text-white cursor-pointer"
            aria-label="Voltar para o visual clássico" title="Voltar para o visual clássico"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clássico</span>
          </button>
        </div>
      </div>

      {/* HERO COMPACTO: Faturamento + Comissão + A receber + Meta (dados reais!) */}
      <section aria-label="Resumo mensal" className="rounded-xl border border-border bg-card p-4 sm:p-5 w-full min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
            Vendas no mês
          </span>
          {d.posicao && d.totalVendedores > 1 && (
            <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-300">
              <Trophy className="w-3 h-3 shrink-0" /> {d.posicao}º de {d.totalVendedores}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-1.5 sm:gap-2 mt-1.5 min-w-0">
          <p className="text-2xl sm:text-[32px] font-black tracking-tight text-white tabular-nums leading-tight">
            {valor(d.faturamento)}
          </p>
          <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs font-bold text-emerald-300 tabular-nums">
            {d.quantidade} {d.quantidade === 1 ? "venda" : "vendas"} · Ticket médio {valor(d.ticketMedio)}
          </span>
        </div>

        {/* Mini resumo em 3 chips compactos */}
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2 mt-3 min-w-0">
          <div className="min-w-0 rounded-xl sm:rounded-2xl bg-emerald-500/10 border border-emerald-500/20 px-2 sm:px-2.5 py-1.5 sm:py-2">
            <p className="text-xs font-medium text-emerald-300/80 truncate">Comissão</p>
            <p className="text-xs sm:text-base font-semibold text-emerald-300 tabular-nums mt-0.5 break-words">
              {valor(d.comissaoPrevista)}
            </p>
          </div>
          <div className="min-w-0 rounded-xl sm:rounded-2xl bg-amber-500/10 border border-amber-500/20 px-2 sm:px-2.5 py-1.5 sm:py-2">
            <p className="text-xs font-medium text-amber-300/80 truncate">A receber</p>
            <p className="text-xs sm:text-base font-semibold text-amber-300 tabular-nums mt-0.5 break-words">
              {valor(totalAReceber)}
            </p>
          </div>
          <div className="min-w-0 rounded-xl sm:rounded-2xl bg-muted border border-border px-2 sm:px-2.5 py-1.5 sm:py-2">
            <p className="text-xs font-medium text-slate-200/80 truncate">Recebido</p>
            <p className="text-xs sm:text-base font-semibold text-slate-200 tabular-nums mt-0.5 break-words">
              {valor(recebidoNoMes)}
            </p>
          </div>
        </div>

        {/* Barra de meta mensal + ritmo de hoje */}
        {d.meta > 0 ? (
          <div className="mt-3.5 pt-3 border-t border-white/10 min-w-0">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold mb-1.5">
              <span className="text-slate-300 truncate">Meta: {valor(d.meta)}</span>
              <span className="text-cyan-300 tabular-nums shrink-0">{Math.round(d.percentualMeta || 0)}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-950/70 overflow-hidden">
              <div
                className={cn(
                  'h-full rounded-full transition-[width] duration-150 motion-reduce:transition-none',
                  metaLargura >= 100 ? 'bg-emerald-500' : 'bg-blue-500'
                )}
                style={{ width: `${metaLargura}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mt-1.5 text-[10.5px] text-slate-400">
              <span>
                {d.faltaParaMeta > 0 && d.diasRestantes > 0
                  ? `Faltam ${valor(d.faltaParaMeta)} (${valor(d.ritmoNecessario)}/dia)`
                  : d.faltaParaMeta > 0 ? `Faltaram ${valor(d.faltaParaMeta)}` : 'Meta atingida.'}
              </span>
              {d.metaDeHoje > 0 && (
                <span className={cn('font-bold tabular-nums', d.faturamentoHoje >= d.metaDeHoje ? 'text-emerald-400' : 'text-slate-200')}>
                  Hoje: {valor(d.faturamentoHoje)} / {valor(d.metaDeHoje)}
                </span>
              )}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-slate-400 mt-3 pt-2.5 border-t border-white/10">
            Sem meta definida neste mês.{gestor ? ' Toque em "Metas da equipe" abaixo para definir.' : ' Peça ao gestor para definir.'}
          </p>
        )}
      </section>

      {/* MINI POP-UPS / ATALHOS RÁPIDOS EM PILLS (integra as ações antigas com a nova estrutura!) */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full min-w-0">
        <button
          type="button"
          onClick={() => setLancando(true)}
          className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold border border-blue-400/30 transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 whitespace-nowrap"
        >
          <ShoppingCart className="w-3.5 h-3.5 shrink-0" /> Lançar venda
        </button>
        <button
          type="button"
          onClick={() => setNovoPedido(true)}
          className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 h-11 rounded-xl bg-slate-900/75 hover:bg-slate-800 text-slate-100 text-xs sm:text-sm font-bold border border-white/10 transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Novo pedido
        </button>
        {gestor && (
          <button
            type="button"
            onClick={() => setDefinindoMetas(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 h-11 rounded-xl bg-slate-900/75 hover:bg-slate-800 text-slate-100 text-xs sm:text-sm font-bold border border-white/10 transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Target className="w-3.5 h-3.5 text-amber-400 shrink-0" /> Metas da equipe
          </button>
        )}
        {acoes}
      </div>

      {/* Navegação interna enxuta: grade 2x2 no celular (zero scrollbar) e inline no desktop */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5 w-full min-w-0">
        {([
          { id: 'operacao', label: 'Dia a dia', icon: Sparkles },
          { id: 'desempenho', label: 'Desempenho', icon: TrendingUp },
          { id: 'financeiro', label: 'Pagamentos e pedidos', icon: Wallet },
          { id: 'tudo', label: 'Ver tudo', icon: LayoutGrid },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          const ativo = secaoNova === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={ativo} onClick={() => setSecaoNova(tab.id)}
              className={cn(
                'w-full sm:w-auto min-w-0 inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-sm font-bold border transition-colors duration-150 motion-reduce:transition-none cursor-pointer',
                ativo
                  ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                  : 'bg-slate-900/60 text-slate-400 border-white/10 hover:text-white'
              )}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="text-center">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================== SEÇÃO: DIA A DIA (AcoesRapidas + Vendas Hoje + Notinhas) ==================== */}
      {mostraOperacao && (
        <div className="space-y-4">
          <AcoesRapidas colaboradorId={c.id} gestor={gestor} mes={mes} />
          <EntregasMotoboyCard versao={vendasLancadas} />
          <MinhasVendasHoje versao={vendasLancadas} gestor={gestor} onEditou={() => setVendasLancadas((v) => v + 1)} />
          <NotinhasRecentes versao={vendasLancadas} gestor={gestor} onEditou={() => setVendasLancadas((v) => v + 1)} />
        </div>
      )}

      {/* ==================== SEÇÃO: GRÁFICO, RANKING & DICAS ==================== */}
      {mostraDesempenho && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 w-full min-w-0">
          <GlassCard className="rounded-2xl p-3.5 sm:p-6 lg:col-span-2 w-full min-w-0 overflow-hidden">
            <div className="flex items-start justify-between gap-2 sm:gap-3 min-w-0">
              <div className="min-w-0">
                <h3 className="font-bold text-foreground">Como você está indo</h3>
                <p className="text-xs text-muted-foreground">
                  Faturamento por dia. Mesmo período do mês passado: {valor(d.faturamentoMesPassado)}.
                </p>
              </div>
              {d.posicao && d.totalVendedores > 1 && (
                <span className="shrink-0 inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold px-2 sm:px-2.5 py-1 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-400 whitespace-nowrap">
                  <Trophy className="w-3.5 h-3.5 shrink-0" /> {d.posicao}º de {d.totalVendedores}
                </span>
              )}
            </div>
            <div className="mt-4 w-full min-w-0 overflow-hidden">
              <GraficoDias porDia={d.porDia} mes={mes} hoje={hoje} />
            </div>
            {(d.ranking || []).length > 1 && (
              <div className="mt-4 min-w-0">
                <p className="text-xs font-semibold text-foreground mb-1.5">Ranking do mês</p>
                <ol className="space-y-1 min-w-0">
                  {d.ranking.map((r, i) => (
                    <li key={r.vendedor} className={cn('flex items-center gap-1.5 sm:gap-2 rounded-lg px-2 py-1.5 text-[11px] sm:text-xs min-w-0', r.eu ? 'bg-cyan-500/10 border border-cyan-500/30' : 'bg-muted/40')}>
                      <span className={cn('w-5 shrink-0 text-center font-bold tabular-nums', i === 0 ? 'text-amber-500' : 'text-muted-foreground')}>{i + 1}º</span>
                      <span className="flex-1 min-w-0 truncate font-semibold text-foreground">
                        {r.vendedor}
                        {r.eu ? ' (você)' : ''}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">{r.quantidade} venda(s)</span>
                      <span className="shrink-0 whitespace-nowrap font-bold tabular-nums text-foreground">{valor(r.faturamento)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </GlassCard>

          <GlassCard className="rounded-2xl p-3.5 sm:p-6 w-full min-w-0">
            <h3 className="font-bold text-foreground">Dicas para você</h3>
            {(dados.dicas || []).length === 0 ? (
              <Vazio>Sem dicas por enquanto. Continue vendendo.</Vazio>
            ) : (
              <ul className="mt-3 space-y-3">
                {(dados.dicas || []).map((dica, i) => {
                  const { icone: Icone, classe } = ICONE_DICA[dica.tom];
                  return (
                    <li key={i} className="flex items-start gap-2.5 text-sm text-foreground/90">
                      <Icone className={cn('w-4 h-4 shrink-0 mt-0.5', classe)} />
                      <span>{dica.texto}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </GlassCard>
        </div>
      )}

      {/* ==================== SEÇÃO: PAGAMENTOS, CONTRATO & PEDIDOS ==================== */}
      {mostraFinanceiro && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <GlassCard className="rounded-2xl p-4 sm:p-6 lg:col-span-2">
              <h3 className="font-bold text-foreground">A loja vai te pagar</h3>
              <p className="text-xs text-muted-foreground">Salário, benefícios, comissão e pedidos já aprovados.</p>
              {aReceber.length === 0 ? <Vazio>Nenhum pagamento agendado.</Vazio> : aReceber.map((s) => <LinhaCobranca key={s.id} s={s} hoje={hoje} />)}
            </GlassCard>

            <GlassCard className="rounded-2xl p-4 sm:p-6">
              <h3 className="font-bold text-foreground flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-cyan-500" /> Seu contrato
              </h3>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Salário</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{salario > 0 ? valor(salario) : 'Não informado'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Dia do pagamento</dt>
                  <dd className="font-semibold text-foreground">Dia {c.dia_pagamento}</dd>
                </div>
                {numeroSeguro(c.adiantamento_percentual) > 0 && c.adiantamento_dia && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Vale</dt>
                    <dd className="font-semibold text-foreground">
                      {numeroSeguro(c.adiantamento_percentual)}% no dia {c.adiantamento_dia}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Chave Pix</dt>
                  <dd className="font-semibold text-foreground truncate">{c.chave_pix || 'Não cadastrada'}</dd>
                </div>
              </dl>
              {beneficios.length > 0 && (
                <div className="mt-4 pt-3 border-t border-border/60 space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">Benefícios</p>
                  {beneficios.map((b) => (
                    <div key={b.id} className="flex justify-between gap-3 text-sm">
                      <span className="text-foreground min-w-0">
                        {b.nome} <span className="text-xs text-muted-foreground">({quandoPaga(b)})</span>
                      </span>
                      <span className="font-semibold tabular-nums text-foreground whitespace-nowrap">{valor(numeroSeguro(b.valor))}</span>
                    </div>
                  ))}
                </div>
              )}
              {!c.chave_pix && <p className="text-[11px] text-amber-400 mt-3">Peça ao gestor para cadastrar sua chave Pix.</p>}
            </GlassCard>
          </div>

          <GlassCard className="rounded-2xl p-4 sm:p-6">
            <h3 className="font-bold text-foreground">Seus pedidos</h3>
            <p className="text-xs text-muted-foreground">Reembolso, adiantamento ou qualquer coisa que você precise pedir à loja.</p>
            {aguardando.length === 0 && historico.length === 0 && <Vazio>Você ainda não fez nenhum pedido.</Vazio>}
            {aguardando.map((s) => (
              <LinhaCobranca
                key={s.id}
                s={s}
                hoje={hoje}
                acoes={
                  <button className={cn(BOTAO_SECUNDARIO, 'h-9 px-3')} onClick={() => cancelar(s)}>
                    <X className="w-4 h-4" /> Cancelar
                  </button>
                }
              />
            ))}
            {(verTodos ? historico : historico.slice(0, 8)).map((s) => (
              <LinhaCobranca key={s.id} s={s} hoje={hoje} />
            ))}
            {historico.length > 8 && (
              <button className={cn(BOTAO_SECUNDARIO, 'mt-3 self-start')} onClick={() => setVerTodos(!verTodos)}>
                {verTodos ? 'Mostrar menos' : `Ver os ${historico.length} do histórico`}
              </button>
            )}
          </GlassCard>
        </div>
      )}

      {modaisReais}
    </div>
  );
}

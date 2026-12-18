'use client';

import { NotinhasRecentes } from '@/components/minha-area/NotinhasRecentes';

import { useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, CalendarClock, Lightbulb, Plus, ShoppingCart, Target, ThumbsUp, Trophy, X } from 'lucide-react';
import { GlassCard } from '@/components/GlassCard';
import { cn } from '@/lib/utils';
import { formatarReais, numeroSeguro } from '@/lib/dashboard/resumo';
import { DIAS_DA_SEMANA, nomeNasVendas, type Beneficio, type Dica, type Solicitacao } from '@/lib/contador/regras';
import { LancarVenda } from '@/components/vendas/LancarVenda';
import { MinhasVendasHoje } from '@/components/fechamento/MinhasVendasHoje';
import { AcoesRapidas } from '@/components/minha-area/AcoesRapidas';
import { MetasDaEquipe } from '@/components/minha-area/MetasDaEquipe';
import type { Contador, DadosColaborador } from '@/hooks/useContador';
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO, Kpi, LinhaCobranca, ModalNovoPedido, Vazio, comAviso, dataBr, nomeDoMes } from './comum';

const ICONE_DICA: Record<Dica['tom'], { icone: typeof Lightbulb; classe: string }> = {
  bom: { icone: ThumbsUp, classe: 'text-emerald-500' },
  atencao: { icone: AlertTriangle, classe: 'text-amber-500' },
  ideia: { icone: Lightbulb, classe: 'text-cyan-500' },
};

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
    <div className="flex items-end gap-[3px] h-24" role="img" aria-label="Faturamento por dia no mês">
      {dias.map((d) => (
        <div
          key={d.dia}
          title={`${dataBr(d.dia)}: ${formatarReais(d.valor)}`}
          className={cn('flex-1 min-w-[3px] rounded-t-sm', d.valor > 0 ? 'bg-cyan-500' : 'bg-muted-foreground/20')}
          style={{ height: d.valor > 0 ? `${Math.max(8, (d.valor / maximo) * 100)}%` : '4%' }}
        />
      ))}
    </div>
  );
}

/** `acoes`: botões extras ao lado de "Novo pedido" (ex.: "Gerenciar loja" para o dono). */
export function PainelColaborador({ contador, dados, acoes, gestor = false }: { contador: Contador; dados: DadosColaborador; acoes?: ReactNode; gestor?: boolean }) {
  const [novoPedido, setNovoPedido] = useState(false);
  const [verTodos, setVerTodos] = useState(false);
  const [lancando, setLancando] = useState(false);
  const [vendasLancadas, setVendasLancadas] = useState(0);
  const [definindoMetas, setDefinindoMetas] = useState(false);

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

  const cancelar = (s: Solicitacao) => comAviso(() => contador.executar('cancelar', { id: s.id }), 'Pedido cancelado.');

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-foreground">Olá, {c.nome.split(' ')[0]}</h2>
          <p className="text-sm text-muted-foreground">Suas vendas, sua comissão e o que a loja tem a te pagar — {nomeDoMes(mes)}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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

      <NotinhasRecentes versao={vendasLancadas} gestor={gestor} onEditou={() => setVendasLancadas(v => v + 1)} />

      <MinhasVendasHoje versao={vendasLancadas} gestor={gestor} onEditou={() => setVendasLancadas(v => v + 1)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <GlassCard className="rounded-2xl p-4 sm:p-6 lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-bold text-foreground">Como você está indo</h3>
              <p className="text-xs text-muted-foreground">Faturamento por dia. Mesmo período do mês passado: {formatarReais(d.faturamentoMesPassado)}.</p>
            </div>
            {d.posicao && d.totalVendedores > 1 && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 whitespace-nowrap">
                <Trophy className="w-3.5 h-3.5" /> {d.posicao}º de {d.totalVendedores}
              </span>
            )}
          </div>
          <div className="mt-4">
            <GraficoDias porDia={d.porDia} mes={mes} hoje={hoje} />
          </div>
          {d.meta > 0 ? (
            <div className="mt-4">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-semibold text-foreground">Meta do mês: {formatarReais(d.meta)}</span>
                <span className="tabular-nums text-muted-foreground">{Math.round(d.percentualMeta || 0)}%</span>
              </div>
              <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                <div className={cn('h-full rounded-full', metaLargura >= 100 ? 'bg-emerald-500' : 'bg-cyan-500')} style={{ width: `${metaLargura}%` }} />
              </div>
              {d.faltaParaMeta > 0 && d.diasRestantes > 0 ? (
                <p className="text-[11px] text-muted-foreground mt-1">
                  Faltam {formatarReais(d.faltaParaMeta)} — {formatarReais(d.ritmoNecessario)} por dia até o fim do mês.
                </p>
              ) : (
                d.faltaParaMeta === 0 && <p className="text-[11px] font-semibold text-emerald-500 mt-1">Meta batida. Daqui para frente é lucro.</p>
              )}
              {d.metaDeHoje > 0 && (
                <div className="mt-3 rounded-xl border border-border bg-card/60 p-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-foreground">Hoje</p>
                    <p className="text-[11px] text-muted-foreground">
                      {d.faturamentoHoje >= d.metaDeHoje ? 'Você já fez o que precisava hoje.' : `Faltam ${formatarReais(d.metaDeHoje - d.faturamentoHoje)} para ficar no ritmo da meta.`}
                    </p>
                  </div>
                  <p className={cn('text-sm font-bold tabular-nums whitespace-nowrap', d.faturamentoHoje >= d.metaDeHoje ? 'text-emerald-500' : 'text-foreground')}>
                    {formatarReais(d.faturamentoHoje)} <span className="font-normal text-muted-foreground">de {formatarReais(d.metaDeHoje)}</span>
                  </p>
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground mt-3">
              Sem meta definida para você neste mês.{gestor ? ' Toque em "Metas da equipe" para definir.' : ' Peça ao gestor para definir.'}
            </p>
          )}
          {(d.ranking || []).length > 1 && (
            <div className="mt-4">
              <p className="text-xs font-semibold text-foreground mb-1.5">Ranking do mês</p>
              <ol className="space-y-1">
                {d.ranking.map((r, i) => (
                  <li key={r.vendedor} className={cn('flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs', r.eu ? 'bg-cyan-500/10 border border-cyan-500/30' : 'bg-muted/40')}>
                    <span className={cn('w-5 text-center font-bold tabular-nums', i === 0 ? 'text-amber-500' : 'text-muted-foreground')}>{i + 1}º</span>
                    <span className="flex-1 min-w-0 truncate font-semibold text-foreground">
                      {r.vendedor}
                      {r.eu ? ' (você)' : ''}
                    </span>
                    <span className="text-muted-foreground tabular-nums">{r.quantidade} venda(s)</span>
                    <span className="font-bold tabular-nums text-foreground">{formatarReais(r.faturamento)}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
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
              <dd className="font-semibold tabular-nums text-foreground">{salario > 0 ? formatarReais(salario) : 'Não informado'}</dd>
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
                  <span className="font-semibold tabular-nums text-foreground whitespace-nowrap">{formatarReais(numeroSeguro(b.valor))}</span>
                </div>
              ))}
            </div>
          )}
          {!c.chave_pix && <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-3">Peça ao gestor para cadastrar sua chave Pix.</p>}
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
    </div>
  );
}

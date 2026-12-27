'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, FileSpreadsheet, Lock, Printer, RotateCcw } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useRelatorios } from '@/hooks/useRelatorios';
import { GlassCard } from '@/components/GlassCard';
import { canViewFinancials, cn } from '@/lib/utils';
import { calcularComissoes, calcularDre, hojeNaLoja } from '@/lib/financeiro/regras';
import {
  ATALHOS_PERIODO,
  formatarCelula,
  nomeDoArquivo,
  periodoDoAtalho,
  relatorioComissoes,
  relatorioContas,
  relatorioCrediario,
  relatorioEstoque,
  relatorioDre,
  relatorioFormasPagamento,
  relatorioVendas,
  relatorioVendasPorDia,
  rotuloPeriodo,
  type AtalhoPeriodo,
  type Coluna,
  type Linha,
  type Relatorio,
} from '@/lib/relatorios/regras';
import { baixarExcel, imprimirRelatorios } from '@/lib/relatorios/exportar';
import { RankingVendedoresCard } from '@/components/relatorios/RankingVendedoresCard';
import { TabelaScrollHorizontal } from '@/components/relatorios/TabelaScrollHorizontal';
import { analisarAntiEncalhe } from '@/lib/estoque/antiEncalhe';
import { formatarReais } from '@/lib/dashboard/resumo';

const BOTAO_PRIMARIO =
  'inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 border border-cyan-400/30 shadow-md transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
const BOTAO_SECUNDARIO =
  'inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-border bg-background/60 hover:bg-muted text-foreground transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap';
const CHIP =
  'inline-flex items-center justify-center min-h-10 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-colors text-left leading-tight cursor-pointer';
const CHIP_ATIVO = 'bg-cyan-500/15 text-cyan-500 border-cyan-500/40';
const CHIP_INATIVO = 'bg-background/40 text-muted-foreground border-border hover:text-foreground';

/** Linhas mostradas na prévia; o arquivo exportado leva todas. */
const LINHAS_NA_PREVIA = 200;
const NUMERICO = ['moeda', 'numero', 'percentual'];
const DIA = /^\d{4}-\d{2}-\d{2}$/;

function alinhamento(coluna: Coluna): string {
  if (NUMERICO.includes(coluna.tipo)) return 'text-right whitespace-nowrap tabular-nums';
  if (coluna.tipo === 'data') return 'text-left whitespace-nowrap tabular-nums';
  return 'text-left';
}

function corDoValor(coluna: Coluna, linha: Linha): string {
  const valor = linha[coluna.chave];
  return coluna.tipo === 'moeda' && typeof valor === 'number' && valor < 0 ? 'text-red-500' : 'text-foreground';
}

function Previa({ relatorio }: { relatorio: Relatorio }) {
  const negrito = new Set(relatorio.negrito || []);
  const visiveis = relatorio.linhas.slice(0, LINHAS_NA_PREVIA);

  return (
    <div className="space-y-2 min-w-0 w-full">
      <TabelaScrollHorizontal
        resetKey={relatorio.id}
        contentVersion={`${relatorio.id}:${relatorio.colunas.length}:${visiveis.length}:${relatorio.inicio}:${relatorio.fim}`}
      >
        <table className="w-full text-xs sm:text-sm">
          <thead>
            <tr className="bg-muted/50">
              {relatorio.colunas.map((c) => (
                <th
                  key={c.chave}
                  className={cn(
                    'px-3 py-2 font-semibold text-muted-foreground uppercase text-[11px] whitespace-nowrap',
                    alinhamento(c)
                  )}
                >
                  {c.rotulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visiveis.length === 0 && (
              <tr>
                <td colSpan={relatorio.colunas.length} className="px-3 py-8 text-center text-muted-foreground">
                  Nada neste período.
                </td>
              </tr>
            )}
            {visiveis.map((linha, i) => (
              <tr key={i} className={cn('border-t border-border', negrito.has(i) && 'bg-muted/40 font-bold')}>
                {relatorio.colunas.map((c) => (
                  <td key={c.chave} className={cn('px-3 py-2 whitespace-pre-wrap', alinhamento(c), corDoValor(c, linha))}>
                    {formatarCelula(linha[c.chave], c.tipo)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {relatorio.total && relatorio.linhas.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/40 font-bold">
                {relatorio.colunas.map((c) => (
                  <td key={c.chave} className={cn('px-3 py-2 text-foreground', alinhamento(c))}>
                    {formatarCelula(relatorio.total![c.chave], c.tipo)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </TabelaScrollHorizontal>
      {relatorio.linhas.length > LINHAS_NA_PREVIA && (
        <p className="text-xs text-muted-foreground">
          Mostrando as primeiras {LINHAS_NA_PREVIA} de {relatorio.linhas.length} linhas. O Excel e o PDF saem completos.
        </p>
      )}
      {(relatorio.observacoes || []).map((o) => (
        <p key={o} className="text-xs text-muted-foreground">
          {o}
        </p>
      ))}
    </div>
  );
}

export function RelatoriosTab() {
  const { usuario } = useAuth();
  const [atalho, setAtalho] = useState<AtalhoPeriodo | null>('mes');
  const [periodo, setPeriodo] = useState(() => periodoDoAtalho('mes'));
  const [selecionado, setSelecionado] = useState('dre');
  const dados = useRelatorios(periodo.inicio, periodo.fim);
  const { inicio, fim } = periodo;

  const relatorios = useMemo<Relatorio[]>(() => {
    const lista = [
      relatorioDre(calcularDre(dados.vendas, dados.lancamentos, inicio, fim, dados.ordens)),
      relatorioVendas(dados.vendas, inicio, fim),
      relatorioVendasPorDia(dados.vendas, inicio, fim),
      relatorioFormasPagamento(dados.vendas, inicio, fim),
      relatorioComissoes(calcularComissoes(dados.vendas, dados.regras, inicio, fim), inicio, fim),
    ];
    if (!dados.semFinanceiro) lista.push(relatorioContas(dados.lancamentos, inicio, fim, dados.hoje));
    if (dados.parcelas) lista.push(relatorioCrediario(dados.contratos, dados.parcelas, inicio, fim, dados.hoje));
    lista.push(relatorioEstoque(dados.aparelhos, dados.hoje));
    return lista;
  }, [dados.vendas, dados.lancamentos, dados.ordens, dados.regras, dados.semFinanceiro, dados.parcelas, dados.contratos, dados.aparelhos, dados.hoje, inicio, fim]);

  const antiEncalhe = useMemo(() => analisarAntiEncalhe(dados.aparelhos), [dados.aparelhos]);

  if (!canViewFinancials(usuario)) {
    return (
      <div className="panel-shell">
        <GlassCard className="rounded-2xl text-center">
          <Lock className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <p className="font-semibold text-foreground">Relatórios restritos</p>
          <p className="text-sm text-muted-foreground">Só o dono e os gerentes da loja acessam os relatórios.</p>
        </GlassCard>
      </div>
    );
  }

  const atual = relatorios.find((r) => r.id === selecionado) || relatorios[0];
  const loja = { nome: dados.nomeLoja };
  const bloqueado = dados.loading || !!dados.error;

  const mudarData = (campo: 'inicio' | 'fim', valor: string) => {
    if (!DIA.test(valor)) return;
    const novo = { ...periodo, [campo]: valor };
    // Data final antes da inicial: a outra ponta acompanha.
    if (novo.inicio > novo.fim) novo[campo === 'inicio' ? 'fim' : 'inicio'] = valor;
    setAtalho(null);
    setPeriodo(novo);
  };

  const excel = (lista: Relatorio[], nome: string) => {
    try {
      baixarExcel(lista, nomeDoArquivo(nome, inicio, fim, 'xlsx'));
      toast.success('Planilha baixada.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível gerar a planilha.');
    }
  };

  const pdf = (lista: Relatorio[]) => {
    if (!imprimirRelatorios(lista, loja)) {
      toast.error('O navegador bloqueou a janela do relatório. Libere pop-ups para este site.');
      return;
    }
    toast.info('Na janela de impressão, escolha "Salvar como PDF" em Destino.', { duration: 7000 });
  };

  return (
    <div className="panel-shell min-w-0 space-y-4">
      <GlassCard className="rounded-2xl p-0">
        <div className="space-y-3 min-w-0 p-4 sm:p-6">
          <div className="flex flex-col xl:flex-row xl:items-end xl:justify-between gap-3">
            <div className="space-y-2 min-w-0">
              <p className="text-xs font-semibold text-muted-foreground uppercase">Período</p>
              <div className="flex flex-wrap gap-2">
                {ATALHOS_PERIODO.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setAtalho(a.id);
                      setPeriodo(periodoDoAtalho(a.id, hojeNaLoja()));
                    }}
                    className={cn(CHIP, atalho === a.id ? CHIP_ATIVO : CHIP_INATIVO)}
                  >
                    {a.rotulo}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <span>De</span>
                <input
                  type="date"
                  value={inicio}
                  max={dados.hoje}
                  onChange={(e) => mudarData('inicio', e.target.value)}
                  className="input-glass h-10 px-2 rounded-xl text-sm"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <span>até</span>
                <input
                  type="date"
                  value={fim}
                  onChange={(e) => mudarData('fim', e.target.value)}
                  className="input-glass h-10 px-2 rounded-xl text-sm"
                />
              </label>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-border pt-3">
            <p className="text-sm text-muted-foreground min-w-0">
              Todos os relatórios de <span className="font-semibold text-foreground">{rotuloPeriodo(inicio, fim)}</span> num arquivo só:
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button type="button" disabled={bloqueado} onClick={() => excel(relatorios, 'Relatórios')} className={BOTAO_SECUNDARIO}>
                <FileSpreadsheet className="w-4 h-4" /> Excel completo
              </button>
              <button type="button" disabled={bloqueado} onClick={() => pdf(relatorios)} className={BOTAO_SECUNDARIO}>
                <Printer className="w-4 h-4" /> PDF completo
              </button>
            </div>
          </div>
        </div>
      </GlassCard>

      {dados.semFinanceiro && !dados.loading && (
        <GlassCard className="rounded-2xl border border-amber-500/40 p-0">
          <div className="flex items-start gap-3 min-w-0 p-4 sm:p-6">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <p className="text-sm text-muted-foreground">
              As tabelas do Financeiro ainda não foram criadas (<code className="font-mono text-xs">supabase/migrations/20261204_financeiro.sql</code>). Por
              isso o DRE sai sem despesas, as comissões saem com 0% e o relatório de contas não aparece. Os relatórios de vendas estão completos.
            </p>
          </div>
        </GlassCard>
      )}

      <div role="tablist" aria-label="Relatórios disponíveis" className="flex flex-wrap gap-2">
        {relatorios.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            aria-selected={atual.id === r.id}
            onClick={() => setSelecionado(r.id)}
            className={cn(CHIP, atual.id === r.id ? CHIP_ATIVO : CHIP_INATIVO)}
          >
            {r.titulo}
          </button>
        ))}
      </div>

      {!dados.loading && !dados.error && (atual.id === 'vendas' || atual.id === 'comissoes') && (
        <RankingVendedoresCard
          vendas={dados.vendas}
          titulo={`Ranking de Vendedores · ${rotuloPeriodo(inicio, fim)}`}
        />
      )}

      {!dados.loading && !dados.error && atual.id === 'estoque' && (antiEncalhe.emAtencao > 0 || antiEncalhe.criticos > 0) && (
        <GlassCard className="rounded-2xl border border-amber-500/30 p-0">
          <div className="space-y-3 min-w-0 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-bold text-foreground">Alerta Anti-Encalhe</h3>
                <p className="text-xs text-muted-foreground">
                  Aparelhos parados no estoque ativo exigindo giro comercial.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs font-semibold tabular-nums">
                <span className="px-2.5 py-1 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  Atenção (20–39d): {antiEncalhe.emAtencao} · {formatarReais(antiEncalhe.capitalParadoAtencao)}
                </span>
                <span className="px-2.5 py-1 rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400">
                  Crítico (+40d): {antiEncalhe.criticos} · {formatarReais(antiEncalhe.capitalParadoCritico)}
                </span>
              </div>
            </div>
            <ul className="divide-y divide-border/60">
              {antiEncalhe.topItens.map((item) => (
                <li key={item.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold text-foreground truncate block">{item.descricao}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {item.diasParado} dias parado · custo {formatarReais(item.custo)}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'text-[11px] font-semibold px-2.5 py-1 rounded-full border whitespace-nowrap',
                      item.nivel === 'critico'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                    )}
                  >
                    {item.rotuloAcao}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </GlassCard>
      )}

      <GlassCard className="rounded-2xl p-0">
        <div className="space-y-3 min-w-0 p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-bold text-foreground">{atual.titulo}</h2>
              <p className="text-xs text-muted-foreground">{rotuloPeriodo(atual.inicio, atual.fim)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button type="button" disabled={bloqueado} onClick={() => excel([atual], atual.titulo)} className={BOTAO_PRIMARIO}>
                <FileSpreadsheet className="w-4 h-4" /> Excel
              </button>
              <button type="button" disabled={bloqueado} onClick={() => pdf([atual])} className={BOTAO_SECUNDARIO}>
                <Printer className="w-4 h-4" /> PDF / Imprimir
              </button>
            </div>
          </div>

          {dados.error ? (
            <div className="rounded-xl border border-red-500/40 p-4 space-y-2">
              <p className="text-sm text-red-500">Não foi possível carregar os dados: {dados.error}</p>
              <button type="button" onClick={dados.recarregar} className={BOTAO_SECUNDARIO}>
                <RotateCcw className="w-4 h-4" /> Tentar de novo
              </button>
            </div>
          ) : dados.loading ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Carregando…</p>
          ) : (
            <Previa relatorio={atual} />
          )}
        </div>
      </GlassCard>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { diaNoFusoDaLoja as diaNaLoja } from '@/lib/dashboard/resumo';
import { parcelasComoRecebiveis, type ContratoCrediario, type ParcelaCrediario } from '@/lib/crediario/regras';
import { supabase } from '@/lib/supabaseClient';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { useAuth } from './useAuth';
import {
  chaveVendedor,
  hojeNaLoja,
  limitesDoMes,
  proximoVencimentoMensal,
  type BaseComissao,
  type Lancamento,
  type MovimentoCaixa,
  type OsFinanceiro,
  type RegraComissao,
  type SessaoCaixa,
  type TipoCalculoComissao,
  type VendaFinanceiro,
  vendasComoRecebiveis,
  type RecebimentoDinheiro,
  type VendaEmAberto,
} from '@/lib/financeiro/regras';

const COLUNAS_VENDA = 'id, valor, custo, lucro, taxa_cartao, status, ativo, "dataPagamento", vendedor, metodo, pagamentos, descricao, itens, "tipoEntrega"';
const SESSOES_NO_HISTORICO = 30;

/** Tabela ainda não criada no Supabase (migration 20261204_financeiro.sql não aplicada). */
function tabelaInexistente(erro: unknown): boolean {
  const e = (erro || {}) as { code?: string; message?: string };
  const mensagem = String(e.message || '').toLowerCase();
  return e.code === '42P01' || e.code === 'PGRST205' || mensagem.includes('does not exist') || mensagem.includes('could not find the table');
}

function mensagemDe(erro: unknown): string {
  if (erro instanceof Error) return erro.message;
  const e = (erro || {}) as { message?: string };
  return e.message || 'Erro desconhecido';
}

export type NovoLancamento = Pick<Lancamento, 'tipo' | 'descricao' | 'categoria' | 'pessoa' | 'valor' | 'vencimento' | 'recorrencia'> & {
  observacao?: string;
};

export function useFinanceiro(mes: string) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId;
  const quem = usuario?.nome || usuario?.email || null;

  const [lancamentos, setLancamentos] = useState<Lancamento[]>([]);
  const [vendasMes, setVendasMes] = useState<VendaFinanceiro[]>([]);
  const [ordensMes, setOrdensMes] = useState<OsFinanceiro[]>([]);
  const [vendasCaixa, setVendasCaixa] = useState<VendaFinanceiro[]>([]);
  const [sessoes, setSessoes] = useState<SessaoCaixa[]>([]);
  const [movimentos, setMovimentos] = useState<MovimentoCaixa[]>([]);
  const [regras, setRegras] = useState<RegraComissao[]>([]);
  // Parcelas do crediário em aberto: entram em "a receber" e no fluxo, nunca no DRE (a venda já contou).
  const [recebiveisCrediario, setRecebiveisCrediario] = useState<Lancamento[]>([]);
  // Fiado: vendas pendentes ou pagas em parte.
  const [recebiveisFiado, setRecebiveisFiado] = useState<Lancamento[]>([]);
  // Parcelas de crediário pagas em dinheiro desde a abertura do caixa.
  const [recebimentosCaixa, setRecebimentosCaixa] = useState<RecebimentoDinheiro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationPendente, setMigrationPendente] = useState(false);

  const buscarVendas = useCallback(
    async (desdeIso: string, ateIso?: string) => {
      if (!lojaId) return [] as VendaFinanceiro[];
      return buscarTodasPaginas<VendaFinanceiro>((de, ate) => {
        let q = supabase.from('vendas').select(COLUNAS_VENDA).eq('loja_id', lojaId).gte('dataPagamento', desdeIso);
        if (ateIso) q = q.lt('dataPagamento', ateIso);
        return q.order('id').range(de, ate) as unknown as PromiseLike<{ data: VendaFinanceiro[] | null; error: unknown }>;
      });
    },
    [lojaId]
  );

  const carregar = useCallback(async () => {
    if (!lojaId) return;
    setLoading(true);
    setError(null);
    try {
      const { inicio, fim } = limitesDoMes(mes);
      // A loja opera em America/Sao_Paulo (UTC-3, sem horário de verão).
      const desdeIso = `${inicio}T00:00:00-03:00`;
      const [a, m, d] = fim.split('-').map(Number);
      const ateIso = `${new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10)}T00:00:00-03:00`;

      const [lancs, sessoesRes, regrasRes, vendas, ordens] = await Promise.all([
        buscarTodasPaginas<Lancamento>((de, ate) =>
          supabase
            .from('financeiro_lancamentos')
            .select('*')
            .eq('loja_id', lojaId)
            .eq('ativo', true)
            .order('vencimento')
            .order('id')
            .range(de, ate)
        ),
        supabase.from('caixa_sessoes').select('*').eq('loja_id', lojaId).order('aberto_em', { ascending: false }).limit(SESSOES_NO_HISTORICO),
        supabase.from('financeiro_comissoes_regras').select('*').eq('loja_id', lojaId),
        buscarVendas(desdeIso, ateIso),
        buscarTodasPaginas<OsFinanceiro>((de, ate) =>
          supabase
            .from('ordens_servico')
            .select('id, status, ativo, "dataEntrada", "precoVenda", lucro')
            .eq('loja_id', lojaId)
            .gte('dataEntrada', desdeIso)
            .lt('dataEntrada', ateIso)
            .order('id')
            .range(de, ate)
        ),
      ]);
      if (sessoesRes.error) throw sessoesRes.error;
      if (regrasRes.error) throw regrasRes.error;

      const listaSessoes = (sessoesRes.data || []) as SessaoCaixa[];
      let listaMovimentos: MovimentoCaixa[] = [];
      if (listaSessoes.length > 0) {
        const { data, error: erroMov } = await supabase
          .from('caixa_movimentos')
          .select('*')
          .in('sessao_id', listaSessoes.map((s) => s.id))
          .order('created_at');
        if (erroMov) throw erroMov;
        listaMovimentos = (data || []) as MovimentoCaixa[];
      }

      const aberta = listaSessoes.find((s) => !s.fechado_em);
      const doCaixa = aberta ? await buscarVendas(aberta.aberto_em) : [];

      setLancamentos(lancs);
      setSessoes(listaSessoes);
      setMovimentos(listaMovimentos);
      setRegras((regrasRes.data || []) as RegraComissao[]);
      setVendasMes(vendas);
      setOrdensMes(ordens);
      setVendasCaixa(doCaixa);
      setMigrationPendente(false);

      // Crediário é módulo à parte: se a tabela ainda não existe, o Financeiro segue sem ele.
      try {
        const contratosRes = await supabase
          .from('crediario_contratos')
          .select('id, status, cliente_nome, parcelas')
          .eq('loja_id', lojaId)
          .eq('status', 'ativo');
        if (contratosRes.error) throw contratosRes.error;
        const abertas = await buscarTodasPaginas<ParcelaCrediario>((de, ate) =>
          supabase
            .from('crediario_parcelas')
            .select('*')
            .eq('loja_id', lojaId)
            .eq('ativo', true)
            .is('pago_em', null)
            .order('id')
            .range(de, ate)
        );
        const contratos = (contratosRes.data || []) as Array<Pick<ContratoCrediario, 'id' | 'status' | 'cliente_nome' | 'parcelas'>>;
        setRecebiveisCrediario(parcelasComoRecebiveis(contratos, abertas) as Lancamento[]);

        if (aberta) {
          const desde = diaNaLoja(aberta.aberto_em);
          const pagas = await supabase
            .from('crediario_parcelas')
            .select('pago_em, valor_pago, valor, forma_pagamento')
            .eq('loja_id', lojaId)
            .eq('ativo', true)
            .gte('pago_em', desde)
            .ilike('forma_pagamento', '%dinheiro%');
          if (pagas.error) throw pagas.error;
          setRecebimentosCaixa(
            (pagas.data || []).map((p) => ({ dia: String(p.pago_em), valor: Number(p.valor_pago ?? p.valor) || 0 }))
          );
        } else {
          setRecebimentosCaixa([]);
        }
      } catch {
        setRecebiveisCrediario([]);
        setRecebimentosCaixa([]);
      }

      // Fiado em aberto (varejo e atacado). Falha aqui não derruba o Financeiro.
      try {
        const emAberto = await buscarTodasPaginas<VendaEmAberto>(
          (de, ate) =>
            supabase
              .from('vendas')
              .select('*')
              .eq('loja_id', lojaId)
              .in('status', ['pendente', 'parcial'])
              .order('id')
              .range(de, ate) as unknown as PromiseLike<{ data: VendaEmAberto[] | null; error: unknown }>
        );
        setRecebiveisFiado(vendasComoRecebiveis(emAberto));
      } catch {
        setRecebiveisFiado([]);
      }
    } catch (err) {
      if (tabelaInexistente(err)) setMigrationPendente(true);
      else setError(mensagemDe(err));
    } finally {
      setLoading(false);
    }
  }, [lojaId, mes, buscarVendas]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const exigirLoja = useCallback(() => {
    if (!lojaId) throw new Error('Loja não autenticada');
    return lojaId;
  }, [lojaId]);

  // ---- Contas -------------------------------------------------------------

  const criarLancamento = useCallback(
    async (dados: NovoLancamento) => {
      const loja = exigirLoja();
      const { error: erro } = await supabase.from('financeiro_lancamentos').insert([
        {
          ...dados,
          observacao: dados.observacao || '',
          loja_id: loja,
          criado_por: quem,
          recorrencia_grupo: dados.recorrencia === 'mensal' ? crypto.randomUUID() : null,
        },
      ]);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, quem, carregar]
  );

  const atualizarLancamento = useCallback(
    async (id: string, dados: Partial<NovoLancamento>) => {
      const loja = exigirLoja();
      const { error: erro } = await supabase.from('financeiro_lancamentos').update(dados).eq('id', id).eq('loja_id', loja);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, carregar]
  );

  /** Dá baixa. Conta mensal gera a do mês seguinte, em aberto. */
  const darBaixa = useCallback(
    async (l: Lancamento, baixa: { pagoEm: string; valorPago: number; forma: string }) => {
      const loja = exigirLoja();
      const { error: erro } = await supabase
        .from('financeiro_lancamentos')
        .update({ pago_em: baixa.pagoEm, valor_pago: baixa.valorPago, forma_pagamento: baixa.forma })
        .eq('id', l.id)
        .eq('loja_id', loja);
      if (erro) throw erro;

      if (l.recorrencia === 'mensal') {
        const proximo = proximoVencimentoMensal(l.vencimento);
        const jaExiste = lancamentos.some(
          (o) => o.id !== l.id && o.recorrencia_grupo && o.recorrencia_grupo === l.recorrencia_grupo && o.vencimento >= proximo
        );
        if (!jaExiste) {
          const { error: erroProx } = await supabase.from('financeiro_lancamentos').insert([
            {
              loja_id: loja,
              tipo: l.tipo,
              descricao: l.descricao,
              categoria: l.categoria,
              pessoa: l.pessoa,
              valor: l.valor,
              vencimento: proximo,
              recorrencia: 'mensal',
              recorrencia_grupo: l.recorrencia_grupo || crypto.randomUUID(),
              observacao: l.observacao || '',
              criado_por: quem,
            },
          ]);
          if (erroProx) throw erroProx;
        }
      }
      await carregar();
    },
    [exigirLoja, lancamentos, quem, carregar]
  );

  const desfazerBaixa = useCallback(
    async (id: string) => {
      const loja = exigirLoja();
      const { error: erro } = await supabase
        .from('financeiro_lancamentos')
        .update({ pago_em: null, valor_pago: null, forma_pagamento: null })
        .eq('id', id)
        .eq('loja_id', loja);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, carregar]
  );

  /** Não apaga: desativa, para manter o histórico. */
  const excluirLancamento = useCallback(
    async (id: string) => {
      const loja = exigirLoja();
      const { error: erro } = await supabase.from('financeiro_lancamentos').update({ ativo: false }).eq('id', id).eq('loja_id', loja);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, carregar]
  );

  // ---- Caixa --------------------------------------------------------------

  const abrirCaixa = useCallback(
    async (valorAbertura: number) => {
      const loja = exigirLoja();
      const { error: erro } = await supabase
        .from('caixa_sessoes')
        .insert([{ loja_id: loja, valor_abertura: valorAbertura, aberto_por: quem }]);
      if (erro) throw (erro as { code?: string }).code === '23505' ? new Error('Já existe um caixa aberto nesta loja.') : erro;
      await carregar();
    },
    [exigirLoja, quem, carregar]
  );

  const registrarMovimento = useCallback(
    async (sessaoId: string, tipo: 'sangria' | 'suprimento', valor: number, motivo: string) => {
      const loja = exigirLoja();
      const { error: erro } = await supabase
        .from('caixa_movimentos')
        .insert([{ loja_id: loja, sessao_id: sessaoId, tipo, valor, motivo, criado_por: quem }]);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, quem, carregar]
  );

  const fecharCaixa = useCallback(
    async (sessaoId: string, fechamento: { esperado: number; contado: number; diferenca: number; observacao: string }) => {
      const loja = exigirLoja();
      const { error: erro } = await supabase
        .from('caixa_sessoes')
        .update({
          fechado_em: new Date().toISOString(),
          fechado_por: quem,
          valor_esperado: fechamento.esperado,
          valor_contado: fechamento.contado,
          diferenca: fechamento.diferenca,
          observacao: fechamento.observacao,
        })
        .eq('id', sessaoId)
        .eq('loja_id', loja)
        .is('fechado_em', null);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, quem, carregar]
  );

  // ---- Comissões ----------------------------------------------------------

  const salvarRegraComissao = useCallback(
    async (
      vendedor: string,
      percentual: number,
      base: BaseComissao,
      opcoes?: {
        tipo_calculo?: TipoCalculoComissao;
        valor_fixo_venda?: number;
        acessorio_percentual?: number;
        acessorio_base?: BaseComissao;
        incluir_atacado?: boolean;
      }
    ) => {
      const loja = exigirLoja();
      const existente = regras.find((r) => chaveVendedor(r.vendedor) === chaveVendedor(vendedor));
      const payload = {
        percentual,
        base,
        tipo_calculo: opcoes?.tipo_calculo ?? 'percentual',
        valor_fixo_venda: opcoes?.valor_fixo_venda ?? 0,
        acessorio_percentual: opcoes?.acessorio_percentual ?? 0,
        acessorio_base: opcoes?.acessorio_base ?? 'faturamento',
        incluir_atacado: opcoes?.incluir_atacado ?? true,
      };
      const { error: erro } = existente?.id
        ? await supabase
            .from('financeiro_comissoes_regras')
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq('id', existente.id)
            .eq('loja_id', loja)
        : await supabase.from('financeiro_comissoes_regras').insert([{ loja_id: loja, vendedor: vendedor.trim(), ...payload }]);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, regras, carregar]
  );

  return {
    hoje: hojeNaLoja(),
    lancamentos,
    vendasMes,
    ordensMes,
    vendasCaixa,
    sessoes,
    movimentos,
    regras,
    recebiveisCrediario,
    recebiveisFiado,
    recebimentosCaixa,
    loading,
    error,
    migrationPendente,
    recarregar: carregar,
    criarLancamento,
    atualizarLancamento,
    darBaixa,
    desfazerBaixa,
    excluirLancamento,
    abrirCaixa,
    registrarMovimento,
    fecharCaixa,
    salvarRegraComissao,
  };
}

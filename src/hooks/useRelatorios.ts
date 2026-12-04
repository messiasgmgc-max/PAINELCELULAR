import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabaseClient';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { hojeNaLoja, somarDias, type Lancamento, type OsFinanceiro, type RegraComissao } from '@/lib/financeiro/regras';
import type { AparelhoRelatorio, VendaRelatorio } from '@/lib/relatorios/regras';
import type { ContratoCrediario, ParcelaCrediario } from '@/lib/crediario/regras';

/** Tabela ainda não criada no Supabase (migration do Financeiro não aplicada). */
function tabelaInexistente(erro: unknown): boolean {
  const e = (erro || {}) as { code?: string; message?: string };
  const mensagem = String(e.message || '').toLowerCase();
  return e.code === '42P01' || e.code === 'PGRST205' || mensagem.includes('does not exist') || mensagem.includes('could not find the table');
}

function mensagemDe(erro: unknown): string {
  if (erro instanceof Error) return erro.message;
  return (erro as { message?: string })?.message || 'Erro desconhecido';
}

/** Dados dos relatórios para o período (AAAA-MM-DD, inclusive nas duas pontas). */
export function useRelatorios(inicio: string, fim: string) {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId;

  const [vendas, setVendas] = useState<VendaRelatorio[]>([]);
  const [ordens, setOrdens] = useState<OsFinanceiro[]>([]);
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([]);
  const [regras, setRegras] = useState<RegraComissao[]>([]);
  const [nomeLoja, setNomeLoja] = useState('Loja');
  const [aparelhos, setAparelhos] = useState<AparelhoRelatorio[]>([]);
  const [contratos, setContratos] = useState<ContratoCrediario[]>([]);
  const [parcelas, setParcelas] = useState<ParcelaCrediario[] | null>(null);
  const [semFinanceiro, setSemFinanceiro] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!lojaId) return;
    setLoading(true);
    setError(null);
    try {
      // A loja opera em America/Sao_Paulo (UTC-3, sem horário de verão).
      const desdeIso = `${inicio}T00:00:00-03:00`;
      const ateIso = `${somarDias(fim, 1)}T00:00:00-03:00`;

      const [listaVendas, listaOrdens, loja] = await Promise.all([
        buscarTodasPaginas<VendaRelatorio>(
          (de, ate) =>
            supabase
              .from('vendas')
              .select('*')
              .eq('loja_id', lojaId)
              .gte('dataPagamento', desdeIso)
              .lt('dataPagamento', ateIso)
              .order('id')
              .range(de, ate) as unknown as PromiseLike<{ data: VendaRelatorio[] | null; error: unknown }>
        ),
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
        supabase.from('lojas').select('nome').eq('id', lojaId).maybeSingle(),
      ]);
      setVendas(listaVendas);
      setOrdens(listaOrdens);
      if (loja.data?.nome) setNomeLoja(loja.data.nome);

      // Estoque de hoje. Falha aqui não derruba os outros relatórios.
      try {
        setAparelhos(
          await buscarTodasPaginas<AparelhoRelatorio>(
            (de, ate) =>
              supabase
                .from('aparelhos')
                .select('*')
                .eq('loja_id', lojaId)
                .or('ativo.eq.true,status.eq.manutencao')
                .order('id')
                .range(de, ate) as unknown as PromiseLike<{ data: AparelhoRelatorio[] | null; error: unknown }>
          )
        );
      } catch {
        setAparelhos([]);
      }

      // Crediário: sem a tabela, o relatório simplesmente não aparece.
      try {
        const listaContratos = await supabase.from('crediario_contratos').select('*').eq('loja_id', lojaId);
        if (listaContratos.error) throw listaContratos.error;
        const listaParcelas = await buscarTodasPaginas<ParcelaCrediario>((de, ate) =>
          supabase.from('crediario_parcelas').select('*').eq('loja_id', lojaId).eq('ativo', true).order('id').range(de, ate)
        );
        setContratos((listaContratos.data || []) as ContratoCrediario[]);
        setParcelas(listaParcelas);
      } catch {
        setContratos([]);
        setParcelas(null);
      }

      // Contas e regras de comissão dependem das tabelas do Financeiro. Sem elas, os
      // relatórios de vendas continuam funcionando.
      try {
        const [contas, regrasRes] = await Promise.all([
          buscarTodasPaginas<Lancamento>((de, ate) =>
            supabase.from('financeiro_lancamentos').select('*').eq('loja_id', lojaId).eq('ativo', true).order('vencimento').order('id').range(de, ate)
          ),
          supabase.from('financeiro_comissoes_regras').select('*').eq('loja_id', lojaId),
        ]);
        if (regrasRes.error) throw regrasRes.error;
        setLancamentos(contas);
        setRegras((regrasRes.data || []) as RegraComissao[]);
        setSemFinanceiro(false);
      } catch (err) {
        if (!tabelaInexistente(err)) throw err;
        setLancamentos([]);
        setRegras([]);
        setSemFinanceiro(true);
      }
    } catch (err) {
      setError(mensagemDe(err));
    } finally {
      setLoading(false);
    }
  }, [lojaId, inicio, fim]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  return { hoje: hojeNaLoja(), vendas, ordens, lancamentos, regras, aparelhos, contratos, parcelas, nomeLoja, semFinanceiro, loading, error, recarregar: carregar };
}

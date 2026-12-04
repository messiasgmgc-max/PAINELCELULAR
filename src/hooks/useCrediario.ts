import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { useAuth } from './useAuth';
import { vendaConta } from '@/lib/vendas/situacao';
import { hojeNaLoja, somarDias } from '@/lib/financeiro/regras';
import { simularCrediario, type ContratoCrediario, type ParcelaCrediario } from '@/lib/crediario/regras';

export interface ClienteResumo {
  id: string;
  nome: string;
  telefone: string;
  cpf: string;
}

/** Venda paga com a forma "Crediário" no PDV que ainda não tem carnê. */
export interface VendaSemCarne {
  id: string;
  clienteId: string | null;
  clienteNome: string;
  descricao: string;
  valorCrediario: number;
  dataPagamento: string | null;
}

export interface NovoContrato {
  vendaId?: string | null;
  clienteId: string | null;
  clienteNome: string;
  clienteTelefone: string;
  clienteDocumento: string;
  descricao: string;
  valorFinanciado: number;
  entrada: number;
  taxaMensal: number;
  parcelas: number;
  primeiroVencimento: string;
  cobrancaAutomatica: boolean;
  observacao: string;
}

export interface ResultadoEnvio {
  enviados: number;
  falhas: number;
  resultados: Array<{ parcelaId: string; cliente: string; enviado: boolean; erro?: string }>;
}

function tabelaInexistente(erro: unknown): boolean {
  const e = (erro || {}) as { code?: string; message?: string };
  const mensagem = String(e.message || '').toLowerCase();
  return e.code === '42P01' || e.code === 'PGRST205' || mensagem.includes('does not exist') || mensagem.includes('could not find the table');
}

function mensagemDe(erro: unknown): string {
  if (erro instanceof Error) return erro.message;
  return ((erro || {}) as { message?: string }).message || 'Erro desconhecido';
}

function descricaoDaVenda(venda: Record<string, unknown>): string {
  const itens = Array.isArray(venda.itens) ? (venda.itens as Array<Record<string, unknown>>) : [];
  const nomes = itens.map((i) => String(i.descricao || '').trim()).filter(Boolean);
  return (nomes.join(', ') || String(venda.descricao || '')).slice(0, 200);
}

export function useCrediario() {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId;
  const quem = usuario?.nome || usuario?.email || null;

  const [contratos, setContratos] = useState<ContratoCrediario[]>([]);
  const [parcelas, setParcelas] = useState<ParcelaCrediario[]>([]);
  const [clientes, setClientes] = useState<ClienteResumo[]>([]);
  const [vendasSemCarne, setVendasSemCarne] = useState<VendaSemCarne[]>([]);
  const [loja, setLoja] = useState<{ nome: string; chavePix: string | null }>({ nome: 'Loja', chavePix: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationPendente, setMigrationPendente] = useState(false);

  const carregar = useCallback(async () => {
    if (!lojaId) return;
    setLoading(true);
    setError(null);
    try {
      const [c, p] = await Promise.all([
        supabase.from('crediario_contratos').select('*').eq('loja_id', lojaId).order('created_at', { ascending: false }).limit(1000),
        buscarTodasPaginas<ParcelaCrediario>((de, ate) =>
          supabase.from('crediario_parcelas').select('*').eq('loja_id', lojaId).eq('ativo', true).order('vencimento').order('id').range(de, ate)
        ),
      ]);
      if (c.error) throw c.error;
      const listaContratos = (c.data || []) as ContratoCrediario[];
      setContratos(listaContratos);
      setParcelas(p);
      setMigrationPendente(false);

      // Dados de apoio: falha aqui não derruba a tela.
      const [cli, lj, vendas] = await Promise.all([
        supabase.from('clientes').select('id, nome, telefone, cpf').eq('loja_id', lojaId).order('nome').limit(5000),
        supabase.from('lojas').select('nome, chave_pix, chave_pix_cobranca').eq('id', lojaId).maybeSingle(),
        supabase
          .from('vendas')
          .select('id, "clienteId", "clienteNome", descricao, itens, pagamentos, status, ativo, "dataPagamento"')
          .eq('loja_id', lojaId)
          .gte('dataPagamento', `${somarDias(hojeNaLoja(), -90)}T00:00:00-03:00`)
          .contains('pagamentos', [{ metodo: 'crediario' }])
          .order('dataPagamento', { ascending: false })
          .limit(200),
      ]);
      if (!cli.error) {
        setClientes(
          ((cli.data || []) as Array<Record<string, unknown>>)
            .filter((x) => x.nome)
            .map((x) => ({ id: String(x.id), nome: String(x.nome), telefone: String(x.telefone || ''), cpf: String(x.cpf || '') }))
        );
      }
      if (!lj.error && lj.data) {
        setLoja({ nome: lj.data.nome || 'Loja', chavePix: lj.data.chave_pix_cobranca || lj.data.chave_pix || null });
      }
      if (!vendas.error) {
        const comCarne = new Set(listaContratos.filter((x) => x.status !== 'cancelado' && x.venda_id).map((x) => String(x.venda_id)));
        setVendasSemCarne(
          ((vendas.data || []) as Array<Record<string, unknown>>)
            .filter((v) => v.ativo !== false && vendaConta({ status: v.status }) && !comCarne.has(String(v.id)))
            .map((v) => ({
              id: String(v.id),
              clienteId: v.clienteId ? String(v.clienteId) : null,
              clienteNome: String(v.clienteNome || ''),
              descricao: descricaoDaVenda(v),
              valorCrediario: (Array.isArray(v.pagamentos) ? (v.pagamentos as Array<Record<string, unknown>>) : [])
                .filter((pg) => pg.metodo === 'crediario')
                .reduce((t, pg) => t + (Number(pg.valor) || 0), 0),
              dataPagamento: v.dataPagamento ? String(v.dataPagamento) : null,
            }))
            .filter((v) => v.valorCrediario > 0)
        );
      }
    } catch (err) {
      if (tabelaInexistente(err)) setMigrationPendente(true);
      else setError(mensagemDe(err));
    } finally {
      setLoading(false);
    }
  }, [lojaId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const exigirLoja = useCallback(() => {
    if (!lojaId) throw new Error('Loja não autenticada');
    return lojaId;
  }, [lojaId]);

  const criarContrato = useCallback(
    async (novo: NovoContrato) => {
      const loja_id = exigirLoja();
      const simulacao = simularCrediario({
        valorFinanciado: novo.valorFinanciado,
        taxaMensal: novo.taxaMensal,
        parcelas: novo.parcelas,
        primeiroVencimento: novo.primeiroVencimento,
      });
      if (simulacao.parcelas.length === 0) throw new Error('Informe o valor a parcelar.');

      const { data, error: erro } = await supabase
        .from('crediario_contratos')
        .insert([
          {
            loja_id,
            venda_id: novo.vendaId || null,
            cliente_id: novo.clienteId,
            cliente_nome: novo.clienteNome,
            cliente_telefone: novo.clienteTelefone,
            cliente_documento: novo.clienteDocumento,
            descricao: novo.descricao,
            valor_financiado: novo.valorFinanciado,
            entrada: novo.entrada,
            taxa_mensal: novo.taxaMensal,
            parcelas: simulacao.parcelas.length,
            valor_total: simulacao.total,
            cobranca_automatica: novo.cobrancaAutomatica,
            observacao: novo.observacao,
            criado_por: quem,
          },
        ])
        .select('*')
        .single();
      if (erro) throw erro;
      const contrato = data as ContratoCrediario;

      const { data: criadas, error: erroParcelas } = await supabase
        .from('crediario_parcelas')
        .insert(simulacao.parcelas.map((p) => ({ loja_id, contrato_id: contrato.id, numero: p.numero, valor: p.valor, vencimento: p.vencimento })))
        .select('*');
      if (erroParcelas) {
        // Contrato sem parcela não serve para nada: desfaz.
        await supabase.from('crediario_contratos').delete().eq('id', contrato.id).eq('loja_id', loja_id);
        throw erroParcelas;
      }
      await carregar();
      return { contrato, parcelas: (criadas || []) as ParcelaCrediario[] };
    },
    [exigirLoja, quem, carregar]
  );

  const sincronizarStatus = useCallback(
    async (contratoId: string, loja_id: string) => {
      const { data } = await supabase.from('crediario_parcelas').select('pago_em').eq('contrato_id', contratoId).eq('loja_id', loja_id).eq('ativo', true);
      const lista = (data || []) as Array<{ pago_em: string | null }>;
      const quitado = lista.length > 0 && lista.every((p) => p.pago_em);
      await supabase
        .from('crediario_contratos')
        .update({ status: quitado ? 'quitado' : 'ativo' })
        .eq('id', contratoId)
        .eq('loja_id', loja_id)
        .neq('status', 'cancelado');
    },
    []
  );

  const receberParcela = useCallback(
    async (parcela: ParcelaCrediario, baixa: { pagoEm: string; valorPago: number; forma: string }) => {
      const loja_id = exigirLoja();
      const { error: erro } = await supabase
        .from('crediario_parcelas')
        .update({ pago_em: baixa.pagoEm, valor_pago: baixa.valorPago, forma_pagamento: baixa.forma })
        .eq('id', parcela.id)
        .eq('loja_id', loja_id);
      if (erro) throw erro;
      await sincronizarStatus(parcela.contrato_id, loja_id);
      await carregar();
    },
    [exigirLoja, sincronizarStatus, carregar]
  );

  const desfazerRecebimento = useCallback(
    async (parcela: ParcelaCrediario) => {
      const loja_id = exigirLoja();
      const { error: erro } = await supabase
        .from('crediario_parcelas')
        .update({ pago_em: null, valor_pago: null, forma_pagamento: null })
        .eq('id', parcela.id)
        .eq('loja_id', loja_id);
      if (erro) throw erro;
      await sincronizarStatus(parcela.contrato_id, loja_id);
      await carregar();
    },
    [exigirLoja, sincronizarStatus, carregar]
  );

  /** Cancela o contrato e tira as parcelas em aberto. As já recebidas ficam no histórico. */
  const cancelarContrato = useCallback(
    async (contrato: ContratoCrediario) => {
      const loja_id = exigirLoja();
      const { error: erroParcelas } = await supabase
        .from('crediario_parcelas')
        .update({ ativo: false })
        .eq('contrato_id', contrato.id)
        .eq('loja_id', loja_id)
        .is('pago_em', null);
      if (erroParcelas) throw erroParcelas;
      const { error: erro } = await supabase.from('crediario_contratos').update({ status: 'cancelado' }).eq('id', contrato.id).eq('loja_id', loja_id);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, carregar]
  );

  const definirCobrancaAutomatica = useCallback(
    async (contrato: ContratoCrediario, ligada: boolean) => {
      const loja_id = exigirLoja();
      const { error: erro } = await supabase.from('crediario_contratos').update({ cobranca_automatica: ligada }).eq('id', contrato.id).eq('loja_id', loja_id);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, carregar]
  );

  /** Manda a cobrança pelo WhatsApp conectado da loja. */
  const cobrarPeloWhatsapp = useCallback(
    async (parcelaIds: string[]): Promise<ResultadoEnvio> => {
      const res = await fetch('/api/crediario/cobrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ parcelaIds }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Não foi possível enviar as cobranças.');
      await carregar();
      return json as ResultadoEnvio;
    },
    [carregar]
  );

  return {
    hoje: hojeNaLoja(),
    contratos,
    parcelas,
    clientes,
    vendasSemCarne,
    loja,
    loading,
    error,
    migrationPendente,
    recarregar: carregar,
    criarContrato,
    receberParcela,
    desfazerRecebimento,
    cancelarContrato,
    definirCobrancaAutomatica,
    cobrarPeloWhatsapp,
  };
}

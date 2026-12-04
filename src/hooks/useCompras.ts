import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from './useAuth';
import { gerarLoteId } from '@/lib/estoque/movimentacoes';
import { darEntradaCompra, estornarEntradaCompra, procurarDuplicadosNoEstoque } from '@/lib/estoque/entradaCompra';
import {
  contasDaCompra,
  custoMedio,
  gerarParcelas,
  linhasDeEstoque,
  ratearCusto,
  totaisCompra,
  validarItens,
  type ItemCompra,
  type ItemCompraForm,
  pecasParaEstornar,
} from '@/lib/compras/regras';

export interface Fornecedor {
  id: string;
  loja_id: string;
  nome: string;
  documento: string;
  telefone: string;
  email: string;
  observacao: string;
  ativo: boolean;
}

export interface Compra {
  id: string;
  loja_id: string;
  fornecedor_id: string | null;
  fornecedor_nome: string;
  numero_nota: string;
  data_compra: string;
  itens: ItemCompra[];
  valor_produtos: number;
  frete: number;
  desconto: number;
  valor_total: number;
  parcelas: number;
  status: 'recebida' | 'cancelada';
  lote_id: string | null;
  observacao: string;
  criado_por: string | null;
  created_at: string;
}

export interface ContaDeCompra {
  id: string;
  compra_id: string | null;
  valor: number;
  vencimento: string;
  pago_em: string | null;
  ativo: boolean;
}

export interface PecaResumo {
  id: string;
  nome: string;
  estoque: number;
  custoPeca: number;
}

export interface NovaCompra {
  fornecedorId: string;
  /** Usado quando fornecedorId está vazio: cadastra o fornecedor na hora. */
  fornecedorNovo: string;
  numeroNota: string;
  dataCompra: string;
  itens: ItemCompraForm[];
  frete: number;
  desconto: number;
  pagoAVista: boolean;
  formaPagamento: string;
  parcelas: number;
  primeiroVencimento: string;
  observacao: string;
}

export interface ResultadoCompra {
  entradasNoEstoque: number;
  pecasAtualizadas: number;
  contasLancadas: number;
  auditoriaRegistrada: boolean;
}

export type DadosFornecedor = Pick<Fornecedor, 'nome' | 'documento' | 'telefone' | 'email' | 'observacao'>;

function tabelaInexistente(erro: unknown): boolean {
  const e = (erro || {}) as { code?: string; message?: string };
  const mensagem = String(e.message || '').toLowerCase();
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    e.code === '42703' ||
    mensagem.includes('does not exist') ||
    mensagem.includes('could not find the table')
  );
}

function mensagemDe(erro: unknown): string {
  if (erro instanceof Error) return erro.message;
  return ((erro || {}) as { message?: string }).message || 'Erro desconhecido';
}

export function useCompras() {
  const { usuario } = useAuth();
  const lojaId = usuario?.lojaId;
  const quem = usuario?.nome || usuario?.email || null;

  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [compras, setCompras] = useState<Compra[]>([]);
  const [contas, setContas] = useState<ContaDeCompra[]>([]);
  const [pecas, setPecas] = useState<PecaResumo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationPendente, setMigrationPendente] = useState(false);

  const carregar = useCallback(async () => {
    if (!lojaId) return;
    setLoading(true);
    setError(null);
    try {
      const [f, c, l, p] = await Promise.all([
        supabase.from('fornecedores').select('*').eq('loja_id', lojaId).eq('ativo', true).order('nome'),
        supabase.from('compras').select('*').eq('loja_id', lojaId).order('data_compra', { ascending: false }).order('created_at', { ascending: false }).limit(500),
        supabase
          .from('financeiro_lancamentos')
          .select('id, compra_id, valor, vencimento, pago_em, ativo')
          .eq('loja_id', lojaId)
          .not('compra_id', 'is', null)
          .limit(5000),
        supabase.from('pecas').select('id, nome, estoque, "custoPeca"').eq('loja_id', lojaId).order('nome').limit(2000),
      ]);
      const erro = f.error || c.error || l.error;
      if (erro) throw erro;
      setFornecedores((f.data || []) as Fornecedor[]);
      setCompras((c.data || []) as Compra[]);
      setContas((l.data || []) as ContaDeCompra[]);
      setPecas(p.error ? [] : ((p.data || []) as PecaResumo[]));
      setMigrationPendente(false);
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

  // ---- Fornecedores -------------------------------------------------------

  const salvarFornecedor = useCallback(
    async (dados: DadosFornecedor, id?: string) => {
      const loja = exigirLoja();
      const { error: erro } = id
        ? await supabase.from('fornecedores').update(dados).eq('id', id).eq('loja_id', loja)
        : await supabase.from('fornecedores').insert([{ ...dados, loja_id: loja }]);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, carregar]
  );

  /** Não apaga: desativa. As compras antigas continuam com o nome gravado. */
  const excluirFornecedor = useCallback(
    async (id: string) => {
      const loja = exigirLoja();
      const { error: erro } = await supabase.from('fornecedores').update({ ativo: false }).eq('id', id).eq('loja_id', loja);
      if (erro) throw erro;
      await carregar();
    },
    [exigirLoja, carregar]
  );

  // ---- Compras ------------------------------------------------------------

  const registrarCompra = useCallback(
    async (nova: NovaCompra): Promise<ResultadoCompra> => {
      const loja = exigirLoja();

      const validacao = validarItens(nova.itens);
      if (!validacao.ok) throw new Error(validacao.erro);
      if (!nova.dataCompra) throw new Error('Informe a data da compra.');
      const totais = totaisCompra(validacao.itens, nova.frete, nova.desconto);
      const itens = ratearCusto(validacao.itens, totais.frete, totais.desconto);

      let fornecedorId = nova.fornecedorId || null;
      let fornecedorNome = fornecedores.find((f) => f.id === fornecedorId)?.nome || '';
      if (!fornecedorId) {
        fornecedorNome = nova.fornecedorNovo.trim().replace(/\s+/g, ' ');
        if (!fornecedorNome) throw new Error('Escolha ou informe o fornecedor.');
        const existente = fornecedores.find((f) => f.nome.trim().toLowerCase() === fornecedorNome.toLowerCase());
        fornecedorId = existente?.id || null;
      }

      const contexto = { lojaId: loja, fornecedorNome, numeroNota: nova.numeroNota.trim(), dataCompra: nova.dataCompra };
      const linhas = linhasDeEstoque(itens, contexto);

      // Confere antes de gravar qualquer coisa: IMEI que já está no estoque trava a compra inteira.
      const duplicados = await procurarDuplicadosNoEstoque(supabase, loja, linhas);
      if (duplicados.length > 0) {
        const lista = duplicados.slice(0, 3).map((d) => `${d.identificador} (${d.descricao || 'sem modelo'})`).join(', ');
        throw new Error(`Já está no estoque: ${lista}${duplicados.length > 3 ? ` e mais ${duplicados.length - 3}` : ''}.`);
      }

      if (!fornecedorId) {
        const { data, error: erro } = await supabase.from('fornecedores').insert([{ loja_id: loja, nome: fornecedorNome }]).select('id').single();
        if (erro) throw erro;
        fornecedorId = data.id as string;
      }

      const loteId = gerarLoteId();
      const parcelas = gerarParcelas(totais.total, nova.pagoAVista ? 1 : nova.parcelas, nova.pagoAVista ? nova.dataCompra : nova.primeiroVencimento || nova.dataCompra);
      const { data: compra, error: erroCompra } = await supabase
        .from('compras')
        .insert([
          {
            loja_id: loja,
            fornecedor_id: fornecedorId,
            fornecedor_nome: fornecedorNome,
            numero_nota: contexto.numeroNota,
            data_compra: nova.dataCompra,
            itens,
            valor_produtos: totais.valorProdutos,
            frete: totais.frete,
            desconto: totais.desconto,
            valor_total: totais.total,
            parcelas: Math.max(1, parcelas.length),
            lote_id: loteId,
            observacao: nova.observacao.trim(),
            criado_por: quem,
          },
        ])
        .select('id')
        .single();
      if (erroCompra) throw erroCompra;
      const compraId = compra.id as string;
      const auditoria = { loteId, lojaId: loja, usuarioId: usuario?.id ?? null, usuarioNome: usuario?.nome ?? null };

      try {
        const entrada = await darEntradaCompra(supabase, linhas, {
          ...auditoria,
          observacao: `Compra de ${fornecedorNome}${contexto.numeroNota ? ` · NF ${contexto.numeroNota}` : ''}`,
        });

        let pecasAtualizadas = 0;
        let criouPeca = false;
        for (const item of itens) {
          if (item.tipo !== 'peca') continue;
          if (item.pecaId) {
            const { data: atual, error: erroLeitura } = await supabase
              .from('pecas')
              .select('estoque, "custoPeca"')
              .eq('id', item.pecaId)
              .eq('loja_id', loja)
              .single();
            if (erroLeitura) throw erroLeitura;
            const estoqueAtual = Number(atual.estoque) || 0;
            const { error: erroPeca } = await supabase
              .from('pecas')
              .update({
                estoque: Math.max(0, estoqueAtual) + item.quantidade,
                custoPeca: custoMedio(estoqueAtual, Number(atual.custoPeca) || 0, item.quantidade, item.custoFinal),
                fornecedor: fornecedorNome,
              })
              .eq('id', item.pecaId)
              .eq('loja_id', loja);
            if (erroPeca) throw erroPeca;
          } else {
            const venda = item.precoVenda || 0;
            const { data: pecaCriada, error: erroPeca } = await supabase.from('pecas').insert([
              {
                loja_id: loja,
                codigoUnico: `CP-${Date.now().toString(36).toUpperCase()}-${pecasAtualizadas + 1}`,
                nome: item.modelo,
                fornecedor: fornecedorNome,
                custoPeca: item.custoFinal,
                vendaPeca: venda,
                margem: item.custoFinal > 0 && venda > 0 ? ((venda - item.custoFinal) / item.custoFinal) * 100 : 0,
                estoque: item.quantidade,
                estoqueMinimo: 5,
                estoqueMaximo: 100,
                ativo: true,
              },
            ]).select('id').single();
            if (erroPeca) throw erroPeca;
            // Guarda qual peça a compra criou: é o que permite devolver o estoque se ela for cancelada.
            item.pecaId = String(pecaCriada.id);
            criouPeca = true;
          }
          pecasAtualizadas += 1;
        }
        if (criouPeca) {
          const { error: erroItens } = await supabase.from('compras').update({ itens }).eq('id', compraId).eq('loja_id', loja);
          if (erroItens) throw erroItens;
        }

        const linhasConta = contasDaCompra(parcelas, {
          compraId,
          lojaId: loja,
          fornecedorNome,
          numeroNota: contexto.numeroNota,
          dataCompra: nova.dataCompra,
          pagoAVista: nova.pagoAVista,
          formaPagamento: nova.formaPagamento,
          criadoPor: quem,
        });
        if (linhasConta.length > 0) {
          const { error: erroContas } = await supabase.from('financeiro_lancamentos').insert(linhasConta);
          if (erroContas) throw erroContas;
        }

        await carregar();
        return {
          entradasNoEstoque: entrada.criados,
          pecasAtualizadas,
          contasLancadas: linhasConta.length,
          auditoriaRegistrada: entrada.auditoriaRegistrada,
        };
      } catch (err) {
        // Algo falhou no meio: desfaz o que entrou no estoque e marca a compra como cancelada,
        // para não sobrar aparelho sem compra nem compra sem conta.
        let desfeito = true;
        try {
          await estornarEntradaCompra(supabase, { ...auditoria, observacao: 'Compra não concluída: entrada desfeita.' });
          await supabase.from('financeiro_lancamentos').update({ ativo: false }).eq('compra_id', compraId).eq('loja_id', loja);
          await supabase
            .from('compras')
            .update({ status: 'cancelada', observacao: `Não concluída: ${mensagemDe(err)}`.slice(0, 300) })
            .eq('id', compraId)
            .eq('loja_id', loja);
        } catch {
          desfeito = false;
        }
        await carregar();
        throw new Error(
          `${mensagemDe(err)} ${desfeito ? 'A compra foi desfeita; peças já somadas precisam ser conferidas.' : 'Não foi possível desfazer tudo: confira o estoque e a compra na lista.'}`
        );
      }
    },
    [exigirLoja, fornecedores, quem, usuario?.id, usuario?.nome, carregar]
  );

  /** Baixa o que ainda está no estoque, remove as parcelas em aberto e marca a compra como cancelada. */
  const cancelarCompra = useCallback(
    async (compra: Compra) => {
      const loja = exigirLoja();
      const estorno = compra.lote_id
        ? await estornarEntradaCompra(supabase, {
            loteId: compra.lote_id,
            lojaId: loja,
            usuarioId: usuario?.id ?? null,
            usuarioNome: usuario?.nome ?? null,
            observacao: `Compra de ${compra.fornecedor_nome} cancelada.`,
          })
        : { baixados: 0, jaForaDoEstoque: 0 };

      // Peças: tira do estoque o que a compra tinha colocado (sem deixar negativo).
      let pecasEstornadas = 0;
      for (const { pecaId, quantidade } of pecasParaEstornar(compra.itens || [])) {
        const { data: atual, error: erroLeitura } = await supabase.from('pecas').select('estoque').eq('id', pecaId).eq('loja_id', loja).maybeSingle();
        if (erroLeitura) throw erroLeitura;
        if (!atual) continue;
        const { error: erroPeca } = await supabase
          .from('pecas')
          .update({ estoque: Math.max(0, (Number(atual.estoque) || 0) - quantidade) })
          .eq('id', pecaId)
          .eq('loja_id', loja);
        if (erroPeca) throw erroPeca;
        pecasEstornadas += 1;
      }

      const { error: erroContas } = await supabase
        .from('financeiro_lancamentos')
        .update({ ativo: false })
        .eq('compra_id', compra.id)
        .eq('loja_id', loja)
        .is('pago_em', null);
      if (erroContas) throw erroContas;

      const { error: erroCompra } = await supabase.from('compras').update({ status: 'cancelada' }).eq('id', compra.id).eq('loja_id', loja);
      if (erroCompra) throw erroCompra;

      await carregar();
      return { ...estorno, pecasEstornadas };
    },
    [exigirLoja, usuario?.id, usuario?.nome, carregar]
  );

  return {
    fornecedores,
    compras,
    contas,
    pecas,
    loading,
    error,
    migrationPendente,
    recarregar: carregar,
    salvarFornecedor,
    excluirFornecedor,
    registrarCompra,
    cancelarCompra,
  };
}

/**
 * Acesso ao banco do Contador (só no servidor, com o cliente admin).
 *
 * As tabelas do módulo guardam salário de todo mundo, então o navegador nunca as
 * lê direto: /api/contador decide o que cada usuário recebe.
 */

import { supabaseAdmin } from '@/integrations/supabase/server';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { chaveVendedor, limitesDoMes, mesAnterior, somarDias, type RegraComissao, type VendaFinanceiro } from '@/lib/financeiro/regras';
import { diaNoFusoDaLoja } from '@/lib/dashboard/resumo';
import {
  categoriaFinanceira,
  cobrancasDoMes,
  fichasFaltando,
  type Beneficio,
  type Colaborador,
  type PessoaEquipe,
  type Solicitacao,
} from './regras';

const COLUNAS_VENDA = 'id, valor, custo, lucro, taxa_cartao, status, ativo, "dataPagamento", vendedor, metodo, pagamentos, descricao, itens, "tipoEntrega"';

/** Tabela ainda não criada (migration 20261205_contador_equipe.sql não aplicada). */
export function tabelaInexistente(erro: unknown): boolean {
  const e = (erro || {}) as { code?: string; message?: string };
  const mensagem = String(e.message || '').toLowerCase();
  return e.code === '42P01' || e.code === 'PGRST205' || mensagem.includes('does not exist') || mensagem.includes('could not find the table');
}

export async function listarColaboradores(lojaId: string): Promise<Colaborador[]> {
  const { data, error } = await supabaseAdmin.from('equipe_colaboradores').select('*').eq('loja_id', lojaId).order('nome');
  if (error) throw error;
  return (data || []) as Colaborador[];
}

export async function listarEquipe(lojaId: string): Promise<PessoaEquipe[]> {
  const { data, error } = await supabaseAdmin.from('tecnicos').select('id, nome, cargo, telefone, email').eq('loja_id', lojaId).order('nome');
  if (error) {
    if (tabelaInexistente(error)) return [];
    throw error;
  }
  return (data || []) as PessoaEquipe[];
}

/**
 * Colaboradores da loja, já com uma ficha para cada pessoa da aba Equipe.
 * Quem está na Equipe e ainda não tem ficha ganha uma em branco (salário zerado).
 */
export async function colaboradoresComEquipe(lojaId: string): Promise<{ colaboradores: Colaborador[]; equipe: PessoaEquipe[] }> {
  const [colaboradores, equipe] = await Promise.all([listarColaboradores(lojaId), listarEquipe(lojaId)]);
  const novas = fichasFaltando(equipe, colaboradores);
  if (novas.length === 0) return { colaboradores, equipe };

  const { error } = await supabaseAdmin
    .from('equipe_colaboradores')
    .upsert(novas.map((f) => ({ ...f, loja_id: lojaId })), { onConflict: 'id', ignoreDuplicates: true });
  if (error) {
    // Não trava o painel por causa da importação: mostra as fichas que já existem.
    console.error('Contador: não consegui trazer a equipe para as fichas:', error);
    return { colaboradores, equipe };
  }
  return { colaboradores: await listarColaboradores(lojaId), equipe };
}

export async function listarBeneficios(lojaId: string, colaboradorId?: string): Promise<Beneficio[]> {
  let q = supabaseAdmin.from('equipe_beneficios').select('*').eq('loja_id', lojaId);
  if (colaboradorId) q = q.eq('colaborador_id', colaboradorId);
  const { data, error } = await q.order('created_at');
  if (error) throw error;
  return (data || []) as Beneficio[];
}

export async function listarSolicitacoes(lojaId: string, colaboradorId?: string): Promise<Solicitacao[]> {
  let q = supabaseAdmin.from('equipe_solicitacoes').select('*').eq('loja_id', lojaId);
  if (colaboradorId) q = q.eq('colaborador_id', colaboradorId);
  const { data, error } = await q.order('vencimento', { ascending: false }).order('created_at', { ascending: false }).limit(1000);
  if (error) throw error;
  return (data || []) as Solicitacao[];
}

export async function listarRegrasComissao(lojaId: string): Promise<RegraComissao[]> {
  const { data, error } = await supabaseAdmin.from('financeiro_comissoes_regras').select('*').eq('loja_id', lojaId);
  if (error) {
    if (tabelaInexistente(error)) return [];
    throw error;
  }
  return (data || []) as RegraComissao[];
}

/** Vendas da loja com data de pagamento dentro do mês (fuso da loja, UTC-3). */
export async function vendasDoMes(lojaId: string, mes: string): Promise<VendaFinanceiro[]> {
  const { inicio, fim } = limitesDoMes(mes, `${mes}-01`);
  const desdeIso = `${inicio}T00:00:00-03:00`;
  const ateIso = `${somarDias(fim, 1)}T00:00:00-03:00`;
  return buscarTodasPaginas<VendaFinanceiro>((de, ate) =>
    supabaseAdmin
      .from('vendas')
      .select(COLUNAS_VENDA)
      .eq('loja_id', lojaId)
      .gte('dataPagamento', desdeIso)
      .lt('dataPagamento', ateIso)
      .order('id')
      .range(de, ate) as unknown as PromiseLike<{ data: VendaFinanceiro[] | null; error: unknown }>
  );
}

export async function vendasDoMesPassado(lojaId: string, mes: string): Promise<VendaFinanceiro[]> {
  return vendasDoMes(lojaId, mesAnterior(mes));
}

/**
 * Ficha do usuário logado. Procura pelo e-mail do login; se não achar, adota uma
 * ficha sem e-mail com o mesmo nome; se ainda não houver, cria uma em branco para
 * o vendedor já conseguir abrir pedidos (o gestor completa salário e benefícios depois).
 */
export async function fichaDoUsuario(
  lojaId: string,
  usuario: { email: string; nome: string | null },
  criarSeFaltar: boolean
): Promise<Colaborador | null> {
  const email = usuario.email.toLowerCase();
  const todos = await listarColaboradores(lojaId);
  const porEmail = todos.find((c) => (c.email || '').toLowerCase() === email);
  if (porEmail) return porEmail;

  const nome = (usuario.nome || '').trim();
  const porNome = nome ? todos.find((c) => !c.email && chaveVendedor(c.nome) === chaveVendedor(nome)) : undefined;
  if (porNome) {
    const { data, error } = await supabaseAdmin
      .from('equipe_colaboradores')
      .update({ email, updated_at: new Date().toISOString() })
      .eq('id', porNome.id)
      .eq('loja_id', lojaId)
      .select()
      .single();
    if (error) throw error;
    return data as Colaborador;
  }

  if (!criarSeFaltar) return null;
  const { data, error } = await supabaseAdmin
    .from('equipe_colaboradores')
    .insert({ loja_id: lojaId, nome: nome || email.split('@')[0], email, cargo: 'vendedor' })
    .select()
    .single();
  if (error) throw error;
  return data as Colaborador;
}

/**
 * Gera as cobranças que a ficha manda no mês (salário, vale, benefícios) e que
 * ainda não existem. A chave única (loja_id, chave_auto) impede duplicar mesmo
 * com duas abas abertas ao mesmo tempo. Já nascem aprovadas: são contratuais.
 */
export async function gerarCobrancasAutomaticas(lojaId: string, colaboradores: Colaborador[], beneficios: Beneficio[], mes: string): Promise<number> {
  const candidatas = colaboradores.flatMap((c) => cobrancasDoMes(c, beneficios, mes, diaNoFusoDaLoja(c.created_at ?? null)));
  if (candidatas.length === 0) return 0;

  const { data: existentes, error } = await supabaseAdmin
    .from('equipe_solicitacoes')
    .select('chave_auto')
    .eq('loja_id', lojaId)
    .eq('competencia', mes)
    .not('chave_auto', 'is', null);
  if (error) throw error;
  const jaExiste = new Set((existentes || []).map((e: { chave_auto: string | null }) => e.chave_auto));
  const novas = candidatas.filter((c) => !jaExiste.has(c.chave));
  if (novas.length === 0) return 0;

  const { data: inseridas, error: erroInsert } = await supabaseAdmin
    .from('equipe_solicitacoes')
    .upsert(
      novas.map((c) => ({
        loja_id: lojaId,
        colaborador_id: c.colaborador_id,
        tipo: c.tipo,
        origem: 'automatico',
        titulo: c.titulo,
        descricao: c.descricao,
        valor: c.valor,
        competencia: c.competencia,
        vencimento: c.vencimento,
        status: 'aprovado',
        chave_auto: c.chave,
        criado_por: 'Sistema',
      })),
      { onConflict: 'loja_id,chave_auto', ignoreDuplicates: true }
    )
    .select('id');
  if (erroInsert) throw erroInsert;
  return (inseridas || []).length;
}

/**
 * Liga cada cobrança ao Financeiro, nos dois sentidos:
 *   - aprovada com valor e sem conta a pagar → cria a conta;
 *   - conta marcada como paga lá no Financeiro → a cobrança vira paga aqui.
 * Devolve true se mudou algo (quem chamou relê a lista).
 */
export async function sincronizarComFinanceiro(lojaId: string, solicitacoes: Solicitacao[], colaboradores: Colaborador[], quem: string | null): Promise<boolean> {
  let mudou = false;
  const nomes = new Map(colaboradores.map((c) => [c.id, c.nome]));

  const semConta = solicitacoes.filter((s) => s.status === 'aprovado' && !s.lancamento_id && Number(s.valor) > 0);
  for (const s of semConta) {
    const pessoa = nomes.get(s.colaborador_id) || '';
    const { data: conta, error } = await supabaseAdmin
      .from('financeiro_lancamentos')
      .insert({
        loja_id: lojaId,
        tipo: 'pagar',
        descricao: pessoa ? `${s.titulo} — ${pessoa}` : s.titulo,
        categoria: categoriaFinanceira(s.tipo),
        pessoa,
        valor: s.valor,
        vencimento: s.vencimento,
        recorrencia: 'nenhuma',
        observacao: `Gerado pelo Contador (cobrança nº ${s.numero ?? ''}).`,
        criado_por: quem,
      })
      .select('id')
      .single();
    if (error) {
      // Financeiro ainda não instalado: a cobrança segue valendo sem a conta espelhada.
      if (tabelaInexistente(error)) return mudou;
      throw error;
    }
    // Só grava se ninguém ligou outra conta nesse meio-tempo; se ligou, desfaz a nossa.
    const { data: ligada } = await supabaseAdmin
      .from('equipe_solicitacoes')
      .update({ lancamento_id: conta.id })
      .eq('id', s.id)
      .is('lancamento_id', null)
      .select('id');
    if (!ligada || ligada.length === 0) {
      await supabaseAdmin.from('financeiro_lancamentos').delete().eq('id', conta.id);
    } else {
      mudou = true;
    }
  }

  const comConta = solicitacoes.filter((s) => s.status === 'aprovado' && s.lancamento_id);
  if (comConta.length > 0) {
    const { data: contas, error } = await supabaseAdmin
      .from('financeiro_lancamentos')
      .select('id, pago_em, forma_pagamento')
      .eq('loja_id', lojaId)
      .in('id', comConta.map((s) => s.lancamento_id as string))
      .not('pago_em', 'is', null);
    if (error && !tabelaInexistente(error)) throw error;
    for (const conta of contas || []) {
      const s = comConta.find((x) => x.lancamento_id === conta.id);
      if (!s) continue;
      await supabaseAdmin
        .from('equipe_solicitacoes')
        .update({ status: 'pago', pago_em: conta.pago_em, forma_pagamento: conta.forma_pagamento, updated_at: new Date().toISOString() })
        .eq('id', s.id)
        .eq('status', 'aprovado');
      mudou = true;
    }
  }

  return mudou;
}

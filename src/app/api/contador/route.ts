import { NextResponse } from 'next/server';
import { lojaEfetiva, PAPEIS_GESTAO, type UsuarioServidor } from '@/lib/auth/acesso';
import { exigirAcesso } from '@/lib/auth/servidor';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { calcularComissoes, hojeNaLoja, limitesDoMes } from '@/lib/financeiro/regras';
import {
  calcularDesempenho,
  chaveComissao,
  comissoesParaFechar,
  fichaEhDaPessoa,
  gerarDicas,
  nomeNasVendas,
  podeMudarStatus,
  tituloComissao,
  validarPedido,
  type Colaborador,
  type RecorrenciaBeneficio,
  type Solicitacao,
  type TipoSolicitacao,
} from '@/lib/contador/regras';
import {
  colaboradoresComEquipe,
  fichaDoUsuario,
  gerarCobrancasAutomaticas,
  listarBeneficios,
  listarColaboradores,
  listarEquipe,
  listarRegrasComissao,
  listarSolicitacoes,
  sincronizarComFinanceiro,
  tabelaInexistente,
  vendasDoMes,
  vendasDoMesPassado,
} from '@/lib/contador/servidor';

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PEDIDOS_ABERTOS = 20;

function ehGestao(usuario: UsuarioServidor): boolean {
  return usuario.superAdmin || PAPEIS_GESTAO.includes(usuario.role);
}

function erro(mensagem: string, status = 400) {
  return NextResponse.json({ error: mensagem }, { status });
}

function texto(valor: unknown, limite = 300): string {
  return typeof valor === 'string' ? valor.trim().slice(0, limite) : '';
}

function numero(valor: unknown): number {
  const n = typeof valor === 'number' ? valor : Number(String(valor ?? '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

function inteiroEntre(valor: unknown, minimo: number, maximo: number): number | null {
  const n = Math.trunc(Number(valor));
  return Number.isFinite(n) && n >= minimo && n <= maximo ? n : null;
}

function dia(valor: unknown): string | null {
  return typeof valor === 'string' && DIA.test(valor.slice(0, 10)) ? valor.slice(0, 10) : null;
}

function respostaDeFalha(err: unknown) {
  if (tabelaInexistente(err)) return NextResponse.json({ ok: false, migrationPendente: true });
  const e = (err || {}) as { code?: string; message?: string };
  if (e.code === '23505') return erro('Já existe um cadastro com esses dados (confira o e-mail do login).', 409);
  console.error('Erro no Contador:', err);
  return erro(e.message || 'Erro interno.', 500);
}

// ---------------------------------------------------------------------------
// GET: painel do gestor ou painel do próprio colaborador
// ---------------------------------------------------------------------------
export async function GET(request: Request) {
  try {
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const usuario = acesso.usuario;

    const { searchParams } = new URL(request.url);
    const lojaId = lojaEfetiva(usuario, searchParams.get('loja_id'));
    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);

    const hoje = hojeNaLoja();
    const mesAtual = hoje.slice(0, 7);
    const pedido = searchParams.get('mes') || '';
    const mes = MES.test(pedido) && pedido <= mesAtual ? pedido : mesAtual;
    const gestao = ehGestao(usuario);
    const quem = usuario.nome || usuario.email;

    // Resumo para o Dashboard do painel principal: só o que está em aberto, sem vendas nem comissões.
    if (searchParams.get('resumo') === '1') {
      if (!gestao) return erro('Só o dono e os gerentes da loja podem ver isso.', 403);
      const [{ colaboradores }, beneficios] = await Promise.all([colaboradoresComEquipe(lojaId), listarBeneficios(lojaId)]);
      await gerarCobrancasAutomaticas(lojaId, colaboradores, beneficios, mesAtual);
      const { data, error } = await supabaseAdmin
        .from('equipe_solicitacoes')
        .select('*')
        .eq('loja_id', lojaId)
        .in('status', ['pendente', 'aprovado'])
        .order('vencimento')
        .limit(300);
      if (error) throw error;
      const nomes = new Map(colaboradores.map((c) => [c.id, c.nome]));
      return NextResponse.json({
        ok: true,
        hoje,
        abertas: ((data || []) as Solicitacao[]).map((s) => ({ ...s, colaborador_nome: nomes.get(s.colaborador_id) || '' })),
      });
    }

    if (gestao && searchParams.get('visao') !== 'meu') {
      const [{ colaboradores, equipe }, beneficios] = await Promise.all([colaboradoresComEquipe(lojaId), listarBeneficios(lojaId)]);
      await gerarCobrancasAutomaticas(lojaId, colaboradores, beneficios, mesAtual);
      let solicitacoes = await listarSolicitacoes(lojaId);
      if (await sincronizarComFinanceiro(lojaId, solicitacoes, colaboradores, quem)) {
        solicitacoes = await listarSolicitacoes(lojaId);
      }

      const [vendas, regras, perfis] = await Promise.all([
        vendasDoMes(lojaId, mes),
        listarRegrasComissao(lojaId),
        supabaseAdmin.from('perfis').select('email, nome, role').eq('loja_id', lojaId).order('nome'),
      ]);
      const { inicio, fim } = limitesDoMes(mes, hoje);
      const email = usuario.email.toLowerCase();

      return NextResponse.json({
        ok: true,
        papel: 'gestao',
        hoje,
        mes,
        colaboradores,
        beneficios,
        solicitacoes,
        comissoes: calcularComissoes(vendas, regras, inicio, fim),
        logins: perfis.data || [],
        equipe,
        meuColaboradorId: colaboradores.find((c) => (c.email || '').toLowerCase() === email)?.id || null,
      });
    }

    // Painel do colaborador: só a própria ficha. O gestor só entra aqui se tiver ficha.
    const ficha = await fichaDoUsuario(lojaId, usuario, !gestao);
    if (!ficha) return NextResponse.json({ ok: true, papel: 'colaborador', hoje, mes, semFicha: true });

    const beneficios = await listarBeneficios(lojaId, ficha.id);
    await gerarCobrancasAutomaticas(lojaId, [ficha], beneficios, mesAtual);
    let solicitacoes = await listarSolicitacoes(lojaId, ficha.id);
    if (await sincronizarComFinanceiro(lojaId, solicitacoes, [ficha], 'Sistema')) {
      solicitacoes = await listarSolicitacoes(lojaId, ficha.id);
    }

    const [vendas, vendasPassado, regras] = await Promise.all([vendasDoMes(lojaId, mes), vendasDoMesPassado(lojaId, mes), listarRegrasComissao(lojaId)]);
    const desempenho = calcularDesempenho({
      nomeVendedor: nomeNasVendas(ficha),
      vendasMes: vendas,
      vendasMesPassado: vendasPassado,
      regras,
      meta: Number(ficha.meta_mensal) || 0,
      mes,
      hoje,
    });

    // A observação é anotação do gestor sobre a pessoa: não vai para ela.
    const { observacao: _observacao, ...fichaPublica } = ficha;
    return NextResponse.json({
      ok: true,
      papel: 'colaborador',
      hoje,
      mes,
      colaborador: fichaPublica,
      beneficios,
      solicitacoes,
      desempenho,
      dicas: mes === mesAtual ? gerarDicas(desempenho) : [],
    });
  } catch (err) {
    return respostaDeFalha(err);
  }
}

// ---------------------------------------------------------------------------
// POST: ações
// ---------------------------------------------------------------------------

async function buscarSolicitacao(lojaId: string, id: unknown): Promise<Solicitacao | null> {
  if (typeof id !== 'string' || !id) return null;
  const { data, error } = await supabaseAdmin.from('equipe_solicitacoes').select('*').eq('id', id).eq('loja_id', lojaId).maybeSingle();
  if (error) throw error;
  return (data as Solicitacao) || null;
}

async function colaboradorDaLoja(lojaId: string, id: unknown): Promise<Colaborador | null> {
  if (typeof id !== 'string' || !id) return null;
  const { data, error } = await supabaseAdmin.from('equipe_colaboradores').select('*').eq('id', id).eq('loja_id', lojaId).maybeSingle();
  if (error) throw error;
  return (data as Colaborador) || null;
}

/** Muda o status só se ele ainda for o esperado (dois cliques em "Pagar" não pagam duas vezes). */
async function mudarStatus(s: Solicitacao, para: Solicitacao['status'], campos: Record<string, unknown>): Promise<Solicitacao | null> {
  if (!podeMudarStatus(s.status, para)) return null;
  const { data, error } = await supabaseAdmin
    .from('equipe_solicitacoes')
    .update({ ...campos, status: para, updated_at: new Date().toISOString() })
    .eq('id', s.id)
    .eq('status', s.status)
    .select()
    .maybeSingle();
  if (error) throw error;
  return (data as Solicitacao) || null;
}

async function desativarConta(lojaId: string, lancamentoId?: string | null) {
  if (!lancamentoId) return;
  const { error } = await supabaseAdmin.from('financeiro_lancamentos').update({ ativo: false }).eq('id', lancamentoId).eq('loja_id', lojaId).is('pago_em', null);
  if (error && !tabelaInexistente(error)) throw error;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const usuario = acesso.usuario;
    const lojaId = lojaEfetiva(usuario, typeof body.loja_id === 'string' ? body.loja_id : null);
    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);

    const gestao = ehGestao(usuario);
    const quem = usuario.nome || usuario.email;
    const hoje = hojeNaLoja();
    const acao = String(body.acao || '');
    const soGestao = () => (gestao ? null : erro('Só o dono e os gerentes da loja podem fazer isso.', 403));

    switch (acao) {
      case 'salvar_colaborador': {
        const negado = soGestao();
        if (negado) return negado;
        const nome = texto(body.nome, 80);
        if (!nome) return erro('Informe o nome.');
        const salario = numero(body.salario || 0);
        const meta = numero(body.meta_mensal || 0);
        const percentualVale = numero(body.adiantamento_percentual || 0);
        if (!(salario >= 0) || !(meta >= 0)) return erro('Salário ou meta inválidos.');
        if (!(percentualVale >= 0 && percentualVale < 100)) return erro('O vale precisa ficar entre 0% e 99%.');
        const diaVale = percentualVale > 0 ? inteiroEntre(body.adiantamento_dia, 1, 31) : null;
        if (percentualVale > 0 && !diaVale) return erro('Informe o dia do vale.');

        const campos = {
          nome,
          cargo: texto(body.cargo, 40) || 'vendedor',
          email: texto(body.email, 120).toLowerCase() || null,
          vendedor_nome: texto(body.vendedor_nome, 80),
          telefone: texto(body.telefone, 30),
          chave_pix: texto(body.chave_pix, 120),
          salario,
          dia_pagamento: inteiroEntre(body.dia_pagamento, 1, 31) || 5,
          adiantamento_percentual: percentualVale,
          adiantamento_dia: diaVale,
          meta_mensal: meta,
          data_admissao: dia(body.data_admissao),
          observacao: texto(body.observacao, 500),
          ativo: body.ativo !== false,
          updated_at: new Date().toISOString(),
        };

        if (typeof body.id === 'string' && body.id) {
          const { data, error } = await supabaseAdmin.from('equipe_colaboradores').update(campos).eq('id', body.id).eq('loja_id', lojaId).select().maybeSingle();
          if (error) throw error;
          if (!data) return erro('Colaborador não encontrado.', 404);
          return NextResponse.json({ ok: true, colaborador: data });
        }
        const { data, error } = await supabaseAdmin.from('equipe_colaboradores').insert({ ...campos, loja_id: lojaId }).select().single();
        if (error) throw error;
        return NextResponse.json({ ok: true, colaborador: data });
      }

      case 'definir_metas': {
        const negado = soGestao();
        if (negado) return negado;
        const metas = Array.isArray(body.metas) ? (body.metas as Array<{ id?: unknown; meta?: unknown }>) : [];
        if (metas.length === 0 || metas.length > 200) return erro('Nenhuma meta para salvar.');
        const validas = metas.map((m) => ({ id: typeof m.id === 'string' ? m.id : '', meta: numero(m.meta || 0) }));
        if (validas.some((m) => !m.id || !(m.meta >= 0))) return erro('Meta inválida.');
        for (const m of validas) {
          const { error } = await supabaseAdmin
            .from('equipe_colaboradores')
            .update({ meta_mensal: m.meta, updated_at: new Date().toISOString() })
            .eq('id', m.id)
            .eq('loja_id', lojaId);
          if (error) throw error;
        }
        return NextResponse.json({ ok: true, salvas: validas.length });
      }

      case 'remover_colaborador': {
        const negado = soGestao();
        if (negado) return negado;
        const colaborador = await colaboradorDaLoja(lojaId, body.id);
        if (!colaborador) return erro('Colaborador não encontrado.', 404);
        const { count, error } = await supabaseAdmin
          .from('equipe_solicitacoes')
          .select('id', { count: 'exact', head: true })
          .eq('colaborador_id', colaborador.id);
        if (error) throw error;
        // Com histórico de pagamentos a ficha só é desligada, para o histórico não sumir.
        // Quem continua na aba Equipe também: apagar faria a ficha voltar sozinha na próxima abertura.
        const naEquipe = (await listarEquipe(lojaId)).some((p) => fichaEhDaPessoa(colaborador, p));
        if ((count || 0) > 0 || naEquipe) {
          const { error: e } = await supabaseAdmin.from('equipe_colaboradores').update({ ativo: false }).eq('id', colaborador.id).eq('loja_id', lojaId);
          if (e) throw e;
          return NextResponse.json({ ok: true, desligado: true });
        }
        const { error: e } = await supabaseAdmin.from('equipe_colaboradores').delete().eq('id', colaborador.id).eq('loja_id', lojaId);
        if (e) throw e;
        return NextResponse.json({ ok: true, desligado: false });
      }

      case 'salvar_beneficio': {
        const negado = soGestao();
        if (negado) return negado;
        const colaborador = await colaboradorDaLoja(lojaId, body.colaborador_id);
        if (!colaborador) return erro('Colaborador não encontrado.', 404);
        const nome = texto(body.nome, 60);
        const valor = numero(body.valor);
        const recorrencia = String(body.recorrencia || 'mensal') as RecorrenciaBeneficio;
        if (!nome) return erro('Dê um nome ao benefício (ex.: Vale-transporte).');
        if (!(valor > 0)) return erro('Informe o valor do benefício.');
        if (!['unica', 'semanal', 'quinzenal', 'mensal'].includes(recorrencia)) return erro('Recorrência inválida.');
        const dataInicio = dia(body.data_inicio);
        if ((recorrencia === 'unica' || recorrencia === 'quinzenal') && !dataInicio) return erro('Informe a data.');
        const campos = {
          nome,
          valor,
          recorrencia,
          dia_semana: recorrencia === 'semanal' ? inteiroEntre(body.dia_semana, 0, 6) ?? 5 : null,
          dia_mes: recorrencia === 'mensal' ? inteiroEntre(body.dia_mes, 1, 31) ?? 1 : null,
          data_inicio: dataInicio,
          ativo: body.ativo !== false,
        };
        if (typeof body.id === 'string' && body.id) {
          const { error } = await supabaseAdmin.from('equipe_beneficios').update(campos).eq('id', body.id).eq('loja_id', lojaId).eq('colaborador_id', colaborador.id);
          if (error) throw error;
        } else {
          const { error } = await supabaseAdmin.from('equipe_beneficios').insert({ ...campos, loja_id: lojaId, colaborador_id: colaborador.id });
          if (error) throw error;
        }
        return NextResponse.json({ ok: true });
      }

      case 'remover_beneficio': {
        const negado = soGestao();
        if (negado) return negado;
        const id = texto(body.id, 60);
        if (!id) return erro('Benefício não informado.');
        const { error } = await supabaseAdmin.from('equipe_beneficios').delete().eq('id', id).eq('loja_id', lojaId);
        if (error) throw error;
        // As cobranças futuras desse benefício, ainda não pagas, deixam de valer.
        const { data: futuras, error: e } = await supabaseAdmin
          .from('equipe_solicitacoes')
          .select('*')
          .eq('loja_id', lojaId)
          .eq('status', 'aprovado')
          .gt('vencimento', hoje)
          .like('chave_auto', `beneficio:${id}:%`);
        if (e) throw e;
        for (const s of (futuras || []) as Solicitacao[]) {
          const cancelada = await mudarStatus(s, 'cancelado', { resposta: 'Benefício removido.', decidido_por: quem, decidido_em: new Date().toISOString() });
          if (cancelada) await desativarConta(lojaId, s.lancamento_id);
        }
        return NextResponse.json({ ok: true });
      }

      case 'nova_solicitacao': {
        const pedido = {
          tipo: String(body.tipo || '') as TipoSolicitacao,
          titulo: texto(body.titulo, 200),
          descricao: texto(body.descricao, 1000),
          valor: numero(body.valor || 0),
          vencimento: dia(body.vencimento) || hoje,
        };
        const lancadoPeloGestor = gestao && typeof body.colaborador_id === 'string' && !!body.colaborador_id;
        const invalido = validarPedido(pedido, lancadoPeloGestor ? 'gestor' : 'colaborador');
        if (invalido) return erro(invalido);

        const colaborador = lancadoPeloGestor ? await colaboradorDaLoja(lojaId, body.colaborador_id) : await fichaDoUsuario(lojaId, usuario, !gestao);
        if (!colaborador) return erro('Ficha de colaborador não encontrada.', 404);

        if (!lancadoPeloGestor) {
          const { count, error } = await supabaseAdmin
            .from('equipe_solicitacoes')
            .select('id', { count: 'exact', head: true })
            .eq('colaborador_id', colaborador.id)
            .eq('status', 'pendente');
          if (error) throw error;
          if ((count || 0) >= MAX_PEDIDOS_ABERTOS) return erro('Você já tem muitos pedidos aguardando resposta. Espere o gestor decidir os anteriores.');
        }

        const { data, error } = await supabaseAdmin
          .from('equipe_solicitacoes')
          .insert({
            loja_id: lojaId,
            colaborador_id: colaborador.id,
            ...pedido,
            competencia: pedido.vencimento.slice(0, 7),
            origem: lancadoPeloGestor ? 'gestor' : 'colaborador',
            status: lancadoPeloGestor ? 'aprovado' : 'pendente',
            decidido_por: lancadoPeloGestor ? quem : null,
            decidido_em: lancadoPeloGestor ? new Date().toISOString() : null,
            criado_por: quem,
          })
          .select()
          .single();
        if (error) throw error;
        if (lancadoPeloGestor) await sincronizarComFinanceiro(lojaId, [data as Solicitacao], [colaborador], quem);
        return NextResponse.json({ ok: true, solicitacao: data });
      }

      case 'decidir': {
        const negado = soGestao();
        if (negado) return negado;
        const s = await buscarSolicitacao(lojaId, body.id);
        if (!s) return erro('Pedido não encontrado.', 404);
        const aprovar = body.aprovar === true;
        const resposta = texto(body.resposta, 500);
        if (!aprovar && !resposta) return erro('Diga ao colaborador por que o pedido foi recusado.');
        const campos: Record<string, unknown> = { resposta, decidido_por: quem, decidido_em: new Date().toISOString() };
        const vencimento = dia(body.vencimento);
        if (aprovar && vencimento) campos.vencimento = vencimento;
        const atualizada = await mudarStatus(s, aprovar ? 'aprovado' : 'recusado', campos);
        if (!atualizada) return erro('Este pedido já foi decidido.', 409);
        if (aprovar) {
          const colaborador = await colaboradorDaLoja(lojaId, s.colaborador_id);
          await sincronizarComFinanceiro(lojaId, [atualizada], colaborador ? [colaborador] : [], quem);
        }
        return NextResponse.json({ ok: true });
      }

      case 'pagar': {
        const negado = soGestao();
        if (negado) return negado;
        const s = await buscarSolicitacao(lojaId, body.id);
        if (!s) return erro('Cobrança não encontrada.', 404);
        const pagoEm = dia(body.pago_em) || hoje;
        if (pagoEm > hoje) return erro('A data do pagamento não pode ser no futuro.');
        const forma = texto(body.forma_pagamento, 30) || 'pix';
        const paga = await mudarStatus(s, 'pago', { pago_em: pagoEm, forma_pagamento: forma });
        if (!paga) return erro('Esta cobrança não está aguardando pagamento.', 409);
        if (s.lancamento_id) {
          const { error } = await supabaseAdmin
            .from('financeiro_lancamentos')
            .update({ pago_em: pagoEm, valor_pago: s.valor, forma_pagamento: forma })
            .eq('id', s.lancamento_id)
            .eq('loja_id', lojaId);
          if (error && !tabelaInexistente(error)) throw error;
        }
        return NextResponse.json({ ok: true });
      }

      case 'cancelar': {
        const s = await buscarSolicitacao(lojaId, body.id);
        if (!s) return erro('Pedido não encontrado.', 404);
        if (!gestao) {
          const ficha = await fichaDoUsuario(lojaId, usuario, false);
          if (!ficha || ficha.id !== s.colaborador_id) return erro('Este pedido não é seu.', 403);
          if (s.status !== 'pendente') return erro('Só dá para cancelar um pedido que ainda não foi respondido.');
        }
        const cancelada = await mudarStatus(s, 'cancelado', { resposta: texto(body.resposta, 500), decidido_por: quem, decidido_em: new Date().toISOString() });
        if (!cancelada) return erro('Este pedido não pode mais ser cancelado.', 409);
        await desativarConta(lojaId, s.lancamento_id);
        return NextResponse.json({ ok: true });
      }

      case 'fechar_comissoes': {
        const negado = soGestao();
        if (negado) return negado;
        const mes = String(body.mes || '');
        if (!MES.test(mes)) return erro('Mês inválido.');
        if (mes >= hoje.slice(0, 7)) return erro('Só dá para fechar a comissão de um mês que já terminou.');
        const [colaboradores, vendas, regras] = await Promise.all([listarColaboradores(lojaId), vendasDoMes(lojaId, mes), listarRegrasComissao(lojaId)]);
        const linhas = comissoesParaFechar(colaboradores, vendas, regras, mes);
        if (linhas.length === 0) return NextResponse.json({ ok: true, geradas: 0 });
        const { data, error } = await supabaseAdmin
          .from('equipe_solicitacoes')
          .upsert(
            linhas.map((l) => ({
              loja_id: lojaId,
              colaborador_id: l.colaborador.id,
              tipo: 'comissao',
              origem: 'automatico',
              titulo: tituloComissao(mes),
              descricao: `${l.quantidade} venda(s), ${l.percentual}% sobre ${l.base === 'lucro' ? 'o lucro' : 'o faturamento'}.`,
              valor: l.comissao,
              competencia: mes,
              vencimento: hoje,
              status: 'aprovado',
              chave_auto: chaveComissao(l.colaborador.id, mes),
              decidido_por: quem,
              decidido_em: new Date().toISOString(),
              criado_por: quem,
            })),
            { onConflict: 'loja_id,chave_auto', ignoreDuplicates: true }
          )
          .select();
        if (error) throw error;
        const novas = (data || []) as Solicitacao[];
        await sincronizarComFinanceiro(lojaId, novas, colaboradores, quem);
        return NextResponse.json({ ok: true, geradas: novas.length });
      }

      default:
        return erro('Ação desconhecida.');
    }
  } catch (err) {
    return respostaDeFalha(err);
  }
}

import { isVendaAtacado } from '@/lib/vendas/pendencias';
import { vendaCancelada } from '@/lib/vendas/situacao';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { PAPEIS_GESTAO, lojaEfetiva, type UsuarioServidor } from '@/lib/auth/acesso';
import { chaveVendedor, hojeNaLoja, limitesDoMes, somarDias } from '@/lib/financeiro/regras';
import { nomeNasVendas } from '@/lib/contador/regras';
import { fichaDoUsuario, tabelaInexistente } from '@/lib/contador/servidor';
import { diaDoFechamento, pendenciasDaVenda, resumoFechamento, type VendaFechamento } from '@/lib/fechamento/regras';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Fechamento da loja.
 *   GET ?dia=AAAA-MM-DD            vendas do dia, resumo e se o dia já foi conferido (gestão)
 *   GET ?dia=AAAA-MM-DD&mes=1      o mês inteiro desse dia (gestão)
 *   GET ?meu=1                     as vendas de hoje de quem está logado (qualquer um)
 *   GET ?notinhas=1                últimas notinhas de varejo (equipe para gestão, próprias para vendedor)
 *   POST { acao: 'fechar' | 'reabrir', dia }
 */

const COLUNAS = 'id, valor, lucro, status, vendedor, "clienteNome", "dataPagamento", metodo, pagamentos, itens';

function erro(mensagem: string, status = 400) {
  return NextResponse.json({ ok: false, error: mensagem }, { status });
}

function ehGestao(usuario: UsuarioServidor): boolean {
  return usuario.superAdmin || PAPEIS_GESTAO.includes(usuario.role);
}

/** Vendas com dataPagamento entre os dois dias (inclusive), no fuso da loja (UTC-3). */
async function vendasEntre(lojaId: string, de: string, ate: string): Promise<{ vendas: VendaFechamento[]; semAnexos: boolean }> {
  const consulta = (colunas: string) =>
    supabaseAdmin
      .from('vendas')
      .select(colunas)
      .eq('loja_id', lojaId)
      .gte('dataPagamento', `${de}T00:00:00-03:00`)
      .lt('dataPagamento', `${somarDias(ate, 1)}T00:00:00-03:00`)
      .order('dataPagamento', { ascending: false })
      .limit(2000);

  const comTudo = await consulta(`${COLUNAS}, anexos, origem_venda`);
  if (!comTudo.error) return { vendas: (comTudo.data || []) as unknown as VendaFechamento[], semAnexos: false };
  // Fallback gracioso caso `origem_venda` ainda não exista (migration 20261214 pendente).
  const completa = await consulta(`${COLUNAS}, anexos`);
  if (!completa.error) return { vendas: (completa.data || []) as unknown as VendaFechamento[], semAnexos: false };
  // Coluna `anexos` ainda não criada (migration 20261206 não aplicada): segue sem as fotos.
  const simples = await consulta(COLUNAS);
  if (simples.error) throw simples.error;
  return { vendas: (simples.data || []) as unknown as VendaFechamento[], semAnexos: true };
}

function comPendencias(vendas: VendaFechamento[]) {
  return vendas.map((v) => ({ ...v, pendencias: pendenciasDaVenda(v) }));
}

export async function GET(request: Request) {
  try {
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const usuario = acesso.usuario;
    const { searchParams } = new URL(request.url);
    const lojaId = lojaEfetiva(usuario, searchParams.get('loja_id'));
    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);
    const hoje = hojeNaLoja();

    if (searchParams.get('notinhas') === '1') {
      const gestor = ehGestao(usuario);
      const ficha = gestor ? null : await fichaDoUsuario(lojaId, usuario, false).catch(() => null);
      const nomes = new Set([ficha ? nomeNasVendas(ficha) : '', ficha?.nome || '', usuario.nome || ''].filter(Boolean).map(chaveVendedor));
      const recentes = [];
      const tamanhoPagina = 100;
      for (let de = 0; (gestor || nomes.size > 0) && recentes.length < 12; de += tamanhoPagina) {
        const { data, error } = await supabaseAdmin.from('vendas')
          .select('id, vendedor, clienteNome, dataPagamento, valor, itens, status, ativo, descricao, tipoEntrega')
          .eq('loja_id', lojaId)
          .order('dataPagamento', { ascending: false, nullsFirst: false })
          .order('id')
          .range(de, de + tamanhoPagina - 1);
        if (error) throw error;
        recentes.push(...(data || []).filter(v => !vendaCancelada(v) && !isVendaAtacado(v)
          && (gestor || nomes.has(chaveVendedor(String(v.vendedor || ''))))));
        if (!data || data.length < tamanhoPagina) break;
      }

      const selecionadas = recentes.slice(0, 12);
      const assinadas = new Set<string>();
      if (selecionadas.length) {
        const { data, error } = await supabaseAdmin.from('vendas').select('id')
          .eq('loja_id', lojaId)
          .in('id', selecionadas.map(venda => venda.id))
          .contains('anexos', [{ tipo: 'termo_assinado' }]);
        if (error) throw error;
        for (const v of data || []) assinadas.add(v.id);
      }
      const notinhas = selecionadas.map(v => ({
        id: v.id,
        cliente: v.clienteNome,
        vendedor: v.vendedor,
        data: v.dataPagamento,
        valor: v.valor,
        itens: Array.isArray(v.itens)
          ? v.itens.flatMap((item: { descricao?: unknown } | null) => typeof item?.descricao === 'string' ? [item.descricao] : [])
          : [],
        assinada: assinadas.has(v.id),
      }));
      return NextResponse.json({ ok: true, notinhas }, { headers: { 'Cache-Control': 'private, no-store' } });
    }

    if (searchParams.get('meu') === '1') {
      const ficha = await fichaDoUsuario(lojaId, usuario, false).catch(() => null);
      const nomes = new Set([ficha ? nomeNasVendas(ficha) : '', ficha?.nome || '', usuario.nome || ''].filter(Boolean).map(chaveVendedor));
      const { vendas, semAnexos } = await vendasEntre(lojaId, hoje, hoje);
      const minhas = vendas.filter((v) => nomes.has(chaveVendedor(String(v.vendedor || ''))));
      return NextResponse.json({ ok: true, hoje, semAnexos, vendas: comPendencias(minhas).map(({ lucro: _lucro, ...v }) => v) });
    }

    if (!ehGestao(usuario)) return erro('Só o dono e os gerentes da loja fecham o dia.', 403);

    const dia = diaDoFechamento(searchParams.get('dia'), hoje);
    const mesInteiro = searchParams.get('mes') === '1';
    const { inicio, fim } = limitesDoMes(dia.slice(0, 7), dia);
    const { vendas, semAnexos } = await vendasEntre(lojaId, mesInteiro ? inicio : dia, mesInteiro ? (fim > hoje ? hoje : fim) : dia);

    let fechamento: Record<string, unknown> | null = null;
    let semTabela = false;
    if (!mesInteiro) {
      const { data, error } = await supabaseAdmin.from('fechamentos_dia').select('*').eq('loja_id', lojaId).eq('dia', dia).maybeSingle();
      if (error) {
        if (!tabelaInexistente(error)) throw error;
        semTabela = true;
      }
      fechamento = data || null;
    }

    return NextResponse.json({
      ok: true,
      hoje,
      dia,
      mesInteiro,
      semAnexos,
      semTabela,
      resumo: resumoFechamento(vendas),
      vendas: comPendencias(vendas),
      fechamento,
    });
  } catch (err) {
    console.error('Erro no fechamento:', err);
    return erro('Não foi possível carregar o fechamento.', 500);
  }
}

export async function POST(request: Request) {
  try {
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const usuario = acesso.usuario;
    if (!ehGestao(usuario)) return erro('Só o dono e os gerentes da loja fecham o dia.', 403);

    const body = (await request.json().catch(() => ({}))) as { acao?: string; dia?: string; observacao?: string; loja_id?: string };
    const lojaId = lojaEfetiva(usuario, body.loja_id);
    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);
    const hoje = hojeNaLoja();
    const dia = diaDoFechamento(body.dia, hoje);
    if (dia !== body.dia) return erro('Dia inválido.');

    if (body.acao === 'reabrir') {
      const { error } = await supabaseAdmin.from('fechamentos_dia').delete().eq('loja_id', lojaId).eq('dia', dia);
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }
    if (body.acao !== 'fechar') return erro('Ação desconhecida.');

    const { vendas } = await vendasEntre(lojaId, dia, dia);
    const resumo = resumoFechamento(vendas);
    const { data, error } = await supabaseAdmin
      .from('fechamentos_dia')
      .upsert(
        {
          loja_id: lojaId,
          dia,
          conferido_por: usuario.nome || usuario.email,
          conferido_em: new Date().toISOString(),
          total: resumo.faturamento,
          quantidade: resumo.quantidade,
          pendencias: resumo.comPendencia,
          observacao: String(body.observacao || '').trim().slice(0, 500),
        },
        { onConflict: 'loja_id,dia' }
      )
      .select()
      .single();
    if (error) {
      if (tabelaInexistente(error)) return erro('Falta rodar supabase/migrations/20261206_fechamento_loja.sql no Supabase para guardar o fechamento.', 503);
      throw error;
    }
    return NextResponse.json({ ok: true, fechamento: data });
  } catch (err) {
    console.error('Erro ao fechar o dia:', err);
    return erro('Não foi possível fechar o dia.', 500);
  }
}

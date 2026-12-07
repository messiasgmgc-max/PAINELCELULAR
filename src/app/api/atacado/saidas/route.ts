import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { PAPEIS_GESTAO, lojaEfetiva, type UsuarioServidor } from '@/lib/auth/acesso';
import { nomeNasVendas } from '@/lib/contador/regras';
import { fichaDoUsuario } from '@/lib/contador/servidor';
import { estaNoEstoque, patchRestauracao, patchSaida, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { aplicarMudancaEstoque } from '@/lib/estoque/movimentacoes';
import { registrarVendaAtomica } from '@/lib/vendas/vendaAtomica';
import { buscarGrupoWhatsAppPorNomes, enviarTextoWhatsApp } from '@/lib/whatsappService';
import { registrarLog } from '@/lib/logger';
import {
  aplicarPrecos,
  devolverItens,
  itemDaSaida,
  montarVendaDaSaida,
  nomeDoLojista,
  numeroDaSaida,
  resumoDaSaida,
  textoDaSaidaParaGrupo,
  validarFechamento,
  validarNovaSaida,
  type AparelhoParaSaida,
  type EventoSaida,
  type ItemSaida,
  type SaidaAtacado,
} from '@/lib/atacado/saidas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Saídas de atacado: o lojista leva o aparelho e o preço pode vir depois.
 *
 *   GET                                   abertas + as últimas encerradas
 *   GET ?fotos=<id>                       links assinados das fotos de uma saída
 *   POST { acao: 'criar', lojista, telefone?, aparelhoIds, precos?, observacao? }
 *   POST { acao: 'avisar', id }           manda o resumo no grupo de atacado
 *   POST { acao: 'precos', id, precos }   gestor: guarda preços sem fechar
 *   POST { acao: 'fechar', id, precos?, metodo, vencimento? }   gestor: vira venda de atacado
 *   POST { acao: 'devolver', id, aparelhoIds }                  volta ao estoque
 */

const BUCKET = 'vendas-anexos';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIGRATION = 'Falta rodar supabase/migrations/20261208_saidas_atacado.sql no Supabase para usar a saída de atacado.';
const METODOS = ['fiado', 'pix', 'dinheiro', 'cartao_credito', 'cartao_debito', 'boleto'];

function erro(mensagem: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error: mensagem, ...extra }, { status });
}

function faltaMigration(mensagem: unknown): boolean {
  return /saidas_atacado|does not exist|schema cache/i.test(String(mensagem || ''));
}

function ehGestor(usuario: UsuarioServidor): boolean {
  return usuario.superAdmin || PAPEIS_GESTAO.includes(usuario.role);
}

function comoSaida(linha: Record<string, unknown>): SaidaAtacado {
  return {
    ...(linha as unknown as SaidaAtacado),
    itens: Array.isArray(linha.itens) ? (linha.itens as ItemSaida[]) : [],
    fotos: Array.isArray(linha.fotos) ? (linha.fotos as SaidaAtacado['fotos']) : [],
    eventos: Array.isArray(linha.eventos) ? (linha.eventos as EventoSaida[]) : [],
  };
}

/** Vendedor não vê custo: é o dono quem decide o preço. */
function paraQuemPediu(s: SaidaAtacado, gestor: boolean): SaidaAtacado {
  return gestor ? s : { ...s, itens: s.itens.map((i) => ({ ...i, custo: 0 })) };
}

async function buscarSaida(id: string, lojaId: string): Promise<SaidaAtacado | null> {
  const { data, error } = await supabaseAdmin.from('saidas_atacado').select('*').eq('id', id).eq('loja_id', lojaId).maybeSingle();
  if (error) throw error;
  return data ? comoSaida(data) : null;
}

async function nomeDeQuemFaz(lojaId: string, usuario: UsuarioServidor): Promise<string> {
  const ficha = await fichaDoUsuario(lojaId, usuario, false).catch(() => null);
  return (ficha ? nomeNasVendas(ficha) : '') || usuario.nome || usuario.email || 'Equipe';
}

function evento(tipo: EventoSaida['tipo'], por: string, detalhe: string): EventoSaida {
  return { tipo, por, em: new Date().toISOString(), detalhe };
}

async function log(lojaId: string, usuario: UsuarioServidor, acao: string, detalhes: string, antes?: unknown, depois?: unknown) {
  await registrarLog({
    loja_id: lojaId,
    usuario_id: usuario.id,
    usuario_email: usuario.email,
    usuario_nome: usuario.nome,
    tipo_evento: 'estoque',
    acao,
    detalhes: detalhes.slice(0, 1500),
    valor_anterior: antes,
    valor_novo: depois,
  });
}

export async function GET(request: Request) {
  try {
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const usuario = acesso.usuario;
    const { searchParams } = new URL(request.url);
    const lojaId = lojaEfetiva(usuario, searchParams.get('loja_id'));
    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);
    const gestor = ehGestor(usuario);

    const fotosDe = searchParams.get('fotos');
    if (fotosDe) {
      if (!UUID.test(fotosDe)) return erro('Saída inválida.');
      const s = await buscarSaida(fotosDe, lojaId);
      if (!s) return erro('Saída não encontrada.', 404);
      const fotos = await Promise.all(
        s.fotos.map(async (f) => {
          const { data } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(f.caminho, 3600);
          return { ...f, url: data?.signedUrl || null };
        })
      );
      return NextResponse.json({ ok: true, fotos });
    }

    const [abertas, encerradas] = await Promise.all([
      supabaseAdmin.from('saidas_atacado').select('*').eq('loja_id', lojaId).eq('situacao', 'aberta').order('created_at', { ascending: false }).limit(200),
      supabaseAdmin.from('saidas_atacado').select('*').eq('loja_id', lojaId).neq('situacao', 'aberta').order('created_at', { ascending: false }).limit(30),
    ]);
    const falha = abertas.error || encerradas.error;
    if (falha) {
      if (faltaMigration(falha.message)) return erro(MIGRATION, 503, { migrationPendente: true });
      throw falha;
    }
    const saidas = [...(abertas.data || []), ...(encerradas.data || [])].map((l) => paraQuemPediu(comoSaida(l), gestor));
    return NextResponse.json({ ok: true, gestor, saidas });
  } catch (err) {
    console.error('Erro ao listar saídas de atacado:', err);
    return erro('Não foi possível abrir as saídas de atacado.', 500);
  }
}

export async function POST(request: Request) {
  try {
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const usuario = acesso.usuario;
    const corpo = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const lojaId = lojaEfetiva(usuario, null);
    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);
    const gestor = ehGestor(usuario);
    const acao = String(corpo?.acao || '');
    const quem = await nomeDeQuemFaz(lojaId, usuario);
    const contexto = { lojaId, usuarioId: usuario.id, usuarioNome: usuario.nome || usuario.email };

    // ---------------------------------------------------------------- criar
    if (acao === 'criar') {
      const lojista = nomeDoLojista(corpo?.lojista);
      const ids = [...new Set((Array.isArray(corpo?.aparelhoIds) ? (corpo?.aparelhoIds as unknown[]) : []).map(String).filter((id) => UUID.test(id)))];
      const precos = (corpo?.precos && typeof corpo.precos === 'object' ? corpo.precos : {}) as Record<string, unknown>;
      const observacao = String(corpo?.observacao || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
      if (ids.length === 0) return erro('Bipe ou escolha pelo menos um aparelho.');
      if (ids.length > 60) return erro('Registre no máximo 60 aparelhos por saída.');

      const { data: achados, error } = await supabaseAdmin
        .from('aparelhos')
        .select('id, loja_id, marca, modelo, capacidade, cor, imei, custo, quantidade, categoria, ativo, status, condicao')
        .in('id', ids)
        .eq('loja_id', lojaId);
      if (error) throw error;
      const aparelhos = ids.map((id) => (achados || []).find((a) => a.id === id)).filter(Boolean) as Array<AparelhoParaSaida & EstadoCicloAparelho>;
      if (aparelhos.length !== ids.length) return erro('Um dos aparelhos não foi encontrado no estoque desta loja.', 404);
      const fora = aparelhos.find((a) => !estaNoEstoque(a));
      if (fora) return erro(`${itemDaSaida(fora).descricao} não está mais no estoque (já saiu ou foi vendido).`, 409);
      const problema = validarNovaSaida({ lojista, aparelhos });
      if (problema) return erro(problema);

      // Confere que a tabela existe antes de tirar qualquer aparelho do estoque.
      const sonda = await supabaseAdmin.from('saidas_atacado').select('id').limit(1);
      if (sonda.error) {
        if (faltaMigration(sonda.error.message)) return erro(MIGRATION, 503, { migrationPendente: true });
        throw sonda.error;
      }

      const id = crypto.randomUUID();
      const numero = numeroDaSaida(id);
      const itens: ItemSaida[] = [];
      const pulados: string[] = [];
      for (const a of aparelhos) {
        const r = await aplicarMudancaEstoque(supabaseAdmin, {
          ...contexto,
          ids: [a.id],
          patch: { ...patchSaida('vendido', 'venda'), cliente: lojista },
          tipo: 'saida',
          origem: 'atacado',
          observacao: `Saída de atacado #${numero} para ${lojista}`,
          camposAuditados: ['cliente'],
          filtroElegivel: (estado) => estaNoEstoque(estado),
        });
        if (r.afetados > 0) itens.push(itemDaSaida(a, Number(precos[a.id])));
        else pulados.push(itemDaSaida(a).descricao);
      }
      if (itens.length === 0) return erro('Esses aparelhos acabaram de sair do estoque por outra tela. Confira e tente de novo.', 409);

      const linha = {
        id,
        loja_id: lojaId,
        lojista_nome: lojista,
        lojista_telefone: String(corpo?.telefone || '').replace(/\D/g, '').slice(0, 15) || null,
        itens,
        fotos: [],
        eventos: [evento('saida', quem, `${itens.length} aparelho(s) para ${lojista}`)],
        situacao: 'aberta',
        observacao,
        criado_por_id: usuario.id,
        criado_por_nome: quem,
      };
      const { data: criada, error: erroInsert } = await supabaseAdmin.from('saidas_atacado').insert(linha).select('*').single();
      if (erroInsert || !criada) {
        // Sem o registro da saída, os aparelhos voltam: não podem ficar fora do estoque sem dono.
        await aplicarMudancaEstoque(supabaseAdmin, {
          ...contexto,
          ids: itens.map((i) => i.aparelhoId),
          patch: { ...patchRestauracao(), cliente: null },
          tipo: 'restauracao',
          origem: 'devolucao',
          observacao: `Saída de atacado #${numero} não foi gravada: aparelhos devolvidos`,
          camposAuditados: ['cliente'],
        }).catch((e) => console.error('Falha ao devolver aparelhos de saída não gravada:', e));
        throw erroInsert || new Error('Saída não gravada');
      }

      const saida = comoSaida(criada);
      await log(lojaId, usuario, 'Saída de atacado registrada', `Saída #${numero} para ${lojista}: ${itens.map((i) => `${i.descricao}${i.imei ? ` (IMEI ${i.imei})` : ''}`).join('; ')}`, null, saida);
      return NextResponse.json({ ok: true, saida: paraQuemPediu(saida, gestor), pulados });
    }

    // Todas as outras ações partem de uma saída existente.
    const id = String(corpo?.id || '');
    if (!UUID.test(id)) return erro('Saída inválida.');
    const saida = await buscarSaida(id, lojaId).catch((e) => {
      if (faltaMigration((e as { message?: string })?.message)) return 'sem_migration' as const;
      throw e;
    });
    if (saida === 'sem_migration') return erro(MIGRATION, 503, { migrationPendente: true });
    if (!saida) return erro('Saída não encontrada.', 404);
    const numero = numeroDaSaida(saida.id);

    // --------------------------------------------------------------- avisar
    if (acao === 'avisar') {
      const { data: loja } = await supabaseAdmin.from('lojas').select('nome').eq('id', lojaId).maybeSingle();
      const texto = textoDaSaidaParaGrupo(saida, String(loja?.nome || 'Phone Center'));
      const grupo = await buscarGrupoWhatsAppPorNomes(lojaId, ['ATACADO'], { permitirMatchParcial: true }).catch(() => null);
      if (!grupo) return NextResponse.json({ ok: true, grupo: 'sem_grupo', texto });
      const envio = await enviarTextoWhatsApp({ lojaId, telefone: grupo, texto }).catch(() => ({ success: false }));
      return NextResponse.json({ ok: true, grupo: envio.success ? 'enviado' : 'falhou', texto });
    }

    // --------------------------------------------------------------- precos
    if (acao === 'precos') {
      if (!gestor) return erro('Só o dono ou o gerente define o preço.', 403);
      if (saida.situacao !== 'aberta') return erro('Essa saída já foi encerrada.', 409);
      const itens = aplicarPrecos(saida.itens, (corpo?.precos || {}) as Record<string, unknown>);
      const eventos = [...saida.eventos, evento('preco', quem, `Preços guardados (${resumoDaSaida({ itens }).semPreco} ainda sem preço)`)];
      const { error } = await supabaseAdmin.from('saidas_atacado').update({ itens, eventos }).eq('id', id).eq('loja_id', lojaId).eq('situacao', 'aberta');
      if (error) throw error;
      await log(lojaId, usuario, 'Preço da saída de atacado', `Saída #${numero} (${saida.lojista_nome}): preços guardados`, saida.itens, itens);
      return NextResponse.json({ ok: true, saida: { ...saida, itens, eventos } });
    }

    // --------------------------------------------------------------- fechar
    if (acao === 'fechar') {
      if (!gestor) return erro('Só o dono ou o gerente fecha a saída.', 403);
      const metodo = String(corpo?.metodo || 'fiado');
      if (!METODOS.includes(metodo)) return erro('Forma de pagamento inválida.');
      const vencimento = /^\d{4}-\d{2}-\d{2}$/.test(String(corpo?.vencimento || '')) ? String(corpo?.vencimento) : null;
      const itens = aplicarPrecos(saida.itens, (corpo?.precos || {}) as Record<string, unknown>);
      const pronta: SaidaAtacado = { ...saida, itens };
      const problema = validarFechamento(pronta);
      if (problema) return erro(problema, saida.situacao === 'aberta' ? 400 : 409);

      // Reserva o fechamento: dois cliques (ou duas pessoas) não criam duas vendas.
      const agora = new Date().toISOString();
      const { data: reservada, error: erroReserva } = await supabaseAdmin
        .from('saidas_atacado')
        .update({ situacao: 'fechada', itens, fechada_em: agora, fechada_por: quem })
        .eq('id', id)
        .eq('loja_id', lojaId)
        .eq('situacao', 'aberta')
        .select('id');
      if (erroReserva) throw erroReserva;
      if (!reservada || reservada.length === 0) return erro('Essa saída acabou de ser fechada por outra pessoa.', 409);

      try {
        const { venda, aparelhoIds } = montarVendaDaSaida(pronta, { metodo, vencimento }, saida.criado_por_nome);
        const r = await registrarVendaAtomica(supabaseAdmin, {
          venda,
          aparelhoIds,
          permitirForaDoEstoque: aparelhoIds,
          origem: 'atacado',
          usuarioId: usuario.id,
          usuarioNome: usuario.nome || usuario.email,
          observacao: `Saída de atacado #${numero} fechada para ${saida.lojista_nome}`,
        });
        const total = resumoDaSaida(pronta).total;
        const eventos = [...saida.eventos, evento('preco', quem, `Fechada em R$ ${total.toFixed(2).replace('.', ',')} (${metodo === 'fiado' ? 'fica devendo' : metodo})`)];
        await supabaseAdmin.from('saidas_atacado').update({ venda_id: r.venda.id, eventos }).eq('id', id).eq('loja_id', lojaId);
        await log(lojaId, usuario, 'Saída de atacado fechada', `Saída #${numero} (${saida.lojista_nome}) virou venda de R$ ${total.toFixed(2)} [ref:vendas_${r.venda.id}]`, saida.itens, itens);
        return NextResponse.json({ ok: true, vendaId: r.venda.id, saida: { ...pronta, situacao: 'fechada', venda_id: r.venda.id, fechada_em: agora, fechada_por: quem, eventos } });
      } catch (errVenda) {
        await supabaseAdmin.from('saidas_atacado').update({ situacao: 'aberta', fechada_em: null, fechada_por: null }).eq('id', id).eq('loja_id', lojaId);
        console.error('Erro ao criar a venda da saída de atacado:', errVenda);
        return erro(errVenda instanceof Error ? errVenda.message : 'Não foi possível criar a venda. A saída continua aberta.', 500);
      }
    }

    // ------------------------------------------------------------- devolver
    if (acao === 'devolver') {
      if (saida.situacao !== 'aberta') return erro('Essa saída já foi encerrada. Se virou venda, devolva pela venda.', 409);
      if (!gestor && saida.criado_por_id !== usuario.id) return erro('Só quem registrou a saída ou o gestor pode devolver.', 403);
      const pedidos = (Array.isArray(corpo?.aparelhoIds) ? (corpo?.aparelhoIds as unknown[]) : []).map(String);
      const agora = new Date().toISOString();
      const plano = devolverItens(saida, pedidos, quem, agora);
      if (plano.devolvidos.length === 0) return erro('Nenhum desses aparelhos está com o lojista nessa saída.');

      await aplicarMudancaEstoque(supabaseAdmin, {
        ...contexto,
        ids: plano.devolvidos.map((i) => i.aparelhoId),
        patch: { ...patchRestauracao(), cliente: null },
        tipo: 'restauracao',
        origem: 'devolucao',
        observacao: `Devolvido da saída de atacado #${numero} (${saida.lojista_nome})`,
        camposAuditados: ['cliente'],
        filtroElegivel: (estado) => !estaNoEstoque(estado),
      });
      const eventos = [...saida.eventos, evento('devolucao', quem, plano.devolvidos.map((i) => i.descricao).join('; '))];
      const { error } = await supabaseAdmin.from('saidas_atacado').update({ itens: plano.itens, situacao: plano.situacao, eventos }).eq('id', id).eq('loja_id', lojaId);
      if (error) throw error;
      await log(lojaId, usuario, 'Devolução de saída de atacado', `Saída #${numero} (${saida.lojista_nome}): voltou ao estoque ${plano.devolvidos.map((i) => i.descricao).join('; ')}`, saida.itens, plano.itens);
      return NextResponse.json({ ok: true, saida: paraQuemPediu({ ...saida, itens: plano.itens, situacao: plano.situacao, eventos }, gestor) });
    }

    return erro('Ação desconhecida.');
  } catch (err) {
    console.error('Erro na saída de atacado:', err);
    return erro('Não foi possível concluir. Tente de novo.', 500);
  }
}

import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { PAPEIS_GESTAO, lojaEfetiva } from '@/lib/auth/acesso';
import { chaveVendedor } from '@/lib/financeiro/regras';
import { nomeNasVendas } from '@/lib/contador/regras';
import { fichaDoUsuario } from '@/lib/contador/servidor';
import { anexosComPedido } from '@/lib/fechamento/regras';
import { vendaCancelada } from '@/lib/vendas/situacao';
import { registrarLog } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Pedido de cancelamento de uma venda, feito por quem vendeu. Não cancela nada: marca a venda
 * para o dono ou gerente ver no Fechamento e cancelar pela aba Vendas (que devolve o estoque).
 *
 *   POST { vendaId, motivo }           pede
 *   POST { vendaId, desistir: true }   retira o pedido
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function erro(mensagem: string, status = 400) {
  return NextResponse.json({ ok: false, error: mensagem }, { status });
}

export async function POST(request: Request) {
  try {
    const acesso = await exigirAcesso(request);
    if (!acesso.ok) return acesso.resposta;
    const usuario = acesso.usuario;
    const corpo = await request.json().catch(() => null);
    const lojaId = lojaEfetiva(usuario, null);
    if (!lojaId) return erro('Seu usuário não está ligado a nenhuma loja.', 403);

    const vendaId = String(corpo?.vendaId || '');
    if (!UUID.test(vendaId)) return erro('Venda inválida.');
    const desistir = corpo?.desistir === true;
    const motivo = String(corpo?.motivo || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!desistir && motivo.length < 3) return erro('Diga o motivo do cancelamento.');

    const { data: venda, error } = await supabaseAdmin.from('vendas').select('id, vendedor, status, anexos').eq('id', vendaId).eq('loja_id', lojaId).maybeSingle();
    if (error) throw error;
    if (!venda) return erro('Venda não encontrada.', 404);
    if (vendaCancelada(venda)) return erro('Essa venda já está cancelada.', 409);

    const gestor = usuario.superAdmin || PAPEIS_GESTAO.includes(usuario.role);
    if (!gestor) {
      const ficha = await fichaDoUsuario(lojaId, usuario, false).catch(() => null);
      const nomes = new Set([ficha ? nomeNasVendas(ficha) : '', ficha?.nome || '', usuario.nome || ''].filter(Boolean).map(chaveVendedor));
      if (!nomes.has(chaveVendedor(String(venda.vendedor || '')))) return erro('Você só pode pedir o cancelamento das suas vendas.', 403);
    }

    const quem = usuario.nome || usuario.email || 'Vendedor';
    const anexos = anexosComPedido(venda.anexos, desistir ? null : { motivo, enviado_por: quem, em: new Date().toISOString() });
    const { error: erroUpdate } = await supabaseAdmin.from('vendas').update({ anexos }).eq('id', vendaId).eq('loja_id', lojaId);
    if (erroUpdate) throw erroUpdate;

    await registrarLog({
      loja_id: lojaId,
      usuario_id: usuario.id,
      usuario_email: usuario.email,
      usuario_nome: usuario.nome,
      tipo_evento: 'venda',
      acao: desistir ? 'Pedido de cancelamento retirado' : 'Cancelamento de venda pedido',
      detalhes: `Venda #${vendaId.replace(/-/g, '').slice(-6).toUpperCase()}${desistir ? '' : `: ${motivo}`}`,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Erro no pedido de cancelamento:', err);
    return erro('Não foi possível registrar o pedido. Tente de novo.', 500);
  }
}

import { registrarLinkPosVenda } from '@/lib/whatsapp/atendimentoPosVenda';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { lojaEfetiva } from '@/lib/auth/acesso';
import { exigirAcesso } from '@/lib/auth/servidor';
import { idReciboValido } from '@/lib/recibo/publico';
import { codigoVenda } from '@/lib/whatsapp/reciboWhatsapp';
import { enviarTextoWhatsApp } from '@/lib/whatsappService';

export const dynamic = 'force-dynamic';

/**
 * Envia o link de ativação da garantia / auto-cadastro do cliente via bot WhatsApp da loja.
 * Usado pelo vendedor na tela de sucesso do PDV Facilitado ou como lembrete na lista de vendas.
 *
 * POST { vendaId: string, telefone?: string, lembrete?: boolean }
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const vendaId = String(body?.vendaId || '').trim();
    const telefoneInformado = String(body?.telefone || '').trim();
    const ehLembrete = Boolean(body?.lembrete);

    const acesso = await exigirAcesso(request, { lojaId: body?.lojaId || null });
    if (!acesso.ok) return acesso.resposta;

    if (!idReciboValido(vendaId)) {
      return NextResponse.json({ error: 'Venda inválida.' }, { status: 400 });
    }

    const lojaId = lojaEfetiva(acesso.usuario, body?.lojaId) || acesso.usuario.lojaId;
    if (!lojaId) {
      return NextResponse.json({ error: 'Loja não identificada.' }, { status: 400 });
    }

    const [{ data: venda }, { data: loja }] = await Promise.all([
      supabaseAdmin.from('vendas').select('*').eq('id', vendaId).eq('loja_id', lojaId).maybeSingle(),
      supabaseAdmin.from('lojas').select('nome').eq('id', lojaId).maybeSingle(),
    ]);

    if (!venda) {
      return NextResponse.json({ error: 'Venda não encontrada.' }, { status: 404 });
    }

    let telefoneDestino = telefoneInformado;
    if (!telefoneDestino && venda.clienteId) {
      const { data: cli } = await supabaseAdmin
        .from('clientes')
        .select('telefone')
        .eq('id', venda.clienteId)
        .eq('loja_id', lojaId)
        .maybeSingle();
      if (cli?.telefone) telefoneDestino = String(cli.telefone);
    }

    if (!telefoneDestino && Array.isArray(venda.anexos)) {
      const marcador = (venda.anexos as Array<Record<string, unknown>>).find(
        (a) => a && typeof a === 'object' && a.tipo === 'aguardando_ativacao'
      );
      if (marcador?.telefone_sugerido) {
        telefoneDestino = String(marcador.telefone_sugerido);
      }
    }

    const digitos = telefoneDestino.replace(/\D/g, '');
    if (digitos.length < 10) {
      return NextResponse.json(
        { error: 'Informe um WhatsApp válido com DDD para enviar o link.' },
        { status: 400 }
      );
    }

    const origem = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/+$/, '');
    const link = `${origem}/recibo/${vendaId}`;
    const nomeLoja = String(loja?.nome || 'Phone Center').trim();
    const codigo = codigoVenda(vendaId);

    const itens = Array.isArray(venda.itens) ? (venda.itens as Array<Record<string, unknown>>) : [];
    const primeiroItem = String(itens[0]?.descricao || 'seu aparelho').trim();

    const texto = ehLembrete
      ? `👋 Olá! Passando para lembrar de ativar a garantia da sua compra na *${nomeLoja}* (#${codigo} — ${primeiroItem}).\n\n` +
        `Leva menos de 30 segundos: basta preencher seus dados e assinar o termo pelo link abaixo para receber sua notinha em PDF aqui no WhatsApp:\n\n` +
        `🔗 ${link}`
      : `🎉 Obrigado pela compra na *${nomeLoja}*! (#${codigo})\n\n` +
        `📱 *Item:* ${primeiroItem}\n\n` +
        `Para *ativar sua garantia* e receber sua *notinha em PDF* automaticamente aqui no WhatsApp, preencha seus dados e assine o termo no link abaixo (leva 20 segundos):\n\n` +
        `🔗 ${link}`;

    const envio = await enviarTextoWhatsApp({
      lojaId,
      telefone: telefoneDestino,
      texto,
    });

    if (!envio.success) {
      return NextResponse.json(
        { error: envio.error || 'Falha ao enviar o link pelo WhatsApp.' },
        { status: 502 }
      );
    }

    await registrarLinkPosVenda(lojaId, telefoneDestino, vendaId).catch(console.warn);

    return NextResponse.json({
      ok: true,
      enviado: true,
      link,
    });
  } catch (err: any) {
    console.error('[vendas/enviar-link-ativacao]', err);
    return NextResponse.json(
      { error: err?.message || 'Erro ao enviar link de ativação.' },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { lojaEfetiva } from '@/lib/auth/acesso';
import { exigirAcesso } from '@/lib/auth/servidor';
import {
  notificarVendaNoGrupoWhatsApp,
  type EntregaVendaGrupo,
  type VendaParaNotificacaoGrupo,
} from '@/lib/whatsapp/notificarVendaGrupo';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const {
      vendaId,
      lojaId,
      origem,
      entrega,
      forcar,
    }: {
      vendaId?: string | null;
      lojaId?: string | null;
      origem?: string | null;
      entrega?: EntregaVendaGrupo | null;
      forcar?: boolean;
    } = body || {};

    const acesso = await exigirAcesso(request, { lojaId: lojaId || null });
    if (!acesso.ok) return acesso.resposta;

    const idLimpo = String(vendaId || '').trim();
    if (!UUID_REGEX.test(idLimpo)) {
      return NextResponse.json(
        { error: 'vendaId inválido ou não informado.' },
        { status: 400 }
      );
    }

    const lojaAlvo = lojaEfetiva(acesso.usuario, lojaId) || lojaId || null;

    let query = supabaseAdmin.from('vendas').select('*').eq('id', idLimpo);
    if (lojaAlvo) {
      query = query.eq('loja_id', lojaAlvo);
    }

    const { data: venda, error } = await query.maybeSingle();
    if (error) {
      console.error('[Notificar Venda Grupo] Erro ao buscar venda:', error);
      return NextResponse.json({ error: 'Erro ao carregar venda.' }, { status: 500 });
    }
    if (!venda) {
      return NextResponse.json({ error: 'Venda não encontrada.' }, { status: 404 });
    }

    const resultado = await notificarVendaNoGrupoWhatsApp({
      supabase: supabaseAdmin,
      lojaId: lojaAlvo || (venda.loja_id as string | null) || null,
      venda: venda as VendaParaNotificacaoGrupo,
      origem: origem || null,
      entrega: entrega || null,
      forcar: Boolean(forcar),
    });

    return NextResponse.json({
      success: true,
      ...resultado,
    });
  } catch (err: any) {
    console.error('[Notificar Venda Grupo] Erro inesperado:', err);
    return NextResponse.json(
      { error: err?.message || 'Erro ao notificar venda no grupo WhatsApp' },
      { status: 500 }
    );
  }
}

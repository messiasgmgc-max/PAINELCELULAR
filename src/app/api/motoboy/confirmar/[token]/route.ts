import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import {
  extrairConfirmacaoDeEventos,
  montarEntregaPublicaCliente,
  montarPayloadAtualizacaoEndereco,
  montarPayloadAtualizacaoEntrega,
} from '@/lib/motoboy/confirmacao';

export const runtime = 'nodejs';

const COLUNAS_PUBLICAS_SELECT =
  'id, loja_id, venda_id, motoboy_id, token, cliente_nome, endereco_entrega, referencia_entrega, maps_url, aparelho_descricao, status, eventos, em_rota_em, entregue_em';

async function carregarNomesAuxiliares(lojaId?: string | null, motoboyId?: string | null) {
  let lojaNome = 'Phone Center';
  let motoboyNome: string | null = null;

  if (lojaId) {
    const { data: loja } = await supabaseAdmin
      .from('lojas')
      .select('nome')
      .eq('id', lojaId)
      .maybeSingle();
    if (loja?.nome) lojaNome = loja.nome;
  }

  if (motoboyId) {
    const { data: mb } = await supabaseAdmin
      .from('motoboys')
      .select('nome')
      .eq('id', motoboyId)
      .maybeSingle();
    if (mb?.nome) motoboyNome = mb.nome;
  }

  return { lojaNome, motoboyNome };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!token || token.length < 6) {
    return NextResponse.json({ ok: false, error: 'Link de confirmação inválido.' }, { status: 400 });
  }

  try {
    const { data: entrega, error } = await supabaseAdmin
      .from('entregas_motoboy')
      .select(COLUNAS_PUBLICAS_SELECT)
      .eq('token', token)
      .maybeSingle();

    if (error) throw error;
    if (!entrega) {
      return NextResponse.json({ ok: false, error: 'Entrega não encontrada.' }, { status: 404 });
    }

    const { lojaNome, motoboyNome } = await carregarNomesAuxiliares(
      entrega.loja_id,
      entrega.motoboy_id,
    );

    return NextResponse.json({
      ok: true,
      entrega: montarEntregaPublicaCliente(entrega as Record<string, unknown>, {
        lojaNome,
        motoboyNome,
      }),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao carregar entrega.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!token || token.length < 6) {
    return NextResponse.json({ ok: false, error: 'Link de confirmação inválido.' }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: 'Corpo da requisição inválido.' }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON inválido.' }, { status: 400 });
  }

  const acao = String(body.acao || '').trim();
  if (acao !== 'confirmar_endereco' && acao !== 'confirmar_entrega') {
    return NextResponse.json({ ok: false, error: 'Ação inválida.' }, { status: 400 });
  }

  try {
    const { data: entrega, error: errBusca } = await supabaseAdmin
      .from('entregas_motoboy')
      .select(COLUNAS_PUBLICAS_SELECT)
      .eq('token', token)
      .maybeSingle();

    if (errBusca) throw errBusca;
    if (!entrega) {
      return NextResponse.json({ ok: false, error: 'Entrega não encontrada.' }, { status: 404 });
    }

    if (entrega.status === 'cancelada') {
      return NextResponse.json(
        { ok: false, error: 'Esta entrega foi cancelada e não pode mais ser confirmada.' },
        { status: 400 },
      );
    }

    const { lojaNome, motoboyNome } = await carregarNomesAuxiliares(
      entrega.loja_id,
      entrega.motoboy_id,
    );

    if (acao === 'confirmar_endereco') {
      if (entrega.status === 'entregue') {
        return NextResponse.json(
          { ok: false, error: 'Esta entrega já foi finalizada e o endereço não pode mais ser alterado.' },
          { status: 400 },
        );
      }

      const resultado = montarPayloadAtualizacaoEndereco(entrega.eventos, {
        endereco: body.endereco ?? body.endereco_entrega,
        referencia: body.referencia ?? body.referencia_entrega,
        lat: body.lat ?? body.latitude,
        lng: body.lng ?? body.longitude,
        precisao_metros: body.precisao_metros ?? body.precisaoMetros,
        autor: entrega.cliente_nome,
      });

      if (!resultado.ok) {
        return NextResponse.json({ ok: false, error: resultado.error }, { status: 400 });
      }

      const { data: atualizada, error: errUpdate } = await supabaseAdmin
        .from('entregas_motoboy')
        .update(resultado.patch)
        .eq('id', entrega.id)
        .select(COLUNAS_PUBLICAS_SELECT)
        .single();

      if (errUpdate) throw errUpdate;

      return NextResponse.json({
        ok: true,
        entrega: montarEntregaPublicaCliente(atualizada as Record<string, unknown>, {
          lojaNome,
          motoboyNome,
        }),
      });
    }

    // acao === 'confirmar_entrega'
    const confirmacaoAtual = extrairConfirmacaoDeEventos(entrega.eventos);
    if (confirmacaoAtual.entrega_confirmada) {
      return NextResponse.json({
        ok: true,
        ja_confirmado: true,
        entrega: montarEntregaPublicaCliente(entrega as Record<string, unknown>, {
          lojaNome,
          motoboyNome,
        }),
      });
    }

    const resultado = montarPayloadAtualizacaoEntrega(entrega.eventos, {
      recebido_por: body.recebido_por ?? body.recebidoPor ?? body.nome_recebedor,
      observacao: body.observacao,
    });

    if (!resultado.ok) {
      return NextResponse.json({ ok: false, error: resultado.error }, { status: 400 });
    }

    const { data: atualizada, error: errUpdate } = await supabaseAdmin
      .from('entregas_motoboy')
      .update(resultado.patch)
      .eq('id', entrega.id)
      .select(COLUNAS_PUBLICAS_SELECT)
      .single();

    if (errUpdate) throw errUpdate;

    return NextResponse.json({
      ok: true,
      entrega: montarEntregaPublicaCliente(atualizada as Record<string, unknown>, {
        lojaNome,
        motoboyNome,
      }),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao registrar confirmação.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

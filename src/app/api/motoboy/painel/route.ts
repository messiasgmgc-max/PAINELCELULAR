import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { COOKIE_MOTOBOY, resumirCorridas } from '@/lib/motoboy/entregas';

export const runtime = 'nodejs';

export async function GET() {
  const store = await cookies();
  const token = store.get(COOKIE_MOTOBOY)?.value;
  if (!token) return NextResponse.json({ ok: false, error: 'Não autenticado.' }, { status: 401 });

  const { data: sessao } = await supabaseAdmin
    .from('motoboy_sessoes')
    .select('motoboy_id, loja_id, expira_em')
    .eq('token', token)
    .maybeSingle();

  if (!sessao || Date.parse(sessao.expira_em) < Date.now()) {
    return NextResponse.json({ ok: false, error: 'Sessão expirada.' }, { status: 401 });
  }

  const [{ data: motoboy }, { data: loja }, { data: entregas, error }] = await Promise.all([
    supabaseAdmin
      .from('motoboys')
      .select('id, nome, telefone, veiculo, placa, chave_pix')
      .eq('id', sessao.motoboy_id)
      .maybeSingle(),
    supabaseAdmin.from('lojas').select('id, nome').eq('id', sessao.loja_id).maybeSingle(),
    supabaseAdmin
      .from('entregas_motoboy')
      .select(
        'id, token, venda_id, origem_aparelho, cliente_nome, endereco_entrega, aparelho_descricao, valor_corrida, status_pagamento_corrida, status, tem_upgrade, created_at, entregue_em',
      )
      .eq('motoboy_id', sessao.motoboy_id)
      .eq('loja_id', sessao.loja_id)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  const lista = entregas || [];
  return NextResponse.json({
    ok: true,
    motoboy,
    loja,
    resumo: resumirCorridas(lista),
    entregas: lista,
  });
}

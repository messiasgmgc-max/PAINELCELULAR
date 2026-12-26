import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { COOKIE_MOTOBOY, normalizarTelefone, resumirCorridas } from '@/lib/motoboy/entregas';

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

  const { data: motoboyBase } = await supabaseAdmin
    .from('motoboys')
    .select('id, loja_id, nome, telefone, veiculo, placa, chave_pix')
    .eq('id', sessao.motoboy_id)
    .maybeSingle();

  if (!motoboyBase) {
    return NextResponse.json({ ok: false, error: 'Motoboy não encontrado.' }, { status: 404 });
  }

  // Multi-loja: busca todos os cadastros ativos com o mesmo telefone em qualquer loja
  const telBase = normalizarTelefone(motoboyBase.telefone);
  let motoboyIds: string[] = [motoboyBase.id];
  let lojaIds: string[] = motoboyBase.loja_id ? [motoboyBase.loja_id] : [];

  if (telBase.length >= 10) {
    const { data: todosMotoboys } = await supabaseAdmin
      .from('motoboys')
      .select('id, loja_id, telefone, ativo')
      .eq('ativo', true)
      .limit(500);

    const equivalentes = (todosMotoboys || []).filter((m: any) => {
      const t = normalizarTelefone(m.telefone);
      if (t.length < 10) return false;
      return t === telBase || t.endsWith(telBase) || telBase.endsWith(t);
    });

    if (equivalentes.length > 0) {
      motoboyIds = Array.from(new Set(equivalentes.map((m: any) => m.id)));
      lojaIds = Array.from(
        new Set(equivalentes.map((m: any) => m.loja_id).filter(Boolean) as string[]),
      );
    }
  }

  const [{ data: entregas, error }, resLojas] = await Promise.all([
    supabaseAdmin
      .from('entregas_motoboy')
      .select(
        'id, token, loja_id, venda_id, origem_aparelho, fornecedor_nome, cliente_nome, endereco_entrega, aparelho_descricao, valor_corrida, status_pagamento_corrida, status, tem_upgrade, fotos, em_rota_em, created_at, entregue_em',
      )
      .in('motoboy_id', motoboyIds)
      .order('created_at', { ascending: false })
      .limit(200),
    lojaIds.length > 0
      ? supabaseAdmin.from('lojas').select('id, nome').in('id', lojaIds)
      : Promise.resolve({ data: [] as Array<{ id: string; nome: string }> }),
  ]);

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  const lojasLista = (resLojas.data || []) as Array<{ id: string; nome: string }>;
  const lojasMap = new Map<string, string>(lojasLista.map((l) => [l.id, l.nome]));

  // Garante nomes de lojas presentes apenas nas entregas (se houver)
  const lista = (entregas || []).map((e: any) => ({
    ...e,
    loja_nome: lojasMap.get(e.loja_id) || 'Phone Center',
  }));

  return NextResponse.json({
    ok: true,
    motoboy: motoboyBase,
    loja: lojasLista[0] || null,
    lojas: lojasLista,
    resumo: resumirCorridas(lista),
    entregas: lista,
  });
}

import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import {
  COOKIE_MOTOBOY,
  gerarHashPin,
  gerarTokenEntrega,
  normalizarTelefone,
  validarPinMotoboy,
  verificarHashPin,
} from '@/lib/motoboy/entregas';

export const runtime = 'nodejs';

export async function GET() {
  const store = await cookies();
  const token = store.get(COOKIE_MOTOBOY)?.value;
  if (!token) return NextResponse.json({ ok: false, autenticado: false }, { status: 401 });

  const { data: sessao } = await supabaseAdmin
    .from('motoboy_sessoes')
    .select('motoboy_id, loja_id, expira_em')
    .eq('token', token)
    .maybeSingle();

  if (!sessao || Date.parse(sessao.expira_em) < Date.now()) {
    return NextResponse.json({ ok: false, autenticado: false }, { status: 401 });
  }

  const { data: motoboy } = await supabaseAdmin
    .from('motoboys')
    .select('id, loja_id, nome, telefone, veiculo, placa, chave_pix')
    .eq('id', sessao.motoboy_id)
    .maybeSingle();

  if (!motoboy) return NextResponse.json({ ok: false, autenticado: false }, { status: 401 });
  return NextResponse.json({ ok: true, autenticado: true, motoboy });
}

export async function POST(request: Request) {
  let body: Record<string, any>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON inválido.' }, { status: 400 });
  }

  const telefone = normalizarTelefone(body.telefone);
  const pin = validarPinMotoboy(body.pin);
  if (telefone.length < 10 || !pin) {
    return NextResponse.json(
      { ok: false, error: 'Informe seu telefone com DDD e o PIN de 4 dígitos.' },
      { status: 400 },
    );
  }

  const { data: candidatos, error } = await supabaseAdmin
    .from('motoboys')
    .select('id, loja_id, nome, telefone, pin_hash, ativo')
    .eq('ativo', true)
    .limit(200);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const achado = (candidatos || []).find((m: any) => {
    const tel = normalizarTelefone(m.telefone);
    const bateTel = tel === telefone || tel.endsWith(telefone) || telefone.endsWith(tel);
    return bateTel && verificarHashPin(pin, m.pin_hash);
  });

  if (!achado) {
    return NextResponse.json({ ok: false, error: 'Telefone ou PIN incorretos.' }, { status: 401 });
  }

  const token = gerarTokenEntrega();
  const expira = new Date(Date.now() + 30 * 86400 * 1000).toISOString();

  await supabaseAdmin.from('motoboy_sessoes').insert([
    {
      token,
      motoboy_id: achado.id,
      loja_id: achado.loja_id,
      expira_em: expira,
    },
  ]);

  const res = NextResponse.json({
    ok: true,
    motoboy: { id: achado.id, nome: achado.nome, loja_id: achado.loja_id },
  });
  res.cookies.set(COOKIE_MOTOBOY, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 30 * 86400,
  });
  return res;
}

/** Permite ao gestor/vendedor da loja definir ou redefinir o PIN de 4 dígitos de um motoboy */
export async function PUT(request: Request) {
  const acesso = await exigirAcesso(request);
  if (!acesso.ok) return acesso.resposta;

  let body: Record<string, any>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON inválido.' }, { status: 400 });
  }

  const motoboyId = String(body.motoboyId || '').trim();
  const pin = validarPinMotoboy(body.pin);
  if (!motoboyId || !pin) {
    return NextResponse.json(
      { ok: false, error: 'Informe motoboyId e um PIN numérico de 4 dígitos.' },
      { status: 400 },
    );
  }

  let q = supabaseAdmin
    .from('motoboys')
    .update({ pin_hash: gerarHashPin(pin) })
    .eq('id', motoboyId);
  if (acesso.usuario.lojaId) q = q.eq('loja_id', acesso.usuario.lojaId);

  const { error } = await q;
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  const store = await cookies();
  const token = store.get(COOKIE_MOTOBOY)?.value;
  if (token) {
    await supabaseAdmin.from('motoboy_sessoes').delete().eq('token', token);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(COOKIE_MOTOBOY);
  return res;
}

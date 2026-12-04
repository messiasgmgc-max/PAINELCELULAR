import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { lojaEfetiva } from '@/lib/auth/acesso';
import { enviarTextoWhatsApp } from '@/lib/whatsappService';
import { enviarCobrancas } from '@/lib/crediario/cobranca';
import type { ParcelaCrediario } from '@/lib/crediario/regras';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 120;

const MAXIMO_POR_CHAMADA = 50;

/** Envia pelo WhatsApp da loja a cobrança das parcelas escolhidas no painel. */
export async function POST(request: Request) {
  try {
    const acesso = await exigirAcesso(request, { lojaId: null, papeis: ['admin', 'gerente'] });
    if (!acesso.ok) return acesso.resposta;

    const body = await request.json().catch(() => ({}));
    const lojaId = lojaEfetiva(acesso.usuario, typeof body?.lojaId === 'string' ? body.lojaId : null);
    if (!lojaId) return NextResponse.json({ error: 'Loja não identificada.' }, { status: 400 });

    const ids: string[] = Array.isArray(body?.parcelaIds) ? body.parcelaIds.filter((id: unknown) => typeof id === 'string') : [];
    if (ids.length === 0) return NextResponse.json({ error: 'Nenhuma parcela informada.' }, { status: 400 });
    if (ids.length > MAXIMO_POR_CHAMADA) {
      return NextResponse.json({ error: `Envie no máximo ${MAXIMO_POR_CHAMADA} cobranças por vez.` }, { status: 400 });
    }

    // A loja vem do usuário logado: parcela de outra loja simplesmente não é encontrada.
    const { data, error } = await supabaseAdmin
      .from('crediario_parcelas')
      .select('*')
      .eq('loja_id', lojaId)
      .eq('ativo', true)
      .in('id', ids);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const resultados = await enviarCobrancas(supabaseAdmin, ({ lojaId: loja, telefone, texto }) => enviarTextoWhatsApp({ lojaId: loja, telefone, texto }), {
      parcelas: (data || []) as ParcelaCrediario[],
      automatica: false,
    });

    return NextResponse.json({
      ok: true,
      enviados: resultados.filter((r) => r.enviado).length,
      falhas: resultados.filter((r) => !r.enviado).length,
      resultados,
    });
  } catch (err: any) {
    console.error('[Crediário] Falha ao enviar cobranças:', err);
    return NextResponse.json({ error: err?.message || 'Falha ao enviar as cobranças.' }, { status: 500 });
  }
}

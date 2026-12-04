import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { enviarTextoWhatsApp } from '@/lib/whatsappService';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { enviarCobrancas } from '@/lib/crediario/cobranca';
import { DIAS_LEMBRETE, type ParcelaCrediario } from '@/lib/crediario/regras';
import { hojeNaLoja, somarDias } from '@/lib/financeiro/regras';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const MAXIMO_POR_EXECUCAO = 150;

/**
 * Régua automática do crediário: lembrete 3 dias antes, no dia do vencimento e
 * em atraso (1, 3, 7 dias e depois a cada 7). Só contratos ativos com cobrança
 * automática ligada; cada parcela recebe no máximo uma mensagem por dia.
 *
 * Agende uma chamada por dia (ex.: 12:00 UTC = 9h em Brasília) com
 * `Authorization: Bearer ${CRON_SECRET}`. Sem o segredo configurado a rota não roda.
 */
export async function GET(request: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || request.headers.get('authorization') !== `Bearer ${segredo}`) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }

  try {
    const hoje = hojeNaLoja();
    const parcelas = await buscarTodasPaginas<ParcelaCrediario>((de, ate) =>
      supabaseAdmin
        .from('crediario_parcelas')
        .select('*')
        .is('pago_em', null)
        .eq('ativo', true)
        .lte('vencimento', somarDias(hoje, DIAS_LEMBRETE))
        .order('vencimento')
        .order('id')
        .range(de, ate)
    );

    const resultados = await enviarCobrancas(
      supabaseAdmin,
      ({ lojaId, telefone, texto }) => enviarTextoWhatsApp({ lojaId, telefone, texto }),
      { parcelas, automatica: true, hoje, maximoEnvios: MAXIMO_POR_EXECUCAO }
    );

    const falhas = resultados.filter((r) => !r.enviado);
    for (const f of falhas) console.warn(`[Crediário] Cobrança não enviada (parcela ${f.parcelaId}): ${f.erro}`);

    return NextResponse.json({ ok: true, data: hoje, avaliadas: parcelas.length, enviadas: resultados.length - falhas.length, falhas: falhas.length });
  } catch (err: any) {
    console.error('[Crediário] Falha na régua automática:', err);
    return NextResponse.json({ error: err?.message || 'Falha na régua de cobrança.' }, { status: 500 });
  }
}

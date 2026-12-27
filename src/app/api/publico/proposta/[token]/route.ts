import { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { crmBridgeJson, crmBridgeOptionsResponse } from '@/lib/crm-bridge/auth';
import { obterConfigCrmLoja } from '@/lib/crm-bridge/lojaConfig';
import { calcularTabelaParcelamento, TAXAS_PADRAO_FALLBACK } from '@/lib/crm-bridge/queries';
import { formatarTelefoneWhatsApp } from '@/lib/whatsappService';

export async function OPTIONS(req: NextRequest) {
  return crmBridgeOptionsResponse(req);
}

async function registrarAlertaPropostaNoChat(
  lojaId: string,
  mensagem: string,
  protocolo: string
) {
  try {
    await supabaseAdmin.from('crm_chat_interno').insert({
      loja_id: lojaId,
      canal: 'vendas',
      autor_nome: 'Alerta Proposta',
      autor_cargo: 'sistema',
      mensagem,
      referencia_ticket: protocolo,
    });
  } catch {
    // Não bloqueia o cliente visualizando a proposta
  }
}

function propostaExpirada(validadeAte: unknown): boolean {
  if (!validadeAte) return false;
  const dt = new Date(String(validadeAte));
  return !Number.isNaN(dt.getTime()) && dt.getTime() < Date.now();
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!token) {
    return crmBridgeJson({ ok: false, error: 'Token inválido.' }, 400, req);
  }

  const { data: proposta, error } = await supabaseAdmin
    .from('crm_propostas')
    .select('*')
    .eq('token_publico', token)
    .maybeSingle();

  if (error || !proposta) {
    return crmBridgeJson({ ok: false, error: 'Proposta não encontrada.' }, 404, req);
  }

  if (proposta.status === 'enviada') {
    await supabaseAdmin
      .from('crm_propostas')
      .update({ status: 'visualizada', updated_at: new Date().toISOString() })
      .eq('id', proposta.id);
    proposta.status = 'visualizada';

    await registrarAlertaPropostaNoChat(
      String(proposta.loja_id),
      `🔥 ${proposta.cliente_nome || 'Cliente'} acabou de abrir a proposta ${proposta.protocolo} (${proposta.modelo_novo})! Hora de fazer follow-up.`,
      String(proposta.protocolo || '')
    );
  }

  const [lojaRes, cfgRes] = await Promise.all([
    supabaseAdmin
      .from('lojas')
      .select('id, nome, telefone')
      .eq('id', proposta.loja_id)
      .maybeSingle(),
    obterConfigCrmLoja(String(proposta.loja_id)).catch(() => ({ config: { whatsapp_bio_numero: '' } })),
  ]);

  const lojaData = lojaRes.data;
  const waRaw = cfgRes.config.whatsapp_bio_numero || String(lojaData?.telefone || '');
  const whatsapp = waRaw.replace(/\D/g, '').length >= 10 ? formatarTelefoneWhatsApp(waRaw) : '';

  const saldoFinanciar = Number(proposta.saldo_financiar) || 0;
  let parcelamento = Array.isArray(proposta.parcelamento) ? proposta.parcelamento : [];
  if (parcelamento.length === 0 && saldoFinanciar > 0) {
    const { data: taxasLoja } = await supabaseAdmin
      .from('taxas_maquininha')
      .select('parcelas, porcentagem')
      .eq('loja_id', proposta.loja_id)
      .order('parcelas', { ascending: true });
    const taxas =
      taxasLoja && taxasLoja.length > 0
        ? taxasLoja.map((t) => ({ parcelas: Number(t.parcelas) || 0, porcentagem: Number(t.porcentagem) || 0 }))
        : TAXAS_PADRAO_FALLBACK;
    parcelamento = calcularTabelaParcelamento(saldoFinanciar, taxas);
  }

  return crmBridgeJson(
    {
      ok: true,
      loja: {
        id: lojaData?.id || proposta.loja_id,
        nome: lojaData?.nome || 'PhoneCenter',
        whatsapp,
      },
      proposta: {
        protocolo: proposta.protocolo,
        cliente_nome: proposta.cliente_nome,
        vendedor_nome: proposta.vendedor_nome,
        modelo_novo: proposta.modelo_novo,
        valor_aparelho: Number(proposta.valor_aparelho) || 0,
        troca_modelo: proposta.troca_modelo,
        troca_capacidade: proposta.troca_capacidade,
        valor_troca: Number(proposta.valor_troca) || 0,
        entrada_pix: Number(proposta.entrada_pix) || 0,
        saldo_financiar: saldoFinanciar,
        parcelamento,
        status: proposta.status,
        validade_ate: proposta.validade_ate,
        expirada: proposta.status !== 'aceita' && propostaExpirada(proposta.validade_ate),
        aceita_em: proposta.aceita_em,
        created_at: proposta.created_at,
      },
    },
    200,
    req
  );
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!token) {
    return crmBridgeJson({ ok: false, error: 'Token inválido.' }, 400, req);
  }

  try {
    const body = await req.json();
    const novoStatus = body?.status === 'recusada' ? 'recusada' : 'aceita';
    const parcelaEscolhida = Number(body?.parcelas) > 0 ? Math.trunc(Number(body.parcelas)) : null;

    const { data: atual } = await supabaseAdmin
      .from('crm_propostas')
      .select('id, loja_id, protocolo, cliente_nome, modelo_novo, status, validade_ate')
      .eq('token_publico', token)
      .maybeSingle();

    if (!atual) {
      return crmBridgeJson({ ok: false, error: 'Proposta não encontrada.' }, 404, req);
    }

    if (atual.status === 'aceita' || atual.status === 'recusada') {
      return crmBridgeJson(
        { ok: false, error: `Essa proposta já foi ${atual.status}.` },
        409,
        req
      );
    }

    if (novoStatus === 'aceita' && propostaExpirada(atual.validade_ate)) {
      return crmBridgeJson(
        { ok: false, error: 'Essa proposta expirou. Peça uma nova simulação ao vendedor.' },
        410,
        req
      );
    }

    const { data, error } = await supabaseAdmin
      .from('crm_propostas')
      .update({
        status: novoStatus,
        aceita_em: novoStatus === 'aceita' ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', atual.id)
      .select('protocolo, status, aceita_em')
      .single();

    if (error) {
      return crmBridgeJson({ ok: false, error: error.message }, 500, req);
    }

    const detalheParcela = parcelaEscolhida ? ` (preferência: ${parcelaEscolhida}x no cartão)` : '';
    await registrarAlertaPropostaNoChat(
      String(atual.loja_id),
      novoStatus === 'aceita'
        ? `🎉 PROPOSTA ACEITA! ${atual.cliente_nome || 'Cliente'} aceitou ${atual.protocolo} (${atual.modelo_novo})${detalheParcela}! Pode fechar a venda e emitir notinha.`
        : `⚠️ Proposta ${atual.protocolo} (${atual.modelo_novo}) foi recusada por ${atual.cliente_nome || 'Cliente'}.`,
      String(atual.protocolo || '')
    );

    return crmBridgeJson({ ok: true, proposta: data }, 200, req);
  } catch {
    return crmBridgeJson({ ok: false, error: 'Corpo da requisição inválido.' }, 400, req);
  }
}

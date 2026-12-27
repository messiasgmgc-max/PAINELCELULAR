import { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import {
  crmBridgeJson,
  crmBridgeOptionsResponse,
  resolverLojaBridge,
} from '@/lib/crm-bridge/auth';
import { obterConfigCrmLoja } from '@/lib/crm-bridge/lojaConfig';
import {
  buscarEstoqueBridge,
  calcularTabelaParcelamento,
  TAXAS_PADRAO_FALLBACK,
} from '@/lib/crm-bridge/queries';
import { formatarTelefoneWhatsApp } from '@/lib/whatsappService';

export async function OPTIONS(req: NextRequest) {
  return crmBridgeOptionsResponse(req);
}

/**
 * Endpoint público (somente leitura, sem custo/IMEI/clientes) que alimenta
 * a página Link na Bio + Vitrine WhatsApp (/bio).
 * Oculta aparelhos marcados como 'reservado', calcula estimativa em 12x com as
 * taxas reais da loja e devolve automaticamente o WhatsApp da loja.
 */
export async function GET(req: NextRequest) {
  const loja = await resolverLojaBridge(req);
  if (!loja) {
    return crmBridgeJson({ ok: false, error: 'Loja não encontrada.' }, 404, req);
  }

  const q = req.nextUrl.searchParams.get('q') || '';
  const condicao = req.nextUrl.searchParams.get('condicao') || undefined;

  const [itensRaw, cfgRes, lojaRowRes, taxasRes] = await Promise.all([
    buscarEstoqueBridge(loja.id, { q, condicao, limit: 80 }),
    obterConfigCrmLoja(loja.id),
    supabaseAdmin.from('lojas').select('telefone').eq('id', loja.id).maybeSingle(),
    supabaseAdmin
      .from('taxas_maquininha')
      .select('parcelas, porcentagem')
      .eq('loja_id', loja.id)
      .order('parcelas', { ascending: true }),
  ]);

  const taxas =
    taxasRes.data && taxasRes.data.length > 0
      ? taxasRes.data.map((t) => ({
          parcelas: Number(t.parcelas) || 0,
          porcentagem: Number(t.porcentagem) || 0,
        }))
      : TAXAS_PADRAO_FALLBACK;
  const taxa12x =
    taxas.find((t) => t.parcelas === 12) ||
    taxas.filter((t) => t.parcelas > 1).slice(-1)[0] ||
    null;

  const itens = itensRaw.filter((i) => !i.reservado).slice(0, 60);
  const waRaw =
    cfgRes.config.whatsapp_bio_numero || String(lojaRowRes.data?.telefone || '');
  const whatsapp = waRaw.replace(/\D/g, '').length >= 10
    ? formatarTelefoneWhatsApp(waRaw)
    : '';

  return crmBridgeJson(
    {
      ok: true,
      loja: { id: loja.id, nome: loja.nome, whatsapp },
      total: itens.length,
      itens: itens.map((i) => {
        const simulacao =
          taxa12x && i.preco > 0 ? calcularTabelaParcelamento(i.preco, [taxa12x])[0] : null;
        return {
          id: i.id,
          marca: i.marca,
          modelo: i.modelo,
          capacidade: i.capacidade,
          cor: i.cor,
          condicao: i.condicao,
          saudeBateria: i.saudeBateria,
          preco: i.preco,
          categoria: i.categoria,
          parcelasDestaque: simulacao ? simulacao.parcelas : null,
          valorParcelaDestaque: simulacao ? simulacao.valorParcela : null,
        };
      }),
    },
    200,
    req
  );
}

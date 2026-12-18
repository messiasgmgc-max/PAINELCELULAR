import { vendaCancelada } from '@/lib/vendas/situacao';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { extrairAtivacaoDosAnexos } from '@/lib/recibo/ativacaoGarantia';
import { CAMPOS_LOJA_RECIBO, idReciboValido, montarReciboPublico } from '@/lib/recibo/publico';

/**
 * Recibo público: aberto sem login por quem tem o link (WhatsApp, QR code).
 * Devolve só o que o recibo mostra; ver src/lib/recibo/publico.ts.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const semCache = { 'Cache-Control': 'private, no-store' };

  try {
    const { id } = await params;
    if (!idReciboValido(id)) {
      return NextResponse.json({ error: 'Recibo não encontrado' }, { status: 404, headers: semCache });
    }

    const { data: venda, error: erroVenda } = await supabaseAdmin
      .from('vendas')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (erroVenda) throw erroVenda;
    if (!venda) {
      return NextResponse.json({ error: 'Recibo não encontrado' }, { status: 404, headers: semCache });
    }

    // Só a loja da própria venda. O fallback antigo ("primeira loja" ou "loja
    // personalizada") mostrava nome, CNPJ e Pix de outra loja no recibo.
    let loja: Record<string, unknown> | null = null;
    if (venda.loja_id) {
      const { data } = await supabaseAdmin
        .from('lojas')
        .select(CAMPOS_LOJA_RECIBO.join(', '))
        .eq('id', venda.loja_id)
        .maybeSingle();
      loja = data as unknown as Record<string, unknown> | null;
    }

    let cliente: Record<string, unknown> | null = null;
    const clienteId = venda.clienteId || venda.cliente_id;
    if (clienteId && venda.loja_id) {
      const { data } = await supabaseAdmin
        .from('clientes')
        .select('nome, cpf, telefone, email')
        .eq('id', clienteId)
        .eq('loja_id', venda.loja_id)
        .maybeSingle();
      cliente = data;
    }

    // Se o termo assinado tiver apenas `caminho` no Storage (sem data URL inline),
    // gera URL assinada para a assinatura do cliente nunca sumir no recibo público.
    const termoAssinado = extrairAtivacaoDosAnexos(venda.anexos);
    let vendaParaMontar: Record<string, unknown> = venda as Record<string, unknown>;
    if (termoAssinado && !termoAssinado.url && termoAssinado.caminho) {
      const { data: signed } = await supabaseAdmin.storage
        .from('vendas-anexos')
        .createSignedUrl(termoAssinado.caminho, 3600);
      if (signed?.signedUrl && Array.isArray(venda.anexos)) {
        vendaParaMontar = {
          ...venda,
          anexos: venda.anexos.map((a: Record<string, unknown>) =>
            a?.tipo === 'termo_assinado' ? { ...a, url: signed.signedUrl } : a
          ),
        };
      }
    }

    // O link da compra só acompanha ordens do mesmo cliente e aparelho, na mesma loja.
    const aparelhos = Array.isArray(venda.itens) ? [...new Set(venda.itens.flatMap((item: { aparelhoId?: unknown } | null) =>
      typeof item?.aparelhoId === 'string' && idReciboValido(item.aparelhoId) ? [item.aparelhoId] : []
    ))].slice(0, 100) : [];
    let assistencia: { numeroOS: unknown; status: unknown; dataEntrada: unknown; prazoEstimado: unknown }[] = [];
    if (!vendaCancelada(venda) && clienteId && venda.loja_id && aparelhos.length) {
      const { data, error } = await supabaseAdmin.from('ordens_servico')
        .select('numeroOS,status,dataEntrada,prazoEstimado')
        .eq('loja_id', venda.loja_id).eq('clienteId', clienteId).in('aparelhoId', aparelhos)
        .neq('ativo', false).order('dataEntrada', { ascending: false }).limit(20);
      if (error) console.warn('[Recibo] Consulta de assistência indisponível.', error.code);
      else assistencia = data || [];
    }
    return NextResponse.json({ ...montarReciboPublico(vendaParaMontar, loja, cliente), assistencia, revisao: venda.revisao_notinha || "original" }, { headers: semCache });
  } catch (error) {
    console.error('Erro na API pública de recibo:', error);
    return NextResponse.json({ error: 'Erro ao carregar recibo' }, { status: 500, headers: semCache });
  }
}

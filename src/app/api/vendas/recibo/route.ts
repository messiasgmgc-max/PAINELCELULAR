import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { registrarLog } from '@/lib/logger';
import { vendaCancelada } from '@/lib/vendas/situacao';
import { enviarDocumentoWhatsApp } from '@/lib/whatsappService';
import { enviarReciboVendaEmail } from '@/lib/email/emailService';
import { gerarReciboPdfBuffer } from '@/lib/recibo/gerarReciboPdf';
import { dadosReciboDaVenda, emailValidoParaRecibo, telefoneValidoParaRecibo } from '@/lib/recibo/reciboDaVenda';
import { codigoVenda, lerConfigReciboWhatsapp, montarMensagemRecibo, nomeArquivoRecibo } from '@/lib/whatsapp/reciboWhatsapp';

/**
 * Recibo de uma venda já gravada: o servidor gera o PDF e manda para o WhatsApp e o e-mail
 * do cadastro do cliente. Toda venda tem recibo: quando não há para onde mandar, a resposta
 * diz o motivo e devolve o link, para o vendedor entregar na hora.
 *
 *   POST { vendaId, canais?: ['whatsapp', 'email'] }
 */

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Situacao = 'enviado' | 'sem_contato' | 'falhou' | 'nao_pedido';

export async function POST(request: Request) {
  const acesso = await exigirAcesso(request);
  if (!acesso.ok) return acesso.resposta;
  const { usuario } = acesso;
  const lojaId = usuario.lojaId;
  if (!lojaId) return NextResponse.json({ error: 'Usuário sem loja.' }, { status: 400 });

  try {
    const corpo = await request.json().catch(() => null);
    const vendaId = corpo?.vendaId;
    if (typeof vendaId !== 'string' || !UUID.test(vendaId)) {
      return NextResponse.json({ error: 'Venda inválida.' }, { status: 400 });
    }
    const canais: string[] = Array.isArray(corpo?.canais) && corpo.canais.length > 0 ? corpo.canais : ['whatsapp', 'email'];

    const [{ data: venda }, { data: loja }] = await Promise.all([
      supabaseAdmin.from('vendas').select('*').eq('id', vendaId).eq('loja_id', lojaId).maybeSingle(),
      supabaseAdmin.from('lojas').select('*').eq('id', lojaId).maybeSingle(),
    ]);
    if (!venda) return NextResponse.json({ error: 'Venda não encontrada.' }, { status: 404 });
    if (vendaCancelada(venda)) return NextResponse.json({ error: 'Venda cancelada não tem recibo.' }, { status: 409 });

    let cliente: Record<string, unknown> | null = null;
    if (venda.clienteId) {
      const { data } = await supabaseAdmin.from('clientes').select('*').eq('id', venda.clienteId).eq('loja_id', lojaId).maybeSingle();
      cliente = data;
    }

    const origem = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/+$/, '');
    const link = `${origem}/recibo/${vendaId}`;
    const dados = dadosReciboDaVenda({ venda, loja, cliente, linkRecibo: link });
    const pdf = (await gerarReciboPdfBuffer(dados)).toString('base64');
    const descricaoItens = (dados.itens || []).map((i) => i.modelo).join(', ');

    const mandarWhatsapp = async (): Promise<Situacao> => {
      if (!canais.includes('whatsapp')) return 'nao_pedido';
      if (!telefoneValidoParaRecibo(cliente?.telefone)) return 'sem_contato';
      const legenda =
        montarMensagemRecibo(lerConfigReciboWhatsapp(loja?.configuracoes).mensagem, {
          cliente: dados.cliente.nome,
          loja: dados.loja.nome,
          vendaId,
          valor: dados.pagamento.valorTotal,
          aparelho: descricaoItens,
        }) + `\n\nRecibo online: ${link}`;
      const envio = await enviarDocumentoWhatsApp({
        lojaId,
        telefone: String(cliente?.telefone),
        base64: pdf,
        nomeArquivo: nomeArquivoRecibo(vendaId),
        legenda,
      });
      if (!envio.success) console.error('[vendas/recibo] WhatsApp falhou:', envio.error);
      return envio.success ? 'enviado' : 'falhou';
    };

    const mandarEmail = async (): Promise<Situacao> => {
      if (!canais.includes('email')) return 'nao_pedido';
      if (!emailValidoParaRecibo(cliente?.email)) return 'sem_contato';
      const envio = await enviarReciboVendaEmail({
        para: String(cliente?.email).trim(),
        clienteNome: dados.cliente.nome,
        lojaNome: dados.loja.nome,
        modeloAparelho: descricaoItens,
        imei: dados.aparelho.imei || undefined,
        valor: dados.pagamento.valorTotal,
        pdfBufferBase64: pdf,
      });
      const ok = Boolean(envio && (envio as { success?: boolean }).success !== false && !(envio as { error?: unknown }).error);
      if (!ok) console.error('[vendas/recibo] e-mail falhou:', envio);
      return ok ? 'enviado' : 'falhou';
    };

    const [whatsapp, email] = await Promise.all([
      mandarWhatsapp().catch((e) => (console.error('[vendas/recibo] WhatsApp', e), 'falhou' as Situacao)),
      mandarEmail().catch((e) => (console.error('[vendas/recibo] e-mail', e), 'falhou' as Situacao)),
    ]);

    const enviados = [whatsapp === 'enviado' ? 'WhatsApp' : '', email === 'enviado' ? 'e-mail' : ''].filter(Boolean);
    if (enviados.length > 0) {
      await registrarLog({
        loja_id: lojaId,
        usuario_id: usuario.id,
        usuario_email: usuario.email,
        usuario_nome: usuario.nome,
        tipo_evento: 'venda',
        acao: 'Recibo enviado ao cliente',
        detalhes: `Recibo da venda #${codigoVenda(vendaId)} enviado para ${dados.cliente.nome} por ${enviados.join(' e ')}.`,
      });
    }

    return NextResponse.json({ ok: true, whatsapp, email, link });
  } catch (erro) {
    console.error('[vendas/recibo]', erro);
    return NextResponse.json({ error: 'Não foi possível gerar o recibo.' }, { status: 500 });
  }
}

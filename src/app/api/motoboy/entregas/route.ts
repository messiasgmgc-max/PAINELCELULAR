import { NextResponse } from 'next/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { supabaseAdmin } from '@/integrations/supabase/server';
import {
  gerarHashPin,
  gerarLinkMaps,
  gerarTokenEntrega,
  normalizarTelefone,
  textoNotificacaoMotoboy,
  validarPinMotoboy,
} from '@/lib/motoboy/entregas';
import { notificarMotoboyNovaEntrega } from '@/lib/motoboy/notificar';

export const runtime = 'nodejs';

function originDaReq(request: Request): string {
  const proto = request.headers.get('x-forwarded-proto') || 'https';
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || 'app.phonecenter.tech';
  return `${proto}://${host}`;
}

export async function GET(request: Request) {
  const acesso = await exigirAcesso(request);
  if (!acesso.ok) return acesso.resposta;

  const { usuario } = acesso;
  const lojaId = usuario.lojaId;
  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const motoboyId = searchParams.get('motoboy_id');

  try {
    let q = supabaseAdmin
      .from('entregas_motoboy')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (lojaId) q = q.eq('loja_id', lojaId);
    if (status) q = q.eq('status', status);
    if (motoboyId) q = q.eq('motoboy_id', motoboyId);

    const { data, error } = await q;
    if (error) {
      if (/entregas_motoboy|does not exist|schema cache/i.test(error.message)) {
        return NextResponse.json(
          {
            ok: false,
            migrationPendente: true,
            error: 'Rode supabase/migrations/20261226_integracao_motoboy.sql no Supabase.',
            entregas: [],
          },
          { status: 503 },
        );
      }
      throw error;
    }

    return NextResponse.json({ ok: true, entregas: data || [] });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Erro ao carregar entregas.' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const acesso = await exigirAcesso(request);
  if (!acesso.ok) return acesso.resposta;

  const { usuario } = acesso;
  const lojaId = usuario.lojaId;
  if (!lojaId) {
    return NextResponse.json({ ok: false, error: 'Usuário sem loja vinculada.' }, { status: 400 });
  }

  let body: Record<string, any>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON inválido.' }, { status: 400 });
  }

  try {
    // Cadastro rápido inline de motoboy (com telefone + PIN de 4 dígitos)
    if (body.acao === 'cadastrar_motoboy') {
      const nome = String(body.nome || '').trim();
      const telefone = normalizarTelefone(body.telefone);
      const pin = validarPinMotoboy(body.pin);
      if (!nome || telefone.length < 10) {
        return NextResponse.json({ ok: false, error: 'Informe nome e WhatsApp com DDD.' }, { status: 400 });
      }
      if (!pin) {
        return NextResponse.json({ ok: false, error: 'Informe um PIN numérico de 4 dígitos.' }, { status: 400 });
      }

      const payload: Record<string, any> = {
        loja_id: lojaId,
        nome,
        telefone,
        veiculo: String(body.veiculo || 'Moto').trim() || 'Moto',
        placa: String(body.placa || '').trim(),
        chave_pix: String(body.chave_pix || telefone).trim(),
        pin_hash: gerarHashPin(pin),
        ativo: true,
      };

      const { data, error } = await supabaseAdmin
        .from('motoboys')
        .insert([payload])
        .select('id, loja_id, nome, telefone, veiculo, placa, chave_pix, ativo, created_at')
        .single();

      if (error) throw error;
      return NextResponse.json({ ok: true, motoboy: data });
    }

    // Criação da entrega vinculada à venda recém-lançada
    const vendaId = String(body.vendaId || '').trim();
    const enderecoEntrega = String(body.enderecoEntrega || '').trim();
    if (!vendaId || !enderecoEntrega) {
      return NextResponse.json(
        { ok: false, error: 'vendaId e endereço de entrega são obrigatórios.' },
        { status: 400 },
      );
    }

    const origemAparelho = body.origemAparelho === 'fornecedor' ? 'fornecedor' : 'estoque';
    const token = gerarTokenEntrega();
    const mapsUrl = gerarLinkMaps(enderecoEntrega);
    const numeroVenda = String(body.numeroVenda || vendaId.slice(-4)).trim();
    const valorCorrida = Math.max(0, Number(body.valorCorrida) || 0);
    const motoboyId = body.motoboyId ? String(body.motoboyId).trim() : null;
    const temUpgrade = Boolean(body.temUpgrade);
    const agoraIso = new Date().toISOString();

    let telefoneMotoboy = '';
    if (motoboyId) {
      const { data: mb } = await supabaseAdmin
        .from('motoboys')
        .select('telefone')
        .eq('id', motoboyId)
        .maybeSingle();
      telefoneMotoboy = mb?.telefone || '';
    }

    const novoRegistro = {
      loja_id: lojaId,
      venda_id: vendaId,
      motoboy_id: motoboyId,
      token,
      origem_aparelho: origemAparelho,
      fornecedor_nome: origemAparelho === 'fornecedor' ? String(body.fornecedorNome || '').trim() || null : null,
      fornecedor_endereco: origemAparelho === 'fornecedor' ? String(body.fornecedorEndereco || '').trim() || null : null,
      fornecedor_telefone: origemAparelho === 'fornecedor' ? normalizarTelefone(body.fornecedorTelefone) || null : null,
      cliente_nome: String(body.clienteNome || '').trim() || null,
      cliente_telefone: normalizarTelefone(body.clienteTelefone) || null,
      endereco_entrega: enderecoEntrega,
      referencia_entrega: String(body.referenciaEntrega || '').trim() || null,
      maps_url: mapsUrl,
      aparelho_descricao: String(body.aparelhoDescricao || '').trim() || null,
      imei_venda_confirmado: origemAparelho === 'estoque' ? String(body.imeiVenda || '').trim() || null : null,
      valor_corrida: valorCorrida,
      status_pagamento_corrida: 'pendente',
      status: 'aguardando_retirada',
      tem_upgrade: temUpgrade,
      upgrade_dados: temUpgrade
        ? {
            modelo: String(body.upgradeModelo || '').trim(),
            capacidade: '',
            cor: '',
            imei: '',
            bateria: '',
            estado: '',
            observacoes: '',
            fotos: [],
          }
        : null,
      fotos: [],
      eventos: [
        {
          acao: `Entrega criada (${origemAparelho === 'fornecedor' ? 'fornecedor' : 'estoque'}${temUpgrade ? ' + upgrade' : ''})`,
          autor: usuario.nome || usuario.email || 'Vendedor',
          em: agoraIso,
        },
      ],
      criado_por_id: usuario.id,
      criado_por_nome: usuario.nome || usuario.email || 'Vendedor',
      created_at: agoraIso,
      updated_at: agoraIso,
    };

    const { data: entrega, error } = await supabaseAdmin
      .from('entregas_motoboy')
      .insert([novoRegistro])
      .select('*')
      .single();

    if (error) {
      if (/entregas_motoboy|does not exist|schema cache/i.test(error.message)) {
        return NextResponse.json(
          {
            ok: false,
            migrationPendente: true,
            error: 'Rode supabase/migrations/20261226_integracao_motoboy.sql no Supabase.',
          },
          { status: 503 },
        );
      }
      throw error;
    }

    const origin = originDaReq(request);
    const notifDados = {
      vendaId,
      numeroVenda,
      aparelhoDescricao: novoRegistro.aparelho_descricao || 'Produto',
      origemAparelho: origemAparelho as 'estoque' | 'fornecedor',
      imeiVenda: novoRegistro.imei_venda_confirmado,
      fornecedorNome: novoRegistro.fornecedor_nome,
      fornecedorEndereco: novoRegistro.fornecedor_endereco,
      fornecedorTelefone: novoRegistro.fornecedor_telefone,
      clienteNome: novoRegistro.cliente_nome,
      clienteTelefone: novoRegistro.cliente_telefone,
      enderecoEntrega,
      referenciaEntrega: novoRegistro.referencia_entrega,
      valorCorrida,
      temUpgrade,
      upgradeModelo: String(body.upgradeModelo || '').trim() || null,
      token,
    };

    const envioWhatsapp = await notificarMotoboyNovaEntrega(telefoneMotoboy, notifDados, origin, lojaId);
    const linkUnico = `${origin}/entrega/${token}`;
    const mensagemWhatsapp = textoNotificacaoMotoboy(notifDados, origin);

    return NextResponse.json({
      ok: true,
      entrega,
      linkUnico,
      whatsappMotoboy: envioWhatsapp,
      mensagemWhatsapp,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Erro ao criar entrega.' },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  const acesso = await exigirAcesso(request);
  if (!acesso.ok) return acesso.resposta;

  const { usuario } = acesso;
  const lojaId = usuario.lojaId;

  let body: Record<string, any>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON inválido.' }, { status: 400 });
  }

  const id = String(body.id || '').trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: 'ID da entrega obrigatório.' }, { status: 400 });
  }

  try {
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (body.status_pagamento_corrida === 'pago' || body.status_pagamento_corrida === 'pendente') {
      patch.status_pagamento_corrida = body.status_pagamento_corrida;
      patch.pago_em = body.status_pagamento_corrida === 'pago' ? new Date().toISOString() : null;
    }
    if (body.motoboy_id !== undefined) patch.motoboy_id = body.motoboy_id || null;
    if (body.valor_corrida !== undefined) patch.valor_corrida = Math.max(0, Number(body.valor_corrida) || 0);
    if (body.status) patch.status = String(body.status);

    let q = supabaseAdmin.from('entregas_motoboy').update(patch).eq('id', id);
    if (lojaId) q = q.eq('loja_id', lojaId);

    const { data, error } = await q.select('*').single();
    if (error) throw error;

    return NextResponse.json({ ok: true, entrega: data });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Erro ao atualizar entrega.' },
      { status: 500 },
    );
  }
}

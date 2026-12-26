import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { validarImeiBasico } from '@/lib/motoboy/entregas';
import { notificarClienteEmRota } from '@/lib/motoboy/notificar';

export const runtime = 'nodejs';

function originDaReq(request: Request): string {
  const proto = request.headers.get('x-forwarded-proto') || 'https';
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || 'app.phonecenter.tech';
  return `${proto}://${host}`;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!token || token.length < 6) {
    return NextResponse.json({ ok: false, error: 'Token inválido.' }, { status: 400 });
  }

  try {
    const { data: entrega, error } = await supabaseAdmin
      .from('entregas_motoboy')
      .select(
        'id, loja_id, venda_id, motoboy_id, token, origem_aparelho, fornecedor_nome, fornecedor_endereco, fornecedor_telefone, cliente_nome, cliente_telefone, endereco_entrega, referencia_entrega, maps_url, aparelho_descricao, imei_venda_confirmado, valor_corrida, status_pagamento_corrida, status, tem_upgrade, upgrade_dados, upgrade_fila_id, fotos, eventos, created_at, em_rota_em, entregue_em',
      )
      .eq('token', token)
      .maybeSingle();

    if (error) throw error;
    if (!entrega) {
      return NextResponse.json({ ok: false, error: 'Entrega não encontrada.' }, { status: 404 });
    }

    let motoboyNome = '';
    if (entrega.motoboy_id) {
      const { data: mb } = await supabaseAdmin
        .from('motoboys')
        .select('nome')
        .eq('id', entrega.motoboy_id)
        .maybeSingle();
      motoboyNome = mb?.nome || '';
    }

    let lojaNome = 'Phone Center';
    if (entrega.loja_id) {
      const { data: loja } = await supabaseAdmin
        .from('lojas')
        .select('nome')
        .eq('id', entrega.loja_id)
        .maybeSingle();
      lojaNome = loja?.nome || 'Phone Center';
    }

    const fotosComUrl = await Promise.all(
      (Array.isArray(entrega.fotos) ? entrega.fotos : []).map(async (f: any) => {
        if (!f?.caminho) return f;
        try {
          const { data: signed } = await supabaseAdmin.storage
            .from('vendas-anexos')
            .createSignedUrl(f.caminho, 3600);
          return { ...f, url: signed?.signedUrl || null };
        } catch {
          return f;
        }
      }),
    );

    return NextResponse.json({
      ok: true,
      entrega: { ...entrega, fotos: fotosComUrl, motoboy_nome: motoboyNome, loja_nome: lojaNome },
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Erro ao carregar entrega.' },
      { status: 500 },
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!token || token.length < 6) {
    return NextResponse.json({ ok: false, error: 'Token inválido.' }, { status: 400 });
  }

  try {
    const { data: entrega, error: errBusca } = await supabaseAdmin
      .from('entregas_motoboy')
      .select('*')
      .eq('token', token)
      .maybeSingle();

    if (errBusca) throw errBusca;
    if (!entrega) {
      return NextResponse.json({ ok: false, error: 'Entrega não encontrada.' }, { status: 404 });
    }

    let motoboyNome = 'Motoboy';
    if (entrega.motoboy_id) {
      const { data: mb } = await supabaseAdmin
        .from('motoboys')
        .select('nome')
        .eq('id', entrega.motoboy_id)
        .maybeSingle();
      if (mb?.nome) motoboyNome = mb.nome;
    }

    const contentType = request.headers.get('content-type') || '';
    const agoraIso = new Date().toISOString();
    const eventosAtuais = Array.isArray(entrega.eventos) ? [...entrega.eventos] : [];
    const fotosAtuais = Array.isArray(entrega.fotos) ? [...entrega.fotos] : [];

    // Upload de foto via multipart/form-data (retirada, upgrade ou comprovante)
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const tipo = String(form.get('tipo') || 'comprovante');
      const arquivo = form.get('arquivo');
      if (!(arquivo instanceof File) || arquivo.size === 0) {
        return NextResponse.json({ ok: false, error: 'Envie uma foto válida.' }, { status: 400 });
      }
      if (arquivo.size > 10 * 1024 * 1024) {
        return NextResponse.json({ ok: false, error: 'Foto acima de 10 MB.' }, { status: 400 });
      }

      const ext = (arquivo.name.split('.').pop() || 'jpg').replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'jpg';
      const caminho = `${entrega.loja_id}/motoboy/${entrega.id}/${tipo}-${Date.now()}.${ext}`;
      const buffer = Buffer.from(await arquivo.arrayBuffer());

      const { error: errUp } = await supabaseAdmin.storage
        .from('vendas-anexos')
        .upload(caminho, buffer, {
          contentType: arquivo.type || 'image/jpeg',
          upsert: false,
        });
      if (errUp) throw errUp;

      const { data: signed } = await supabaseAdmin.storage
        .from('vendas-anexos')
        .createSignedUrl(caminho, 3600)
        .catch(() => ({ data: null }));
      const novaFoto = { tipo, caminho, enviado_por: motoboyNome, em: agoraIso, url: signed?.signedUrl || null };
      const novasFotos = [...fotosAtuais, { tipo, caminho, enviado_por: motoboyNome, em: agoraIso }];
      eventosAtuais.push({
        acao: `Foto anexada (${tipo})`,
        autor: motoboyNome,
        em: agoraIso,
      });

      const { data: atualizada, error: errPatch } = await supabaseAdmin
        .from('entregas_motoboy')
        .update({ fotos: novasFotos, eventos: eventosAtuais, updated_at: agoraIso })
        .eq('id', entrega.id)
        .select('*')
        .single();
      if (errPatch) throw errPatch;

      return NextResponse.json({
        ok: true,
        foto: novaFoto,
        entrega: { ...atualizada, fotos: [...fotosAtuais, novaFoto] },
      });
    }

    const body = await request.json();
    const acao = String(body.acao || '').trim();

    if (acao === 'atualizar_imei_retirada') {
      const imei = validarImeiBasico(body.imei);
      if (!imei) {
        return NextResponse.json({ ok: false, error: 'Informe um IMEI válido (8 a 20 dígitos).' }, { status: 400 });
      }
      eventosAtuais.push({
        acao: `IMEI confirmado na retirada (${imei})`,
        autor: motoboyNome,
        em: agoraIso,
      });
      const { data, error } = await supabaseAdmin
        .from('entregas_motoboy')
        .update({
          imei_venda_confirmado: imei,
          eventos: eventosAtuais,
          updated_at: agoraIso,
        })
        .eq('id', entrega.id)
        .select('*')
        .single();
      if (error) throw error;
      return NextResponse.json({ ok: true, entrega: data });
    }

    if (acao === 'registrar_retirada_fornecedor') {
      const imei = validarImeiBasico(body.imei);
      if (!imei) {
        return NextResponse.json({ ok: false, error: 'Informe um IMEI válido (8 a 20 dígitos).' }, { status: 400 });
      }
      eventosAtuais.push({
        acao: `Retirado no fornecedor (IMEI ${imei})`,
        autor: motoboyNome,
        em: agoraIso,
      });
      const { data, error } = await supabaseAdmin
        .from('entregas_motoboy')
        .update({
          imei_venda_confirmado: imei,
          status: 'retirado_fornecedor',
          eventos: eventosAtuais,
          updated_at: agoraIso,
        })
        .eq('id', entrega.id)
        .select('*')
        .single();
      if (error) throw error;
      return NextResponse.json({ ok: true, entrega: data });
    }

    if (acao === 'iniciar_rota') {
      eventosAtuais.push({
        acao: 'Saiu em rota para o cliente',
        autor: motoboyNome,
        em: agoraIso,
      });
      const { data, error } = await supabaseAdmin
        .from('entregas_motoboy')
        .update({
          status: 'em_rota',
          em_rota_em: agoraIso,
          eventos: eventosAtuais,
          updated_at: agoraIso,
        })
        .eq('id', entrega.id)
        .select('*')
        .single();
      if (error) throw error;

      // Avisa o CLIENTE no WhatsApp que saiu para entrega (SEM avisar grupo da loja!)
      const origin = originDaReq(request);
      const avisoCliente = await notificarClienteEmRota({
        telefoneCliente: entrega.cliente_telefone,
        clienteNome: entrega.cliente_nome,
        numeroVenda: String(entrega.venda_id).slice(-4),
        aparelhoDescricao: entrega.aparelho_descricao,
        motoboyNome,
        vendaId: entrega.venda_id,
        origin,
        lojaId: entrega.loja_id,
      });

      return NextResponse.json({ ok: true, entrega: data, avisoCliente });
    }

    if (acao === 'registrar_upgrade') {
      const modelo = String(body.modelo || '').trim();
      if (!modelo) {
        return NextResponse.json({ ok: false, error: 'Informe o modelo do aparelho de troca.' }, { status: 400 });
      }
      const dadosUpgrade = {
        modelo,
        capacidade: String(body.capacidade || '').trim(),
        cor: String(body.cor || '').trim(),
        imei: String(body.imei || '').replace(/\D/g, ''),
        saude_bateria: String(body.bateria || '').replace(/\D/g, '') ? `${String(body.bateria).replace(/\D/g, '')}%` : '',
        condicao: 'seminovo',
        observacoes: [String(body.estado || '').trim(), String(body.observacoes || '').trim()]
          .filter(Boolean)
          .join(' · '),
        origem_registro: `motoboy:${motoboyNome}`,
      };

      let upgradeFilaId: string | null = entrega.upgrade_fila_id || null;
      if (!upgradeFilaId) {
        const { data: fila } = await supabaseAdmin
          .from('fila_upgrades')
          .insert([
            {
              loja_id: entrega.loja_id,
              venda_id: entrega.venda_id,
              posicao: 99,
              dados: dadosUpgrade,
              historico: [
                {
                  acao: 'recebido',
                  em: agoraIso,
                  usuario_id: entrega.motoboy_id,
                  nome: motoboyNome,
                  dados: dadosUpgrade,
                },
              ],
            },
          ])
          .select('id')
          .maybeSingle();
        if (fila?.id) upgradeFilaId = fila.id;
      } else {
        await supabaseAdmin
          .from('fila_upgrades')
          .update({ dados: dadosUpgrade })
          .eq('id', upgradeFilaId);
      }

      eventosAtuais.push({
        acao: `Upgrade registrado (${modelo}) e enviado para conferência`,
        autor: motoboyNome,
        em: agoraIso,
      });

      const { data, error } = await supabaseAdmin
        .from('entregas_motoboy')
        .update({
          upgrade_dados: dadosUpgrade,
          upgrade_fila_id: upgradeFilaId,
          eventos: eventosAtuais,
          updated_at: agoraIso,
        })
        .eq('id', entrega.id)
        .select('*')
        .single();
      if (error) throw error;
      return NextResponse.json({ ok: true, entrega: data, upgradeFilaId });
    }

    if (acao === 'concluir_entrega') {
      eventosAtuais.push({
        acao: 'Entrega concluída!',
        autor: motoboyNome,
        em: agoraIso,
      });
      const { data, error } = await supabaseAdmin
        .from('entregas_motoboy')
        .update({
          status: 'entregue',
          entregue_em: agoraIso,
          eventos: eventosAtuais,
          updated_at: agoraIso,
        })
        .eq('id', entrega.id)
        .select('*')
        .single();
      if (error) throw error;
      return NextResponse.json({ ok: true, entrega: data });
    }

    return NextResponse.json({ ok: false, error: 'Ação inválida.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Erro ao processar ação.' },
      { status: 500 },
    );
  }
}

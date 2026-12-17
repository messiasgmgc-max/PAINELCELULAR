import { credencialTransporteEvolution, fetchEvolution } from '@/lib/whatsapp/transporteEvolution';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { PAPEIS_GESTAO } from '@/lib/auth/acesso';
import { registrarLog } from '@/lib/logger';
import { getCleanEvolutionUrl } from '@/lib/whatsappService';
import {
  corpoCriacaoV1,
  corpoCriacaoV2,
  ehInstanciaJaExistente,
  extrairNumeroConectado,
  extrairQr,
  mapearEstado,
  nomeInstanciaLoja,
  urlWebhookLoja,
  type StatusConexaoLoja,
} from '@/lib/whatsapp/conexaoLoja';

/**
 * WhatsApp próprio da loja (QR Code) — Configurações → Conectar WhatsApp da loja.
 *   GET    status atual (e QR, se estiver esperando leitura)
 *   POST   cria a instância loja-<id> na Evolution (se preciso) e gera o QR
 *   DELETE desconecta o número da loja (o bot volta a responder pelo número central)
 * A loja vem sempre do usuário logado; só admin/gerente mexe na conexão.
 */

export const dynamic = 'force-dynamic';

function evolution() {
  return {
    url: getCleanEvolutionUrl(),
    apiKey: credencialTransporteEvolution(),
  };
}

async function chamarEvolution(caminho: string, init: RequestInit = {}) {
  const { url, apiKey } = evolution();
  const res = await fetchEvolution(`${url}${caminho}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', apikey: apiKey, ...(init.headers || {}) },
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  const corpo = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, corpo };
}

async function gravarSessao(lojaId: string, instancia: string, status: StatusConexaoLoja, qr: string | null) {
  await supabaseAdmin.from('whatsapp_sessions').upsert(
    {
      loja_id: lojaId,
      session_name: instancia,
      status,
      qr_code: status === 'connected' ? null : qr,
    },
    { onConflict: 'loja_id' }
  );
}

async function lerEstado(instancia: string): Promise<{ status: StatusConexaoLoja; existe: boolean }> {
  const r = await chamarEvolution(`/instance/connectionState/${encodeURIComponent(instancia)}`);
  if (r.status === 404) return { status: 'disconnected', existe: false };
  if (!r.ok) throw new Error(`Evolution respondeu ${r.status} ao consultar a conexão.`);
  return { status: mapearEstado(r.corpo), existe: true };
}

async function lerNumero(instancia: string): Promise<string | null> {
  const r = await chamarEvolution(`/instance/fetchInstances?instanceName=${encodeURIComponent(instancia)}`);
  return r.ok ? extrairNumeroConectado(r.corpo) : null;
}

async function acessoGestao(request: Request) {
  const acesso = await exigirAcesso(request, { lojaId: null, papeis: PAPEIS_GESTAO });
  if (!acesso.ok) return { erro: acesso.resposta } as const;
  const lojaId = acesso.usuario.lojaId;
  if (!lojaId) return { erro: NextResponse.json({ error: 'Usuário sem loja.' }, { status: 400 }) } as const;
  return { usuario: acesso.usuario, lojaId, instancia: nomeInstanciaLoja(lojaId) } as const;
}

export async function GET(request: Request) {
  const acesso = await exigirAcesso(request, { lojaId: null });
  if (!acesso.ok) return acesso.resposta;
  const lojaId = acesso.usuario.lojaId;
  if (!lojaId) return NextResponse.json({ status: 'disconnected', qrCode: null, numero: null });

  const instancia = nomeInstanciaLoja(lojaId);
  const { data: sessao } = await supabaseAdmin
    .from('whatsapp_sessions')
    .select('session_name, status, qr_code')
    .eq('loja_id', lojaId)
    .maybeSingle();

  // Loja ainda no número central (ou nunca conectou): nada a consultar na Evolution.
  if (!sessao || sessao.session_name !== instancia) {
    return NextResponse.json({ status: 'disconnected', qrCode: null, numero: null, instancia });
  }

  try {
    const { status } = await lerEstado(instancia);
    // Esperando leitura: mantém o QR que o webhook QRCODE_UPDATED gravou.
    const final: StatusConexaoLoja = status === 'connected' ? 'connected' : sessao.qr_code ? 'qr_code' : status;
    if (final !== sessao.status) await gravarSessao(lojaId, instancia, final, sessao.qr_code);
    const numero = final === 'connected' ? await lerNumero(instancia) : null;
    return NextResponse.json({ status: final, qrCode: final === 'connected' ? null : sessao.qr_code, numero, instancia });
  } catch (e) {
    return NextResponse.json(
      { status: sessao.status, qrCode: sessao.qr_code, numero: null, instancia, aviso: (e as Error).message },
      { status: 200 }
    );
  }
}

export async function POST(request: Request) {
  const a = await acessoGestao(request);
  if ('erro' in a) return a.erro;
  const { lojaId, instancia, usuario } = a;

  if (!evolution().apiKey) {
    return NextResponse.json({ error: 'EVOLUTION_API_KEY não configurada no servidor.' }, { status: 500 });
  }

  try {
    const base = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).trim();
    const eventosN8n = process.env.N8N_EVOLUTION_EVENTOS_URL?.trim();
    const webhook = eventosN8n || urlWebhookLoja(base, process.env.EVOLUTION_WEBHOOK_SECRET);

    const estado = await lerEstado(instancia);
    if (estado.status === 'connected') {
      await gravarSessao(lojaId, instancia, 'connected', null);
      return NextResponse.json({ status: 'connected', qrCode: null, numero: await lerNumero(instancia) });
    }

    let qr: string | null = null;
    if (!estado.existe) {
      const criacao = corpoCriacaoV2(instancia, webhook);
      const corpo = eventosN8n
        ? { ...criacao, webhook: { ...criacao.webhook, headers: { 'x-webhook-token': process.env.EVOLUTION_WEBHOOK_SECRET?.trim() } } }
        : criacao;
      let criada = await chamarEvolution('/instance/create', {
        method: 'POST',
        body: JSON.stringify(corpo),
      });
      // Evolution v1 recusa o formato da v2: tenta o formato antigo.
      if (!eventosN8n && !criada.ok && criada.status === 400 && !ehInstanciaJaExistente(criada.status, criada.corpo)) {
        criada = await chamarEvolution('/instance/create', {
          method: 'POST',
          body: JSON.stringify(corpoCriacaoV1(instancia, webhook)),
        });
      }
      if (!criada.ok && !ehInstanciaJaExistente(criada.status, criada.corpo)) {
        throw new Error(`Evolution recusou criar a conexão (${criada.status}).`);
      }
      qr = extrairQr(criada.corpo);
    }

    if (!qr) {
      const conn = await chamarEvolution(`/instance/connect/${encodeURIComponent(instancia)}`);
      if (!conn.ok) throw new Error(`Evolution não gerou o QR Code (${conn.status}).`);
      qr = extrairQr(conn.corpo);
    }

    await gravarSessao(lojaId, instancia, qr ? 'qr_code' : 'connecting', qr);
    await registrarLog({
      loja_id: lojaId,
      usuario_id: usuario.id,
      usuario_email: usuario.email,
      usuario_nome: usuario.nome,
      tipo_evento: 'loja',
      acao: 'Conexão do WhatsApp da loja iniciada',
      detalhes: `QR Code gerado para a instância ${instancia}.`,
    });

    return NextResponse.json({ status: qr ? 'qr_code' : 'connecting', qrCode: qr, numero: null });
  } catch (e) {
    console.error('[WhatsApp da loja] Falha ao conectar:', e);
    return NextResponse.json({ error: (e as Error).message || 'Falha ao conectar o WhatsApp.' }, { status: 502 });
  }
}

export async function DELETE(request: Request) {
  const a = await acessoGestao(request);
  if ('erro' in a) return a.erro;
  const { lojaId, instancia, usuario } = a;

  try {
    const r = await chamarEvolution(`/instance/logout/${encodeURIComponent(instancia)}`, { method: 'DELETE' });
    if (!r.ok && r.status !== 404 && r.status !== 400) {
      throw new Error(`Evolution respondeu ${r.status} ao desconectar.`);
    }
    await gravarSessao(lojaId, instancia, 'disconnected', null);
    await registrarLog({
      loja_id: lojaId,
      usuario_id: usuario.id,
      usuario_email: usuario.email,
      usuario_nome: usuario.nome,
      tipo_evento: 'loja',
      acao: 'WhatsApp da loja desconectado',
      detalhes: `Instância ${instancia} desconectada; o bot volta ao número central.`,
    });
    return NextResponse.json({ status: 'disconnected' });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}

import { NextResponse } from 'next/server';
import { PAPEIS_GESTAO } from '@/lib/auth/acesso';
import { exigirAcesso } from '@/lib/auth/servidor';
import { supabaseAdmin as db } from '@/integrations/supabase/server';

const resposta = (dados: unknown, status = 200) => NextResponse.json(dados, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: Request) {
  const acesso = await exigirAcesso(request, { lojaId: null, papeis: PAPEIS_GESTAO });
  if (!acesso.ok) return acesso.resposta;
  const loja = acesso.usuario.lojaId;
  if (!loja) return resposta({ error: 'Sem loja vinculada.' }, 403);
  const [config, conversas, historico] = await Promise.all([
    db.from('whatsapp_atendimento_config').select('ativo,consultas_estoque').eq('loja_id', loja).maybeSingle(),
    db.from('whatsapp_atendimento_conversas').select('id,venda_id,final_telefone,pausa,atualizado_em')
      .eq('loja_id', loja).gte('aberto_em', new Date(Date.now() - 48 * 3600000).toISOString())
      .order('atualizado_em', { ascending: false }).limit(50),
    db.from('whatsapp_n8n_acoes').select('id,fluxo,resultado,criado_em').eq('loja_id', loja)
      .order('criado_em', { ascending: false }).limit(60),
  ]);
  if (config.error || conversas.error || historico.error) return resposta({ error: 'Não foi possível carregar o atendimento.' }, 500);
  return resposta({ ativo: config.data?.ativo === true, consultasEstoque: config.data?.consultas_estoque === true, integrado: Boolean(process.env.N8N_POS_VENDA_URL && process.env.N8N_POS_VENDA_TOKEN), conversas: conversas.data, historico: historico.data });
}

export async function POST(request: Request) {
  const acesso = await exigirAcesso(request, { lojaId: null, papeis: PAPEIS_GESTAO });
  if (!acesso.ok) return acesso.resposta;
  const loja = acesso.usuario.lojaId;
  if (!loja) return resposta({ error: 'Sem loja vinculada.' }, 403);
  const body = await request.json().catch(() => null);
  if (!body?.id && (typeof body?.ativo === 'boolean' || typeof body?.consultasEstoque === 'boolean')) {
    if ((body.ativo === true || body.consultasEstoque === true) && !(process.env.N8N_POS_VENDA_URL && process.env.N8N_POS_VENDA_TOKEN)) {
      return resposta({ error: 'A integração do n8n ainda está indisponível.' }, 409);
    }
    const { error } = await db.from('whatsapp_atendimento_config').upsert({
      loja_id: loja,
      ...(typeof body.ativo === 'boolean' ? { ativo: body.ativo } : {}),
      ...(typeof body.consultasEstoque === 'boolean' ? { consultas_estoque: body.consultasEstoque } : {}),
    });
    return error ? resposta({ error: 'Não foi possível salvar a configuração.' }, 500) : resposta({ ok: true });
  }
  if (typeof body?.id === 'string' && /^[a-f\d-]{36}$/i.test(body.id) && typeof body.pausa === 'boolean') {
    const { error, data } = await db.from('whatsapp_atendimento_conversas')
      .update({ pausa: body.pausa, atualizado_em: new Date().toISOString() }).eq('loja_id', loja).eq('id', body.id).select('id').maybeSingle();
    if (error) return resposta({ error: 'Não foi possível salvar a conversa.' }, 500);
    return data ? resposta({ ok: true }) : resposta({ error: 'Conversa não encontrada.' }, 404);
  }
  return resposta({ error: 'Configuração inválida.' }, 400);
}

import { NextResponse } from 'next/server';
import { lojaEfetiva, PAPEIS_GESTAO } from '@/lib/auth/acesso';
import { exigirAcesso } from '@/lib/auth/servidor';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { avisarUpgrade } from '@/lib/whatsapp/notificarSaidaEstoque';

function erro(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const loja = params.get('loja');
  const acesso = await exigirAcesso(request, { lojaId: loja, papeis: PAPEIS_GESTAO });
  if (!acesso.ok) return acesso.resposta;
  const lojaId = lojaEfetiva(acesso.usuario, loja);
  if (!lojaId) return erro('Selecione a loja.');
  const pagina = Math.max(0, Number(params.get('pagina')) || 0);
  const encerrados = params.get('historico') === '1';
  let query = supabaseAdmin.from('fila_upgrades').select('*', { count: 'exact' }).eq('loja_id', lojaId);
  query = encerrados ? query.neq('estado', 'pendente') : query.eq('estado', 'pendente');
  const {data, error, count} = await query.order('criado_em', {ascending: !encerrados}).order('id')
    .range(pagina * 20, pagina * 20 + 19);
  if (error) return erro('Fila indisponível. Confira a migração de upgrades no Supabase.', 503);
  return NextResponse.json({ lista: data, total: count });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body?.id || !Number.isInteger(body.versao)) return erro('Selecione um upgrade.');
  const acesso = await exigirAcesso(request, { lojaId: body.loja || null, papeis: PAPEIS_GESTAO });
  if (!acesso.ok) return acesso.resposta;
  const usuario = acesso.usuario;
  const loja = lojaEfetiva(usuario, body.loja);
  if (!loja) return erro('Selecione a loja.');
  const dados: Record<string, string | number> = {};
  if (['editar','aprovado'].includes(body.acao)) {
    for (const campo of ['marca','modelo','capacidade','cor','imei','condicao','observacoes','saude_bateria']) {
      dados[campo] = String(body.dados?.[campo] ?? '').trim();
    }
    dados.imei = String(dados.imei).replace(/[\s.-]/g,'');
    if (dados.saude_bateria) dados.saude_bateria = String(dados.saude_bateria).replace(/%$/, '') + '%';
    for (const campo of ['custo','preco','precoAtacado']) {
      const valor = Number(String(body.dados?.[campo] ?? '').replace(',', '.'));
      if (!Number.isFinite(valor) || valor < 0) return erro('Confira os valores.');
      dados[campo] = valor;
    }
  }
  const {error} = await supabaseAdmin.rpc('conferir_upgrade', {
    p_loja: loja, p_id: body.id, p_versao: body.versao, p_acao: body.acao, p_dados: dados,
    p_motivo: String(body.motivo || '').trim(), p_usuario: usuario.id, p_nome: usuario.nome || usuario.email,
  });
  if (error) return erro(error.code === 'P0001' ? error.message : 'Não foi possível salvar a conferência.', 409);
  const aviso = body.acao === 'aprovado' ? await avisarUpgrade(supabaseAdmin, loja, body.id, true).catch(() => false) : true;
  return NextResponse.json({ aviso });
}

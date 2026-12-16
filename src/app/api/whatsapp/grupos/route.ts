import { exigirAcesso } from '@/lib/auth/servidor';
import { PAPEIS_GESTAO } from '@/lib/auth/acesso';
import { supabaseAdmin as db } from '@/integrations/supabase/server';
import { canais } from '@/lib/whatsapp/gruposLoja';
import { listarGruposWhatsAppInstancia } from '@/lib/whatsappService';

function erro(error: string, status = 400) {
  return Response.json({error}, {status});
}

async function grupos(request: Request) {
  const acesso = await exigirAcesso(request, { papeis: PAPEIS_GESTAO });
  if (!acesso.ok) return acesso.resposta;
  const u = acesso.usuario;
  const params = new URL(request.url).searchParams;
  const loja = (u.superAdmin && params.get('loja')) || u.lojaId;
  let query = db.from('lojas').select('id,nome').eq('ativo', true).order('nome');
  if (!u.superAdmin) {
    if (!loja) return erro('Conta sem loja.', 403);
    query = query.eq('id', loja);
  }
  const {data: lojas} = await query;
  const alvo = loja || lojas?.[0]?.id;
  if (!alvo || !lojas?.some(l => l.id === alvo)) return erro('Loja não disponível.', 403);
  const {data: sessoes} = await db.from('whatsapp_sessions').select('session_name,loja_id').eq('status','connected');
  // Uma instância compartilhada pode conter grupos de outras empresas.
  const bots = (sessoes || []).filter(s => u.superAdmin ||
    (s.loja_id === alvo && s.session_name === 'loja-' + alvo)).map(s => s.session_name);
  const instancia = params.get('bot') || bots[0];
  if (instancia && !bots.includes(instancia)) return erro('Instância não autorizada.',403);
  const {data: vinculos, error} = await db.from('whatsapp_grupos_loja').select('*').eq('loja_id',alvo);
  if (error) return erro('Erro ao carregar vínculos.',503);
  const canal = params.get('canal');
  const jid = params.get('jid');
  if (request.method !== 'GET' && !canais.some(c => c === canal)) return erro('Canal inválido.');
  const atual = vinculos?.find(v => v.finalidade === canal);
  if (!u.superAdmin && atual && atual.instancia !== 'loja-' + alvo) return erro('Vínculo gerenciado pela plataforma.',403);
  if (request.method === 'DELETE') {
    const {data: removido,error} = await db.rpc('desvincular_grupo',{p_loja:alvo,p_canal:canal,p_jid:jid,p_usuario:u.id});
    return error || !removido ? erro('Erro ao desvincular.') : Response.json({ok:true});
  }
  const lista = instancia ? (await listarGruposWhatsAppInstancia(alvo, instancia)).grupos : [];
  const opcoes = lista.filter(g => g.id?.endsWith('@g.us')).map(g => ({jid:g.id, nome:g.subject || g.name || g.id}));
  if (request.method === 'GET') return Response.json({lojas, alvo, bots, instancia, opcoes, vinculos, master:u.superAdmin});
  const grupo = opcoes.find(g => g.jid === jid);
  if (!grupo || !instancia) return erro('Confira o grupo e a conexão do bot.');
  const {error: falha} = await db.from('whatsapp_grupos_loja').insert({
    loja_id:alvo, finalidade:canal, instancia, jid, nome:grupo.nome, atualizado_por:u.id
  });
  return falha ? erro('Grupo ou canal já vinculado. Revise a configuração.',409) : Response.json({ok:true});
}
export { grupos as GET, grupos as POST, grupos as DELETE };

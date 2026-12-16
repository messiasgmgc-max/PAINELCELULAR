import { createClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/integrations/supabase/server';

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (typeof body?.email !== 'string' || typeof body?.senha !== 'string' ||
      !body.email.trim() || !body.senha || body.email.length > 320 || body.senha.length > 4096) {
    return Response.json({error:'Informe e-mail e senha.'}, {status:400});
  }
  // Cliente descartável por requisição. Nunca autenticar a conta no cliente admin compartilhado.
  const auth = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth:{persistSession:false, autoRefreshToken:false, detectSessionInUrl:false},
  });
  const {data, error} = await auth.auth.signInWithPassword({email:body.email.trim(), password:body.senha});
  if (error || !data.session) {
    return Response.json({error:'Confira o e-mail e a senha.'}, {status:error?.status === 429 ? 429 : 401});
  }
  const {data: perfil} = await supabaseAdmin.from('perfis').select('loja_id').eq('id',data.user.id).maybeSingle();
  if (!perfil?.loja_id) return Response.json({error:'Conta sem loja vinculada.'},{status:403});
  const {data: loja} = await supabaseAdmin.from('lojas').select('id,nome')
    .eq('id',perfil.loja_id).eq('ativo',true).maybeSingle();
  if (!loja) return Response.json({error:'Loja indisponível.'},{status:403});
  return Response.json({loja, sessao:data.session.access_token, expira:data.session.expires_at},
    {headers:{'Cache-Control':'private, no-store'}});
}

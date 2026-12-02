import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { obterUsuarioServidor } from '@/lib/auth/servidor';
import { verificarPlanoCrmLoja } from '@/lib/crm-bridge/autoProvision';
import {
  buscarLojaPorBridgeToken,
  garantirTokensLoja,
} from '@/lib/crm-bridge/lojaConfig';
import {
  headersOAuthCors,
  selarCodigoAutorizacaoMcp,
  validarRedirectUriOAuth,
} from '@/lib/crm-bridge/mcpOAuth';
import { validarSenha } from '@/lib/db/usuarios';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: headersOAuthCors(req) });
}

async function autenticarPorEmailSenha(email: string, senha: string): Promise<{ lojaId: string | null; superAdmin: boolean } | null> {
  const emailNorm = email.trim().toLowerCase();
  if (!emailNorm || !senha) return null;

  // 1) Tenta Supabase Auth (login principal do PhoneCenter ERP)
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (supabaseUrl && supabaseAnonKey) {
    try {
      const sb = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await sb.auth.signInWithPassword({
        email: emailNorm,
        password: senha,
      });
      if (!error && data?.user) {
        let { data: perfil } = await supabaseAdmin
          .from('perfis')
          .select('id, role, loja_id')
          .eq('id', data.user.id)
          .maybeSingle();
        if (!perfil) {
          ({ data: perfil } = await supabaseAdmin
            .from('perfis')
            .select('id, role, loja_id')
            .ilike('email', emailNorm)
            .maybeSingle());
        }
        const role = String(perfil?.role || '').toLowerCase();
        const superAdmin = role === 'super_admin' || emailNorm === 'messiasgmgc@gmail.com';
        return {
          lojaId: perfil?.loja_id ? String(perfil.loja_id) : null,
          superAdmin,
        };
      }
    } catch {
      // segue para fallback local
    }
  }

  // 2) Fallback: tabela usuarios
  try {
    const u = await validarSenha(emailNorm, senha);
    if (u) {
      const rec = u as unknown as Record<string, unknown>;
      const role = String(rec.role || rec.tipo || '').toLowerCase();
      return {
        lojaId: rec.loja_id ? String(rec.loja_id) : null,
        superAdmin: role === 'super_admin' || emailNorm === 'messiasgmgc@gmail.com',
      };
    }
  } catch {
    // ignora
  }

  return null;
}

/**
 * POST /api/mcp-oauth/authorize
 * Valida o login do usuário do PhoneCenter ERP (sessão ativa, email+senha ou bridge_token),
 * gera o authorization code temporário (5 min, AES-256-GCM) e devolve a URL de retorno para a IA.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const clientId = String(body.client_id || 'mcp-client').trim();
    const redirectUri = String(body.redirect_uri || '').trim();
    const state = String(body.state || '').trim();
    const codeChallenge = String(body.code_challenge || '').trim();
    const codeChallengeMethod = String(body.code_challenge_method || 'S256').trim();
    const scope = String(body.scope || 'mcp:read mcp:write').trim();
    const email = String(body.email || '').trim();
    const senha = String(body.senha || '').trim();
    const tokenManual = String(body.token || '').trim();

    if (!validarRedirectUriOAuth(redirectUri)) {
      return NextResponse.json(
        { ok: false, error: 'redirect_uri inválida ou não autorizada.' },
        { status: 400, headers: headersOAuthCors(req) }
      );
    }

    let lojaId: string | null = null;
    let bridgeToken = '';
    let superAdmin = false;

    // Caminho 1: Token direto da loja
    if (tokenManual) {
      const found = await buscarLojaPorBridgeToken(tokenManual);
      if (!found) {
        return NextResponse.json(
          { ok: false, error: 'Token MCP da loja inválido. Verifique em /crm-hub?tab=mcp.' },
          { status: 401, headers: headersOAuthCors(req) }
        );
      }
      lojaId = found.lojaId;
      bridgeToken = tokenManual;
    } else if (email && senha) {
      // Caminho 2: Login com e-mail e senha do PhoneCenter
      const authUser = await autenticarPorEmailSenha(email, senha);
      if (!authUser) {
        return NextResponse.json(
          { ok: false, error: 'E-mail ou senha inválidos no PhoneCenter.' },
          { status: 401, headers: headersOAuthCors(req) }
        );
      }
      lojaId = authUser.lojaId;
      superAdmin = authUser.superAdmin;
    } else {
      // Caminho 3: Sessão já logada no navegador
      const sessao = await obterUsuarioServidor(req);
      if (!sessao) {
        return NextResponse.json(
          { ok: false, error: 'Informe seu e-mail e senha do PhoneCenter (ou cole o token MCP).' },
          { status: 401, headers: headersOAuthCors(req) }
        );
      }
      lojaId = sessao.lojaId;
      superAdmin = sessao.superAdmin;
    }

    // Se superAdmin sem lojaId explícito, usa a primeira loja ativa
    if (!lojaId && superAdmin) {
      const { data: primeira } = await supabaseAdmin
        .from('lojas')
        .select('id')
        .eq('ativo', true)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (primeira?.id) lojaId = String(primeira.id);
    }

    if (!lojaId) {
      return NextResponse.json(
        { ok: false, error: 'Seu usuário não está vinculado a nenhuma loja ativa.' },
        { status: 403, headers: headersOAuthCors(req) }
      );
    }

    if (!superAdmin) {
      const plano = await verificarPlanoCrmLoja(lojaId);
      if (!plano.liberado) {
        return NextResponse.json(
          { ok: false, error: plano.motivo || 'O MCP PhoneCenter é exclusivo do plano Avançado.' },
          { status: 403, headers: headersOAuthCors(req) }
        );
      }
    }

    const { data: lojaRow } = await supabaseAdmin
      .from('lojas')
      .select('id, nome')
      .eq('id', lojaId)
      .maybeSingle();
    const lojaNome = String(lojaRow?.nome || 'PhoneCenter');

    if (!bridgeToken) {
      const tokens = await garantirTokensLoja(lojaId);
      bridgeToken = tokens.bridgeToken;
    }

    if (!bridgeToken) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Token isolado da loja ainda não foi inicializado no banco. Abra /crm-config e salve uma vez.',
        },
        { status: 503, headers: headersOAuthCors(req) }
      );
    }

    const code = selarCodigoAutorizacaoMcp({
      lojaId,
      lojaNome,
      bridgeToken,
      clientId,
      redirectUri,
      codeChallenge: codeChallenge || undefined,
      codeChallengeMethod: codeChallengeMethod || undefined,
      scope,
    });

    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    if (state) target.searchParams.set('state', state);

    return NextResponse.json(
      { ok: true, lojaNome, redirectTo: target.toString() },
      { status: 200, headers: headersOAuthCors(req) }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao autorizar MCP.' },
      { status: 500, headers: headersOAuthCors(req) }
    );
  }
}

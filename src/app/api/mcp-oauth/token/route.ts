import { NextRequest, NextResponse } from 'next/server';
import {
  abrirCodigoAutorizacaoMcp,
  headersOAuthCors,
  verificarPkceS256,
} from '@/lib/crm-bridge/mcpOAuth';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: headersOAuthCors(req) });
}

async function lerParametrosToken(req: NextRequest): Promise<Record<string, string>> {
  const ct = (req.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/x-www-form-urlencoded')) {
    const txt = await req.text();
    const sp = new URLSearchParams(txt);
    const out: Record<string, string> = {};
    sp.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  try {
    const json = (await req.json()) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json || {})) {
      if (v != null) out[k] = String(v);
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * POST /api/mcp-oauth/token
 * Troca o authorization_code (+ validação PKCE S256) pelo Bearer access_token isolado da loja.
 */
export async function POST(req: NextRequest) {
  const params = await lerParametrosToken(req);
  const grantType = String(params.grant_type || '').trim();
  const code = String(params.code || '').trim();
  const redirectUri = String(params.redirect_uri || '').trim();
  const codeVerifier = String(params.code_verifier || '').trim();

  if (grantType !== 'authorization_code') {
    return NextResponse.json(
      { error: 'unsupported_grant_type', error_description: 'Use grant_type=authorization_code.' },
      { status: 400, headers: headersOAuthCors(req) }
    );
  }

  const payload = abrirCodigoAutorizacaoMcp(code);
  if (!payload) {
    return NextResponse.json(
      { error: 'invalid_grant', error_description: 'Código de autorização inválido ou expirado.' },
      { status: 400, headers: headersOAuthCors(req) }
    );
  }

  if (redirectUri && payload.redirectUri !== redirectUri) {
    return NextResponse.json(
      { error: 'invalid_grant', error_description: 'redirect_uri não corresponde à autorização.' },
      { status: 400, headers: headersOAuthCors(req) }
    );
  }

  if (payload.codeChallenge) {
    const metodo = (payload.codeChallengeMethod || 'S256').toUpperCase();
    const okPkce =
      metodo === 'S256'
        ? verificarPkceS256(codeVerifier, payload.codeChallenge)
        : codeVerifier === payload.codeChallenge;
    if (!okPkce) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'Falha na verificação PKCE (code_verifier).' },
        { status: 400, headers: headersOAuthCors(req) }
      );
    }
  }

  return NextResponse.json(
    {
      access_token: payload.bridgeToken,
      token_type: 'Bearer',
      expires_in: 2592000, // 30 dias (revogável instantaneamente rotacionando bridge_token)
      scope: payload.scope || 'mcp:read mcp:write',
    },
    { status: 200, headers: headersOAuthCors(req) }
  );
}

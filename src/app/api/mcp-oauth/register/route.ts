import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { headersOAuthCors, validarRedirectUriOAuth } from '@/lib/crm-bridge/mcpOAuth';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: headersOAuthCors(req) });
}

/**
 * RFC 7591 Dynamic Client Registration (stateless) para Claude.ai, ChatGPT e clientes MCP OAuth 2.1.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
    const redirectUris = rawUris
      .map((u) => String(u || '').trim())
      .filter((u) => validarRedirectUriOAuth(u));

    if (redirectUris.length === 0) {
      return NextResponse.json(
        {
          error: 'invalid_redirect_uri',
          error_description: 'Informe ao menos uma redirect_uri HTTPS ou localhost válida.',
        },
        { status: 400, headers: headersOAuthCors(req) }
      );
    }

    const clientName = String(body.client_name || 'Cliente MCP').slice(0, 120);
    const hash = crypto
      .createHash('sha256')
      .update(`${clientName}|${redirectUris.join(',')}`)
      .digest('hex')
      .slice(0, 20);
    const clientId = `pc_mcp_${hash}`;

    return NextResponse.json(
      {
        client_id: clientId,
        client_name: clientName,
        redirect_uris: redirectUris,
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        client_id_issued_at: Math.floor(Date.now() / 1000),
      },
      { status: 201, headers: headersOAuthCors(req) }
    );
  } catch {
    return NextResponse.json(
      { error: 'invalid_client_metadata', error_description: 'Payload de registro inválido.' },
      { status: 400, headers: headersOAuthCors(req) }
    );
  }
}

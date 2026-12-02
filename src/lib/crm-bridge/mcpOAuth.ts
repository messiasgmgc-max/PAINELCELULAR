import crypto from 'crypto';
import { NextRequest } from 'next/server';

export interface McpOAuthCodePayload {
  lojaId: string;
  lojaNome: string;
  bridgeToken: string;
  clientId: string;
  redirectUri: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  scope?: string;
  exp: number;
}

function obterChaveOAuth(): Buffer {
  const segredo =
    (process.env.CRM_BRIDGE_SECRET || '').trim() ||
    (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() ||
    (process.env.EVOLUTION_API_KEY || '').trim() ||
    'phonecenter-mcp-oauth-fallback-key';
  return crypto.createHash('sha256').update(`phonecenter-mcp-oauth-v1:${segredo}`).digest();
}

export function obterOrigemPublicaMcp(req: NextRequest): string {
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.headers.get('host')?.trim();
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();

  if (host) {
    const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    const proto = forwardedProto || (isLocal ? 'http' : 'https');
    return `${proto}://${host}`;
  }

  return req.nextUrl.origin.replace(/\/+$/, '');
}

export function validarRedirectUriOAuth(uri: string): boolean {
  const raw = String(uri || '').trim();
  if (!raw || raw.length > 1000) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function selarCodigoAutorizacaoMcp(payload: Omit<McpOAuthCodePayload, 'exp'>, ttlSegundos = 300): string {
  const full: McpOAuthCodePayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSegundos,
  };
  const key = obterChaveOAuth();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(full), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `pc_code_${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function abrirCodigoAutorizacaoMcp(code: string): McpOAuthCodePayload | null {
  const raw = String(code || '').trim();
  if (!raw.startsWith('pc_code_')) return null;
  const parts = raw.slice('pc_code_'.length).split('.');
  if (parts.length !== 3) return null;

  try {
    const [ivB64, tagB64, dataB64] = parts;
    const key = obterChaveOAuth();
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const data = Buffer.from(dataB64, 'base64url');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as McpOAuthCodePayload;

    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (!parsed.lojaId || !parsed.bridgeToken || !parsed.redirectUri) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function verificarPkceS256(codeVerifier: string, codeChallenge: string): boolean {
  if (!codeVerifier || !codeChallenge) return false;
  const computed = crypto.createHash('sha256').update(codeVerifier, 'utf8').digest('base64url');
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(codeChallenge.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function gerarMetadataProtectedResource(origin: string) {
  const base = origin.replace(/\/+$/, '');
  return {
    resource: `${base}/mcp`,
    authorization_servers: [base],
    bearer_methods_supported: ['header', 'query'],
    scopes_supported: ['mcp:read', 'mcp:write'],
    resource_name: 'MCP PhoneCenter',
    resource_documentation: 'https://app.phonecenter.tech/crm-hub?tab=mcp',
  };
}

export function gerarMetadataAuthorizationServer(origin: string) {
  const base = origin.replace(/\/+$/, '');
  return {
    issuer: base,
    authorization_endpoint: `${base}/mcp-oauth/authorize`,
    token_endpoint: `${base}/api/mcp-oauth/token`,
    registration_endpoint: `${base}/api/mcp-oauth/register`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['mcp:read', 'mcp:write'],
  };
}

export function headersOAuthCors(req?: NextRequest): Record<string, string> {
  const origin = req?.headers.get('origin')?.trim();
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, MCP-Protocol-Version',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
  };
}

import { NextRequest, NextResponse } from 'next/server';
import {
  gerarMetadataAuthorizationServer,
  headersOAuthCors,
  obterOrigemPublicaMcp,
} from '@/lib/crm-bridge/mcpOAuth';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: headersOAuthCors(req) });
}

export async function GET(req: NextRequest) {
  const origin = obterOrigemPublicaMcp(req);
  return NextResponse.json(gerarMetadataAuthorizationServer(origin), {
    status: 200,
    headers: headersOAuthCors(req),
  });
}

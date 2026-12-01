import { NextRequest } from 'next/server';
import {
  handleMcpDelete,
  handleMcpGet,
  handleMcpOptions,
  handleMcpPost,
} from '@/lib/crm-bridge/mcpServer';

export const dynamic = 'force-dynamic';

/**
 * MCP Server PhoneCenter (alias legado/compatível em /api/crm-bridge/mcp).
 * Compartilha o mesmo motor Streamable HTTP do endpoint oficial /mcp (crmapi.phonecenter.tech/mcp).
 */
export async function OPTIONS(req: NextRequest) {
  return handleMcpOptions(req);
}

export async function GET(req: NextRequest) {
  return handleMcpGet(req);
}

export async function POST(req: NextRequest) {
  return handleMcpPost(req);
}

export async function DELETE(req: NextRequest) {
  return handleMcpDelete(req);
}

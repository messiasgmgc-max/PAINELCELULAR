import { NextRequest } from 'next/server';
import {
  handleMcpDelete,
  handleMcpGet,
  handleMcpOptions,
  handleMcpPost,
} from '@/lib/crm-bridge/mcpServer';

export const dynamic = 'force-dynamic';

/**
 * MCP PhoneCenter — Endpoint oficial Streamable HTTP (https://crmapi.phonecenter.tech/mcp)
 * Compatível com Claude, ChatGPT Connectors, Antigravity, Gemini, Cursor, VS Code e EvoCRM.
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

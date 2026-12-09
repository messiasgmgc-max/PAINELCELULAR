import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { extrairTokenRequest, origemPermitidaCrm } from './auth';
import {
  abrirCodigoAutorizacaoMcp,
  gerarMetadataAuthorizationServer,
  gerarMetadataProtectedResource,
  selarCodigoAutorizacaoMcp,
  validarRedirectUriOAuth,
  verificarPkceS256,
} from './mcpOAuth';
import {
  construirHeadersMcp,
  formatarSseJsonRpc,
  handleMcpDelete,
  handleMcpGet,
  handleMcpOptions,
  handleMcpPost,
  MCP_DEFAULT_PROTOCOL,
  MCP_PROMPTS,
  MCP_RESOURCES,
  MCP_TOOLS,
  negociarProtocoloMcp,
  prefereRespostaSse,
} from './mcpServer';
import { gerarGuiasConectoresMcp, montarUrlMcpComToken } from './mcpConfigSnippets';

describe('MCP PhoneCenter — Protocolo, Segurança & Conectores', () => {
  it('negocia versões de protocolo MCP suportadas e aplica fallback seguro', () => {
    assert.equal(negociarProtocoloMcp('2025-06-18'), '2025-06-18');
    assert.equal(negociarProtocoloMcp('2025-03-26'), '2025-03-26');
    assert.equal(negociarProtocoloMcp('2024-11-05'), '2024-11-05');
    assert.equal(negociarProtocoloMcp('1999-01-01'), MCP_DEFAULT_PROTOCOL);
    assert.equal(negociarProtocoloMcp(undefined), MCP_DEFAULT_PROTOCOL);
  });

  it('permite origem crmapi.phonecenter.tech e extrai token de todos os headers/query padrão de IA', () => {
    assert.equal(origemPermitidaCrm('https://crmapi.phonecenter.tech'), true);

    const rBearer = new NextRequest('https://crmapi.phonecenter.tech/mcp', {
      headers: { Authorization: 'Bearer pc_loja_token_bearer_123456' },
    });
    assert.equal(extrairTokenRequest(rBearer), 'pc_loja_token_bearer_123456');

    const rApiKey = new NextRequest('https://crmapi.phonecenter.tech/mcp', {
      headers: { 'X-API-Key': 'pc_loja_token_apikey_123456' },
    });
    assert.equal(extrairTokenRequest(rApiKey), 'pc_loja_token_apikey_123456');

    const rBridge = new NextRequest('https://crmapi.phonecenter.tech/mcp', {
      headers: { 'x-crm-bridge-token': 'pc_loja_token_bridge_123456' },
    });
    assert.equal(extrairTokenRequest(rBridge), 'pc_loja_token_bridge_123456');

    const rQuery = new NextRequest('https://crmapi.phonecenter.tech/mcp?token=pc_loja_query_123456');
    assert.equal(extrairTokenRequest(rQuery), 'pc_loja_query_123456');

    const rQueryApi = new NextRequest('https://crmapi.phonecenter.tech/mcp?api_key=pc_loja_apiq_123456');
    assert.equal(extrairTokenRequest(rQueryApi), 'pc_loja_apiq_123456');
  });

  it('expõe catálogo completo de 23 tools (ERP + CRM), 3 resources e 3 prompts com annotations válidas', () => {
    assert.equal(MCP_TOOLS.length, 23);
    assert.equal(MCP_RESOURCES.length, 3);
    assert.equal(MCP_PROMPTS.length, 3);

    const nomes = new Set(MCP_TOOLS.map((t) => t.name));
    assert.equal(nomes.size, MCP_TOOLS.length);

    for (const erpTool of [
      'emitir_notinha_venda',
      'cadastrar_aparelho_estoque',
      'atualizar_aparelho_estoque',
      'fechamento_do_dia',
      'cadastrar_cliente',
      'criar_ordem_servico',
      'consultar_fiado_atacado',
      'listar_aparelhos_emprestados',
    ]) {
      assert.ok(nomes.has(erpTool), `Tool ERP ausente: ${erpTool}`);
    }

    for (const tool of MCP_TOOLS) {
      assert.equal(typeof tool.description, 'string');
      assert.ok(tool.description.length > 20);
      assert.equal(tool.annotations.readOnlyHint, tool.category === 'consulta');
    }
  });

  it('gera headers CORS MCP expondo Mcp-Session-Id e MCP-Protocol-Version e formata SSE', () => {
    const req = new NextRequest('https://crmapi.phonecenter.tech/mcp', {
      headers: { origin: 'https://claude.ai', accept: 'text/event-stream' },
    });
    const hdrs = construirHeadersMcp(req);
    assert.equal(hdrs['Access-Control-Allow-Origin'], 'https://claude.ai');
    assert.match(hdrs['Access-Control-Expose-Headers'], /Mcp-Session-Id/);
    assert.match(hdrs['Access-Control-Allow-Headers'], /Authorization/);
    assert.equal(prefereRespostaSse(req), true);

    const reqBoth = new NextRequest('https://crmapi.phonecenter.tech/mcp', {
      headers: { accept: 'application/json, text/event-stream' },
    });
    assert.equal(prefereRespostaSse(reqBoth), false);

    const sse = formatarSseJsonRpc({ jsonrpc: '2.0', id: 1, result: {} });
    assert.equal(sse, 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{}}\n\n');
  });

  it('gera guias e JSONs válidos para Claude, ChatGPT, Antigravity, Gemini e Universal', () => {
    const guias = gerarGuiasConectoresMcp({
      endpoint: 'https://crmapi.phonecenter.tech/mcp',
      token: 'pc_loja_demo_9999999999999999',
      lojaNome: 'Lucas Imports',
    });
    assert.equal(guias.length, 5);
    assert.deepEqual(
      guias.map((g) => g.id),
      ['claude', 'chatgpt', 'antigravity', 'gemini', 'universal']
    );

    for (const guia of guias) {
      assert.equal(
        guia.urlComToken,
        'https://crmapi.phonecenter.tech/mcp?token=pc_loja_demo_9999999999999999'
      );
      if (guia.snippetLinguagem === 'json') {
        const parsed = JSON.parse(guia.snippet) as { mcpServers: { phonecenter: Record<string, unknown> } };
        assert.ok(parsed.mcpServers.phonecenter);
      }
    }

    assert.equal(
      montarUrlMcpComToken('https://crmapi.phonecenter.tech/mcp/', 'abc 123'),
      'https://crmapi.phonecenter.tech/mcp?token=abc%20123'
    );
  });

  it('responde corretamente a OPTIONS, DELETE, GET (discovery e 405 SSE) e POST JSON-RPC Streamable HTTP', async () => {
    const prevSecret = process.env.CRM_BRIDGE_SECRET;
    process.env.CRM_BRIDGE_SECRET = 'mcp_test_master_secret_1234567890';

    try {
      // OPTIONS
      const optRes = handleMcpOptions(new NextRequest('https://crmapi.phonecenter.tech/mcp'));
      assert.equal(optRes.status, 204);

      // DELETE
      const delRes = handleMcpDelete(new NextRequest('https://crmapi.phonecenter.tech/mcp'));
      assert.equal(delRes.status, 204);

      // GET SSE probe -> 405 conforme spec Streamable HTTP stateless
      const getSse = await handleMcpGet(
        new NextRequest('https://crmapi.phonecenter.tech/mcp', {
          headers: { Accept: 'text/event-stream' },
        })
      );
      assert.equal(getSse.status, 405);

      // GET discovery JSON sem token -> 200 ok com authenticated: false
      const getInfo = await handleMcpGet(
        new NextRequest('https://crmapi.phonecenter.tech/mcp', {
          headers: { Accept: 'application/json' },
        })
      );
      assert.equal(getInfo.status, 200);
      const infoJson = await getInfo.json();
      assert.equal(infoJson.ok, true);
      assert.equal(infoJson.name, 'MCP PhoneCenter');
      assert.equal(infoJson.toolsCount, 23);
      assert.equal(infoJson.authenticated, false);

      // POST sem token -> 401
      const unauth = await handleMcpPost(
        new NextRequest('https://crmapi.phonecenter.tech/mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
        })
      );
      assert.equal(unauth.status, 401);

      // POST initialize com Bearer token -> 200 + Mcp-Session-Id + protocolo negociado
      const initRes = await handleMcpPost(
        new NextRequest('https://crmapi.phonecenter.tech/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer mcp_test_master_secret_1234567890',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: { protocolVersion: '2025-06-18' },
          }),
        })
      );
      assert.equal(initRes.status, 200);
      assert.ok(initRes.headers.get('mcp-session-id'));
      assert.equal(initRes.headers.get('mcp-protocol-version'), '2025-06-18');
      const initBody = await initRes.json();
      assert.equal(initBody.result.protocolVersion, '2025-06-18');
      assert.equal(initBody.result.serverInfo.name, 'phonecenter-mcp');

      // POST notification (sem id) -> 202 Accepted vazio
      const notifRes = await handleMcpPost(
        new NextRequest('https://crmapi.phonecenter.tech/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer mcp_test_master_secret_1234567890',
          },
          body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        })
      );
      assert.equal(notifRes.status, 202);

      // POST tools/list + resources/list + prompts/list em batch JSON-RPC
      const batchRes = await handleMcpPost(
        new NextRequest('https://crmapi.phonecenter.tech/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer mcp_test_master_secret_1234567890',
          },
          body: JSON.stringify([
            { jsonrpc: '2.0', id: 10, method: 'tools/list' },
            { jsonrpc: '2.0', id: 11, method: 'resources/list' },
            { jsonrpc: '2.0', id: 12, method: 'prompts/list' },
            {
              jsonrpc: '2.0',
              id: 13,
              method: 'prompts/get',
              params: { name: 'relatorio_gerencial_loja', arguments: { dias: 7 } },
            },
          ]),
        })
      );
      assert.equal(batchRes.status, 200);
      const batchBody = await batchRes.json();
      assert.equal(batchBody.length, 4);
      assert.equal(batchBody[0].result.tools.length, 23);
      assert.equal(batchBody[1].result.resources.length, 3);
      assert.equal(batchBody[2].result.prompts.length, 3);
      assert.match(batchBody[3].result.messages[0].content.text, /7 dias/);
    } finally {
      if (prevSecret === undefined) delete process.env.CRM_BRIDGE_SECRET;
      else process.env.CRM_BRIDGE_SECRET = prevSecret;
    }
  });

  it('sela/abre authorization code AES-256-GCM, valida PKCE S256, redirect_uri e metadata OAuth 2.1', () => {
    assert.equal(validarRedirectUriOAuth('https://claude.ai/api/mcp/auth_callback'), true);
    assert.equal(validarRedirectUriOAuth('http://localhost:6274/oauth/callback'), true);
    assert.equal(validarRedirectUriOAuth('http://evil.com/cb'), false);
    assert.equal(validarRedirectUriOAuth('javascript:alert(1)'), false);

    const verifier = 'verifier_super_seguro_phonecenter_1234567890';
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    assert.equal(verificarPkceS256(verifier, challenge), true);
    assert.equal(verificarPkceS256('verifier_errado', challenge), false);

    const code = selarCodigoAutorizacaoMcp({
      lojaId: 'loja-123',
      lojaNome: 'Lucas Imports',
      bridgeToken: 'pc_loja_token_real_1234567890',
      clientId: 'pc_mcp_claude',
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.ok(code.startsWith('pc_code_'));

    const aberto = abrirCodigoAutorizacaoMcp(code);
    assert.ok(aberto);
    assert.equal(aberto.lojaId, 'loja-123');
    assert.equal(aberto.bridgeToken, 'pc_loja_token_real_1234567890');
    assert.equal(abrirCodigoAutorizacaoMcp(code + 'tampered'), null);

    const expired = selarCodigoAutorizacaoMcp(
      {
        lojaId: 'loja-123',
        lojaNome: 'Lucas Imports',
        bridgeToken: 'pc_loja_token_real_1234567890',
        clientId: 'pc_mcp_claude',
        redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      },
      -10
    );
    assert.equal(abrirCodigoAutorizacaoMcp(expired), null);

    const pr = gerarMetadataProtectedResource('https://crmapi.phonecenter.tech');
    assert.equal(pr.resource, 'https://crmapi.phonecenter.tech/mcp');
    assert.deepEqual(pr.authorization_servers, ['https://crmapi.phonecenter.tech']);

    const as = gerarMetadataAuthorizationServer('https://crmapi.phonecenter.tech');
    assert.equal(as.authorization_endpoint, 'https://crmapi.phonecenter.tech/mcp-oauth/authorize');
    assert.equal(as.token_endpoint, 'https://crmapi.phonecenter.tech/api/mcp-oauth/token');
    assert.equal(as.registration_endpoint, 'https://crmapi.phonecenter.tech/api/mcp-oauth/register');
  });
});


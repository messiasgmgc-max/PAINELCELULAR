export type McpClienteId = 'claude' | 'chatgpt' | 'antigravity' | 'gemini' | 'universal';

export interface McpConnectorGuia {
  id: McpClienteId;
  nome: string;
  subtitulo: string;
  modoAuth: string;
  passos: string[];
  snippetTitulo: string;
  snippetLinguagem: 'json' | 'bash' | 'text';
  snippet: string;
  urlComToken: string;
}

export const MCP_ENDPOINT_OFICIAL =
  (process.env.NEXT_PUBLIC_MCP_BASE_URL || 'https://crmapi.phonecenter.tech')
    .trim()
    .replace(/\/+$/, '') + '/mcp';

export function montarUrlMcpComToken(baseEndpoint: string, token: string): string {
  const limpa = baseEndpoint.trim().replace(/\/+$/, '');
  const t = token.trim() || '<SEU_TOKEN_MCP>';
  const sep = limpa.includes('?') ? '&' : '?';
  return `${limpa}${sep}token=${encodeURIComponent(t)}`;
}

export function gerarGuiasConectoresMcp(opts: {
  endpoint?: string;
  token?: string;
  lojaNome?: string;
}): McpConnectorGuia[] {
  const endpoint = (opts.endpoint || MCP_ENDPOINT_OFICIAL).trim().replace(/\/+$/, '');
  const token = (opts.token || '').trim() || '<SEU_TOKEN_MCP>';
  const urlComToken = montarUrlMcpComToken(endpoint, token);

  const claudeDesktopJson = JSON.stringify(
    {
      mcpServers: {
        phonecenter: {
          command: 'npx',
          args: [
            '-y',
            'mcp-remote',
            endpoint,
            '--header',
            `Authorization: Bearer ${token}`,
          ],
        },
      },
    },
    null,
    2
  );

  const antigravityJson = JSON.stringify(
    {
      mcpServers: {
        phonecenter: {
          serverUrl: endpoint,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  const geminiCliJson = JSON.stringify(
    {
      mcpServers: {
        phonecenter: {
          httpUrl: endpoint,
          headers: {
            Authorization: `Bearer ${token}`,
          },
          timeout: 30000,
        },
      },
    },
    null,
    2
  );

  const universalJson = JSON.stringify(
    {
      mcpServers: {
        phonecenter: {
          type: 'http',
          url: endpoint,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  const chatgptSnippet = [
    `Nome do Conector: MCP PhoneCenter${opts.lojaNome ? ` (${opts.lojaNome})` : ''}`,
    `MCP Server URL: ${endpoint}`,
    `Authentication: Bearer Token`,
    `Token: ${token}`,
    ``,
    `# Caso o conector não possua campo de Header/Bearer, use a URL direta com token:`,
    urlComToken,
  ].join('\n');

  return [
    {
      id: 'claude',
      nome: 'Claude',
      subtitulo: 'Claude.ai Conectores, Claude Desktop & Claude Code',
      modoAuth: 'URL com Token (Web) ou Bearer Header (Desktop/CLI)',
      passos: [
        'No Claude.ai (Web/Mobile): abra Configurações → Conectores → Adicionar conector personalizado.',
        'Informe Nome "MCP PhoneCenter" e cole a URL com token (ou URL oficial + Bearer Token se disponível).',
        'No Claude Code CLI: rode claude mcp add --transport http phonecenter ' +
          endpoint +
          ' --header "Authorization: Bearer ' +
          token +
          '"',
        'No Claude Desktop: adicione o JSON abaixo em claude_desktop_config.json.',
      ],
      snippetTitulo: 'claude_desktop_config.json (Claude Desktop)',
      snippetLinguagem: 'json',
      snippet: claudeDesktopJson,
      urlComToken,
    },
    {
      id: 'chatgpt',
      nome: 'ChatGPT',
      subtitulo: 'ChatGPT Conectores / Modo Desenvolvedor (MCP)',
      modoAuth: 'MCP Server URL + Bearer Token (ou URL com ?token=)',
      passos: [
        'No ChatGPT: abra Configurações → Conectores (ou Apps & Conectores → Modo Desenvolvedor).',
        'Clique em Criar Conector / Adicionar servidor MCP.',
        'Cole a URL oficial do servidor e selecione autenticação Bearer Token (ou use a URL com token).',
        'Salve e habilite o conector no chat para consultar estoque, simular trocas, ver vendas e conversas do CRM.',
      ],
      snippetTitulo: 'Parâmetros do Conector ChatGPT',
      snippetLinguagem: 'text',
      snippet: chatgptSnippet,
      urlComToken,
    },
    {
      id: 'antigravity',
      nome: 'Antigravity',
      subtitulo: 'Google Antigravity (MCP Servers / Conectores)',
      modoAuth: 'Streamable HTTP + Authorization: Bearer',
      passos: [
        'No Antigravity: abra MCP Servers → Manage MCP Servers → View raw config (mcp_config.json).',
        'Cole o bloco "phonecenter" abaixo dentro de mcpServers e salve.',
        'Clique em Refresh para carregar instantaneamente as 15 tools, resources e prompts do PhoneCenter.',
      ],
      snippetTitulo: 'mcp_config.json (Antigravity)',
      snippetLinguagem: 'json',
      snippet: antigravityJson,
      urlComToken,
    },
    {
      id: 'gemini',
      nome: 'Gemini',
      subtitulo: 'Gemini CLI, Google AI & Conectores MCP',
      modoAuth: 'Streamable HTTP (httpUrl) + Authorization: Bearer',
      passos: [
        'No Gemini CLI: edite ~/.gemini/settings.json (ou .gemini/settings.json no projeto).',
        'Cole a configuração abaixo com httpUrl e Authorization Bearer.',
        'Execute /mcp dentro do Gemini CLI para confirmar o servidor phonecenter conectado.',
      ],
      snippetTitulo: '~/.gemini/settings.json (Gemini CLI)',
      snippetLinguagem: 'json',
      snippet: geminiCliJson,
      urlComToken,
    },
    {
      id: 'universal',
      nome: 'Qualquer IA / IDE',
      subtitulo: 'Cursor, Windsurf, VS Code, n8n, EvoCRM & HTTP MCP',
      modoAuth: 'Bearer, X-API-Key, X-PhoneCenter-CRM-Key ou ?token=',
      passos: [
        'Qualquer cliente compatível com MCP Streamable HTTP (2025-06-18 / 2025-03-26 / 2024-11-05) conecta direto.',
        'Aceita autenticação por Authorization: Bearer <TOKEN>, X-API-Key, X-PhoneCenter-CRM-Key ou query ?token=.',
        'No Cursor/VS Code (.cursor/mcp.json ou .vscode/mcp.json), use o JSON abaixo.',
      ],
      snippetTitulo: 'mcp.json Universal (Cursor / VS Code / Qualquer Conector)',
      snippetLinguagem: 'json',
      snippet: universalJson,
      urlComToken,
    },
  ];
}

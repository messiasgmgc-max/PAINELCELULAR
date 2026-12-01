'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Plug,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  Zap,
  Globe,
  AlertTriangle,
} from 'lucide-react';
import {
  gerarGuiasConectoresMcp,
  MCP_ENDPOINT_OFICIAL,
  montarUrlMcpComToken,
  type McpClienteId,
} from '@/lib/crm-bridge/mcpConfigSnippets';

interface HubMcpSectionProps {
  buildHeaders: () => Promise<Record<string, string>>;
  lojaNome: string;
}

interface TesteMcpResultado {
  ok: boolean;
  latenciaMs: number;
  endpointTestado: string;
  protocolVersion?: string;
  serverName?: string;
  serverVersion?: string;
  toolsCount?: number;
  tools?: Array<{
    name: string;
    title?: string;
    description?: string;
    annotations?: { readOnlyHint?: boolean };
  }>;
  error?: string;
}

export function HubMcpSection({ buildHeaders, lojaNome }: HubMcpSectionProps) {
  const [lojaId, setLojaId] = useState('');
  const [bridgeToken, setBridgeToken] = useState('');
  const [mostrarToken, setMostrarToken] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rotacionando, setRotacionando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [clienteAtivo, setClienteAtivo] = useState<McpClienteId>('claude');
  const [usarFallbackOrigin, setUsarFallbackOrigin] = useState(false);

  const [testando, setTestando] = useState(false);
  const [testeRes, setTesteRes] = useState<TesteMcpResultado | null>(null);

  const fallbackEndpoint = useMemo(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      return `${window.location.origin}/mcp`;
    }
    return 'https://app.phonecenter.tech/mcp';
  }, []);

  const endpointSelecionado = usarFallbackOrigin ? fallbackEndpoint : MCP_ENDPOINT_OFICIAL;

  const carregarConfig = useCallback(async () => {
    setLoading(true);
    setErro(null);
    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/crm-bridge/config-loja', {
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Não foi possível carregar o token MCP da loja.');
        return;
      }
      if (data.loja?.id) setLojaId(String(data.loja.id));
      if (data.config?.bridge_token) {
        setBridgeToken(String(data.config.bridge_token));
      } else {
        setAviso(
          'Token isolado ainda não gerado no banco. Aplique a migration 20261121_phonecenter_crm_completo.sql no Supabase ou rotacione o token abaixo.'
        );
      }
    } catch {
      setErro('Erro de conexão ao consultar credenciais do MCP PhoneCenter.');
    } finally {
      setLoading(false);
    }
  }, [buildHeaders]);

  useEffect(() => {
    carregarConfig();
  }, [carregarConfig]);

  const copiar = async (id: string, texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(id);
      setTimeout(() => setCopiado(null), 1800);
    } catch {
      // ignora
    }
  };

  const rotacionarToken = async () => {
    if (!lojaId) return;
    if (
      !window.confirm(
        'Gerar um novo token MCP revoga imediatamente o token anterior em Claude, ChatGPT, Antigravity e Gemini até atualizar lá. Deseja continuar?'
      )
    ) {
      return;
    }
    setRotacionando(true);
    setErro(null);
    setAviso(null);
    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/crm-bridge/config-loja', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ loja_id: lojaId, action: 'rotacionar_bridge_token' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setErro(data.error || 'Falha ao rotacionar token MCP.');
        return;
      }
      setBridgeToken(String(data.bridge_token || ''));
      setAviso('Novo token MCP gerado! Atualize nos conectores de IA que já estavam vinculados.');
    } catch {
      setErro('Erro de rede ao rotacionar token.');
    } finally {
      setRotacionando(false);
    }
  };

  const testarConexaoMcp = async () => {
    setTestando(true);
    setTesteRes(null);
    const inicio = performance.now();
    // Testa localmente via /mcp do host atual para evitar bloqueio se DNS crmapi ainda estiver propagando
    const urlTeste = fallbackEndpoint;
    try {
      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      };
      if (bridgeToken) {
        reqHeaders.Authorization = `Bearer ${bridgeToken}`;
      } else {
        const h = await buildHeaders();
        Object.assign(reqHeaders, h);
      }

      const initRes = await fetch(urlTeste, {
        method: 'POST',
        headers: reqHeaders,
        credentials: 'include',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'phonecenter-hub-tester', version: '1.0.0' },
          },
        }),
      });
      const initJson = await initRes.json().catch(() => ({}));
      if (!initRes.ok || initJson.error) {
        setTesteRes({
          ok: false,
          latenciaMs: Math.round(performance.now() - inicio),
          endpointTestado: urlTeste,
          error: initJson?.error?.message || `HTTP ${initRes.status}`,
        });
        return;
      }

      const sessionId = initRes.headers.get('mcp-session-id');
      if (sessionId) reqHeaders['Mcp-Session-Id'] = sessionId;

      const toolsRes = await fetch(urlTeste, {
        method: 'POST',
        headers: reqHeaders,
        credentials: 'include',
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      });
      const toolsJson = await toolsRes.json().catch(() => ({}));
      const tools = Array.isArray(toolsJson?.result?.tools) ? toolsJson.result.tools : [];

      setTesteRes({
        ok: true,
        latenciaMs: Math.round(performance.now() - inicio),
        endpointTestado: urlTeste,
        protocolVersion: initJson?.result?.protocolVersion || '2025-03-26',
        serverName: initJson?.result?.serverInfo?.title || initJson?.result?.serverInfo?.name,
        serverVersion: initJson?.result?.serverInfo?.version,
        toolsCount: tools.length,
        tools,
      });
    } catch (err) {
      setTesteRes({
        ok: false,
        latenciaMs: Math.round(performance.now() - inicio),
        endpointTestado: urlTeste,
        error: err instanceof Error ? err.message : 'Falha de rede ao testar MCP.',
      });
    } finally {
      setTestando(false);
    }
  };

  const guias = useMemo(
    () =>
      gerarGuiasConectoresMcp({
        endpoint: endpointSelecionado,
        token: bridgeToken,
        lojaNome,
      }),
    [endpointSelecionado, bridgeToken, lojaNome]
  );

  const guiaAtual = guias.find((g) => g.id === clienteAtivo) || guias[0];
  const urlComToken = montarUrlMcpComToken(endpointSelecionado, bridgeToken);
  const tokenMascarado = bridgeToken
    ? `${bridgeToken.slice(0, 10)}••••••••••••••••${bridgeToken.slice(-6)}`
    : 'Token ainda não gerado';

  return (
    <div className="space-y-5">
      {/* Banner Principal MCP PhoneCenter */}
      <div className="p-5 rounded-2xl bg-gradient-to-br from-[#0f172a] via-[#0f172a] to-[#0066FF]/15 border border-[#0066FF]/40 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#0066FF]/20 text-blue-300 border border-[#0066FF]/40">
                <Plug className="w-3.5 h-3.5" /> MCP Streamable HTTP · v3.0
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                <ShieldCheck className="w-3 h-3" /> Isolado por Loja
              </span>
            </div>
            <h2 className="text-lg font-bold text-white">
              MCP PhoneCenter — Conecte sua loja ao Claude, ChatGPT, Antigravity &amp; Gemini
            </h2>
            <p className="text-xs text-slate-300 max-w-2xl">
              Vincule o estoque ao vivo, simulador de troca/maquininha, clientes 360º, IMEI, vendas,
              OS, agendamentos, propostas, Pix de reserva e conversas do CRM a qualquer IA que
              suporte conectores MCP.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={testarConexaoMcp}
              disabled={testando || loading}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-600/20"
            >
              <Zap className={`w-3.5 h-3.5 ${testando ? 'animate-pulse' : ''}`} />
              {testando ? 'Testando MCP...' : 'Testar Conexão MCP'}
            </button>
            <button
              type="button"
              onClick={carregarConfig}
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>
        </div>

        {erro && (
          <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{erro}</span>
          </div>
        )}
        {aviso && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>{aviso}</span>
          </div>
        )}

        {/* Credenciais MCP da Loja */}
        <div className="grid md:grid-cols-2 gap-3">
          {/* Endpoint URL */}
          <div className="p-3.5 rounded-xl bg-[#090d16] border border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-blue-300 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" /> Endpoint MCP Oficial
              </span>
              <button
                type="button"
                onClick={() => setUsarFallbackOrigin((v) => !v)}
                className="text-[10px] text-slate-400 hover:text-white underline"
              >
                {usarFallbackOrigin ? 'Usar crmapi.phonecenter.tech' : 'Usar URL alternativa (app)'}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 text-xs font-mono text-white bg-white/5 px-2.5 py-2 rounded-lg truncate border border-white/10">
                {endpointSelecionado}
              </code>
              <button
                type="button"
                onClick={() => copiar('endpoint', endpointSelecionado)}
                className="px-3 py-2 rounded-lg bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                {copiado === 'endpoint' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiado === 'endpoint' ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <div className="text-[11px] text-slate-400">
              URL direta com token (para conectores sem campo de Header):
              <button
                type="button"
                onClick={() => copiar('url-token', urlComToken)}
                className="ml-1.5 text-emerald-300 hover:text-emerald-200 font-semibold underline"
              >
                {copiado === 'url-token' ? '✓ URL com token copiada!' : 'Copiar URL + Token'}
              </button>
            </div>
          </div>

          {/* Token MCP */}
          <div className="p-3.5 rounded-xl bg-[#090d16] border border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" /> Token de Acesso ({lojaNome})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMostrarToken((v) => !v)}
                  className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1"
                >
                  {mostrarToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {mostrarToken ? 'Ocultar' : 'Mostrar'}
                </button>
                <button
                  type="button"
                  disabled={rotacionando || !lojaId}
                  onClick={rotacionarToken}
                  className="text-[11px] text-amber-300 hover:text-amber-200 flex items-center gap-1 disabled:opacity-50"
                >
                  <RotateCw className={`w-3 h-3 ${rotacionando ? 'animate-spin' : ''}`} />
                  Rotacionar
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 text-xs font-mono text-emerald-300 bg-white/5 px-2.5 py-2 rounded-lg truncate border border-white/10">
                {mostrarToken ? bridgeToken || '—' : tokenMascarado}
              </code>
              <button
                type="button"
                disabled={!bridgeToken}
                onClick={() => copiar('token', bridgeToken)}
                className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                {copiado === 'token' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiado === 'token' ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <div className="text-[11px] text-slate-400">
              Aceito via <code className="text-slate-300">Authorization: Bearer</code>,{' '}
              <code className="text-slate-300">X-API-Key</code>,{' '}
              <code className="text-slate-300">X-PhoneCenter-CRM-Key</code> ou{' '}
              <code className="text-slate-300">?token=</code>.
            </div>
          </div>
        </div>

        {/* Resultado do Teste ao Vivo */}
        {testeRes && (
          <div
            className={`p-3.5 rounded-xl border text-xs space-y-2 ${
              testeRes.ok
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                : 'bg-red-500/10 border-red-500/35 text-red-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span>
                {testeRes.ok
                  ? `✅ ${testeRes.serverName || 'MCP PhoneCenter'} v${testeRes.serverVersion || '3.0.0'} respondeu em ${testeRes.latenciaMs}ms!`
                  : `❌ Falha no teste MCP (${testeRes.latenciaMs}ms): ${testeRes.error}`}
              </span>
              {testeRes.ok && (
                <span className="text-[11px] font-mono bg-emerald-500/20 px-2 py-0.5 rounded-full">
                  Protocolo {testeRes.protocolVersion} · {testeRes.toolsCount} tools ativas
                </span>
              )}
            </div>
            {testeRes.ok && testeRes.tools && testeRes.tools.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {testeRes.tools.map((t) => (
                  <span
                    key={t.name}
                    className={`px-2 py-0.5 rounded-md font-mono text-[10px] border ${
                      t.annotations?.readOnlyHint
                        ? 'bg-blue-500/15 border-blue-500/30 text-blue-200'
                        : 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                    }`}
                    title={t.description}
                  >
                    {t.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Conectores Prontos por IA */}
      <div className="p-5 rounded-2xl bg-[#0f172a] border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#007BFF]" />
              Vincular em 1 Clique — Escolha sua IA
            </h3>
            <p className="text-xs text-slate-400">
              Configurações prontas já preenchidas com o endpoint e o token isolado desta loja.
            </p>
          </div>
        </div>

        {/* Abas de Clientes IA */}
        <div className="flex flex-wrap gap-2">
          {guias.map((g) => {
            const ativo = g.id === clienteAtivo;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setClienteAtivo(g.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                  ativo
                    ? 'bg-[#0066FF] border-[#007BFF] text-white shadow-md shadow-[#0066FF]/25'
                    : 'bg-[#090d16] border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                }`}
              >
                {g.nome}
              </button>
            );
          })}
        </div>

        {/* Guia do Cliente Selecionado */}
        <div className="p-4 rounded-xl bg-[#090d16] border border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-white">{guiaAtual.subtitulo}</div>
              <div className="text-[11px] text-blue-300">Autenticação: {guiaAtual.modoAuth}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copiar(`url-${guiaAtual.id}`, guiaAtual.urlComToken)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold flex items-center gap-1.5"
              >
                {copiado === `url-${guiaAtual.id}` ? (
                  <>
                    <Check className="w-3.5 h-3.5" /> URL Copiada!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copiar URL c/ Token
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => copiar(`snippet-${guiaAtual.id}`, guiaAtual.snippet)}
                className="px-3 py-1.5 rounded-lg bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold flex items-center gap-1.5"
              >
                {copiado === `snippet-${guiaAtual.id}` ? (
                  <>
                    <Check className="w-3.5 h-3.5" /> Config Copiada!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copiar Config
                  </>
                )}
              </button>
            </div>
          </div>

          <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300">
            {guiaAtual.passos.map((passo, idx) => (
              <li key={idx} className="leading-relaxed">
                {passo}
              </li>
            ))}
          </ol>

          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-slate-400">{guiaAtual.snippetTitulo}</div>
            <pre className="p-3 rounded-xl bg-black/50 border border-white/10 text-[11px] font-mono text-emerald-300 overflow-x-auto leading-relaxed">
              {guiaAtual.snippet}
            </pre>
          </div>
        </div>
      </div>

      {/* Catálogo de Tools, Resources & Prompts */}
      <div className="p-5 rounded-2xl bg-[#0f172a] border border-white/10 space-y-3">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <Wrench className="w-4 h-4 text-emerald-400" />
          Ferramentas Disponíveis no MCP PhoneCenter (15 Tools + 3 Resources + 3 Prompts)
        </h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          {[
            { name: 'consultar_estoque', tipo: 'Leitura', desc: 'Busca iPhones e aparelhos disponíveis com preço, cor, bateria e texto WhatsApp.' },
            { name: 'simular_troca_e_parcelas', tipo: 'Leitura', desc: 'Avalia aparelho usado na troca + calcula 1x–18x com taxas reais da maquininha.' },
            { name: 'consultar_cliente_garantia', tipo: 'Leitura', desc: 'Perfil 360º do cliente: compras, garantias ativas e OS por telefone/CPF/nome.' },
            { name: 'consultar_imei', tipo: 'Leitura', desc: 'Valida IMEI Luhn GSMA e consulta histórico no estoque, vendas e assistência.' },
            { name: 'resumo_ranking_vendas', tipo: 'Leitura', desc: 'Faturamento, ticket médio, top modelos e ranking por vendedor no período.' },
            { name: 'listar_vendas_recentes', tipo: 'Leitura', desc: 'Lista vendas recentes com filtro por cliente, modelo, vendedor ou período.' },
            { name: 'listar_ordens_servico', tipo: 'Leitura', desc: 'Acompanha OS da assistência técnica por status ou cliente.' },
            { name: 'listar_agendamentos', tipo: 'Leitura', desc: 'Visitas presenciais, retiradas e avaliações de troca agendadas.' },
            { name: 'listar_conversas_crm', tipo: 'Leitura', desc: 'Lista conversas abertas/pendentes no PhoneCenterCRM (WhatsApp & Instagram).' },
            { name: 'ler_mensagens_conversa_crm', tipo: 'Leitura', desc: 'Lê o histórico de mensagens de uma conversa específica do CRM.' },
            { name: 'gerar_proposta_oficial', tipo: 'Ação', desc: 'Salva proposta oficial com link público (/proposta/...) e parcelas.' },
            { name: 'gerar_pix_reserva', tipo: 'Ação', desc: 'Gera Pix de sinal de reserva (EMV / Mercado Pago / Asaas).' },
            { name: 'agendar_visita_loja', tipo: 'Ação', desc: 'Cria agendamento de visita ou retirada direto no ERP.' },
            { name: 'enviar_mensagem_crm', tipo: 'Ação', desc: 'Envia mensagem/nota privada no CRM ou direto via WhatsApp Evolution API.' },
            { name: 'transferir_para_vendedor', tipo: 'Ação', desc: 'Escala para vendedor pelo rodízio do setor + resumo no chat interno.' },
          ].map((tool) => (
            <div
              key={tool.name}
              className="p-3 rounded-xl bg-[#090d16] border border-white/10 space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <code className="text-[11px] font-bold text-white truncate">{tool.name}</code>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded font-semibold shrink-0 ${
                    tool.tipo === 'Leitura'
                      ? 'bg-blue-500/15 text-blue-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {tool.tipo}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">{tool.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Nota de Infra / Domínio crmapi.phonecenter.tech */}
      <div className="p-4 rounded-2xl bg-[#090d16] border border-white/10 text-xs text-slate-300 space-y-1.5">
        <div className="font-bold text-white flex items-center gap-1.5">
          <Globe className="w-4 h-4 text-[#007BFF]" />
          Ativação do Domínio Dedicado <code className="text-blue-300">crmapi.phonecenter.tech/mcp</code>
        </div>
        <p className="text-slate-400 leading-relaxed">
          Para responder em <code className="text-slate-200">https://crmapi.phonecenter.tech/mcp</code>,
          crie o registro DNS <code className="text-emerald-300">A crmapi → 13.140.36.50</code> e adicione{' '}
          <code className="text-emerald-300">https://crmapi.phonecenter.tech</code> nos domínios do app
          PhoneCenter no Coolify (ou aplique <code className="text-slate-200">infra/crm/traefik-crmapi-mcp.yml</code>).
          Enquanto o DNS propaga, o mesmo servidor já responde imediatamente em{' '}
          <code className="text-blue-300">{fallbackEndpoint}</code>.
        </p>
      </div>
    </div>
  );
}

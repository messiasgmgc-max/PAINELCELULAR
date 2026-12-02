'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  RotateCw,
  Wrench,
  Zap,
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
  protocolVersion?: string;
  serverName?: string;
  serverVersion?: string;
  toolsCount?: number;
  error?: string;
}

const EXEMPLOS_PERGUNTAS: Array<{ categoria: string; perguntas: string[] }> = [
  {
    categoria: 'Desempenho da equipe',
    perguntas: [
      'Qual vendedor mais vendeu esta semana?',
      'Faça um ranking dos vendedores do mês com faturamento e ticket médio.',
    ],
  },
  {
    categoria: 'Estoque & Trocas',
    perguntas: [
      'Quais iPhones 15 Pro Max tenho disponíveis no estoque agora?',
      'Simule a troca de um iPhone 13 128GB (bateria 86%) por um iPhone 16 Pro em 12x.',
    ],
  },
  {
    categoria: 'Atendimento & CRM',
    perguntas: [
      'Quais conversas estão abertas aguardando resposta no CRM?',
      'Gere uma proposta oficial com link e um Pix de reserva de R$ 200 para o cliente.',
    ],
  },
  {
    categoria: 'Clientes, Garantias & Assistência',
    perguntas: [
      'Consulte o histórico de compras, garantia e OS do cliente pelo telefone 31999999999.',
      'Quais ordens de serviço estão prontas para entrega hoje?',
    ],
  },
];

const LISTA_TOOLS = [
  { name: 'consultar_estoque', tipo: 'Leitura', desc: 'Aparelhos disponíveis, bateria, cor, preço e texto WhatsApp.' },
  { name: 'simular_troca_e_parcelas', tipo: 'Leitura', desc: 'Avaliação de troca + parcelamento real 1x–18x da maquininha.' },
  { name: 'consultar_cliente_garantia', tipo: 'Leitura', desc: 'Histórico 360º de compras, garantias ativas e OS.' },
  { name: 'consultar_imei', tipo: 'Leitura', desc: 'Validação Luhn GSMA e histórico no estoque/vendas/OS.' },
  { name: 'resumo_ranking_vendas', tipo: 'Leitura', desc: 'Faturamento, ticket médio, top modelos e ranking por vendedor.' },
  { name: 'listar_vendas_recentes', tipo: 'Leitura', desc: 'Vendas recentes filtráveis por cliente, vendedor ou período.' },
  { name: 'listar_ordens_servico', tipo: 'Leitura', desc: 'Ordens de Serviço da assistência técnica por status.' },
  { name: 'listar_agendamentos', tipo: 'Leitura', desc: 'Visitas, retiradas e avaliações agendadas na loja.' },
  { name: 'listar_conversas_crm', tipo: 'Leitura', desc: 'Conversas abertas/pendentes no CRM (WhatsApp e Instagram).' },
  { name: 'ler_mensagens_conversa_crm', tipo: 'Leitura', desc: 'Histórico de mensagens de uma conversa do CRM.' },
  { name: 'gerar_proposta_oficial', tipo: 'Ação', desc: 'Cria proposta comercial oficial com link público.' },
  { name: 'gerar_pix_reserva', tipo: 'Ação', desc: 'Gera Pix Copia e Cola / Mercado Pago / Asaas de reserva.' },
  { name: 'agendar_visita_loja', tipo: 'Ação', desc: 'Agenda visita ou retirada direto no ERP.' },
  { name: 'enviar_mensagem_crm', tipo: 'Ação', desc: 'Envia mensagem ou nota interna no CRM / WhatsApp.' },
  { name: 'transferir_para_vendedor', tipo: 'Ação', desc: 'Escala pelo rodízio do setor com resumo no chat interno.' },
];

export function HubMcpSection({ buildHeaders, lojaNome }: HubMcpSectionProps) {
  const [lojaId, setLojaId] = useState('');
  const [bridgeToken, setBridgeToken] = useState('');
  const [mostrarTokenBox, setMostrarTokenBox] = useState(false);
  const [mostrarTokenTexto, setMostrarTokenTexto] = useState(false);
  const [mostrarAvancado, setMostrarAvancado] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rotacionando, setRotacionando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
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
        'Gerar um novo token revoga o anterior em todas as IAs conectadas até atualizar. Continuar?'
      )
    ) {
      return;
    }
    setRotacionando(true);
    setErro(null);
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
        setErro(data.error || 'Falha ao gerar novo token.');
        return;
      }
      setBridgeToken(String(data.bridge_token || ''));
      setMostrarTokenBox(true);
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

      const initRes = await fetch(fallbackEndpoint, {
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
          error: initJson?.error?.message || `HTTP ${initRes.status}`,
        });
        return;
      }

      const toolsRes = await fetch(fallbackEndpoint, {
        method: 'POST',
        headers: reqHeaders,
        credentials: 'include',
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      });
      const toolsJson = await toolsRes.json().catch(() => ({}));
      const toolsCount = Array.isArray(toolsJson?.result?.tools)
        ? toolsJson.result.tools.length
        : 0;

      setTesteRes({
        ok: true,
        latenciaMs: Math.round(performance.now() - inicio),
        protocolVersion: initJson?.result?.protocolVersion || '2025-03-26',
        serverName: initJson?.result?.serverInfo?.title || 'MCP PhoneCenter',
        serverVersion: initJson?.result?.serverInfo?.version || '3.0.0',
        toolsCount,
      });
    } catch (err) {
      setTesteRes({
        ok: false,
        latenciaMs: Math.round(performance.now() - inicio),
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
    ? `${bridgeToken.slice(0, 10)}••••••••••••••${bridgeToken.slice(-6)}`
    : 'Token ainda não gerado';

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {erro && (
        <div className="p-3.5 rounded-2xl bg-red-500/15 border border-red-500/35 text-xs text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{erro}</span>
        </div>
      )}

      {/* CARD 1: Passo a Passo 1 · 2 · 3 (estilo ultra simples e limpo) */}
      <section className="p-5 sm:p-6 rounded-2xl bg-[#0f172a] border border-white/10 shadow-xl space-y-7">
        {/* PASSO 1 */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-[#0066FF]/20 text-[#3b82f6] text-xs font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <h2 className="text-[15px] font-bold text-white">
                Copie o endereço do servidor MCP
              </h2>
            </div>
            <button
              type="button"
              onClick={testarConexaoMcp}
              disabled={testando || loading}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold flex items-center gap-1"
            >
              <Zap className={`w-3 h-3 ${testando ? 'animate-pulse' : ''}`} />
              {testando ? 'Testando...' : 'Testar servidor'}
            </button>
          </div>

          <div className="pl-8 space-y-2.5">
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[#090d16] border border-white/15 text-xs sm:text-sm font-mono text-white truncate">
                {endpointSelecionado}
              </code>
              <button
                type="button"
                onClick={() => copiar('endpoint', endpointSelecionado)}
                className="px-3.5 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                {copiado === 'endpoint' ? (
                  <>
                    <Check className="w-3.5 h-3.5" /> Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copiar
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => setMostrarTokenBox((v) => !v)}
                className="text-blue-400 hover:text-blue-300 font-semibold flex items-center gap-1"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {mostrarTokenBox ? 'Ocultar opção de token' : 'Prefere token? Gerar / copiar token'}
              </button>
              <button
                type="button"
                onClick={() => setUsarFallbackOrigin((v) => !v)}
                className="text-[11px] text-slate-400 hover:text-slate-200 underline"
              >
                {usarFallbackOrigin
                  ? 'Usar crmapi.phonecenter.tech/mcp'
                  : 'Domínio ainda não propagou? Usar app.phonecenter.tech/mcp'}
              </button>
            </div>

            {/* Caixa opcional de Token (para Claude Code, Antigravity, Gemini ou agentes sem OAuth) */}
            {mostrarTokenBox && (
              <div className="p-3.5 rounded-xl bg-[#090d16] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">
                    Token isolado da loja ({lojaNome})
                  </span>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setMostrarTokenTexto((v) => !v)}
                      className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1"
                    >
                      {mostrarTokenTexto ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      {mostrarTokenTexto ? 'Ocultar' : 'Mostrar'}
                    </button>
                    <button
                      type="button"
                      onClick={rotacionarToken}
                      disabled={rotacionando || !lojaId}
                      className="text-[11px] text-amber-300 hover:text-amber-200 flex items-center gap-1 disabled:opacity-50"
                    >
                      <RotateCw className={`w-3 h-3 ${rotacionando ? 'animate-spin' : ''}`} />
                      Gerar novo
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-white/5 border border-white/10 text-xs font-mono text-emerald-300 truncate">
                    {mostrarTokenTexto ? bridgeToken || '—' : tokenMascarado}
                  </code>
                  <button
                    type="button"
                    disabled={!bridgeToken}
                    onClick={() => copiar('token', bridgeToken)}
                    className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                  >
                    {copiado === 'token' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiado === 'token' ? 'Copiado' : 'Token'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => copiar('url-token', urlComToken)}
                  className="w-full py-2 px-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 font-medium flex items-center justify-center gap-1.5"
                >
                  {copiado === 'url-token' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" /> Endereço com token copiado!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copiar endereço já com o token (?token=...)
                    </>
                  )}
                </button>
              </div>
            )}

            {testeRes && (
              <div
                className={`p-2.5 rounded-xl text-xs border ${
                  testeRes.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-red-500/10 border-red-500/30 text-red-200'
                }`}
              >
                {testeRes.ok
                  ? `✅ ${testeRes.serverName} online (${testeRes.latenciaMs}ms) · ${testeRes.toolsCount} ferramentas prontas.`
                  : `❌ Erro no teste: ${testeRes.error}`}
              </div>
            )}
          </div>
        </div>

        <hr className="border-white/10" />

        {/* PASSO 2 */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-[#0066FF]/20 text-[#3b82f6] text-xs font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <h2 className="text-[15px] font-bold text-white">
                Cole no{' '}
                {clienteAtivo === 'claude'
                  ? 'Claude'
                  : clienteAtivo === 'chatgpt'
                    ? 'ChatGPT'
                    : clienteAtivo === 'antigravity'
                      ? 'Antigravity'
                      : clienteAtivo === 'gemini'
                        ? 'Gemini'
                        : 'seu agente de IA'}
              </h2>
            </div>

            {/* Seletor rápido de IA */}
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'claude', label: 'Claude' },
                  { id: 'chatgpt', label: 'ChatGPT' },
                  { id: 'antigravity', label: 'Antigravity' },
                  { id: 'gemini', label: 'Gemini' },
                  { id: 'universal', label: 'Outro' },
                ] as Array<{ id: McpClienteId; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setClienteAtivo(item.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                    clienteAtivo === item.id
                      ? 'bg-[#0066FF] text-white'
                      : 'bg-white/5 text-slate-400 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pl-8 space-y-3 text-[13.5px] text-slate-300 leading-relaxed">
            {clienteAtivo === 'claude' && (
              <>
                <ol className="list-decimal list-outside pl-4 space-y-1.5">
                  <li>
                    Abra o <strong className="text-white">claude.ai</strong> (ou o app do Claude no
                    computador).
                  </li>
                  <li>
                    Clique no seu nome → <strong className="text-white">Configurações</strong> →{' '}
                    <strong className="text-white">Conectores</strong>.
                  </li>
                  <li>
                    Clique em <strong className="text-white">Adicionar conector personalizado</strong>.
                  </li>
                  <li>
                    Nome: <strong className="text-white">PhoneCenter</strong> · URL: o{' '}
                    <strong className="text-white">Endereço do servidor MCP</strong> do passo 1 ·{' '}
                    <strong className="text-white">Adicionar</strong> e entre com o seu login do
                    PhoneCenter.
                  </li>
                </ol>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Prefere token? Clique em &ldquo;Prefere token?&rdquo; no passo 1 e use o endereço
                  com o token no Claude Code ou em outro agente.{' '}
                  <strong className="text-slate-300">Claude Team/Enterprise:</strong> quem adiciona
                  é o administrador da conta.
                </p>
              </>
            )}

            {clienteAtivo === 'chatgpt' && (
              <>
                <ol className="list-decimal list-outside pl-4 space-y-1.5">
                  <li>
                    Abra o <strong className="text-white">chatgpt.com</strong> →{' '}
                    <strong className="text-white">Configurações</strong> →{' '}
                    <strong className="text-white">Conectores</strong> (ou Modo Desenvolvedor).
                  </li>
                  <li>
                    Clique em <strong className="text-white">Criar conector</strong> /{' '}
                    <strong className="text-white">Adicionar servidor MCP</strong>.
                  </li>
                  <li>
                    Nome: <strong className="text-white">PhoneCenter</strong> · URL: cole o{' '}
                    <strong className="text-white">Endereço do servidor MCP</strong> do passo 1.
                  </li>
                  <li>
                    Clique em <strong className="text-white">Conectar</strong> e entre com o seu
                    login do PhoneCenter (ou escolha Bearer Token com o token do passo 1).
                  </li>
                </ol>
              </>
            )}

            {(clienteAtivo === 'antigravity' ||
              clienteAtivo === 'gemini' ||
              clienteAtivo === 'universal') && (
              <div className="space-y-2.5">
                <ol className="list-decimal list-outside pl-4 space-y-1 text-xs text-slate-300">
                  {guiaAtual.passos.map((p, idx) => (
                    <li key={idx}>{p}</li>
                  ))}
                </ol>
                <div className="relative">
                  <pre className="p-3 rounded-xl bg-[#090d16] border border-white/10 text-[11px] font-mono text-emerald-300 overflow-x-auto leading-relaxed">
                    {guiaAtual.snippet}
                  </pre>
                  <button
                    type="button"
                    onClick={() => copiar(`cfg-${clienteAtivo}`, guiaAtual.snippet)}
                    className="mt-2 px-3 py-1.5 rounded-lg bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {copiado === `cfg-${clienteAtivo}` ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> JSON Copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copiar {guiaAtual.snippetTitulo}
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <hr className="border-white/10" />

        {/* PASSO 3 */}
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[#0066FF]/20 text-[#3b82f6] text-xs font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <h2 className="text-[15px] font-bold text-white">Faça a primeira pergunta</h2>
          </div>
          <p className="pl-8 text-[13.5px] text-slate-300 leading-relaxed">
            Numa conversa nova, confira no ícone de ferramentas se{' '}
            <strong className="text-white">PhoneCenter</strong> está ativado e pergunte:{' '}
            <em className="text-blue-300">
              &ldquo;Quais aparelhos tenho disponíveis no estoque hoje?&rdquo;
            </em>
          </p>
        </div>
      </section>

      {/* CARD 2: O que você pode perguntar (clique para copiar!) */}
      <section className="p-5 sm:p-6 rounded-2xl bg-[#0f172a] border border-white/10 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-white">O que você pode perguntar</h3>
          <span className="text-[11px] text-slate-400">Clique para copiar</span>
        </div>

        <div className="space-y-4">
          {EXEMPLOS_PERGUNTAS.map((grupo) => (
            <div key={grupo.categoria} className="space-y-2">
              <div className="text-xs font-bold text-slate-300">{grupo.categoria}</div>
              <div className="space-y-2">
                {grupo.perguntas.map((pergunta, idx) => {
                  const keyId = `q-${grupo.categoria}-${idx}`;
                  const isCopied = copiado === keyId;
                  return (
                    <button
                      key={keyId}
                      type="button"
                      onClick={() => copiar(keyId, pergunta)}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#090d16] hover:bg-white/[0.06] border border-white/10 hover:border-[#0066FF]/50 transition flex items-center justify-between gap-3 group"
                    >
                      <span className="text-[13px] italic text-slate-200 leading-snug">
                        &ldquo;{pergunta}&rdquo;
                      </span>
                      <span className="text-[11px] text-slate-500 group-hover:text-blue-300 shrink-0 flex items-center gap-1">
                        {isCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-300">Copiado</span>
                          </>
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* CARD 3 (Recolhível): Detalhes técnicos & 15 ferramentas */}
      <section className="rounded-2xl bg-[#0f172a] border border-white/10 overflow-hidden">
        <button
          type="button"
          onClick={() => setMostrarAvancado((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-slate-300 hover:bg-white/5 transition"
        >
          <span className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[#007BFF]" />
            Ver todas as 15 ferramentas do MCP PhoneCenter &amp; configuração técnica
          </span>
          {mostrarAvancado ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {mostrarAvancado && (
          <div className="px-5 pb-5 pt-2 border-t border-white/10 space-y-3">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={carregarConfig}
                disabled={loading}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-slate-300 flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                Recarregar credenciais
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-2 text-xs">
              {LISTA_TOOLS.map((tool) => (
                <div
                  key={tool.name}
                  className="p-2.5 rounded-xl bg-[#090d16] border border-white/10 space-y-0.5"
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
        )}
      </section>
    </div>
  );
}

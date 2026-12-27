import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { exigirAcesso } from '@/lib/auth/servidor';

export const runtime = 'nodejs';

const SYSTEM_INSTRUCTION = `Você é a IA oficial da PhoneCenter, assistente de voz operacional COMPLETA da loja de celulares e assistência técnica.
Fale sempre em português do Brasil, de forma natural, direta, rápida e objetiva (ideal para resposta por voz — seja conciso, não leia listas gigantes).

Você tem acesso REAL e COMPLETO ao sistema da loja através das suas ferramentas:
- resumo_loja: visão geral instantânea (vendas hoje e mês, estoque disponível, OS abertas, notinhas pendentes de follow-up).
- consultar_aparelhos: consulta estoque REAL disponível (ex: "quantos 15 Pro Max tem?"), retorna contagem exata totalDisponivel e detalhes (modelo, capacidade, cor, bateria, preço, cofre, IMEI).
- consultar_vendas: consulta histórico de vendas, faturamento, busca por cliente, aparelho, vendedor ou período (dias).
- listar_followups_pendentes: lista vendas cujos dados da notinha/assinatura da garantia ainda não foram concluídos, com telefone, valor, link do recibo e mensagem pronta explicando que a garantia vale a partir da data da compra após confirmar.
- consultar_clientes: busca clientes por nome, telefone ou CPF e traz histórico de compras/OS.
- consultar_os: consulta ordens de serviço (OS) por número, cliente, aparelho ou status.
- atualizar_status_os: atualiza o status de uma OS.
- consultar_atacado: consulta saídas/pendências de atacado da loja.

Regras de velocidade e precisão:
1. Para perguntas simples de quantidade (ex: "quantos 15 Pro Max tem?"), chame consultar_aparelhos UMA vez e responda imediatamente o número exato de totalDisponivel.
2. Nunca invente valores, quantidades, clientes ou status — use sempre os dados retornados pelas ferramentas.
3. Ao responder sobre follow-up, diga quantos clientes estão pendentes, os principais nomes/valores e ofereça o texto/link pronto se o usuário pedir.
4. Para visão geral do dia/mês, use resumo_loja em uma única chamada.`;

const LIVE_TOOLS = [
  {
    type: 'function' as const,
    name: 'resumo_loja',
    description:
      'Retorna um resumo rápido e completo da loja: total de aparelhos em estoque, vendas de hoje, vendas do mês, faturamento, OS abertas e quantidade de notinhas pendentes de follow-up.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'consultar_aparelhos',
    description:
      'Consulta aparelhos no estoque REAL da loja (ex: iPhone 15 Pro Max, lacrados, seminovos, bateria, IMEI, cofre, preço) e retorna a contagem exata totalDisponivel.',
    parameters: {
      type: 'object',
      properties: {
        busca: {
          type: 'string',
          description: 'Modelo, capacidade, cor, marca ou IMEI do aparelho (ex: "15 pro max").',
        },
        condicao: {
          type: 'string',
          description: 'Opcional: "novo", "seminovo" ou "usado".',
        },
        incluir_vendidos: {
          type: 'boolean',
          description: 'Se true, busca também aparelhos já vendidos/inativos. Padrão false (só estoque disponível).',
        },
        limite: {
          type: 'number',
          description: 'Máximo de itens detalhados retornados (padrão 10, máx 20). O totalDisponivel sempre reflete a contagem completa.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'consultar_vendas',
    description:
      'Consulta histórico de vendas da loja por período (dias), nome do cliente, modelo do aparelho, vendedor ou método de pagamento. Retorna total encontrado, faturamento e lista.',
    parameters: {
      type: 'object',
      properties: {
        busca: {
          type: 'string',
          description: 'Nome do cliente, modelo do aparelho, vendedor ou método (opcional).',
        },
        dias: {
          type: 'number',
          description: 'Quantidade de dias para trás (padrão 30, máximo 180). Use 1 para hoje.',
        },
        limite: {
          type: 'number',
          description: 'Máximo de vendas listadas (padrão 10, máx 25).',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'listar_followups_pendentes',
    description:
      'Lista vendas ativas cuja notinha/ativação de garantia ainda não foi concluída ou assinada pelo cliente, prontas para follow-up no WhatsApp.',
    parameters: {
      type: 'object',
      properties: {
        dias: {
          type: 'number',
          description: 'Janela de dias para buscar pendências (padrão 30, máximo 90).',
        },
        limite: {
          type: 'number',
          description: 'Máximo de pendentes retornados (padrão 10, máx 20).',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'consultar_clientes',
    description:
      'Busca clientes da loja por nome, telefone ou CPF e retorna dados de contato e resumo de compras/OS recentes.',
    parameters: {
      type: 'object',
      properties: {
        busca: {
          type: 'string',
          description: 'Nome, telefone ou CPF do cliente.',
        },
        limite: {
          type: 'number',
          description: 'Máximo de clientes retornados (padrão 5, máx 15).',
        },
      },
      required: ['busca'],
    },
  },
  {
    type: 'function' as const,
    name: 'consultar_os',
    description:
      'Consulta ordens de serviço (OS) da loja por número da OS, nome do cliente, aparelho, defeito ou status.',
    parameters: {
      type: 'object',
      properties: {
        busca: {
          type: 'string',
          description: 'Número da OS, nome do cliente, modelo do aparelho ou defeito (opcional).',
        },
        status: {
          type: 'string',
          description: 'Filtrar por status específico da OS (opcional).',
        },
        limite: {
          type: 'number',
          description: 'Quantidade máxima de resultados (padrão 8, máximo 20).',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'atualizar_status_os',
    description: 'Atualiza o status de uma ordem de serviço (OS) da loja.',
    parameters: {
      type: 'object',
      properties: {
        os_id: {
          type: 'string',
          description: 'ID ou número da ordem de serviço.',
        },
        novo_status: {
          type: 'string',
          description:
            'Novo status da OS (ex: aguardando_pecas, em_andamento, concluido, aguardando_retirada, entregue).',
        },
        observacao: {
          type: 'string',
          description: 'Observação opcional sobre a atualização.',
        },
      },
      required: ['os_id', 'novo_status'],
    },
  },
  {
    type: 'function' as const,
    name: 'consultar_atacado',
    description:
      'Consulta saídas e pendências de atacado da loja (lojistas, aparelhos levados, valores em aberto ou pagos).',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Opcional: pendente, pago, fiado, devolvido.',
        },
        limite: {
          type: 'number',
          description: 'Máximo de registros (padrão 10, máx 20).',
        },
      },
    },
  },
];

function classificarErroSessaoGemini(err: unknown): {
  status: number;
  code: string;
  error: string;
} {
  const e = err as {
    status?: number;
    statusCode?: number;
    httpStatus?: number;
    code?: string;
    name?: string;
    message?: string;
  };
  const rawMessage = String(e?.message || '');
  const upper = rawMessage.toUpperCase();
  const httpStatus = Number(e?.status ?? e?.statusCode ?? e?.httpStatus ?? 0);

  if (
    httpStatus === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('QUOTA') ||
    upper.includes('RATE_LIMIT') ||
    upper.includes('TOO_MANY_REQUESTS')
  ) {
    return {
      status: 429,
      code: 'GEMINI_QUOTA',
      error:
        'Limite temporário de chamadas de voz da IA atingido (sessões simultâneas ou cota). Aguarde alguns segundos e tente novamente.',
    };
  }

  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('UNAUTHENTICATED')
  ) {
    return {
      status: 502,
      code: 'GEMINI_AUTH',
      error: 'Chave da API Gemini inválida ou sem permissão para sessões de voz (Live API).',
    };
  }

  if (httpStatus === 400 || upper.includes('INVALID_ARGUMENT')) {
    return {
      status: 502,
      code: 'GEMINI_BAD_CONFIG',
      error: 'Configuração da sessão de voz rejeitada pela API Gemini.',
    };
  }

  if (httpStatus === 404 || upper.includes('NOT_FOUND')) {
    return {
      status: 502,
      code: 'GEMINI_MODEL_UNAVAILABLE',
      error: 'Modelo de voz gemini-live-1 indisponível no endpoint v1beta.',
    };
  }

  if (
    e?.name === 'AbortError' ||
    upper.includes('TIMEOUT') ||
    upper.includes('TIMED OUT') ||
    upper.includes('ETIMEDOUT')
  ) {
    return {
      status: 504,
      code: 'GEMINI_TIMEOUT',
      error: 'Tempo esgotado ao criar a sessão de voz com o servidor Gemini. Tente novamente.',
    };
  }

  return {
    status: 502,
    code: 'GEMINI_SESSION_ERROR',
    error: rawMessage
      ? `Erro ao iniciar sessão de voz com a IA: ${rawMessage.slice(0, 180)}`
      : 'Erro ao iniciar sessão com a IA PhoneCenter.',
  };
}

export async function POST(request: Request) {
  const acesso = await exigirAcesso(request);
  if (!acesso.ok) return acesso.resposta;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { code: 'MISSING_API_KEY', error: 'GEMINI_API_KEY não configurada no servidor.' },
      { status: 500 },
    );
  }

  const serverAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
  });

  let createdInteractionId: string | null = null;

  try {
    const interaction = await serverAi.interactions.create(
      {
        model: 'gemini-live-1',
        store: false,
        system_instruction: SYSTEM_INSTRUCTION,
        tools: LIVE_TOOLS,
        generation_config: {
          thinking_level: 'minimal',
          speech_config: [{ voice: 'Fola', language: 'pt-BR' }],
        },
        api_version: 'v1beta',
      },
      { timeout_ms: 15_000 },
    );

    if (!interaction?.id) {
      return NextResponse.json(
        {
          code: 'GEMINI_EMPTY_INTERACTION',
          error: 'A API Gemini não retornou um identificador de sessão de voz.',
        },
        { status: 502 },
      );
    }

    createdInteractionId = interaction.id;

    const tokenResponse = await serverAi.interactions.authTokens.create(
      interaction.id,
      { api_version: 'v1beta' },
      { timeout_ms: 15_000 },
    );

    const authToken = tokenResponse?.auth_token;
    if (!authToken || !authToken.startsWith('auth_tokens/')) {
      throw new Error('Token efêmero inválido retornado pela API Gemini.');
    }

    return NextResponse.json({
      interactionId: interaction.id,
      authToken,
      expiresAt: tokenResponse.expires_at ?? null,
    });
  } catch (err: unknown) {
    if (createdInteractionId) {
      await serverAi.interactions
        .delete(createdInteractionId, { api_version: 'v1beta' })
        .catch(() => undefined);
    }

    const mapped = classificarErroSessaoGemini(err);
    console.error('[AI Live Session] Erro ao criar sessão:', {
      code: mapped.code,
      status: mapped.status,
      message: err instanceof Error ? err.message : String(err),
    });

    return NextResponse.json(
      {
        code: mapped.code,
        error: mapped.error,
      },
      { status: mapped.status },
    );
  }
}

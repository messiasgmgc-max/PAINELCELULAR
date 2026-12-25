import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { exigirAcesso } from '@/lib/auth/servidor';

export const runtime = 'nodejs';

const SYSTEM_INSTRUCTION = `Você é a IA oficial da PhoneCenter, assistente de voz operacional do painel de assistência técnica e loja de celulares.
Fale sempre em português do Brasil de forma natural, objetiva, educada e concisa.
Você ajuda a equipe da loja a consultar ordens de serviço (OS), consultar aparelhos em estoque e atualizar o status de ordens de serviço.
Sempre confirme os dados principais ao responder (ex: número da OS, cliente, aparelho, status atual) e nunca invente informações que não vieram das ferramentas.`;

const LIVE_TOOLS = [
  {
    type: 'function' as const,
    name: 'consultar_os',
    description:
      'Consulta ordens de serviço (OS) da loja por número da OS, nome do cliente, status ou lista as mais recentes.',
    parameters: {
      type: 'object',
      properties: {
        busca: {
          type: 'string',
          description: 'Número da OS, nome do cliente ou modelo do aparelho (opcional).',
        },
        status: {
          type: 'string',
          description: 'Filtrar por status específico da OS (opcional).',
        },
        limite: {
          type: 'number',
          description: 'Quantidade máxima de resultados (padrão 5, máximo 10).',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'consultar_aparelhos',
    description:
      'Consulta aparelhos cadastrados no estoque da loja por modelo, marca, IMEI ou status.',
    parameters: {
      type: 'object',
      properties: {
        busca: {
          type: 'string',
          description: 'Modelo, marca ou IMEI do aparelho (opcional).',
        },
        status: {
          type: 'string',
          description: 'Status do aparelho no estoque (opcional, ex: disponivel, vendido).',
        },
        limite: {
          type: 'number',
          description: 'Quantidade máxima de resultados (padrão 5, máximo 10).',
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
            'Novo status da OS (ex: Em análise, Aguardando peça, Em reparo, Pronto, Entregue, Cancelado).',
        },
        observacao: {
          type: 'string',
          description: 'Observação opcional sobre a atualização.',
        },
      },
      required: ['os_id', 'novo_status'],
    },
  },
];

export async function POST(request: Request) {
  const acesso = await exigirAcesso(request);
  if (!acesso.ok) return acesso.resposta;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: 'GEMINI_API_KEY não configurada no servidor.' },
      { status: 500 },
    );
  }

  try {
    const serverAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
    });

    const interaction = await (serverAi as any).interactions.create({
      model: 'gemini-live-1',
      store: false,
      system_instruction: SYSTEM_INSTRUCTION,
      tools: LIVE_TOOLS,
      generation_config: {
        thinking_level: 'low',
        speech_config: [{ voice: 'Fola', language: 'pt-BR' }],
      },
      api_version: 'v1beta',
    });

    const { auth_token } = await (serverAi as any).interactions.authTokens.create(
      interaction.id,
      { api_version: 'v1beta' },
    );

    return NextResponse.json({
      interactionId: interaction.id,
      authToken: auth_token,
    });
  } catch (err: any) {
    console.error('[AI Live Session] Erro ao criar sessão:', err);
    return NextResponse.json(
      {
        error: err?.message || 'Erro ao iniciar sessão com a IA PhoneCenter.',
      },
      { status: 500 },
    );
  }
}

import { consultarEstoqueMcp } from './estoqueMcp';
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import {
  autenticarBridgeAvancado,
  resolverLojaAutorizada,
  type LojaResolvida,
} from '@/lib/crm-bridge/auth';
import { criarPropostaBridge } from '@/lib/crm-bridge/fase5';
import { criarReservaPixBridge } from '@/lib/crm-bridge/fase6';
import { consultarProcedenciaImeiBridge } from '@/lib/crm-bridge/imei';
import { obterConfigCrmLoja } from '@/lib/crm-bridge/lojaConfig';
import {
  buscarEstoqueBridge,
  formatarItemEstoqueWhatsapp,
  lookupClienteBridge,
  obterRankingVendasBridge,
  simularPropostaBridge,
} from '@/lib/crm-bridge/queries';
import { RegraRodizio, selecionarProximoAgenteRodizio } from '@/lib/crm-bridge/rodizio';
import { vendaConta } from '@/lib/vendas/situacao';
import { enviarTextoWhatsApp, formatarTelefoneWhatsApp } from '@/lib/whatsappService';
import { estaNoEstoque } from '@/lib/estoque/ciclo';
import { registrarEntradaEstoque } from '@/lib/estoque/movimentacoes';
import { notificarEntradaGrupoEntradas } from '@/lib/whatsapp/notificarEntradaEstoque';
import { obterDataHojeBrasilia } from '@/lib/whatsapp/notificarSaidaEstoque';
import {
  construirPropostaNotinha,
  emitirNotinhaVenda,
  type PropostaNotinha,
} from '@/app/api/webhook/evolution/notinhaAutomatica';
import { gerarRelatorioFechamentoDia } from '@/app/api/webhook/evolution/handlers/fechamentoDiaHandler';
import { listarAparelhosEmprestados } from '@/app/api/webhook/evolution/handlers/aparelhosEmprestadosHandler';
import { buscarExtratoLojista, buscarFiadoConsolidadoLoja } from '@/app/api/webhook/evolution/fiadoHelper';
import type { ParsedVenda } from '@/lib/vendas/parseVendaTexto';

export const MCP_SERVER_NAME = 'phonecenter-mcp';
export const MCP_SERVER_TITLE = 'MCP PhoneCenter';
export const MCP_SERVER_VERSION = '4.0.0';
export const MCP_SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;
export const MCP_DEFAULT_PROTOCOL = '2025-03-26';

export function obterUrlOficialMcp(): string {
  const base = (process.env.NEXT_PUBLIC_MCP_BASE_URL || 'https://crmapi.phonecenter.tech')
    .trim()
    .replace(/\/+$/, '');
  return `${base}/mcp`;
}

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  category: 'consulta' | 'acao';
  inputSchema: Record<string, unknown>;
  annotations: {
    title: string;
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'consultar_estoque',
    title: 'Consultar Estoque ao Vivo',
    category: 'consulta',
    description:
      'Consulta aparelhos disponíveis em tempo real no estoque da loja PhoneCenter (aceita atalhos como "15pm", "16 pro", cor, capacidade, condição e preço máximo).',
    annotations: {
      title: 'Consultar Estoque ao Vivo',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Modelo, cor ou capacidade buscada (ex: "iPhone 15 Pro Max 256GB natural").',
        },
        condicao: {
          type: 'string',
          enum: ['novo', 'seminovo', 'usado'],
          description: 'Filtra por condição do aparelho.',
        },
        max_preco: {
          type: 'number',
          description: 'Preço máximo à vista em reais (BRL).',
        },
        bateria_min: { type: 'integer', minimum: 1, maximum: 100, description: 'Saúde mínima de bateria em porcentagem.' },
        bateria_exata: { type: 'integer', minimum: 1, maximum: 100, description: 'Saúde exata de bateria em porcentagem.' },
        limit: {
          type: 'number',
          description: 'Quantidade máxima de itens (padrão 15, máx. 50).',
        },
      },
    },
  },
  {
    name: 'simular_troca_e_parcelas',
    title: 'Simular Troca e Parcelamento',
    category: 'consulta',
    description:
      'Avalia um iPhone usado na troca e calcula o saldo restante + parcelamento real com as taxas da maquininha da loja, gerando orçamento pronto para WhatsApp.',
    annotations: {
      title: 'Simular Troca e Parcelamento',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['valor_aparelho'],
      properties: {
        modelo_novo: { type: 'string', description: 'Nome do aparelho desejado pelo cliente.' },
        valor_aparelho: { type: 'number', description: 'Preço à vista do aparelho desejado (BRL).' },
        entrada_pix: { type: 'number', description: 'Entrada em dinheiro/Pix (opcional).' },
        valor_troca_manual: { type: 'number', description: 'Valor manual de troca se já combinado.' },
        troca_modelo: { type: 'string', description: 'Modelo do iPhone usado na troca (ex: "iPhone 13").' },
        troca_capacidade: { type: 'string', description: 'Capacidade do usado (ex: "128GB").' },
        troca_bateria: { type: 'number', description: 'Saúde da bateria % (ex: 86).' },
        troca_tela: {
          type: 'string',
          enum: ['original_impecavel', 'riscos_leves', 'trocada_compativel', 'trincada_quebrada'],
        },
        troca_carcaca: {
          type: 'string',
          enum: ['impecavel', 'marcas_leves', 'amassados_arranhaos', 'trincada_quebrada'],
        },
        troca_face_id: { type: 'boolean' },
      },
    },
  },
  {
    name: 'consultar_cliente_garantia',
    title: 'Consultar Cliente 360º & Garantia',
    category: 'consulta',
    description:
      'Consulta cadastro do cliente, histórico de compras, garantias ativas e ordens de serviço (OS) no PhoneCenter ERP por telefone, CPF ou nome.',
    annotations: {
      title: 'Consultar Cliente 360º & Garantia',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        telefone: { type: 'string', description: 'Telefone/WhatsApp do cliente.' },
        cpf: { type: 'string', description: 'CPF do cliente.' },
        nome: { type: 'string', description: 'Nome do cliente.' },
      },
    },
  },
  {
    name: 'consultar_imei',
    title: 'Validar e Consultar IMEI',
    category: 'consulta',
    description:
      'Valida dígito verificador Luhn GSMA de um IMEI de 15 dígitos e busca procedência, histórico no estoque, vendas e ordens de serviço na loja.',
    annotations: {
      title: 'Validar e Consultar IMEI',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['imei'],
      properties: {
        imei: { type: 'string', description: 'Número IMEI de 15 dígitos (com ou sem traços).' },
      },
    },
  },
  {
    name: 'resumo_ranking_vendas',
    title: 'Resumo & Ranking de Vendas',
    category: 'consulta',
    description:
      'Retorna resumo de vendas, faturamento total, ticket médio, top modelos vendidos e ranking por vendedor do PhoneCenter ERP para o período informado.',
    annotations: {
      title: 'Resumo & Ranking de Vendas',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        dias: { type: 'number', description: 'Período em dias (padrão 30, máx. 365).' },
      },
    },
  },
  {
    name: 'listar_vendas_recentes',
    title: 'Listar Vendas Recentes',
    category: 'consulta',
    description:
      'Lista as vendas recentes da loja (cliente, aparelho, valor, forma de pagamento, vendedor e data) com filtro opcional por dias ou texto.',
    annotations: {
      title: 'Listar Vendas Recentes',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        dias: { type: 'number', description: 'Janela em dias (padrão 15, máx. 180).' },
        busca: { type: 'string', description: 'Filtra por nome do cliente, modelo ou vendedor.' },
        limit: { type: 'number', description: 'Máximo de registros (padrão 20, máx. 50).' },
      },
    },
  },
  {
    name: 'listar_ordens_servico',
    title: 'Listar Ordens de Serviço (OS)',
    category: 'consulta',
    description:
      'Consulta ordens de serviço da assistência técnica da loja com filtro por status ou termo de busca (cliente, modelo, defeito, número OS).',
    annotations: {
      title: 'Listar Ordens de Serviço (OS)',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Filtra por status (ex: aberta, em_andamento, aguardando_peca, pronta, entregue).',
        },
        busca: { type: 'string', description: 'Busca por cliente, aparelho, defeito ou número da OS.' },
        limit: { type: 'number', description: 'Máximo de OS retornadas (padrão 20, máx. 50).' },
      },
    },
  },
  {
    name: 'listar_agendamentos',
    title: 'Listar Agendamentos da Loja',
    category: 'consulta',
    description:
      'Lista visitas presenciais, retiradas de aparelho e avaliações de troca agendadas na loja.',
    annotations: {
      title: 'Listar Agendamentos da Loja',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'Filtra por status (ex: agendado, concluido, cancelado).' },
        limit: { type: 'number', description: 'Máximo de agendamentos (padrão 20, máx. 50).' },
      },
    },
  },
  {
    name: 'listar_conversas_crm',
    title: 'Listar Conversas do CRM',
    category: 'consulta',
    description:
      'Lista conversas e atendimentos ativos do PhoneCenterCRM (WhatsApp, Instagram, etc.) com contato, status, última mensagem e canal.',
    annotations: {
      title: 'Listar Conversas do CRM',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['open', 'resolved', 'pending', 'all'],
          description: 'Status das conversas no CRM (padrão: open).',
        },
        limit: { type: 'number', description: 'Quantidade máxima de conversas (padrão 15, máx. 40).' },
      },
    },
  },
  {
    name: 'ler_mensagens_conversa_crm',
    title: 'Ler Mensagens de Conversa do CRM',
    category: 'consulta',
    description:
      'Lê o histórico recente de mensagens de uma conversa específica do PhoneCenterCRM pelo conversation_id.',
    annotations: {
      title: 'Ler Mensagens de Conversa do CRM',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    inputSchema: {
      type: 'object',
      required: ['conversation_id'],
      properties: {
        conversation_id: { type: 'string', description: 'ID numérico ou UUID da conversa no CRM.' },
        limit: { type: 'number', description: 'Últimas N mensagens (padrão 20, máx. 50).' },
      },
    },
  },
  {
    name: 'gerar_proposta_oficial',
    title: 'Gerar Proposta Comercial Oficial',
    category: 'acao',
    description:
      'Gera uma proposta comercial oficial salva no banco com link público para o cliente visualizar parcelas e confirmar o aceite.',
    annotations: {
      title: 'Gerar Proposta Comercial Oficial',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['modelo_novo', 'valor_aparelho'],
      properties: {
        cliente_nome: { type: 'string', description: 'Nome do cliente.' },
        cliente_telefone: { type: 'string', description: 'WhatsApp/telefone do cliente.' },
        modelo_novo: { type: 'string', description: 'Modelo desejado.' },
        valor_aparelho: { type: 'number', description: 'Valor à vista do aparelho (BRL).' },
        entrada_pix: { type: 'number', description: 'Entrada Pix (BRL).' },
        troca_modelo: { type: 'string', description: 'Modelo do iPhone usado na troca.' },
        troca_capacidade: { type: 'string', description: 'Capacidade do usado.' },
      },
    },
  },
  {
    name: 'gerar_pix_reserva',
    title: 'Gerar Pix de Sinal/Reserva',
    category: 'acao',
    description:
      'Gera cobrança de sinal de reserva Pix (Copia e Cola / link Mercado Pago ou Asaas) quando o cliente pedir para segurar ou reservar o aparelho.',
    annotations: {
      title: 'Gerar Pix de Sinal/Reserva',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: 'object',
      required: ['aparelho_modelo', 'valor_sinal'],
      properties: {
        aparelho_id: { type: 'string', description: 'UUID do aparelho no estoque (se conhecido).' },
        aparelho_modelo: { type: 'string', description: 'Nome/capacidade/cor do aparelho.' },
        valor_sinal: { type: 'number', description: 'Valor do sinal de reserva em BRL (ex: 200).' },
        cliente_nome: { type: 'string', description: 'Nome do cliente.' },
        cliente_telefone: { type: 'string', description: 'Telefone do cliente.' },
      },
    },
  },
  {
    name: 'agendar_visita_loja',
    title: 'Agendar Visita na Loja',
    category: 'acao',
    description:
      'Agenda visita presencial na loja, retirada de aparelho ou avaliação presencial de troca no sistema PhoneCenter ERP.',
    annotations: {
      title: 'Agendar Visita na Loja',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['cliente_nome', 'data_hora'],
      properties: {
        cliente_nome: { type: 'string', description: 'Nome do cliente.' },
        telefone: { type: 'string', description: 'WhatsApp do cliente.' },
        data_hora: { type: 'string', description: 'Data e hora ISO ou DD/MM/AAAA HH:MM.' },
        interesse: { type: 'string', description: 'Ex: Retirar iPhone 15 Pro / Avaliar troca.' },
      },
    },
  },
  {
    name: 'enviar_mensagem_crm',
    title: 'Enviar Mensagem no CRM / WhatsApp',
    category: 'acao',
    description:
      'Envia uma mensagem (ou nota privada interna) diretamente em uma conversa do PhoneCenterCRM pelo conversation_id, ou via WhatsApp (Evolution API) informando telefone.',
    annotations: {
      title: 'Enviar Mensagem no CRM / WhatsApp',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: 'object',
      required: ['texto'],
      properties: {
        conversation_id: { type: 'string', description: 'ID da conversa no CRM (preferencial).' },
        telefone: { type: 'string', description: 'WhatsApp com DDD/DDI para envio direto via Evolution API.' },
        texto: { type: 'string', description: 'Conteúdo da mensagem a enviar.' },
        nota_privada: {
          type: 'boolean',
          description: 'Se true, envia como nota interna visível apenas para a equipe no CRM.',
        },
      },
    },
  },
  {
    name: 'transferir_para_vendedor',
    title: 'Transferir para Vendedor (Rodízio)',
    category: 'acao',
    description:
      'Transfere o atendimento para um vendedor humano usando o rodízio do setor e registra o resumo estruturado no chat interno da equipe.',
    annotations: {
      title: 'Transferir para Vendedor (Rodízio)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['resumo_atendimento'],
      properties: {
        setor: {
          type: 'string',
          description: 'Setor destino (Vendas, Troca/Upgrade, Assistência/Garantia, Atacado, Financeiro).',
        },
        cliente_nome: { type: 'string' },
        telefone: { type: 'string' },
        resumo_atendimento: { type: 'string', description: 'Resumo objetivo do que o cliente quer.' },
      },
    },
  },
  {
    name: 'emitir_notinha_venda',
    title: 'Emitir Notinha / Venda Real (ERP)',
    category: 'acao',
    description:
      'Registra uma venda real no PhoneCenter ERP com baixa automática no estoque (ou adição direta se o IMEI válido ainda não estiver cadastrado), gera garantia e link do Recibo Digital PDF. Suporta múltiplos itens e Upgrade (troca) documentado na nota SEM dar entrada no estoque por padrão.',
    annotations: {
      title: 'Emitir Notinha / Venda Real (ERP)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: 'object',
      required: ['cliente_nome', 'modelo', 'valor_total'],
      properties: {
        cliente_nome: { type: 'string', description: 'Nome completo do cliente.' },
        cliente_cpf: { type: 'string', description: 'CPF ou CNPJ do cliente (opcional).' },
        cliente_telefone: { type: 'string', description: 'WhatsApp/telefone do cliente (ex: 31999998888).' },
        cliente_email: { type: 'string', description: 'E-mail do cliente (opcional).' },
        cliente_endereco: { type: 'string', description: 'Endereço de entrega completo (opcional).' },
        modelo: { type: 'string', description: 'Modelo principal vendido (ex: iPhone 17 Pro Max, iPhone 18 Pro Max).' },
        capacidade: { type: 'string', description: 'Capacidade (ex: 128GB, 256GB, 512GB).' },
        cor: { type: 'string', description: 'Cor do aparelho (ex: Preto, Azul, Bordô, Laranja).' },
        imei: { type: 'string', description: 'IMEI completo (15 dígitos) ou final do IMEI / Serial.' },
        bateria: { type: 'number', description: 'Saúde da bateria em % para seminovos (ex: 91).' },
        condicao: { type: 'string', enum: ['novo', 'seminovo'], description: 'Condição do aparelho (padrão: novo se sem bateria < 100%).' },
        itens_extras: {
          type: 'array',
          description: 'Itens adicionais na mesma venda (ex: AirPods Pro 3, fonte, película ou segundo aparelho).',
          items: {
            type: 'object',
            required: ['modelo'],
            properties: {
              modelo: { type: 'string' },
              capacidade: { type: 'string' },
              cor: { type: 'string' },
              imei: { type: 'string' },
              valor: { type: 'number' },
            },
          },
        },
        valor_total: { type: 'number', description: 'Valor total da venda em reais (ex: 7250).' },
        forma_pagamento: {
          type: 'string',
          enum: ['pix', 'cartao_credito', 'cartao_debito', 'dinheiro'],
          description: 'Forma de pagamento principal (padrão: pix).',
        },
        data_venda: { type: 'string', description: 'Data da compra opcional (DD/MM/AAAA ou YYYY-MM-DD; padrão: hoje).' },
        upgrade_modelo: { type: 'string', description: 'Modelo do aparelho dado como troca/upgrade (opcional).' },
        upgrade_capacidade: { type: 'string', description: 'Capacidade do aparelho de upgrade (ex: 256GB).' },
        upgrade_cor: { type: 'string', description: 'Cor do aparelho de upgrade.' },
        upgrade_imei: { type: 'string', description: 'IMEI/Serial do aparelho de upgrade (opcional).' },
        upgrade_valor: { type: 'number', description: 'Valor abatido do upgrade em reais (opcional).' },
        upgrade_observacoes: { type: 'string', description: 'Estado/observações do upgrade (ex: tela trincada, 91% bateria).' },
        pular_entrada_upgrade_estoque: {
          type: 'boolean',
          description: 'Se true (PADRÃO), documenta o upgrade na nota/descrição SEM cadastrar/dar entrada no estoque.',
        },
        enviar_whatsapp_cliente: {
          type: 'boolean',
          description: 'Se true e cliente_telefone informado, envia o link do Recibo Digital no WhatsApp do cliente.',
        },
        vendedor: { type: 'string', description: 'Nome do vendedor (opcional).' },
      },
    },
  },
  {
    name: 'cadastrar_aparelho_estoque',
    title: 'Cadastrar Aparelho no Estoque (ERP)',
    category: 'acao',
    description:
      'Cadastra e dá entrada de um novo aparelho ou acessório no estoque real do PhoneCenter ERP com registro de movimentação.',
    annotations: {
      title: 'Cadastrar Aparelho no Estoque (ERP)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['modelo'],
      properties: {
        modelo: { type: 'string', description: 'Modelo do aparelho (ex: iPhone 16 Pro Max).' },
        marca: { type: 'string', description: 'Marca (padrão: Apple para iPhone/iPad/MacBook/AirPods).' },
        capacidade: { type: 'string', description: 'Armazenamento (ex: 128GB, 256GB).' },
        cor: { type: 'string', description: 'Cor do aparelho.' },
        imei: { type: 'string', description: 'IMEI ou número de série.' },
        saude_bateria: { type: 'number', description: 'Saúde da bateria em % (ex: 100, 92).' },
        custo: { type: 'number', description: 'Preço de custo em reais.' },
        preco: { type: 'number', description: 'Preço de venda em reais.' },
        condicao: { type: 'string', enum: ['novo', 'seminovo'], description: 'Condição (padrão: seminovo).' },
        categoria: { type: 'string', enum: ['aparelho', 'acessorio'], description: 'Categoria (padrão: aparelho).' },
        observacoes: { type: 'string', description: 'Observações ou detalhes do estado do aparelho.' },
        origem_app: {
          type: 'string',
          description: 'Nome do aplicativo de origem exibido entre parênteses apenas no grupo do WhatsApp (padrão: App Phone Center Tools).',
        },
        usuario_nome: {
          type: 'string',
          description: 'Nome do operador/técnico que cadastrou o aparelho (opcional).',
        },
      },
    },
  },
  {
    name: 'atualizar_aparelho_estoque',
    title: 'Atualizar Aparelho no Estoque (ERP)',
    category: 'acao',
    description:
      'Atualiza preço, custo, bateria, cor, capacidade, observações ou status (disponivel, manutencao, reservado, baixa) de um aparelho localizado por IMEI ou ID.',
    annotations: {
      title: 'Atualizar Aparelho no Estoque (ERP)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['imei_ou_id'],
      properties: {
        imei_ou_id: { type: 'string', description: 'ID do aparelho, IMEI completo ou últimos 4+ dígitos do IMEI.' },
        preco: { type: 'number', description: 'Novo preço de venda.' },
        custo: { type: 'number', description: 'Novo custo.' },
        saude_bateria: { type: 'number', description: 'Nova saúde da bateria (%).' },
        cor: { type: 'string' },
        capacidade: { type: 'string' },
        observacoes: { type: 'string' },
        status: {
          type: 'string',
          enum: ['disponivel', 'manutencao', 'reservado', 'baixa'],
          description: 'Novo status do aparelho no estoque.',
        },
      },
    },
  },
  {
    name: 'fechamento_do_dia',
    title: 'Fechamento do Dia (ERP)',
    category: 'consulta',
    description:
      'Gera o relatório consolidado de fechamento do dia da loja PhoneCenter (entradas, vendas varejo, atacado, pendentes R$ 0,00 e estoque ativo).',
    annotations: {
      title: 'Fechamento do Dia (ERP)',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        data: {
          type: 'string',
          description: 'Data desejada: "hoje", "ontem", "DD/MM" ou "DD/MM/AAAA" (padrão: hoje).',
        },
      },
    },
  },
  {
    name: 'cadastrar_cliente',
    title: 'Cadastrar ou Atualizar Cliente (ERP)',
    category: 'acao',
    description:
      'Cadastra um novo cliente ou atualiza os dados de contato de um cliente existente (busca por CPF, telefone ou nome).',
    annotations: {
      title: 'Cadastrar ou Atualizar Cliente (ERP)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['nome'],
      properties: {
        nome: { type: 'string', description: 'Nome completo do cliente.' },
        cpf: { type: 'string', description: 'CPF ou CNPJ.' },
        telefone: { type: 'string', description: 'Telefone / WhatsApp.' },
        email: { type: 'string', description: 'E-mail.' },
        endereco: { type: 'string', description: 'Endereço completo.' },
      },
    },
  },
  {
    name: 'criar_ordem_servico',
    title: 'Abrir Ordem de Serviço / OS (ERP)',
    category: 'acao',
    description:
      'Cria uma nova Ordem de Serviço (OS) na assistência técnica da loja PhoneCenter.',
    annotations: {
      title: 'Abrir Ordem de Serviço / OS (ERP)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['cliente_nome', 'aparelho_modelo', 'defeito'],
      properties: {
        cliente_nome: { type: 'string', description: 'Nome do cliente.' },
        aparelho_modelo: { type: 'string', description: 'Modelo do aparelho (ex: iPhone 14 Pro Max).' },
        defeito: { type: 'string', description: 'Descrição do defeito relatado.' },
        valor_mao_de_obra: { type: 'number', description: 'Valor estimado da mão de obra/reparo.' },
        tecnico: { type: 'string', description: 'Nome do técnico responsável (opcional).' },
        observacoes: { type: 'string', description: 'Observações adicionais (IMEI, senha, acessórios deixados).' },
      },
    },
  },
  {
    name: 'consultar_fiado_atacado',
    title: 'Consultar Fiado / Atacado (ERP)',
    category: 'consulta',
    description:
      'Consulta o saldo devedor consolidado de lojistas de atacado/fiado ou o extrato detalhado de um lojista específico.',
    annotations: {
      title: 'Consultar Fiado / Atacado (ERP)',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        lojista: {
          type: 'string',
          description: 'Nome do lojista para extrato detalhado (deixe vazio para listar todos os saldos devedores).',
        },
      },
    },
  },
  {
    name: 'listar_aparelhos_emprestados',
    title: 'Listar Aparelhos Emprestados (ERP)',
    category: 'consulta',
    description:
      'Lista todos os aparelhos atualmente emprestados pela loja com destinatário, data e IMEI.',
    annotations: {
      title: 'Listar Aparelhos Emprestados (ERP)',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

export const MCP_RESOURCES = [
  {
    uri: 'phonecenter://loja/resumo',
    name: 'Resumo Executivo da Loja',
    description: 'Snapshot em tempo real de estoque disponível, vendas nos últimos 30 dias e agendamentos.',
    mimeType: 'application/json',
  },
  {
    uri: 'phonecenter://estoque/disponivel',
    name: 'Estoque Disponível',
    description: 'Lista completa de aparelhos disponíveis à pronta entrega (excluindo reservados).',
    mimeType: 'application/json',
  },
  {
    uri: 'phonecenter://taxas/maquininha',
    name: 'Taxas de Parcelamento da Maquininha',
    description: 'Tabela real de taxas 1x a 18x cadastrada no PhoneCenter ERP da loja.',
    mimeType: 'application/json',
  },
];

export const MCP_PROMPTS = [
  {
    name: 'atendimento_cliente_iphone',
    description: 'Roteiro completo para atender um cliente interessado em comprar ou trocar iPhone usando dados reais do estoque.',
    arguments: [
      { name: 'modelo_desejado', description: 'Ex: iPhone 15 Pro 256GB', required: true },
      { name: 'aparelho_troca', description: 'Ex: iPhone 13 128GB bateria 88%', required: false },
    ],
  },
  {
    name: 'relatorio_gerencial_loja',
    description: 'Gera um relatório gerencial executivo com faturamento, ranking de vendedores, estoque parado e OS abertas.',
    arguments: [
      { name: 'dias', description: 'Período em dias (ex: 7 ou 30)', required: false },
    ],
  },
  {
    name: 'orcamento_troca_whatsapp',
    description: 'Monta uma mensagem pronta de orçamento de troca com parcelamento em 12x para enviar no WhatsApp do cliente.',
    arguments: [
      { name: 'modelo_novo', description: 'Modelo novo desejado', required: true },
      { name: 'modelo_usado', description: 'Modelo usado do cliente', required: true },
    ],
  },
];

export function negociarProtocoloMcp(solicitado?: unknown): string {
  const s = typeof solicitado === 'string' ? solicitado.trim() : '';
  if ((MCP_SUPPORTED_PROTOCOLS as readonly string[]).includes(s)) {
    return s;
  }
  return MCP_DEFAULT_PROTOCOL;
}

export function construirHeadersMcp(
  req?: NextRequest,
  extra?: Record<string, string>
): Record<string, string> {
  const origin = req?.headers.get('origin')?.trim();
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Accept, Authorization, X-API-Key, X-PhoneCenter-CRM-Key, x-crm-bridge-token, x-phonecenter-loja-id, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id, MCP-Protocol-Version',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Vary: 'Origin, Accept',
    ...(extra || {}),
  };
}

export function formatarSseJsonRpc(payload: unknown): string {
  return `event: message\ndata: ${JSON.stringify(payload)}\n\n`;
}

export function prefereRespostaSse(req: NextRequest): boolean {
  const accept = (req.headers.get('accept') || '').toLowerCase();
  return accept.includes('text/event-stream') && !accept.includes('application/json');
}

function parseDataAgendamento(raw: string): string {
  const s = String(raw || '').trim();
  const iso = new Date(s);
  if (!Number.isNaN(iso.getTime())) return iso.toISOString();
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?:\s+(\d{1,2}):(\d{2}))?/);
  if (m) {
    const ano = m[3]
      ? Number(m[3].length === 2 ? `20${m[3]}` : m[3])
      : new Date().getFullYear();
    const d = new Date(ano, Number(m[2]) - 1, Number(m[1]), Number(m[4] || 14), Number(m[5] || 0));
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return new Date(Date.now() + 24 * 3600 * 1000).toISOString();
}

async function chamarEvoCrmLoja(
  lojaId: string,
  path: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: unknown; error?: string }> {
  const { config: cfgLoja } = await obterConfigCrmLoja(lojaId);
  const apiUrl = (
    cfgLoja.crm_api_url ||
    process.env.CRM_EVO_API_URL ||
    'https://api-crm.phonecenter.tech'
  ).replace(/\/+$/, '');
  const accessToken = (cfgLoja.crm_access_token || process.env.CRM_EVO_ACCESS_TOKEN || '').trim();

  if (!accessToken) {
    return {
      ok: false,
      status: 400,
      data: null,
      error:
        'Access Token do CRM não configurado para esta loja. Preencha "Access Token do CRM" em /crm-config.',
    };
  }

  try {
    const res = await fetch(`${apiUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        api_access_token: accessToken,
        ...(init.headers || {}),
      },
      cache: 'no-store',
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text.slice(0, 400) };
    }
    return { ok: res.ok, status: res.status, data: json };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      data: null,
      error: err instanceof Error ? err.message : 'Erro de conexão com a API do CRM.',
    };
  }
}

function extrairListaEvo(raw: unknown): Array<Record<string, unknown>> {
  const obj = (raw || {}) as Record<string, unknown>;
  const dataObj = (obj.data || {}) as Record<string, unknown>;
  const payload = dataObj.payload || obj.payload || obj.data || [];
  return Array.isArray(payload) ? (payload as Array<Record<string, unknown>>) : [];
}

async function executarToolMcp(
  toolName: string,
  args: Record<string, unknown>,
  loja: LojaResolvida,
  req: NextRequest
): Promise<unknown> {
  if (toolName === 'consultar_estoque') {
    const limit = Math.min(Math.max(Number(args.limit) || 15, 1), 50);
    const disponiveis = await consultarEstoqueMcp(loja.id, args, limit);
    return {
      loja: loja.nome,
      total: disponiveis.length,
      itens: disponiveis.map((it) => ({
        ...it,
        textoWhatsapp: formatarItemEstoqueWhatsapp(it, loja.nome),
      })),
    };
  }

  if (toolName === 'simular_troca_e_parcelas') {
    return simularPropostaBridge(loja.id, {
      nomeLoja: loja.nome,
      modeloNovo: args.modelo_novo ? String(args.modelo_novo) : undefined,
      valorAparelho: Number(args.valor_aparelho || 0),
      entradaPix: args.entrada_pix != null ? Number(args.entrada_pix) : 0,
      valorTrocaManual:
        args.valor_troca_manual != null ? Number(args.valor_troca_manual) : undefined,
      troca: args.troca_modelo
        ? {
            modelo: String(args.troca_modelo),
            capacidade: String(args.troca_capacidade || '128GB'),
            condicoes: {
              bateriaPercentual: args.troca_bateria != null ? Number(args.troca_bateria) : 86,
              estadoTela: (args.troca_tela as 'original_impecavel') || 'original_impecavel',
              estadoCarcaca: (args.troca_carcaca as 'impecavel') || 'impecavel',
              faceIdFunciona: args.troca_face_id !== false,
            },
          }
        : undefined,
    });
  }

  if (toolName === 'consultar_cliente_garantia') {
    return lookupClienteBridge(loja.id, {
      telefone: args.telefone ? String(args.telefone) : undefined,
      cpf: args.cpf ? String(args.cpf) : undefined,
      nome: args.nome ? String(args.nome) : undefined,
    });
  }

  if (toolName === 'consultar_imei') {
    const imei = String(args.imei || '').trim();
    if (!imei) throw new Error('Informe o número do IMEI para consulta.');
    return consultarProcedenciaImeiBridge(loja.id, imei);
  }

  if (toolName === 'resumo_ranking_vendas') {
    return obterRankingVendasBridge(loja.id, args.dias != null ? Number(args.dias) : 30);
  }

  if (toolName === 'listar_vendas_recentes') {
    const dias = Math.min(Math.max(Number(args.dias) || 15, 1), 180);
    const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
    const busca = String(args.busca || '').trim().toLowerCase();
    const desde = new Date(Date.now() - dias * 86400 * 1000).toISOString();

    const { data, error } = await supabaseAdmin
      .from('vendas')
      .select('id, clienteNome, aparelhoDescricao, valor, metodo, vendedor, status, ativo, dataPagamento')
      .eq('loja_id', loja.id)
      .gte('dataPagamento', desde)
      .order('dataPagamento', { ascending: false })
      .limit(200);

    if (error) throw new Error(error.message);

    let lista = ((data || []) as Record<string, unknown>[]).filter(
      (v) => v.ativo !== false && vendaConta({ status: v.status })
    );

    if (busca) {
      lista = lista.filter((v) =>
        [v.clienteNome, v.aparelhoDescricao, v.vendedor, v.metodo]
          .map((x) => String(x || '').toLowerCase())
          .some((txt) => txt.includes(busca))
      );
    }

    const selecionadas = lista.slice(0, limit).map((v) => ({
      id: String(v.id || ''),
      cliente: String(v.clienteNome || 'Cliente'),
      aparelho: String(v.aparelhoDescricao || 'Venda'),
      valor: Number(v.valor) || 0,
      metodo: String(v.metodo || ''),
      vendedor: String(v.vendedor || 'Equipe Loja'),
      dataPagamento: String(v.dataPagamento || ''),
      status: String(v.status || ''),
    }));

    return {
      loja: loja.nome,
      periodoDias: dias,
      totalEncontrado: lista.length,
      faturamentoFiltrado: Math.round(lista.reduce((acc, v) => acc + (Number(v.valor) || 0), 0) * 100) / 100,
      vendas: selecionadas,
    };
  }

  if (toolName === 'listar_ordens_servico') {
    const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
    const statusFiltro = String(args.status || '').trim().toLowerCase();
    const busca = String(args.busca || '').trim().toLowerCase();

    const { data, error } = await supabaseAdmin
      .from('ordens_servico')
      .select('id, numeroOS, clienteNome, telefone, aparelhoModelo, defeito, status, valorTotal, dataEntrada')
      .eq('loja_id', loja.id)
      .eq('ativo', true)
      .order('dataEntrada', { ascending: false })
      .limit(150);

    if (error) throw new Error(error.message);

    let lista = (data || []) as Record<string, unknown>[];
    if (statusFiltro) {
      lista = lista.filter((o) => String(o.status || '').toLowerCase().includes(statusFiltro));
    }
    if (busca) {
      lista = lista.filter((o) =>
        [o.numeroOS, o.clienteNome, o.aparelhoModelo, o.defeito]
          .map((x) => String(x || '').toLowerCase())
          .some((txt) => txt.includes(busca))
      );
    }

    return {
      loja: loja.nome,
      total: lista.length,
      ordens: lista.slice(0, limit).map((o) => ({
        id: String(o.id || ''),
        numeroOS: String(o.numeroOS || ''),
        cliente: String(o.clienteNome || ''),
        telefone: String(o.telefone || ''),
        aparelho: String(o.aparelhoModelo || ''),
        defeito: String(o.defeito || ''),
        status: String(o.status || ''),
        valorTotal: o.valorTotal != null ? Number(o.valorTotal) : null,
        dataEntrada: String(o.dataEntrada || ''),
      })),
    };
  }

  if (toolName === 'listar_agendamentos') {
    const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
    const statusFiltro = String(args.status || '').trim().toLowerCase();

    const { data, error } = await supabaseAdmin
      .from('agendamentos')
      .select('id, "clienteNome", telefone, data, descricao, status, observacoes')
      .eq('loja_id', loja.id)
      .eq('ativo', true)
      .order('data', { ascending: false })
      .limit(100);

    if (error) throw new Error(error.message);

    let lista = (data || []) as Record<string, unknown>[];
    if (statusFiltro) {
      lista = lista.filter((a) => String(a.status || '').toLowerCase() === statusFiltro);
    }

    return {
      loja: loja.nome,
      total: lista.length,
      agendamentos: lista.slice(0, limit),
    };
  }

  if (toolName === 'listar_conversas_crm') {
    const status = String(args.status || 'open').trim().toLowerCase();
    const limit = Math.min(Math.max(Number(args.limit) || 15, 1), 40);
    const qs = new URLSearchParams({ status, page: '1' });
    const res = await chamarEvoCrmLoja(loja.id, `/api/v1/conversations?${qs.toString()}`);
    if (!res.ok) {
      return {
        ok: false,
        aviso: res.error || `API do CRM retornou HTTP ${res.status}`,
        conversas: [],
      };
    }

    const lista = extrairListaEvo(res.data).slice(0, limit);
    return {
      ok: true,
      loja: loja.nome,
      total: lista.length,
      conversas: lista.map((c) => {
        const meta = (c.meta || {}) as Record<string, unknown>;
        const sender = (meta.sender || {}) as Record<string, unknown>;
        const msgs = Array.isArray(c.messages) ? (c.messages as Array<Record<string, unknown>>) : [];
        const ultima = msgs[msgs.length - 1] || {};
        return {
          id: c.id,
          status: c.status,
          inbox_id: c.inbox_id,
          unread_count: c.unread_count ?? 0,
          contato: {
            nome: sender.name || '',
            telefone: sender.phone_number || '',
            email: sender.email || '',
          },
          ultima_mensagem: String(ultima.content || '').slice(0, 240),
          atualizada_em: c.timestamp || c.last_activity_at || null,
        };
      }),
    };
  }

  if (toolName === 'ler_mensagens_conversa_crm') {
    const conversationId = String(args.conversation_id || '').trim();
    if (!conversationId) throw new Error('Informe conversation_id.');
    const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);

    const res = await chamarEvoCrmLoja(
      loja.id,
      `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`
    );
    if (!res.ok) {
      return {
        ok: false,
        aviso: res.error || `Falha ao ler mensagens (HTTP ${res.status})`,
        mensagens: [],
      };
    }

    const lista = extrairListaEvo(res.data);
    const ultimas = lista.slice(-limit).map((m) => {
      const sender = (m.sender || {}) as Record<string, unknown>;
      return {
        id: m.id,
        tipo: m.message_type,
        privada: Boolean(m.private),
        autor: sender.name || (m.message_type === 0 || m.message_type === 'incoming' ? 'Cliente' : 'Equipe'),
        conteudo: String(m.content || ''),
        criada_em: m.created_at || null,
      };
    });

    return {
      ok: true,
      conversation_id: conversationId,
      total: ultimas.length,
      mensagens: ultimas,
    };
  }

  if (toolName === 'gerar_proposta_oficial') {
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '') ||
      req.nextUrl.origin ||
      'https://app.phonecenter.tech';
    const resProp = await criarPropostaBridge(loja.id, loja.nome, {
      clienteNome: args.cliente_nome ? String(args.cliente_nome) : 'Cliente',
      clienteTelefone: args.cliente_telefone ? String(args.cliente_telefone) : '',
      vendedorNome: 'Assistente IA (MCP)',
      modeloNovo: String(args.modelo_novo || 'iPhone'),
      valorAparelho: Number(args.valor_aparelho || 0),
      entradaPix: args.entrada_pix != null ? Number(args.entrada_pix) : 0,
      origin,
      troca: args.troca_modelo
        ? {
            modelo: String(args.troca_modelo),
            capacidade: String(args.troca_capacidade || '128GB'),
          }
        : undefined,
    });
    return {
      protocolo: resProp.proposta.protocolo,
      urlPublica: resProp.urlPublica,
      textoWhatsapp: resProp.proposta.texto_whatsapp,
    };
  }

  if (toolName === 'gerar_pix_reserva') {
    return criarReservaPixBridge(loja.id, loja.nome, {
      aparelhoId: args.aparelho_id ? String(args.aparelho_id) : undefined,
      aparelhoModelo: String(args.aparelho_modelo || 'Aparelho'),
      valorSinal: Number(args.valor_sinal || 200),
      clienteNome: args.cliente_nome ? String(args.cliente_nome) : 'Cliente',
      clienteTelefone: args.cliente_telefone ? String(args.cliente_telefone) : '',
    });
  }

  if (toolName === 'agendar_visita_loja') {
    const dataIso = parseDataAgendamento(String(args.data_hora || ''));
    const { data: ag, error: agErr } = await supabaseAdmin
      .from('agendamentos')
      .insert({
        loja_id: loja.id,
        clienteNome: String(args.cliente_nome || 'Cliente'),
        telefone: String(args.telefone || ''),
        data: dataIso,
        descricao: String(args.interesse || 'Visita / Avaliação na Loja'),
        status: 'agendado',
        observacoes: 'Agendado automaticamente via MCP PhoneCenter',
        dataCadastro: new Date().toISOString(),
        ativo: true,
      })
      .select('id, "clienteNome", data, descricao, status')
      .single();
    if (agErr) throw new Error(agErr.message);
    return { agendado: true, agendamento: ag };
  }

  if (toolName === 'enviar_mensagem_crm') {
    const texto = String(args.texto || '').trim();
    const conversationId = args.conversation_id ? String(args.conversation_id).trim() : '';
    const telefone = args.telefone ? String(args.telefone).trim() : '';
    const notaPrivada = Boolean(args.nota_privada);

    if (!texto) throw new Error('Informe o texto da mensagem.');

    if (conversationId) {
      const crmRes = await chamarEvoCrmLoja(
        loja.id,
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            content: texto,
            message_type: 'outgoing',
            private: notaPrivada,
          }),
        }
      );
      if (crmRes.ok) {
        return { enviado: true, canal: 'evocrm', conversation_id: conversationId, nota_privada: notaPrivada };
      }
      if (!telefone) {
        throw new Error(crmRes.error || `Falha ao enviar no CRM (HTTP ${crmRes.status}).`);
      }
    }

    if (!notaPrivada && telefone.replace(/\D/g, '').length >= 10) {
      const waRes = await enviarTextoWhatsApp({
        lojaId: loja.id,
        telefone,
        texto,
      });
      if (waRes.success) {
        return { enviado: true, canal: 'evolution_api', telefone };
      }
      throw new Error(waRes.error || 'Falha ao enviar via WhatsApp Evolution API.');
    }

    throw new Error('Informe conversation_id (com Access Token do CRM configurado) ou um telefone válido.');
  }

  if (toolName === 'transferir_para_vendedor') {
    const setor = String(args.setor || 'Vendas').trim();
    const resumo = String(args.resumo_atendimento || '').trim();
    const clienteNome = String(args.cliente_nome || 'Cliente').trim();
    const telefone = String(args.telefone || '').trim();

    let vendedorEscalado: string | null = null;
    try {
      const { data: regraDb } = await supabaseAdmin
        .from('crm_rodizio_regras')
        .select('*')
        .eq('loja_id', loja.id)
        .ilike('setor', setor)
        .maybeSingle();

      if (regraDb) {
        const sel = selecionarProximoAgenteRodizio(regraDb as unknown as RegraRodizio);
        if (sel.agenteSelecionado) {
          vendedorEscalado = sel.agenteSelecionado;
          await supabaseAdmin
            .from('crm_rodizio_regras')
            .update({ ultimo_indice: sel.proximoIndice, updated_at: new Date().toISOString() })
            .eq('id', regraDb.id);
        }
      }
    } catch {
      // Segue sem rodízio caso migration pendente
    }

    try {
      await supabaseAdmin.from('crm_chat_interno').insert({
        loja_id: loja.id,
        canal: 'vendas',
        autor_nome: 'MCP PhoneCenter',
        autor_cargo: 'bot',
        mensagem: `🤝 Transferência (${setor})${vendedorEscalado ? ` → @${vendedorEscalado}` : ''}\n👤 ${clienteNome}${telefone ? ` (${telefone})` : ''}\n📋 ${resumo}`,
      });
    } catch {
      // não bloqueia
    }

    return {
      transferido: true,
      setor,
      vendedorEscalado,
      mensagemConfirmacao: vendedorEscalado
        ? `Atendimento direcionado para ${vendedorEscalado} (${setor}).`
        : `Atendimento registrado para a equipe de ${setor}.`,
    };
  }

  if (toolName === 'emitir_notinha_venda') {
    const clienteNome = String(args.cliente_nome || '').trim();
    const modeloPrincipal = String(args.modelo || '').trim();
    const valorTotal = Number(args.valor_total || 0);
    if (!clienteNome) throw new Error('cliente_nome é obrigatório.');
    if (!modeloPrincipal) throw new Error('modelo é obrigatório.');
    if (!Number.isFinite(valorTotal) || valorTotal <= 0) {
      throw new Error('valor_total deve ser um número maior que zero.');
    }

    const formaPagamento = String(args.forma_pagamento || 'pix').trim().toLowerCase();
    const pularEntradaUpgrade = args.pular_entrada_upgrade_estoque !== false;
    const enviarWhatsCliente = args.enviar_whatsapp_cliente === true;
    const vendedor = String(args.vendedor || 'MCP PhoneCenter').trim();

    const itensExtrasRaw = Array.isArray(args.itens_extras) ? args.itens_extras : [];
    const bateriaNum = args.bateria !== undefined && args.bateria !== null ? Number(args.bateria) : null;
    const condicaoPrincipal =
      args.condicao === 'novo' || args.condicao === 'seminovo'
        ? args.condicao
        : bateriaNum && bateriaNum < 100
          ? 'seminovo'
          : 'novo';

    const aparelhoPrincipal = {
      marca: /iphone|ipad|macbook|airpods|apple|watch/i.test(modeloPrincipal) ? 'Apple' : 'Outra',
      modelo: modeloPrincipal,
      capacidade: args.capacidade ? String(args.capacidade).trim() : '',
      cor: args.cor ? String(args.cor).trim() : '',
      imei: args.imei ? String(args.imei).trim() : null,
      bateria: bateriaNum,
      condicao: condicaoPrincipal,
      preco: itensExtrasRaw.length === 0 ? valorTotal : undefined,
    };

    const listaAparelhos = [
      aparelhoPrincipal,
      ...itensExtrasRaw
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && (x as any).modelo))
        .map((x) => ({
          marca: /iphone|ipad|macbook|airpods|apple|watch/i.test(String(x.modelo)) ? 'Apple' : 'Outra',
          modelo: String(x.modelo).trim(),
          capacidade: x.capacidade ? String(x.capacidade).trim() : '',
          cor: x.cor ? String(x.cor).trim() : '',
          imei: x.imei ? String(x.imei).trim() : null,
          condicao: 'novo' as const,
          preco: x.valor ? Number(x.valor) : undefined,
        })),
    ];

    const upgradeModelo = args.upgrade_modelo ? String(args.upgrade_modelo).trim() : '';
    const isUpgrade = Boolean(upgradeModelo);
    const tradeInObj = isUpgrade
      ? {
          marca: /iphone|ipad|macbook|airpods|apple|watch/i.test(upgradeModelo) ? 'Apple' : 'Outra',
          modelo: upgradeModelo,
          capacidade: args.upgrade_capacidade ? String(args.upgrade_capacidade).trim() : '',
          cor: args.upgrade_cor ? String(args.upgrade_cor).trim() : '',
          imei: args.upgrade_imei ? String(args.upgrade_imei).trim() : null,
          valor: args.upgrade_valor ? Number(args.upgrade_valor) : 0,
          condicao: 'seminovo' as const,
          observacoes: args.upgrade_observacoes
            ? String(args.upgrade_observacoes).trim()
            : 'Recebido como troca (upgrade)',
        }
      : null;

    const vendaDetectada: ParsedVenda = {
      cliente: {
        nome: clienteNome,
        cpf: args.cliente_cpf ? String(args.cliente_cpf).trim() : null,
        telefone: args.cliente_telefone ? String(args.cliente_telefone).trim() : null,
        email: args.cliente_email ? String(args.cliente_email).trim() : null,
        endereco: args.cliente_endereco ? String(args.cliente_endereco).trim() : null,
      },
      aparelho: aparelhoPrincipal,
      aparelhos: listaAparelhos,
      valorTotal,
      formaPagamento,
      isUpgrade,
      tradeIn: tradeInObj,
      tradeIns: tradeInObj ? [tradeInObj] : [],
      dataVenda: args.data_venda ? String(args.data_venda).trim() : null,
      dataVendaInformada: Boolean(args.data_venda),
      vendedor,
    };

    const { data: apsEstoque } = await supabaseAdmin
      .from('aparelhos')
      .select('id, loja_id, modelo, capacidade, cor, imei, codigo, saude_bateria, observacoes, preco, custo, status, ativo, data_saida, cliente, dataCadastro')
      .eq('loja_id', loja.id)
      .order('ativo', { ascending: false })
      .order('dataCadastro', { ascending: false })
      .limit(600);

    const proposta: PropostaNotinha = construirPropostaNotinha({
      id: `notinha-mcp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      lojaId: loja.id,
      remoteJid: 'mcp',
      vendaDetectada,
      estoque: apsEstoque || [],
      pushName: vendedor,
    });

    const itemJaVendido = (proposta.itens || []).find((it) =>
      /ja consta como vendido|j[aá] vendido/i.test(it.statusEstoque || '')
    );
    if (itemJaVendido) {
      throw new Error(`Emissão bloqueada: ${itemJaVendido.statusEstoque}`);
    }

    const resEmissao = await emitirNotinhaVenda(
      supabaseAdmin,
      loja.id,
      proposta,
      vendedor,
      {
        pularCadastroTrocaEstoque: pularEntradaUpgrade,
        somenteEstoqueAtivo: true,
      }
    );

    if (!resEmissao.sucesso) {
      throw new Error(resEmissao.mensagem || 'Não foi possível emitir a notinha.');
    }

    let whatsappEnviado = false;
    if (enviarWhatsCliente && resEmissao.linkRecibo && proposta.telefone) {
      const telFmt = formatarTelefoneWhatsApp(proposta.telefone);
      if (telFmt && telFmt.length >= 12) {
        const primeiroNome = clienteNome.split(/\s+/)[0];
        const msgCli =
          `Olá, *${primeiroNome}*! 🎉\n` +
          `Agradecemos pela preferência na *${resEmissao.nomeLoja || loja.nome}*!\n\n` +
          `Aqui está o seu *Recibo Digital* com os detalhes da compra e o *Termo de Garantia*:\n` +
          `🔗 ${resEmissao.linkRecibo}`;
        const env = await enviarTextoWhatsApp({ lojaId: loja.id, telefone: telFmt, texto: msgCli }).catch(() => ({ success: false }));
        whatsappEnviado = Boolean(env?.success);
      }
    }

    return {
      sucesso: true,
      vendaId: resEmissao.vendaId,
      linkRecibo: resEmissao.linkRecibo || null,
      loja: resEmissao.nomeLoja || loja.nome,
      cliente: proposta.clienteNome,
      modelo: proposta.modelo,
      imei: proposta.imei || null,
      valorTotal: proposta.valorTotal,
      formaPagamento: proposta.formaPagamento,
      statusEstoque: proposta.statusEstoque,
      upgradeDocumentadoSemEstoque: Boolean(proposta.isUpgrade && pularEntradaUpgrade),
      whatsappEnviado,
      mensagem: resEmissao.mensagem,
    };
  }

  if (toolName === 'cadastrar_aparelho_estoque') {
    const modelo = String(args.modelo || '').trim();
    if (!modelo) throw new Error('modelo é obrigatório.');

    const imeiLimpo = args.imei ? String(args.imei).trim() : null;
    if (imeiLimpo) {
      const { data: dup } = await supabaseAdmin
        .from('aparelhos')
        .select('id, modelo, imei, status, ativo')
        .eq('loja_id', loja.id)
        .eq('imei', imeiLimpo)
        .eq('ativo', true)
        .limit(1)
        .maybeSingle();
      if (dup && estaNoEstoque(dup as any)) {
        throw new Error(`IMEI ${imeiLimpo} já está cadastrado e disponível no estoque (${dup.modelo}).`);
      }
    }

    const marca = String(
      args.marca || (/iphone|ipad|macbook|airpods|apple|watch/i.test(modelo) ? 'Apple' : 'Outra')
    ).trim();
    const condicao = args.condicao === 'novo' ? 'novo' : 'seminovo';
    const categoria = args.categoria === 'acessorio' ? 'acessorio' : 'aparelho';
    const agora = new Date().toISOString();

    // estoque-guard: auditado — seguido imediatamente por registrarEntradaEstoque abaixo
    const { data: inserido, error } = await supabaseAdmin
      .from('aparelhos')
      .insert({
        loja_id: loja.id,
        marca,
        modelo,
        capacidade: args.capacidade ? String(args.capacidade).trim() : null,
        cor: args.cor ? String(args.cor).trim() : null,
        imei: imeiLimpo,
        saude_bateria: args.saude_bateria != null ? Number(args.saude_bateria) : null,
        custo: args.custo != null ? Number(args.custo) : 0,
        preco: args.preco != null ? Number(args.preco) : 0,
        condicao,
        categoria,
        quantidade: 1,
        status: 'disponivel',
        ativo: true,
        observacoes: args.observacoes ? String(args.observacoes).trim() : null,
        dataCadastro: agora,
      })
      .select('id, marca, modelo, capacidade, cor, imei, saude_bateria, custo, preco, status, condicao, categoria')
      .single();

    if (error || !inserido) {
      throw new Error(error?.message || 'Erro ao cadastrar aparelho no estoque.');
    }

    try {
      await registrarEntradaEstoque(supabaseAdmin, {
        aparelhos: [inserido as any],
        origem: 'mcp_phonecenter' as any,
        lojaId: loja.id,
        usuarioNome: String(args.usuario_nome || 'App Phone Center Tools').trim() || 'App Phone Center Tools',
        observacao: 'Entrada cadastrada via MCP PhoneCenter',
      });
    } catch {
      // registro de movimentação é auxiliar
    }

    const origemLabelGrupo = String(args.origem_app || 'App Phone Center Tools').trim() || 'App Phone Center Tools';
    const usuarioNomeGrupo = String(args.usuario_nome || '').trim() || 'Equipe';
    let notificacaoGrupo: { enviado: boolean; grupoJid?: string; motivo?: string } = { enviado: false };
    try {
      const resGrupo = await notificarEntradaGrupoEntradas({
        supabase: supabaseAdmin,
        lojaId: loja.id,
        itens: [
          {
            marca: inserido.marca,
            modelo: inserido.modelo,
            capacidade: inserido.capacidade,
            cor: inserido.cor,
            imei: inserido.imei,
            saude_bateria: inserido.saude_bateria,
            custo: inserido.custo,
            preco: inserido.preco,
            condicao: inserido.condicao,
            observacoes: args.observacoes ? String(args.observacoes).trim() : null,
          },
        ],
        usuarioNome: usuarioNomeGrupo,
        dataEntrada: obterDataHojeBrasilia(),
        origemIsGroup: false,
        origemLabel: origemLabelGrupo,
      });
      notificacaoGrupo = {
        enviado: resGrupo.enviado,
        ...(resGrupo.grupoJid ? { grupoJid: resGrupo.grupoJid } : {}),
        ...(resGrupo.motivo ? { motivo: resGrupo.motivo } : {}),
      };
    } catch {
      // notificação no grupo é auxiliar e nunca falha o cadastro
    }

    return {
      cadastrado: true,
      loja: loja.nome,
      aparelho: inserido,
      notificacaoGrupo,
    };
  }

  if (toolName === 'atualizar_aparelho_estoque') {
    const chave = String(args.imei_ou_id || '').trim();
    if (!chave) throw new Error('imei_ou_id é obrigatório.');

    const { data: candidatos } = await supabaseAdmin
      .from('aparelhos')
      .select('id, modelo, capacidade, cor, imei, saude_bateria, custo, preco, status, ativo, observacoes')
      .eq('loja_id', loja.id)
      .order('ativo', { ascending: false })
      .limit(600);

    const digChave = chave.replace(/\D/g, '');
    const alvo = (candidatos || []).find((a: any) => {
      if (String(a.id) === chave) return true;
      const im = String(a.imei || '').trim();
      if (im && im.toLowerCase() === chave.toLowerCase()) return true;
      const digIm = im.replace(/\D/g, '');
      return digChave.length >= 4 && digIm.length >= 4 && digIm.endsWith(digChave);
    });

    if (!alvo) {
      throw new Error(`Nenhum aparelho encontrado na loja para "${chave}".`);
    }

    const patch: Record<string, unknown> = {};
    if (args.preco != null) patch.preco = Number(args.preco);
    if (args.custo != null) patch.custo = Number(args.custo);
    if (args.saude_bateria != null) patch.saude_bateria = Number(args.saude_bateria);
    if (args.cor != null) patch.cor = String(args.cor).trim();
    if (args.capacidade != null) patch.capacidade = String(args.capacidade).trim();
    if (args.observacoes != null) patch.observacoes = String(args.observacoes).trim();
    if (args.status != null) {
      const st = String(args.status).trim().toLowerCase();
      patch.status = st;
      if (st === 'baixa') patch.ativo = false;
      else if (st === 'disponivel') patch.ativo = true;
    }

    if (Object.keys(patch).length === 0) {
      throw new Error('Informe ao menos um campo para atualizar (preco, custo, saude_bateria, cor, capacidade, observacoes ou status).');
    }

    // estoque-guard: auditado — atualização explícita de atributos/status via tool MCP atualizar_aparelho_estoque
    const { data: atualizado, error } = await supabaseAdmin
      .from('aparelhos')
      .update(patch)
      .eq('id', alvo.id)
      .eq('loja_id', loja.id)
      .select('id, modelo, capacidade, cor, imei, saude_bateria, custo, preco, status, ativo, observacoes')
      .single();

    if (error || !atualizado) {
      throw new Error(error?.message || 'Erro ao atualizar aparelho.');
    }

    return {
      atualizado: true,
      aparelho: atualizado,
    };
  }

  if (toolName === 'fechamento_do_dia') {
    const dataArg = String(args.data || 'hoje').trim();
    const comando = dataArg && dataArg.toLowerCase() !== 'hoje' ? `!fechamento ${dataArg}` : '!fechamento';
    const relatorio = await gerarRelatorioFechamentoDia(supabaseAdmin, loja.id, loja.nome, comando);
    return {
      loja: loja.nome,
      dataSolicitada: dataArg || 'hoje',
      relatorio,
    };
  }

  if (toolName === 'cadastrar_cliente') {
    const nome = String(args.nome || '').trim();
    if (!nome) throw new Error('nome é obrigatório.');
    const cpf = args.cpf ? String(args.cpf).trim() : null;
    const telefone = args.telefone ? String(args.telefone).trim() : '';
    const email = args.email ? String(args.email).trim() : '';
    const endereco = args.endereco ? String(args.endereco).trim() : null;

    let existente: any = null;
    if (cpf) {
      const { data } = await supabaseAdmin
        .from('clientes')
        .select('id, nome, cpf, telefone, email, endereco')
        .eq('loja_id', loja.id)
        .eq('cpf', cpf)
        .limit(1)
        .maybeSingle();
      existente = data;
    }
    if (!existente && telefone.replace(/\D/g, '').length >= 8) {
      const { data } = await supabaseAdmin
        .from('clientes')
        .select('id, nome, cpf, telefone, email, endereco')
        .eq('loja_id', loja.id)
        .ilike('telefone', `%${telefone.replace(/\D/g, '').slice(-8)}%`)
        .limit(1)
        .maybeSingle();
      existente = data;
    }

    if (existente?.id) {
      const upd: Record<string, unknown> = { nome };
      if (cpf) upd.cpf = cpf;
      if (telefone) upd.telefone = telefone;
      if (email) upd.email = email;
      if (endereco) upd.endereco = endereco;
      const { data: atualizado, error } = await supabaseAdmin
        .from('clientes')
        .update(upd)
        .eq('id', existente.id)
        .select('id, nome, cpf, telefone, email, endereco')
        .single();
      if (error) throw new Error(error.message);
      return { acao: 'atualizado', cliente: atualizado };
    }

    const { data: criado, error } = await supabaseAdmin
      .from('clientes')
      .insert({
        loja_id: loja.id,
        nome,
        cpf,
        telefone,
        email,
        endereco,
        ativo: true,
        dataCadastro: new Date().toISOString(),
      })
      .select('id, nome, cpf, telefone, email, endereco')
      .single();
    if (error) throw new Error(error.message);
    return { acao: 'criado', cliente: criado };
  }

  if (toolName === 'criar_ordem_servico') {
    const clienteNome = String(args.cliente_nome || '').trim();
    const aparelhoModelo = String(args.aparelho_modelo || '').trim();
    const defeito = String(args.defeito || '').trim();
    if (!clienteNome || !aparelhoModelo || !defeito) {
      throw new Error('cliente_nome, aparelho_modelo e defeito são obrigatórios.');
    }

    const { data: osCriada, error } = await supabaseAdmin
      .from('ordens_servico')
      .insert({
        loja_id: loja.id,
        clienteNome,
        aparelhoModelo,
        defeito,
        status: 'aguardando_pecas',
        tecnico: args.tecnico ? String(args.tecnico).trim() : null,
        maoDeObra: args.valor_mao_de_obra != null ? Number(args.valor_mao_de_obra) : 0,
        observacoes: args.observacoes
          ? String(args.observacoes).trim()
          : 'OS aberta via MCP PhoneCenter',
        dataEntrada: new Date().toISOString(),
        ativo: true,
      })
      .select('id, numeroOS, clienteNome, aparelhoModelo, defeito, status, maoDeObra, dataEntrada')
      .single();

    if (error || !osCriada) {
      throw new Error(error?.message || 'Erro ao criar Ordem de Serviço.');
    }

    return {
      criada: true,
      loja: loja.nome,
      ordemServico: osCriada,
    };
  }

  if (toolName === 'consultar_fiado_atacado') {
    const lojista = args.lojista ? String(args.lojista).trim() : '';
    if (lojista) {
      const extrato = await buscarExtratoLojista(supabaseAdmin, loja.id, lojista);
      return { loja: loja.nome, tipo: 'extrato_lojista', lojista, dados: extrato };
    }
    const consolidado = await buscarFiadoConsolidadoLoja(supabaseAdmin, loja.id);
    return { loja: loja.nome, tipo: 'consolidado', dados: consolidado };
  }

  if (toolName === 'listar_aparelhos_emprestados') {
    const relatorio = await listarAparelhosEmprestados(supabaseAdmin, loja.id, loja.nome);
    return { loja: loja.nome, relatorio };
  }

  throw Object.assign(new Error(`Tool desconhecida: ${toolName}`), { rpcCode: -32601 });
}

async function lerResourceMcp(uri: string, loja: LojaResolvida): Promise<{ text: string; mimeType: string }> {
  if (uri === 'phonecenter://loja/resumo') {
    const [estoque, ranking] = await Promise.all([
      buscarEstoqueBridge(loja.id, { limit: 100 }),
      obterRankingVendasBridge(loja.id, 30),
    ]);
    const disponiveis = estoque.filter((it) => !it.reservado);
    const valorEstoque = disponiveis.reduce((acc, it) => acc + (Number(it.preco) || 0) * it.quantidade, 0);
    return {
      mimeType: 'application/json',
      text: JSON.stringify(
        {
          loja,
          geradoEm: new Date().toISOString(),
          estoqueDisponivel: {
            totalItens: disponiveis.length,
            valorTotalEstimado: Math.round(valorEstoque * 100) / 100,
          },
          vendas30Dias: ranking,
        },
        null,
        2
      ),
    };
  }

  if (uri === 'phonecenter://estoque/disponivel') {
    const itens = (await buscarEstoqueBridge(loja.id, { limit: 100 })).filter((it) => !it.reservado);
    return {
      mimeType: 'application/json',
      text: JSON.stringify({ loja: loja.nome, total: itens.length, itens }, null, 2),
    };
  }

  if (uri === 'phonecenter://taxas/maquininha') {
    const { data } = await supabaseAdmin
      .from('taxas_maquininha')
      .select('parcelas, porcentagem, ativo')
      .eq('loja_id', loja.id)
      .eq('ativo', true)
      .order('parcelas', { ascending: true });
    return {
      mimeType: 'application/json',
      text: JSON.stringify({ loja: loja.nome, taxas: data || [] }, null, 2),
    };
  }

  throw Object.assign(new Error(`Resource não encontrado: ${uri}`), { rpcCode: -32002 });
}

function obterPromptMcp(name: string, args: Record<string, unknown>) {
  if (name === 'atendimento_cliente_iphone') {
    const modelo = String(args.modelo_desejado || 'iPhone');
    const troca = args.aparelho_troca ? ` O cliente informou troca: ${args.aparelho_troca}.` : '';
    return {
      description: 'Atendimento consultivo PhoneCenter usando estoque e taxas reais',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Consulte o estoque disponível com a tool consultar_estoque para "${modelo}".${troca} Se houver troca, execute simular_troca_e_parcelas com as taxas reais da loja e monte uma resposta amigável, direta e pronta para WhatsApp destacando valor no Pix e parcelas em 12x.`,
          },
        },
      ],
    };
  }

  if (name === 'relatorio_gerencial_loja') {
    const dias = Number(args.dias) || 30;
    return {
      description: 'Relatório gerencial completo da loja PhoneCenter',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Gere um relatório gerencial executivo dos últimos ${dias} dias usando resumo_ranking_vendas, consultar_estoque e listar_ordens_servico. Destaque: faturamento total, ticket médio, top vendedores, top modelos, total em estoque e OS pendentes.`,
          },
        },
      ],
    };
  }

  if (name === 'orcamento_troca_whatsapp') {
    const novo = String(args.modelo_novo || 'iPhone 15 Pro');
    const usado = String(args.modelo_usado || 'iPhone 13 128GB');
    return {
      description: 'Orçamento de troca formatado para WhatsApp',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Busque o preço real de "${novo}" com consultar_estoque e depois rode simular_troca_e_parcelas considerando "${usado}" na troca. Entregue a mensagem pronta para copiar e colar no WhatsApp.`,
          },
        },
      ],
    };
  }

  throw Object.assign(new Error(`Prompt desconhecido: ${name}`), { rpcCode: -32602 });
}

interface JsonRpcResultEnvelope {
  isNotification: boolean;
  sessionId?: string;
  protocolVersion?: string;
  response?: Record<string, unknown>;
}

async function processarMensagemJsonRpc(
  body: Record<string, unknown>,
  req: NextRequest,
  resolverLoja: () => Promise<LojaResolvida | null>
): Promise<JsonRpcResultEnvelope> {
  const hasId = Object.prototype.hasOwnProperty.call(body, 'id') && body.id !== undefined;
  const id = body.id ?? null;
  const method = String(body.method || '');
  const params = (body.params || {}) as Record<string, unknown>;

  // Notificações JSON-RPC (sem id) -> HTTP 202 Accepted sem corpo, conforme spec MCP Streamable HTTP
  if (!hasId || method.startsWith('notifications/')) {
    return { isNotification: true };
  }

  if (method === 'initialize') {
    const negotiated = negociarProtocoloMcp(params.protocolVersion);
    const sessionId = req.headers.get('mcp-session-id')?.trim() || crypto.randomUUID();
    return {
      isNotification: false,
      sessionId,
      protocolVersion: negotiated,
      response: {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiated,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: MCP_SERVER_NAME,
            title: MCP_SERVER_TITLE,
            version: MCP_SERVER_VERSION,
          },
          instructions:
            'MCP oficial do PhoneCenterCRM & ERP. Use as tools para consultar estoque em tempo real, simular troca e parcelamento da maquininha, consultar clientes/garantias/IMEI, acompanhar vendas/OS/agendamentos, ler/responder conversas do CRM, gerar propostas oficiais e Pix de reserva.',
        },
      },
    };
  }

  if (method === 'ping') {
    return {
      isNotification: false,
      response: { jsonrpc: '2.0', id, result: {} },
    };
  }

  if (method === 'tools/list') {
    return {
      isNotification: false,
      response: {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS.map(({ category: _category, ...tool }) => tool),
        },
      },
    };
  }

  if (method === 'resources/list') {
    return {
      isNotification: false,
      response: {
        jsonrpc: '2.0',
        id,
        result: { resources: MCP_RESOURCES },
      },
    };
  }

  if (method === 'resources/templates/list') {
    return {
      isNotification: false,
      response: {
        jsonrpc: '2.0',
        id,
        result: { resourceTemplates: [] },
      },
    };
  }

  if (method === 'resources/read') {
    const loja = await resolverLoja();
    if (!loja) {
      return {
        isNotification: false,
        response: {
          jsonrpc: '2.0',
          id,
          error: { code: -32002, message: 'Nenhuma loja ativa encontrada no PhoneCenter.' },
        },
      };
    }
    const uri = String(params.uri || '').trim();
    try {
      const content = await lerResourceMcp(uri, loja);
      return {
        isNotification: false,
        response: {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: content.mimeType, text: content.text }],
          },
        },
      };
    } catch (err) {
      const code = (err as { rpcCode?: number })?.rpcCode ?? -32000;
      return {
        isNotification: false,
        response: {
          jsonrpc: '2.0',
          id,
          error: { code, message: err instanceof Error ? err.message : 'Erro ao ler resource.' },
        },
      };
    }
  }

  if (method === 'prompts/list') {
    return {
      isNotification: false,
      response: {
        jsonrpc: '2.0',
        id,
        result: { prompts: MCP_PROMPTS },
      },
    };
  }

  if (method === 'prompts/get') {
    const promptName = String(params.name || '').trim();
    const promptArgs = (params.arguments || {}) as Record<string, unknown>;
    try {
      const result = obterPromptMcp(promptName, promptArgs);
      return {
        isNotification: false,
        response: { jsonrpc: '2.0', id, result },
      };
    } catch (err) {
      const code = (err as { rpcCode?: number })?.rpcCode ?? -32602;
      return {
        isNotification: false,
        response: {
          jsonrpc: '2.0',
          id,
          error: { code, message: err instanceof Error ? err.message : 'Prompt inválido.' },
        },
      };
    }
  }

  if (method === 'tools/call') {
    const loja = await resolverLoja();
    if (!loja) {
      return {
        isNotification: false,
        response: {
          jsonrpc: '2.0',
          id,
          error: { code: -32002, message: 'Nenhuma loja ativa encontrada no PhoneCenter.' },
        },
      };
    }

    const toolName = String(params.name || '').trim();
    const args = (params.arguments || {}) as Record<string, unknown>;

    try {
      const payload = await executarToolMcp(toolName, args, loja, req);
      return {
        isNotification: false,
        response: {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
            isError: false,
          },
        },
      };
    } catch (err) {
      const rpcCode = (err as { rpcCode?: number })?.rpcCode;
      if (rpcCode === -32601) {
        return {
          isNotification: false,
          response: {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: err instanceof Error ? err.message : 'Tool desconhecida.' },
          },
        };
      }
      return {
        isNotification: false,
        response: {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    ok: false,
                    error: err instanceof Error ? err.message : 'Erro interno ao executar tool MCP.',
                  },
                  null,
                  2
                ),
              },
            ],
            isError: true,
          },
        },
      };
    }
  }

  return {
    isNotification: false,
    response: {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Método MCP não suportado: ${method}` },
    },
  };
}

export function handleMcpOptions(req: NextRequest): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: construirHeadersMcp(req),
  });
}

export function handleMcpDelete(req: NextRequest): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: construirHeadersMcp(req),
  });
}

/**
 * GET /mcp — Descoberta, Healthcheck & Compatibilidade Streamable HTTP.
 * Se o cliente pedir estritamente SSE (`Accept: text/event-stream` sem `application/json`),
 * retorna 405 Method Not Allowed conforme spec MCP 2025-03-26 (servidor stateless HTTP).
 * Caso contrário retorna metadados JSON (e valida o token caso enviado).
 */
export async function handleMcpGet(req: NextRequest): Promise<NextResponse> {
  if (prefereRespostaSse(req)) {
    return new NextResponse(null, {
      status: 405,
      headers: construirHeadersMcp(req, { Allow: 'POST, DELETE, OPTIONS' }),
    });
  }

  const auth = await autenticarBridgeAvancado(req);
  const loja = auth.ok ? await resolverLojaAutorizada(req, auth) : null;

  return NextResponse.json(
    {
      ok: true,
      name: MCP_SERVER_TITLE,
      server: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
      transport: 'streamable-http',
      protocolVersions: MCP_SUPPORTED_PROTOCOLS,
      endpoint: obterUrlOficialMcp(),
      fallbackEndpoint: 'https://app.phonecenter.tech/mcp',
      authenticated: auth.ok,
      loja: loja ? { id: loja.id, nome: loja.nome } : null,
      toolsCount: MCP_TOOLS.length,
      resourcesCount: MCP_RESOURCES.length,
      promptsCount: MCP_PROMPTS.length,
      authentication: {
        headers: ['Authorization: Bearer <TOKEN>', 'X-PhoneCenter-CRM-Key: <TOKEN>', 'X-API-Key: <TOKEN>'],
        query: '?token=<TOKEN>',
      },
      compatibleWith: ['Claude', 'ChatGPT', 'Antigravity', 'Gemini', 'Cursor', 'VS Code', 'EvoCRM'],
    },
    {
      status: 200,
      headers: construirHeadersMcp(req, { 'MCP-Protocol-Version': MCP_DEFAULT_PROTOCOL }),
    }
  );
}

/**
 * POST /mcp — Endpoint principal MCP PhoneCenter (Streamable HTTP JSON-RPC 2.0).
 * Compatível com Claude, ChatGPT Connectors, Antigravity, Gemini, Cursor e EvoCRM.
 */
export async function handleMcpPost(req: NextRequest): Promise<NextResponse> {
  const auth = await autenticarBridgeAvancado(req);
  if (!auth.ok) {
    const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    const host = forwardedHost || req.headers.get('host')?.trim();
    const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const originPublica = host
      ? `${forwardedProto || (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https')}://${host}`
      : req.nextUrl.origin.replace(/\/+$/, '');
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32001,
          message:
            auth.error ||
            'Não autorizado. Faça login via OAuth ou informe Authorization: Bearer <TOKEN>, X-PhoneCenter-CRM-Key ou ?token=<TOKEN>.',
        },
      },
      {
        status: auth.status || 401,
        headers: construirHeadersMcp(req, {
          'WWW-Authenticate': `Bearer realm="MCP PhoneCenter", resource_metadata="${originPublica}/.well-known/oauth-protected-resource"`,
        }),
      }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: JSON inválido.' } },
      { status: 400, headers: construirHeadersMcp(req) }
    );
  }

  let lojaCache: LojaResolvida | null | undefined;
  const resolverLoja = async () => {
    if (lojaCache !== undefined) return lojaCache;
    lojaCache = await resolverLojaAutorizada(req, auth);
    return lojaCache;
  };

  const incomingProtocol = req.headers.get('mcp-protocol-version');
  const incomingSession = req.headers.get('mcp-session-id')?.trim();

  // Suporte a JSON-RPC Batch (array) e requisição única
  if (Array.isArray(rawBody)) {
    const resultados: Record<string, unknown>[] = [];
    let sessionId = incomingSession;
    let protocolVersion = negociarProtocoloMcp(incomingProtocol);

    for (const item of rawBody) {
      if (!item || typeof item !== 'object') {
        resultados.push({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request' },
        });
        continue;
      }
      const env = await processarMensagemJsonRpc(
        item as Record<string, unknown>,
        req,
        resolverLoja
      );
      if (env.sessionId) sessionId = env.sessionId;
      if (env.protocolVersion) protocolVersion = env.protocolVersion;
      if (!env.isNotification && env.response) {
        resultados.push(env.response);
      }
    }

    const extraHeaders: Record<string, string> = { 'MCP-Protocol-Version': protocolVersion };
    if (sessionId) extraHeaders['Mcp-Session-Id'] = sessionId;

    if (resultados.length === 0) {
      return new NextResponse(null, { status: 202, headers: construirHeadersMcp(req, extraHeaders) });
    }

    if (prefereRespostaSse(req)) {
      return new NextResponse(formatarSseJsonRpc(resultados), {
        status: 200,
        headers: construirHeadersMcp(req, {
          ...extraHeaders,
          'Content-Type': 'text/event-stream; charset=utf-8',
        }),
      });
    }

    return NextResponse.json(resultados, {
      status: 200,
      headers: construirHeadersMcp(req, extraHeaders),
    });
  }

  if (!rawBody || typeof rawBody !== 'object') {
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } },
      { status: 400, headers: construirHeadersMcp(req) }
    );
  }

  const env = await processarMensagemJsonRpc(rawBody as Record<string, unknown>, req, resolverLoja);
  const protocolVersion = env.protocolVersion || negociarProtocoloMcp(incomingProtocol);
  const sessionId = env.sessionId || incomingSession;
  const extraHeaders: Record<string, string> = { 'MCP-Protocol-Version': protocolVersion };
  if (sessionId) extraHeaders['Mcp-Session-Id'] = sessionId;

  if (env.isNotification) {
    return new NextResponse(null, {
      status: 202,
      headers: construirHeadersMcp(req, extraHeaders),
    });
  }

  if (prefereRespostaSse(req)) {
    return new NextResponse(formatarSseJsonRpc(env.response), {
      status: 200,
      headers: construirHeadersMcp(req, {
        ...extraHeaders,
        'Content-Type': 'text/event-stream; charset=utf-8',
      }),
    });
  }

  return NextResponse.json(env.response, {
    status: 200,
    headers: construirHeadersMcp(req, extraHeaders),
  });
}

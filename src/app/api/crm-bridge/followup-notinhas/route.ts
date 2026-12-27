import { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/integrations/supabase/server';
import {
  autenticarBridgeAvancado,
  crmBridgeJson,
  crmBridgeOptionsResponse,
  type AuthBridgeContext,
} from '@/lib/crm-bridge/auth';
import { registrarLinkPosVenda } from '@/lib/whatsapp/atendimentoPosVenda';
import {
  estaElegivelParaFollowupNotinha,
  lerConfigFollowupNotinhas,
  montarLinkRecibo,
  montarMensagemFollowupNotinha,
  registrarFollowupNosAnexos,
  resumoAparelhoDaVenda,
  type ClienteParaFollowupNotinha,
  type ConfigFollowupNotinhas,
  type VendaParaFollowupNotinha,
} from '@/lib/whatsapp/followupNotinhas';
import { enviarTextoWhatsApp } from '@/lib/whatsappService';

export const runtime = 'nodejs';

interface LojaAlvo {
  id: string;
  nome: string;
  config: ConfigFollowupNotinhas;
}

interface ItemElegivelFollowup {
  lojaId: string;
  lojaNome: string;
  vendaId: string;
  pedido: string;
  clienteNome: string;
  telefone: string;
  aparelho: string;
  valor: number;
  dataPagamento: string | null;
  linkRecibo: string;
  mensagem: string;
  tentativasEnviadas: number;
  proximaTentativa: number;
  maxTentativas: number;
  frequencia: ConfigFollowupNotinhas['frequencia'];
  ultimoEnvioEm: string | null;
}

interface ErroFollowup {
  lojaId: string;
  vendaId: string;
  clienteNome: string;
  erro: string;
}

function originDaRequisicao(req: NextRequest): string {
  const envUrl = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl;
  const proto = req.headers.get('x-forwarded-proto') || 'https';
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'app.phonecenter.tech';
  return `${proto}://${host}`;
}

function parseBool(valor: unknown): boolean {
  if (typeof valor === 'boolean') return valor;
  const txt = String(valor ?? '').trim().toLowerCase();
  return txt === 'true' || txt === '1' || txt === 'sim';
}

function diasAtrasIso(dias: number): string {
  return new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString();
}

async function resolverLojasAlvo(
  req: NextRequest,
  auth: AuthBridgeContext,
  opts: { lojaIdBody?: string | null; todasLojas?: boolean; ignorarAtivo?: boolean }
): Promise<{ lojas: LojaAlvo[]; modoMultiLoja: boolean }> {
  const lojaIdQuery =
    req.nextUrl.searchParams.get('lojaId')?.trim() ||
    req.nextUrl.searchParams.get('loja_id')?.trim() ||
    req.headers.get('x-phonecenter-loja-id')?.trim() ||
    '';

  const podeEscolherOutraLoja = auth.nivel === 'master' || Boolean(auth.superAdmin);
  const lojaIdEspecifica = podeEscolherOutraLoja
    ? (opts.lojaIdBody?.trim() || lojaIdQuery)
    : (auth.lojaId || '');

  // Usuário de loja ou token isolado sempre enxerga apenas a própria loja.
  if (!podeEscolherOutraLoja || (lojaIdEspecifica && !opts.todasLojas)) {
    if (!lojaIdEspecifica) return { lojas: [], modoMultiLoja: false };
    const { data } = await supabaseAdmin
      .from('lojas')
      .select('id, nome, configuracoes')
      .eq('id', lojaIdEspecifica)
      .maybeSingle();
    if (!data?.id) return { lojas: [], modoMultiLoja: false };
    return {
      modoMultiLoja: false,
      lojas: [
        {
          id: String(data.id),
          nome: String(data.nome || 'Phone Center'),
          config: lerConfigFollowupNotinhas(data.configuracoes),
        },
      ],
    };
  }

  // Master / super_admin sem loja específica: todas as lojas ativas com follow-up ligado.
  const { data } = await supabaseAdmin
    .from('lojas')
    .select('id, nome, ativo, configuracoes')
    .eq('ativo', true)
    .order('created_at', { ascending: true })
    .limit(200);

  const lojas: LojaAlvo[] = [];
  for (const row of (data || []) as Array<Record<string, unknown>>) {
    const config = lerConfigFollowupNotinhas(row.configuracoes);
    if (!opts.ignorarAtivo && !config.ativo) continue;
    lojas.push({
      id: String(row.id),
      nome: String(row.nome || 'Phone Center'),
      config,
    });
  }

  return { lojas, modoMultiLoja: true };
}

async function coletarElegiveisDaLoja(
  loja: LojaAlvo,
  opts: {
    baseUrl: string;
    agora: Date;
    dias: number;
    limit: number;
    ignorarJanela: boolean;
    ignorarAtivo: boolean;
  }
): Promise<{
  itens: ItemElegivelFollowup[];
  vendasPorId: Map<string, VendaParaFollowupNotinha>;
  totalAnalisadas: number;
  ignoradasPorMotivo: Record<string, number>;
}> {
  const desde = diasAtrasIso(opts.dias);

  const [vendasRes, clientesRes] = await Promise.all([
    supabaseAdmin
      .from('vendas')
      .select(
        'id, loja_id, clienteNome, clienteId, descricao, itens, valor, status, ativo, dataPagamento, tipoEntrega, anexos, dados_cliente_pendente'
      )
      .eq('loja_id', loja.id)
      .gte('dataPagamento', desde)
      .order('dataPagamento', { ascending: false })
      .limit(400),
    supabaseAdmin
      .from('clientes')
      .select('id, nome, telefone, cpf, email')
      .eq('loja_id', loja.id)
      .limit(1500),
  ]);

  if (vendasRes.error) {
    throw new Error(`Erro ao consultar vendas da loja ${loja.nome}: ${vendasRes.error.message}`);
  }

  const clientePorId = new Map<string, ClienteParaFollowupNotinha>();
  const clientePorNome = new Map<string, ClienteParaFollowupNotinha>();
  for (const row of (clientesRes.data || []) as Array<Record<string, unknown>>) {
    const cli: ClienteParaFollowupNotinha = {
      id: String(row.id || ''),
      nome: typeof row.nome === 'string' ? row.nome : null,
      telefone: typeof row.telefone === 'string' ? row.telefone : null,
      cpf: typeof row.cpf === 'string' ? row.cpf : null,
      email: typeof row.email === 'string' ? row.email : null,
    };
    if (cli.id) clientePorId.set(cli.id, cli);
    if (cli.nome) clientePorNome.set(cli.nome.trim().toLowerCase(), cli);
  }

  const vendas = (vendasRes.data || []) as Array<Record<string, unknown>>;
  const itens: ItemElegivelFollowup[] = [];
  const vendasPorId = new Map<string, VendaParaFollowupNotinha>();
  const ignoradasPorMotivo: Record<string, number> = {};

  for (const row of vendas) {
    const venda: VendaParaFollowupNotinha = {
      id: String(row.id || ''),
      ativo: typeof row.ativo === 'boolean' ? row.ativo : true,
      status: typeof row.status === 'string' ? row.status : null,
      clienteNome: typeof row.clienteNome === 'string' ? row.clienteNome : null,
      clienteId: typeof row.clienteId === 'string' ? row.clienteId : null,
      descricao: typeof row.descricao === 'string' ? row.descricao : null,
      itens: row.itens,
      tipoEntrega: typeof row.tipoEntrega === 'string' ? row.tipoEntrega : null,
      dados_cliente_pendente:
        typeof row.dados_cliente_pendente === 'boolean' ? row.dados_cliente_pendente : null,
      dataPagamento: typeof row.dataPagamento === 'string' ? row.dataPagamento : null,
      anexos: row.anexos,
    };

    const cliente =
      (venda.clienteId ? clientePorId.get(venda.clienteId) : null) ||
      (venda.clienteNome ? clientePorNome.get(venda.clienteNome.trim().toLowerCase()) : null) ||
      null;

    const aval = estaElegivelParaFollowupNotinha({
      venda,
      cliente,
      config: loja.config,
      agora: opts.agora,
      ignorarJanela: opts.ignorarJanela,
      ignorarAtivo: opts.ignorarAtivo,
    });

    if (!aval.elegivel) {
      const motivo = aval.motivo || 'outro';
      ignoradasPorMotivo[motivo] = (ignoradasPorMotivo[motivo] || 0) + 1;
      continue;
    }

    if (itens.length >= opts.limit) {
      ignoradasPorMotivo.limite_lote = (ignoradasPorMotivo.limite_lote || 0) + 1;
      continue;
    }

    const aparelho = resumoAparelhoDaVenda(venda);
    const linkRecibo = montarLinkRecibo(venda.id, opts.baseUrl);
    const mensagem = montarMensagemFollowupNotinha({
      vendaId: venda.id,
      nomeCliente: venda.clienteNome || cliente?.nome,
      nomeLoja: loja.nome,
      modeloAparelho: aparelho,
      baseUrl: opts.baseUrl,
      template: loja.config.mensagemTemplate,
    });

    vendasPorId.set(venda.id, venda);
    itens.push({
      lojaId: loja.id,
      lojaNome: loja.nome,
      vendaId: venda.id,
      pedido: venda.id.slice(-6).toUpperCase(),
      clienteNome: String(venda.clienteNome || cliente?.nome || 'Cliente a confirmar'),
      telefone: aval.telefoneNormalizado,
      aparelho,
      valor: Number(row.valor || 0),
      dataPagamento: venda.dataPagamento || null,
      linkRecibo,
      mensagem,
      tentativasEnviadas: aval.tentativasEnviadas,
      proximaTentativa: aval.tentativasEnviadas + 1,
      maxTentativas: loja.config.maxTentativas,
      frequencia: loja.config.frequencia,
      ultimoEnvioEm: aval.ultimoEnvioEm,
    });
  }

  return {
    itens,
    vendasPorId,
    totalAnalisadas: vendas.length,
    ignoradasPorMotivo,
  };
}

async function dispararViaWebhookN8n(
  webhookUrl: string,
  item: ItemElegivelFollowup
): Promise<{ ok: boolean; error?: string }> {
  const token =
    (process.env.N8N_FOLLOWUP_NOTINHAS_TOKEN || process.env.N8N_POS_VENDA_TOKEN || '').trim();
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['x-phonecenter-token'] = token;
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        evento: 'followup_notinha_pendente',
        lojaId: item.lojaId,
        lojaNome: item.lojaNome,
        vendaId: item.vendaId,
        pedido: item.pedido,
        clienteNome: item.clienteNome,
        telefone: item.telefone,
        aparelho: item.aparelho,
        valor: item.valor,
        dataPagamento: item.dataPagamento,
        linkRecibo: item.linkRecibo,
        mensagem: item.mensagem,
        tentativa: item.proximaTentativa,
        maxTentativas: item.maxTentativas,
        frequencia: item.frequencia,
        geradoEm: new Date().toISOString(),
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return { ok: false, error: `n8n webhook (${res.status}): ${txt.slice(0, 140)}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Falha ao chamar webhook do n8n.',
    };
  }
}

export async function OPTIONS(req: NextRequest) {
  return crmBridgeOptionsResponse(req);
}

/**
 * GET /api/crm-bridge/followup-notinhas
 * Lista lojas e vendas elegíveis para follow-up automático de notinha pendente.
 * Aceita CRM_BRIDGE_SECRET (x-crm-bridge-token / Authorization: Bearer) ou sessão da loja.
 */
export async function GET(req: NextRequest) {
  const auth = await autenticarBridgeAvancado(req, { skipPlanGate: true });
  if (!auth.ok) {
    return crmBridgeJson({ ok: false, error: auth.error }, auth.status || 401, req);
  }

  try {
    const ignorarJanela = parseBool(req.nextUrl.searchParams.get('ignorarJanela'));
    const ignorarAtivoParam = parseBool(req.nextUrl.searchParams.get('ignorarAtivo'));
    const dias = Math.min(365, Math.max(1, Number(req.nextUrl.searchParams.get('dias')) || 60));
    const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get('limit')) || 50));

    const { lojas, modoMultiLoja } = await resolverLojasAlvo(req, auth, {
      ignorarAtivo: ignorarAtivoParam && !req.nextUrl.searchParams.has('todasLojas'),
    });

    const baseUrl = originDaRequisicao(req);
    const agora = new Date();
    const ignorarAtivoEfetivo = !modoMultiLoja && ignorarAtivoParam;

    const resumoLojas = [];
    const todosElegiveis: ItemElegivelFollowup[] = [];

    for (const loja of lojas) {
      const coletado = await coletarElegiveisDaLoja(loja, {
        baseUrl,
        agora,
        dias,
        limit,
        ignorarJanela,
        ignorarAtivo: ignorarAtivoEfetivo,
      });

      todosElegiveis.push(...coletado.itens);
      resumoLojas.push({
        lojaId: loja.id,
        lojaNome: loja.nome,
        config: loja.config,
        totalAnalisadas: coletado.totalAnalisadas,
        totalElegiveis: coletado.itens.length,
        ignoradasPorMotivo: coletado.ignoradasPorMotivo,
      });
    }

    return crmBridgeJson(
      {
        ok: true,
        multiLoja: modoMultiLoja,
        geradoEm: agora.toISOString(),
        totalLojas: lojas.length,
        totalElegiveis: todosElegiveis.length,
        lojas: resumoLojas,
        elegiveis: todosElegiveis,
      },
      200,
      req
    );
  } catch (err) {
    return crmBridgeJson(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao listar follow-ups de notinhas.',
      },
      500,
      req
    );
  }
}

/**
 * POST /api/crm-bridge/followup-notinhas
 * Executa (ou simula com dryRun=true) o disparo de follow-up de notinhas pendentes.
 */
export async function POST(req: NextRequest) {
  const auth = await autenticarBridgeAvancado(req, { requireGestao: true, skipPlanGate: true });
  if (!auth.ok) {
    return crmBridgeJson({ ok: false, error: auth.error }, auth.status || 401, req);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const dryRun = parseBool(body.dryRun);
    const ignorarJanela = parseBool(body.ignorarJanela);
    const ignorarAtivoParam = parseBool(body.ignorarAtivo);
    const todasLojas = parseBool(body.todasLojas);
    const lojaIdBody = typeof body.lojaId === 'string' ? body.lojaId : typeof body.loja_id === 'string' ? body.loja_id : null;
    const dias = Math.min(365, Math.max(1, Number(body.dias) || 60));
    const limit = Math.min(100, Math.max(1, Number(body.limit) || 30));

    const { lojas, modoMultiLoja } = await resolverLojasAlvo(req, auth, {
      lojaIdBody,
      todasLojas,
      ignorarAtivo: false,
    });

    const baseUrl = originDaRequisicao(req);
    const agora = new Date();
    const ignorarAtivoEfetivo = !modoMultiLoja && ignorarAtivoParam;
    const fallbackN8nUrl = (process.env.N8N_FOLLOWUP_NOTINHAS_URL || '').trim();

    let processadas = 0;
    let enviadas = 0;
    let ignoradas = 0;
    const erros: ErroFollowup[] = [];
    const itensProcessados: Array<ItemElegivelFollowup & { canalEnvio: 'n8n' | 'whatsapp'; statusEnvio: 'simulado' | 'enviado' | 'erro'; erro?: string }> = [];
    const lojasResumo: Array<{
      lojaId: string;
      lojaNome: string;
      ativo: boolean;
      frequencia: ConfigFollowupNotinhas['frequencia'];
      elegiveis: number;
      enviadas: number;
      ignoradasPorMotivo: Record<string, number>;
    }> = [];

    for (const loja of lojas) {
      const coletado = await coletarElegiveisDaLoja(loja, {
        baseUrl,
        agora,
        dias,
        limit,
        ignorarJanela,
        ignorarAtivo: ignorarAtivoEfetivo,
      });

      const ignoradasLoja = Object.values(coletado.ignoradasPorMotivo).reduce((acc, n) => acc + n, 0);
      ignoradas += ignoradasLoja;

      const webhookDestino = loja.config.n8nWebhookUrl || (/^https?:\/\//i.test(fallbackN8nUrl) ? fallbackN8nUrl : '');
      const canal: 'n8n' | 'whatsapp' = webhookDestino ? 'n8n' : 'whatsapp';
      let enviadasLoja = 0;

      for (const item of coletado.itens) {
        processadas += 1;

        if (dryRun) {
          itensProcessados.push({
            ...item,
            canalEnvio: canal,
            statusEnvio: 'simulado',
          });
          continue;
        }

        let envioOk = false;
        let erroEnvio = '';

        if (webhookDestino) {
          const resN8n = await dispararViaWebhookN8n(webhookDestino, item);
          envioOk = resN8n.ok;
          erroEnvio = resN8n.error || '';
        } else {
          const resWa = await enviarTextoWhatsApp({
            lojaId: loja.id,
            telefone: item.telefone,
            texto: item.mensagem,
          });
          envioOk = resWa.success;
          erroEnvio = resWa.error || '';
        }

        if (!envioOk) {
          const msgErro = erroEnvio || 'Falha desconhecida ao enviar follow-up.';
          erros.push({
            lojaId: loja.id,
            vendaId: item.vendaId,
            clienteNome: item.clienteNome,
            erro: msgErro,
          });
          itensProcessados.push({
            ...item,
            canalEnvio: canal,
            statusEnvio: 'erro',
            erro: msgErro,
          });
          continue;
        }

        enviadas += 1;
        enviadasLoja += 1;

        // Registra histórico leve em vendas.anexos sem alterar o schema do banco.
        const vendaOriginal = coletado.vendasPorId.get(item.vendaId);
        const anexosAtualizados = registrarFollowupNosAnexos(vendaOriginal?.anexos, {
          enviado_em: agora.toISOString(),
          tentativa: item.proximaTentativa,
          canal,
          frequencia: loja.config.frequencia,
        });

        const { error: erroAnexo } = await supabaseAdmin
          .from('vendas')
          .update({ anexos: anexosAtualizados })
          .eq('id', item.vendaId)
          .eq('loja_id', loja.id);

        if (erroAnexo) {
          console.warn(
            `[Follow-up Notinhas] Enviado para venda ${item.vendaId}, mas falhou ao salvar log em anexos:`,
            erroAnexo.message
          );
        }

        // Best-effort: vincula conversa para o assistente de pós-venda responder dúvidas sobre o link.
        await registrarLinkPosVenda(loja.id, item.telefone, item.vendaId).catch(() => {});

        itensProcessados.push({
          ...item,
          canalEnvio: canal,
          statusEnvio: 'enviado',
        });
      }

      lojasResumo.push({
        lojaId: loja.id,
        lojaNome: loja.nome,
        ativo: loja.config.ativo,
        frequencia: loja.config.frequencia,
        elegiveis: coletado.itens.length,
        enviadas: enviadasLoja,
        ignoradasPorMotivo: coletado.ignoradasPorMotivo,
      });
    }

    return crmBridgeJson(
      {
        ok: true,
        dryRun,
        multiLoja: modoMultiLoja,
        executadoEm: agora.toISOString(),
        processadas,
        enviadas,
        ignoradas,
        erros,
        lojas: lojasResumo,
        itens: itensProcessados,
      },
      200,
      req
    );
  } catch (err) {
    return crmBridgeJson(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao executar follow-up de notinhas.',
      },
      500,
      req
    );
  }
}

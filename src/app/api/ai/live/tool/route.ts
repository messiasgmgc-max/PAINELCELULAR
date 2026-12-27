import { NextResponse } from 'next/server';
import { exigirAcesso } from '@/lib/auth/servidor';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { estaNoEstoque, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { filtrarESortearAparelhos } from '@/lib/buscaEstoque';
import { vendaConta } from '@/lib/vendas/situacao';

export const runtime = 'nodejs';

function resumirAnexos(anexos: unknown): { total: number; temAssinatura: boolean } {
  const arr = Array.isArray(anexos) ? anexos : [];
  let total = 0;
  let temAssinatura = false;
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as { tipo?: string; url?: string; caminho?: string };
    const temArquivo = Boolean(item.url || item.caminho);
    if (item.tipo === 'termo_assinado' && temArquivo) temAssinatura = true;
    if (temArquivo && item.tipo !== 'aguardando_ativacao') total += 1;
  }
  return { total, temAssinatura };
}

type ToolPayload = {
  name?: string;
  args?: Record<string, any>;
};

function normalizarNumero(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizarTelefoneWa(raw: string): string {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length < 10) return '';
  return d.length <= 11 ? `55${d}` : d;
}

function inicioDoDiaIso(): string {
  const agora = new Date();
  agora.setHours(0, 0, 0, 0);
  return agora.toISOString();
}

function diasAtrasIso(dias: number): string {
  return new Date(Date.now() - dias * 86400 * 1000).toISOString();
}

function originDaRequisicao(request: Request): string {
  const proto = request.headers.get('x-forwarded-proto') || 'https';
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || 'app.phonecenter.tech';
  return `${proto}://${host}`;
}

function resumoVenda(v: Record<string, any>): string {
  if (v.descricao) return String(v.descricao);
  if (v.aparelhoDescricao) return String(v.aparelhoDescricao);
  if (Array.isArray(v.itens) && v.itens.length > 0) {
    return v.itens
      .map((i: any) => i?.descricao || i?.modelo || i?.nome || '')
      .filter(Boolean)
      .slice(0, 3)
      .join(' · ');
  }
  return 'Venda';
}

function somaSaidaAtacado(itens: unknown): number {
  if (!Array.isArray(itens)) return 0;
  return itens.reduce((acc, i: any) => {
    if (i?.situacao === 'devolvido') return acc;
    return acc + normalizarNumero(i?.preco);
  }, 0);
}

export async function POST(request: Request) {
  const acesso = await exigirAcesso(request);
  if (!acesso.ok) return acesso.resposta;

  const { usuario } = acesso;
  const lojaId = usuario.lojaId;

  let body: ToolPayload;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Payload JSON inválido.' }, { status: 400 });
  }

  const name = String(body?.name || '').trim();
  const args = body?.args && typeof body.args === 'object' ? body.args : {};

  if (!name) {
    return NextResponse.json({ error: 'Nome da tool é obrigatório.' }, { status: 400 });
  }

  try {
    // 1. RESUMO GERAL INSTANTÂNEO DA LOJA
    if (name === 'resumo_loja') {
      const inicioMes = new Date();
      inicioMes.setDate(1);
      inicioMes.setHours(0, 0, 0, 0);
      const inicioHoje = inicioDoDiaIso();

      let qAp = supabaseAdmin
        .from('aparelhos')
        .select('id, ativo, status, condicao, categoria, data_saida, motivo_saida, quantidade')
        .limit(1500);
      let qVendas = supabaseAdmin
        .from('vendas')
        .select('id, valor, status, ativo, dataPagamento, anexos, dados_cliente_pendente')
        .gte('dataPagamento', inicioMes.toISOString())
        .order('dataPagamento', { ascending: false })
        .limit(500);
      let qOs = supabaseAdmin
        .from('ordens_servico')
        .select('id, status, ativo')
        .limit(300);

      if (lojaId) {
        qAp = qAp.eq('loja_id', lojaId);
        qVendas = qVendas.eq('loja_id', lojaId);
        qOs = qOs.eq('loja_id', lojaId);
      }

      const [resAp, resVendas, resOs] = await Promise.all([qAp, qVendas, qOs]);
      if (resAp.error) throw resAp.error;
      if (resVendas.error) throw resVendas.error;
      if (resOs.error) throw resOs.error;

      const emEstoque = ((resAp.data || []) as Array<EstadoCicloAparelho & { quantidade?: number | null }>).filter(estaNoEstoque);
      const unidadesEstoque = emEstoque.reduce((acc, a) => acc + Math.max(1, Math.floor(normalizarNumero(a.quantidade, 1))), 0);

      const vendasValidas = ((resVendas.data || []) as Record<string, any>[]).filter(
        (v) => v.ativo !== false && vendaConta({ status: v.status }),
      );
      const vendasHoje = vendasValidas.filter((v) => String(v.dataPagamento || '') >= inicioHoje);
      const faturamentoHoje = vendasHoje.reduce((acc, v) => acc + normalizarNumero(v.valor), 0);
      const faturamentoMes = vendasValidas.reduce((acc, v) => acc + normalizarNumero(v.valor), 0);

      const pendentesFollowUp = vendasValidas.filter((v) => {
        const resumo = resumirAnexos(v.anexos);
        return !resumo.temAssinatura && Boolean(v.dados_cliente_pendente || resumo.total === 0);
      }).length;

      const osAbertas = ((resOs.data || []) as Record<string, any>[]).filter(
        (o) => o.ativo !== false && !/entregue|cancelad/i.test(String(o.status || '')),
      ).length;

      return NextResponse.json({
        ok: true,
        result: {
          estoqueUnidades: unidadesEstoque,
          estoqueItens: emEstoque.length,
          vendasHojeQtd: vendasHoje.length,
          faturamentoHoje: Math.round(faturamentoHoje * 100) / 100,
          vendasMesQtd: vendasValidas.length,
          faturamentoMes: Math.round(faturamentoMes * 100) / 100,
          osAbertas,
          notinhasPendentesFollowUp: pendentesFollowUp,
        },
      });
    }

    // 2. CONSULTAR APARELHOS (COLUNAS REAIS + CONTAGEM EXATA + COFRE)
    if (name === 'consultar_aparelhos') {
      const limite = Math.min(Math.max(Number(args.limite) || 10, 1), 20);
      const busca = String(args.busca || '')
        .replace(/[,()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const condicao = String(args.condicao || '').trim().toLowerCase();
      const incluirVendidos = Boolean(args.incluir_vendidos);

      let qAp = supabaseAdmin
        .from('aparelhos')
        .select('id, codigo, marca, modelo, capacidade, cor, condicao, status, ativo, preco, precoAtacado, saude_bateria, imei, quantidade, categoria, cofre_id, data_saida, motivo_saida')
        .order('dataCadastro', { ascending: false })
        .limit(1500);

      let qCofres = supabaseAdmin.from('estoque_cofres').select('id, nome');

      if (lojaId) {
        qAp = qAp.eq('loja_id', lojaId);
        qCofres = qCofres.eq('loja_id', lojaId);
      }

      const [resAp, resCofres] = await Promise.all([qAp, qCofres]);
      if (resAp.error) throw resAp.error;

      const cofresMap = new Map<string, string>();
      for (const c of (resCofres.data || []) as Array<{ id: string; nome: string }>) {
        cofresMap.set(c.id, c.nome);
      }

      let lista = (resAp.data || []) as Record<string, any>[];
      if (!incluirVendidos) {
        lista = lista.filter((a) => estaNoEstoque(a as EstadoCicloAparelho));
      }
      if (condicao && /^(novo|seminovo|usado)$/.test(condicao)) {
        lista = lista.filter((a) => String(a.condicao || '').toLowerCase() === condicao);
      }
      if (busca) {
        lista = filtrarESortearAparelhos(lista as any[], busca) as Record<string, any>[];
      }

      const totalUnidades = lista.reduce(
        (acc, a) => acc + Math.max(1, Math.floor(normalizarNumero(a.quantidade, 1))),
        0,
      );

      const aparelhos = lista.slice(0, limite).map((a) => ({
        codigo: a.codigo || String(a.id || '').slice(-4),
        modelo: a.modelo || '',
        capacidade: a.capacidade || '',
        cor: a.cor || '',
        condicao: a.condicao || '',
        bateria: a.saude_bateria || '',
        preco: normalizarNumero(a.preco),
        precoAtacado: a.precoAtacado != null ? normalizarNumero(a.precoAtacado) : null,
        quantidade: Math.max(1, Math.floor(normalizarNumero(a.quantidade, 1))),
        cofre: a.cofre_id ? cofresMap.get(a.cofre_id) || 'Sem cofre' : 'Sem cofre',
        imeiFinal: a.imei ? String(a.imei).slice(-4) : '',
      }));

      return NextResponse.json({
        ok: true,
        result: {
          busca: busca || 'todo estoque',
          totalDisponivel: totalUnidades,
          registrosEncontrados: lista.length,
          aparelhos,
        },
      });
    }

    // 3. CONSULTAR VENDAS (HISTÓRICO REAL + FATURAMENTO)
    if (name === 'consultar_vendas') {
      const dias = Math.min(Math.max(Number(args.dias) || 30, 1), 180);
      const limite = Math.min(Math.max(Number(args.limite) || 10, 1), 25);
      const busca = String(args.busca || '').trim().toLowerCase();
      const desde = dias === 1 ? inicioDoDiaIso() : diasAtrasIso(dias);

      let qVendas = supabaseAdmin
        .from('vendas')
        .select('id, clienteNome, descricao, itens, valor, metodo, vendedor, status, ativo, dataPagamento, anexos, dados_cliente_pendente')
        .gte('dataPagamento', desde)
        .order('dataPagamento', { ascending: false })
        .limit(300);

      if (lojaId) {
        qVendas = qVendas.eq('loja_id', lojaId);
      }

      const { data, error } = await qVendas;
      if (error) throw error;

      let lista = ((data || []) as Record<string, any>[]).filter(
        (v) => v.ativo !== false && vendaConta({ status: v.status }),
      );

      if (busca) {
        lista = lista.filter((v) =>
          [v.clienteNome, resumoVenda(v), v.vendedor, v.metodo]
            .map((x) => String(x || '').toLowerCase())
            .some((txt) => txt.includes(busca)),
        );
      }

      const faturamento = lista.reduce((acc, v) => acc + normalizarNumero(v.valor), 0);

      return NextResponse.json({
        ok: true,
        result: {
          periodoDias: dias,
          totalVendas: lista.length,
          faturamentoTotal: Math.round(faturamento * 100) / 100,
          vendas: lista.slice(0, limite).map((v) => ({
            id: String(v.id || ''),
            cliente: String(v.clienteNome || 'Cliente'),
            aparelho: resumoVenda(v),
            valor: normalizarNumero(v.valor),
            metodo: String(v.metodo || ''),
            vendedor: String(v.vendedor || 'Equipe'),
            data: String(v.dataPagamento || '').slice(0, 10),
            status: String(v.status || ''),
            assinada: resumirAnexos(v.anexos).temAssinatura,
          })),
        },
      });
    }

    // 4. LISTAR FOLLOW-UPS PENDENTES (NOTINHA / ATIVAÇÃO DE GARANTIA)
    if (name === 'listar_followups_pendentes') {
      const dias = Math.min(Math.max(Number(args.dias) || 30, 1), 90);
      const limite = Math.min(Math.max(Number(args.limite) || 10, 1), 20);
      const desde = diasAtrasIso(dias);
      const origin = originDaRequisicao(request);

      let qVendas = supabaseAdmin
        .from('vendas')
        .select('id, clienteNome, clienteId, descricao, itens, valor, vendedor, status, ativo, dataPagamento, anexos, dados_cliente_pendente')
        .gte('dataPagamento', desde)
        .order('dataPagamento', { ascending: false })
        .limit(300);

      let qClientes = supabaseAdmin
        .from('clientes')
        .select('id, nome, telefone')
        .limit(1000);

      if (lojaId) {
        qVendas = qVendas.eq('loja_id', lojaId);
        qClientes = qClientes.eq('loja_id', lojaId);
      }

      const [resVendas, resClientes] = await Promise.all([qVendas, qClientes]);
      if (resVendas.error) throw resVendas.error;

      const telPorId = new Map<string, string>();
      for (const cl of (resClientes.data || []) as Array<{ id: string; telefone?: string }>) {
        if (cl.id && cl.telefone) telPorId.set(cl.id, cl.telefone);
      }

      const pendentes = ((resVendas.data || []) as Record<string, any>[]).filter((v) => {
        if (v.ativo === false || !vendaConta({ status: v.status })) return false;
        const resumo = resumirAnexos(v.anexos);
        if (resumo.temAssinatura) return false;
        const anexosArr = Array.isArray(v.anexos) ? v.anexos : [];
        const aguardando = anexosArr.some((a: any) => a?.tipo === 'aguardando_ativacao');
        return Boolean(v.dados_cliente_pendente || aguardando);
      });

      const lista = pendentes.slice(0, limite).map((v) => {
        const anexosArr = Array.isArray(v.anexos) ? v.anexos : [];
        const marcador = anexosArr.find((a: any) => a?.tipo === 'aguardando_ativacao');
        const tel = (v.clienteId && telPorId.get(v.clienteId)) || marcador?.telefone_sugerido || '';
        const telWa = normalizarTelefoneWa(tel);
        const link = `${origin}/recibo/${v.id}`;
        const desc = resumoVenda(v);
        const primeiroNome = String(v.clienteNome || '').trim().split(' ')[0] || 'Cliente';
        const mensagem = `Olá ${primeiroNome}! Notamos que os dados da sua notinha (${desc}) ainda não foram concluídos. É muito importante finalizar o cadastro no seu nome e CPF porque a sua garantia começa a valer de verdade a partir da data da compra após essa confirmação. Link rápido: ${link}`;
        return {
          vendaId: String(v.id),
          cliente: String(v.clienteNome || 'Cliente a confirmar'),
          aparelho: desc,
          valor: normalizarNumero(v.valor),
          data: String(v.dataPagamento || '').slice(0, 10),
          telefone: tel || null,
          whatsappLink: telWa ? `https://wa.me/${telWa}?text=${encodeURIComponent(mensagem)}` : null,
          reciboLink: link,
          mensagemPronta: mensagem,
        };
      });

      return NextResponse.json({
        ok: true,
        result: {
          totalPendentes: pendentes.length,
          pendentes: lista,
        },
      });
    }

    // 5. CONSULTAR CLIENTES
    if (name === 'consultar_clientes') {
      const busca = String(args.busca || '')
        .replace(/[,()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const limite = Math.min(Math.max(Number(args.limite) || 5, 1), 15);
      if (!busca) {
        return NextResponse.json({ ok: false, error: 'Informe nome, telefone ou CPF para buscar cliente.' });
      }

      let q = supabaseAdmin
        .from('clientes')
        .select('id, nome, telefone, email, cpf, cidade')
        .or(`nome.ilike.%${busca}%,telefone.ilike.%${busca}%,cpf.ilike.%${busca}%`)
        .limit(limite);

      if (lojaId) q = q.eq('loja_id', lojaId);
      const { data, error } = await q;
      if (error) throw error;

      return NextResponse.json({
        ok: true,
        result: {
          total: data?.length ?? 0,
          clientes: data ?? [],
        },
      });
    }

    // 6. CONSULTAR OS (COLUNAS REAIS: numeroOS, clienteNome, aparelhoModelo, defeito, valorTotal, dataEntrada)
    if (name === 'consultar_os') {
      const limite = Math.min(Math.max(Number(args.limite) || 8, 1), 20);
      const statusFiltro = String(args.status || '').trim().toLowerCase();
      const busca = String(args.busca || '').trim().toLowerCase();

      let query = supabaseAdmin
        .from('ordens_servico')
        .select('*')
        .limit(150);

      if (lojaId) query = query.eq('loja_id', lojaId);

      const { data, error } = await query;
      if (error) throw error;

      let lista = ((data || []) as Record<string, any>[]).filter((o) => o.ativo !== false);
      if (statusFiltro) {
        lista = lista.filter((o) => String(o.status || '').toLowerCase().includes(statusFiltro));
      }
      if (busca) {
        lista = lista.filter((o) =>
          [o.numeroOS, o.numero_os, o.clienteNome, o.cliente_nome, o.aparelhoModelo, o.aparelho, o.defeito, o.problema]
            .map((x) => String(x || '').toLowerCase())
            .some((txt) => txt.includes(busca)),
        );
      }

      lista.sort((a, b) =>
        String(b.dataEntrada || b.created_at || '').localeCompare(String(a.dataEntrada || a.created_at || '')),
      );

      return NextResponse.json({
        ok: true,
        result: {
          total: lista.length,
          ordens: lista.slice(0, limite).map((o) => ({
            id: String(o.id || ''),
            numeroOS: String(o.numeroOS ?? o.numero_os ?? ''),
            cliente: String(o.clienteNome || o.cliente_nome || ''),
            telefone: String(o.telefone || ''),
            aparelho: String(o.aparelhoModelo || o.aparelho || ''),
            defeito: String(o.defeito || o.problema || ''),
            status: String(o.status || ''),
            valorTotal:
              o.valorTotal != null
                ? normalizarNumero(o.valorTotal)
                : o.precoVenda != null
                  ? normalizarNumero(o.precoVenda)
                  : o.valor_total != null
                    ? normalizarNumero(o.valor_total)
                    : null,
            dataEntrada: String(o.dataEntrada || o.created_at || '').slice(0, 10),
          })),
        },
      });
    }

    // 7. ATUALIZAR STATUS DE OS (COLUNAS REAIS)
    if (name === 'atualizar_status_os') {
      const osId = String(args.os_id || '').trim();
      const novoStatus = String(args.novo_status || '').trim();

      if (!osId || !novoStatus) {
        return NextResponse.json(
          { ok: false, error: 'os_id e novo_status são obrigatórios.' },
          { status: 400 },
        );
      }

      const numeroOs = Number(osId);
      let buscaQuery = supabaseAdmin
        .from('ordens_servico')
        .select('id, numeroOS, status, loja_id')
        .limit(1);

      if (Number.isInteger(numeroOs) && numeroOs > 0) {
        buscaQuery = buscaQuery.eq('numeroOS', numeroOs);
      } else {
        buscaQuery = buscaQuery.eq('id', osId);
      }
      if (lojaId) buscaQuery = buscaQuery.eq('loja_id', lojaId);

      const { data: encontrada, error: erroBusca } = await buscaQuery.maybeSingle();
      if (erroBusca) throw erroBusca;

      if (!encontrada) {
        return NextResponse.json({
          ok: false,
          error: `Ordem de serviço "${osId}" não encontrada para esta loja.`,
        });
      }

      const updatePayload: Record<string, any> = { status: novoStatus };
      if (args.observacao) {
        updatePayload.observacoes = String(args.observacao).trim();
      }

      let updateQuery = supabaseAdmin
        .from('ordens_servico')
        .update(updatePayload)
        .eq('id', encontrada.id);
      if (lojaId) updateQuery = updateQuery.eq('loja_id', lojaId);

      const { data: atualizada, error: erroUpdate } = await updateQuery
        .select('id, numeroOS, clienteNome, status')
        .single();
      if (erroUpdate) throw erroUpdate;

      return NextResponse.json({
        ok: true,
        result: {
          mensagem: `OS #${atualizada.numeroOS || atualizada.id} atualizada para "${atualizada.status}".`,
          ordem: atualizada,
        },
      });
    }

    // 8. CONSULTAR ATACADO
    if (name === 'consultar_atacado') {
      const limite = Math.min(Math.max(Number(args.limite) || 10, 1), 20);
      const statusFiltro = String(args.status || '').trim().toLowerCase();

      let q = supabaseAdmin
        .from('saidas_atacado')
        .select('id, lojista_nome, lojista_telefone, situacao, itens, observacao, created_at, venda_id')
        .order('created_at', { ascending: false })
        .limit(50);

      if (lojaId) q = q.eq('loja_id', lojaId);
      const { data, error } = await q;
      if (error) throw error;

      let lista = (data || []) as Record<string, any>[];
      if (statusFiltro) {
        lista = lista.filter((s) => String(s.situacao || '').toLowerCase().includes(statusFiltro));
      }

      return NextResponse.json({
        ok: true,
        result: {
          total: lista.length,
          saidas: lista.slice(0, limite).map((s) => ({
            id: String(s.id || ''),
            lojista: String(s.lojista_nome || 'Lojista'),
            telefone: s.lojista_telefone || null,
            situacao: String(s.situacao || ''),
            valorTotal: somaSaidaAtacado(s.itens),
            qtdItens: Array.isArray(s.itens) ? s.itens.length : 0,
            observacao: s.observacao || null,
            data: String(s.created_at || '').slice(0, 10),
          })),
        },
      });
    }

    return NextResponse.json(
      { ok: false, error: `Tool "${name}" não reconhecida.` },
      { status: 400 },
    );
  } catch (err: any) {
    console.error(`[AI Live Tool] Erro ao executar ${name}:`, err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Erro interno ao executar ferramenta.' },
      { status: 500 },
    );
  }
}

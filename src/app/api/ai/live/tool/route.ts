import { PAPEIS_GESTAO } from '@/lib/auth/acesso';
import { buscarTodasPaginas } from '@/lib/supabase/paginar';
import { diasNoEstoque } from '@/lib/estoque/antiEncalhe';
import { pendenciasDaSaida, resumoFinanceiroDaFila } from '@/lib/atacado/saidas';
import { hojeNaLoja, somarDias } from '@/lib/financeiro/regras';
import {
  corresponde,
  detalhesVenda,
  entregasLive,
  financeiroLive,
  garantiasLive,
  ids,
  lista as objetos,
  ordem,
  simular,
  soma,
  valida,
  vendasLive,
  type Ler,
} from '@/lib/ai/liveQueries';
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

function diasAtrasIso(dias: number): string {
  return new Date(Date.now() - dias * 86400 * 1000).toISOString();
}

function originDaRequisicao(request: Request): string {
  const proto = request.headers.get('x-forwarded-proto') || 'https';
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || 'app.phonecenter.tech';
  return `${proto}://${host}`;
}

function resumoVenda(v: Record<string, any>): string {
  if (v.aparelhoDescricao) return String(v.aparelhoDescricao);
  if (Array.isArray(v.itens) && v.itens.length > 0) {
    return v.itens
      .map((i: any) => i?.descricao || i?.modelo || i?.nome || '')
      .filter(Boolean)
      .slice(0, 3)
      .join(' · ');
  }
  return String(v.descricao || 'Venda');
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

  if (!lojaId) return NextResponse.json({ error: 'Selecione uma loja autorizada.' }, { status: 403 });
  const gestao = usuario.superAdmin || PAPEIS_GESTAO.includes(usuario.role);
  const ler: Ler = async (tabela, colunas = '*', filtros = {}, desde) => {
    const filtrosAtivos = Object.entries(filtros);
    if (filtrosAtivos.length > 1) throw new Error('Use apenas um filtro de lista por consulta.');
    const [campo, valores] = filtrosAtivos[0] || [];
    // Limita o tamanho da URL do PostgREST e a concorrência de consultas por loja.
    const lotes = valores
      ? Array.from({ length: Math.ceil(valores.length / 100) }, (_, i) => valores.slice(i * 100, i * 100 + 100))
      : [[]];
    const rows: Record<string, any>[] = [];
    for (let i = 0; i < lotes.length; i += 4) {
      const paginas = await Promise.all(
        lotes.slice(i, i + 4).map((lote) =>
          buscarTodasPaginas<Record<string, any>>((de, ate) => {
            let q = supabaseAdmin.from(tabela).select(colunas).eq('loja_id', lojaId);
            if (campo) q = q.in(campo, lote);
            if (desde) q = q.gte(desde[0], desde[1]);
            return q.order('id').range(de, ate);
          }),
        ),
      );
      for (const pagina of paginas) rows.push(...pagina);
    }
    return rows;
  };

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
    const resposta = (result: unknown) => NextResponse.json({ ok: true, result });
    if (name === 'consultar_vendas') return resposta(await vendasLive(ler, args, gestao, originDaRequisicao(request)));
    if (name === 'consultar_entregas_motoboy') return resposta(await entregasLive(ler, args, gestao));
    if (name === 'consultar_garantias') return resposta(await garantiasLive(ler, args));
    if (name === 'simular_taxas_maquininha')
      return resposta(simular(args, await ler('taxas_maquininha', 'id,nome,ativo,parcelas,porcentagem')));
    if (name === 'consultar_financeiro' || name === 'consultar_ranking_metas') {
      if (!gestao) return NextResponse.json({ error: 'Acesso restrito à gestão.' }, { status: 403 });
      return resposta(await financeiroLive(ler, args, name === 'consultar_ranking_metas'));
    }
    if (name === 'resumo_loja') {
      const hoje = hojeNaLoja(),
        mes = hoje.slice(0, 7);
      const inicioHoje = hoje + 'T00:00:00-03:00';
      const [aps, vendas, ordens, metas] = await Promise.all([
        ler('aparelhos', 'id, ativo, status, condicao, categoria, data_saida, motivo_saida, quantidade'),
        ler('vendas', 'id, valor, lucro, status, ativo, dataPagamento, anexos, dados_cliente_pendente', {}, [
          'dataPagamento',
          mes + '-01T00:00:00-03:00',
        ]),
        ler('ordens_servico', 'id,status,ativo'),
        gestao ? ler('crm_metas_vendedores', 'id,meta_faturamento', { mes_referencia: [mes] }).catch(() => []) : [],
      ]);
      const meta = soma(metas, 'meta_faturamento');
      const emEstoque = aps.filter((a) => estaNoEstoque(a as EstadoCicloAparelho));
      const unidadesEstoque = emEstoque.reduce(
        (acc, a) => acc + Math.max(1, Math.floor(normalizarNumero(a.quantidade, 1))),
        0,
      );

      const vendasValidas = vendas.filter((v) => v.ativo !== false && vendaConta({ status: v.status }));
      const vendasHoje = vendasValidas.filter((v) => Date.parse(v.dataPagamento) >= Date.parse(inicioHoje));
      const faturamentoHoje = vendasHoje.reduce((acc, v) => acc + normalizarNumero(v.valor), 0);
      const faturamentoMes = vendasValidas.reduce((acc, v) => acc + normalizarNumero(v.valor), 0);

      const pendentesFollowUp = vendasValidas.filter((v) => {
        const resumo = resumirAnexos(v.anexos);
        return !resumo.temAssinatura && Boolean(v.dados_cliente_pendente || resumo.total === 0);
      }).length;

      const osAbertas = ordens.filter(
        (o) => o.ativo !== false && !/entregue|cancelad/i.test(String(o.status || '')),
      ).length;

      return NextResponse.json({
        ok: true,
        result: {
          ...(gestao
            ? {
                lucroHoje: soma(vendasHoje, 'lucro'),
                lucroMes: soma(vendasValidas, 'lucro'),
                metaProgresso: meta ? Math.round((100 * faturamentoMes) / meta) : null,
              }
            : {}),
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
      const condicao = String(args.condicao || '')
        .trim()
        .toLowerCase();
      const incluirVendidos = Boolean(args.incluir_vendidos);

      const [aps, cofres] = await Promise.all([ler('aparelhos'), ler('estoque_cofres', 'id,nome')]);
      const cofresMap = new Map(cofres.map((c) => [c.id, c.nome]));
      let lista = aps.sort((x, y) => Date.parse(y.dataCadastro) - Date.parse(x.dataCadastro));
      if (!incluirVendidos) {
        lista = lista.filter((a) => estaNoEstoque(a as EstadoCicloAparelho));
      }
      if (condicao && /^(novo|seminovo|usado)$/.test(condicao)) {
        lista = lista.filter((a) => String(a.condicao || '').toLowerCase() === condicao);
      }
      if (busca) {
        lista = filtrarESortearAparelhos(lista as any[], busca) as Record<string, any>[];
      }

      lista = lista.filter(
        (a) =>
          (args.preco_min == null || Number(a.preco) >= args.preco_min) &&
          (args.preco_max == null || (a.preco != null && Number(a.preco) <= args.preco_max)) &&
          (args.bateria_min == null || parseFloat(a.saude_bateria ?? a.saudeBateria) >= args.bateria_min) &&
          (args.dias_parado_min == null || diasNoEstoque(a) >= args.dias_parado_min) &&
          corresponde(args.cofre, cofresMap.get(a.cofre_id) || 'Sem cofre', a.cofre_id),
      );
      if (/dias|antigo|parado/i.test(args.ordenar_por)) lista.sort((x, y) => diasNoEstoque(y) - diasNoEstoque(x));
      if (/preco/.test(args.ordenar_por))
        lista.sort((x, y) => (x.preco - y.preco) * (args.ordenar_por === 'preco_desc' ? -1 : 1));
      if (args.ordenar_por === 'bateria')
        lista.sort((x, y) => (parseFloat(y.saude_bateria) || 0) - (parseFloat(x.saude_bateria) || 0));
      const totalUnidades = lista.reduce(
        (acc, a) => acc + Math.max(1, Math.floor(normalizarNumero(a.quantidade, 1))),
        0,
      );

      const pagina = lista.slice(0, limite);
      const movimentos = await ler('movimentacoes_estoque', 'id,aparelho_id,lote_id,created_at', {
        aparelho_id: ids(pagina, 'id'),
      });
      const compras = await ler('compras', 'id,lote_id,fornecedor_nome,status', {
        lote_id: ids(movimentos, 'lote_id'),
      });
      const fornecedores = new Map(
        compras.filter((c) => c.status === 'recebida').map((c) => [c.lote_id, c.fornecedor_nome]),
      );
      const porAparelho = new Map(
        movimentos
          .filter((m) => fornecedores.has(m.lote_id))
          .sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at))
          .map((m) => [m.aparelho_id, fornecedores.get(m.lote_id)]),
      );
      const aparelhos = pagina.map((a) => ({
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
        id: a.id,
        imei: a.imei || null,
        status: a.status,
        fornecedor: a.fornecedor_nome || a.fornecedor || porAparelho.get(a.id) || null,
        diasNoEstoque: diasNoEstoque(a),
        ...(gestao ? { custo: a.custo ?? null } : {}),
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

    // 4. LISTAR FOLLOW-UPS PENDENTES (NOTINHA / ATIVAÇÃO DE GARANTIA)
    if (name === 'listar_followups_pendentes') {
      const dias = Math.min(Math.max(Number(args.dias) || 30, 1), 90);
      const limite = Math.min(Math.max(Number(args.limite) || 10, 1), 20);
      const desde = diasAtrasIso(dias);
      const origin = originDaRequisicao(request);

      let qVendas = supabaseAdmin
        .from('vendas')
        .select(
          'id, clienteNome, clienteId, descricao, itens, valor, vendedor, status, ativo, dataPagamento, anexos, dados_cliente_pendente',
        )
        .gte('dataPagamento', desde)
        .order('dataPagamento', { ascending: false })
        .limit(300);

      let qClientes = supabaseAdmin.from('clientes').select('id, nome, telefone').limit(1000);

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
        const primeiroNome =
          String(v.clienteNome || '')
            .trim()
            .split(' ')[0] || 'Cliente';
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

      const clientes = (await ler('clientes', 'id,nome,telefone,email,cpf,cidade')).filter(
        (c) =>
          corresponde(busca, c.nome, c.telefone, c.cpf) ||
          (/^[+().0-9 -]+$/.test(busca) &&
            busca.replace(/\D/g, '').length >= 3 &&
            [c.telefone, c.cpf].some((n) => String(n).replace(/\D/g, '').includes(busca.replace(/\D/g, '')))),
      );
      const pagina = clientes.slice(0, limite);
      const filtro = { clienteId: ids(pagina, 'id') };
      const [vs, os] = await Promise.all([
        ler('vendas', 'id,clienteId,ativo,status,valor,dataPagamento,itens,descricao,saldoDevedor', filtro),
        ler('ordens_servico', '*', filtro),
      ]);
      return resposta({
        total: clientes.length,
        clientes: pagina.map((c) => {
          const vendas = vs
            .filter((v) => valida(v) && v.clienteId === c.id)
            .sort((x, y) => Date.parse(y.dataPagamento) - Date.parse(x.dataPagamento));
          const ordens = os
            .filter((o) => o.ativo !== false && o.clienteId === c.id)
            .sort((x, y) => Date.parse(y.dataEntrada) - Date.parse(x.dataEntrada));
          return {
            ...c,
            totalVendas: vendas.length,
            saldoDevedor: soma(vendas, 'saldoDevedor'),
            vendas: vendas.slice(0, 5).map((v) => {
              const { aparelho, imei } = detalhesVenda(v, new Map());
              return { id: v.id, valor: v.valor, data: v.dataPagamento, aparelho, imei };
            }),
            ordens: ordens.slice(0, 5).map((o) => ordem(o, gestao)),
          };
        }),
      });
    }

    if (name === 'consultar_os') {
      const ordens = (await ler('ordens_servico'))
        .filter((o) => o.ativo !== false)
        .map((o) => ordem(o, gestao))
        .filter(
          (o) =>
            (!args.status ||
              (/^abert/i.test(args.status)
                ? !/entregue|cancelad/i.test(o.status)
                : corresponde(args.status, o.status))) &&
            corresponde(args.busca, o.numeroOS, o.cliente, o.aparelho, o.defeito, o.tecnicoNome, o.id),
        )
        .sort((x, y) => y.dataEntrada.localeCompare(x.dataEntrada));
      return resposta({
        total: ordens.length,
        ordens: ordens.slice(0, Math.min(20, Math.max(1, Number(args.limite) || 8))),
      });
    }

    // 7. ATUALIZAR STATUS DE OS (COLUNAS REAIS)
    if (name === 'atualizar_status_os') {
      const osId = String(args.os_id || '').trim();
      const novoStatus = String(args.novo_status || '').trim();

      if (!['aguardando_pecas', 'em_andamento', 'concluido', 'aguardando_retirada', 'entregue'].includes(novoStatus)) {
        return NextResponse.json({ ok: false, error: 'Status de OS inválido.' }, { status: 400 });
      }
      if (!osId || !novoStatus) {
        return NextResponse.json({ ok: false, error: 'os_id e novo_status são obrigatórios.' }, { status: 400 });
      }

      const numeroOs = Number(osId);
      let buscaQuery = supabaseAdmin.from('ordens_servico').select('id, numeroOS, status, loja_id').limit(1);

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

      let updateQuery = supabaseAdmin.from('ordens_servico').update(updatePayload).eq('id', encontrada.id);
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
      const statusFiltro = String(args.status || '')
        .trim()
        .toLowerCase();

      const lista = (
        await ler(
          'saidas_atacado',
          '*',
          {},
          args.dias > 0
            ? ['created_at', somarDias(hojeNaLoja(), 1 - Math.min(3650, Math.floor(args.dias))) + 'T00:00:00-03:00']
            : undefined,
        )
      )
        .filter((s) => {
          const pend = pendenciasDaSaida(s as any);
          return (
            corresponde(statusFiltro, s.situacao) &&
            corresponde(args.lojista, s.lojista_nome) &&
            corresponde(args.busca, s.lojista_nome, ...objetos(s.itens).flatMap((i) => [i.descricao, i.imei])) &&
            (!args.sem_preco || pend.includes('sem_preco')) &&
            (!args.sem_foto || pend.includes('sem_foto')) &&
            (!args.paradas_dias || (s.situacao === 'aberta' && diasNoEstoque(s) >= args.paradas_dias))
          );
        })
        .sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at));
      return NextResponse.json({
        ok: true,
        result: {
          total: lista.length,
          ...(gestao ? { resumoFinanceiroDaFila: resumoFinanceiroDaFila(lista as any) } : {}),
          saidas: lista.slice(0, limite).map((s) => ({
            id: String(s.id || ''),
            fotos: Array.isArray(s.fotos) ? s.fotos.length : 0,
            itens: objetos(s.itens).map((i) => ({
              descricao: i.descricao,
              imei: i.imei,
              situacao: i.situacao,
              preco: i.preco,
              categoria: i.categoria,
              ...(gestao ? { custo: i.custo } : {}),
            })),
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

    return NextResponse.json({ ok: false, error: `Tool "${name}" não reconhecida.` }, { status: 400 });
  } catch (err: any) {
    console.error(`[AI Live Tool] Erro ao executar ${name}:`, err);
    return NextResponse.json({ ok: false, error: 'Erro interno ao executar ferramenta.' }, { status: 500 });
  }
}

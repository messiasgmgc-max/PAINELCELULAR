import { resumirCorridas } from '@/lib/motoboy/entregas';
import { expandirAtalhosBusca, normalizarTexto } from '@/lib/buscaEstoque';
import { vendaConta } from '@/lib/vendas/situacao';
import { diaNoFusoDaLoja } from '@/lib/dashboard/resumo';
import { calcularRankingVendedores } from '@/lib/financeiro/ranking';
import {
  calcularComissoes,
  calcularDre,
  hojeNaLoja,
  limitesDoMes,
  resumoContas,
  somarDias,
  vendasComoRecebiveis,
} from '@/lib/financeiro/regras';
import { parcelasComoRecebiveis } from '@/lib/crediario/regras';
import { TAXAS_PADRAO_FALLBACK } from '@/lib/maquininhaTaxas';

type Row = Record<string, any>;
export type Ler = (
  tabela: string,
  colunas?: string,
  filtros?: Record<string, string[]>,
  desde?: [string, string],
) => Promise<Row[]>;
export const lista = (x: unknown): Row[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === 'object') : []);
const norm = (x: unknown) => normalizarTexto(expandirAtalhosBusca(String(x ?? ''))).replace(/[_\s]+/g, ' ');
export function corresponde(busca: unknown, ...campos: unknown[]) {
  const texto = norm(campos.join(' '));
  const tokens = norm(busca).split(' ');
  if (tokens.includes('pro') && !tokens.includes('max') && /\bpro max\b/.test(texto)) return false;
  return tokens.every((t) => (/^\d{2}$/.test(t) ? new RegExp('\\b' + t + '\\b').test(texto) : texto.includes(t)));
}
export const arred = (x: number) => Math.round(x * 100) / 100;
export const soma = (rows: Row[], campo: string) => arred(rows.reduce((n, r) => n + (Number(r[campo]) || 0), 0));
export const valida = (v: Row) => v.ativo !== false && vendaConta(v);
export const ids = (rows: Row[], campo: string): string[] => [...new Set(rows.map((r) => r[campo]).filter(Boolean))];
const porId = (rows: Row[]) => new Map(rows.map((r) => [r.id, r]));
function selecionar(r: Row, campos: string) {
  return Object.fromEntries(campos.split(' ').map((c) => [c, r[c] ?? null]));
}
export function detalhesVenda(v: Row, aparelhos: Map<string, Row>, busca = '') {
  const itens = lista(v.itens).map((i) => {
    const ap = aparelhos.get(i.aparelhoId || i.aparelho_id);
    return {
      descricao: i.descricao || i.nome,
      modelo: i.modelo || ap?.modelo,
      cor: i.cor || ap?.cor,
      capacidade: i.capacidade || ap?.capacidade,
      imei: String(i.imei || ap?.imei || '').trim() || null,
      quantidade: i.quantidade,
    };
  });
  const aparelho =
    itens
      .map((i) => i.descricao || [i.modelo, i.capacidade, i.cor].filter(Boolean).join(' '))
      .filter(Boolean)
      .join(' · ') ||
    v.aparelhoDescricao ||
    v.descricao;
  const base = [v.id, v.clienteNome, v.vendedor, v.metodo, v.status];
  const encontrados = itens.filter((i) =>
    corresponde(busca, ...base, i.descricao, i.modelo, i.cor, i.capacidade, i.imei),
  );
  const bate =
    encontrados.length > 0 ||
    (!itens.length &&
      corresponde(busca, ...base, String(v.descricao || '').split(/\|\s*Upgrade:/i)[0], v.aparelhoDescricao, v.imei));
  const candidatos = encontrados.length ? encontrados : itens;
  const imei =
    candidatos.length === 1
      ? candidatos[0].imei || (itens.length === 1 ? v.imei : null)
      : !itens.length
        ? v.imei
        : null;
  return { aparelho, itens, imei: imei || null, bate };
}
export function ordem(o: Row, gestao: boolean) {
  return {
    id: o.id,
    numeroOS: String(o.numeroOS ?? o.numero_os ?? ''),
    cliente: o.clienteNome || o.cliente_nome,
    telefone: o.telefone,
    aparelho: o.aparelhoModelo || o.aparelho_modelo || o.aparelho,
    defeito: o.defeito || o.problema,
    status: o.status,
    valorTotal: o.valorTotal ?? o.precoVenda ?? o.valor_total ?? o.preco_venda ?? null,
    dataEntrada: String(o.dataEntrada || o.data_entrada || o.created_at || '').slice(0, 10),
    tecnicoNome: o.tecnicoNome ?? o.tecnico_nome ?? null,
    prioridade: o.prioridade ?? null,
    prazoEstimado: o.prazoEstimado ?? o.prazo_estimado ?? null,
    diasGarantia: o.diasGarantia ?? o.dias_garantia ?? null,
    observacoes: /\b(pin|senha|password|passcode|desbloqueio)\b/i.test(o.observacoes)
      ? '[observação protegida]'
      : (o.observacoes ?? null),
    ...(gestao
      ? {
          custoPecas: o.custoPecas ?? o.custo_pecas ?? null,
          maoDeObra: o.maoDeObra ?? o.mao_de_obra ?? null,
          lucro: o.lucro ?? null,
        }
      : {}),
  };
}
export async function vendasLive(ler: Ler, a: Row, gestao: boolean, origin: string) {
  const dias = Math.max(1, Math.min(3650, Number(a.dias) || 30));
  const rows = await ler(
    'vendas',
    '*',
    a.venda_id ? { id: [a.venda_id] } : {},
    a.venda_id ? undefined : ['dataPagamento', somarDias(hojeNaLoja(), 1 - Math.floor(dias)) + 'T00:00:00-03:00'],
  );
  const canc = /^cancel|^estorn/.test(norm(a.status || a.busca));
  const busca = canc && !a.status ? '' : String(a.busca || '');
  const filtradas = rows
    .filter((v) => {
      if (canc ? vendaConta(v) : !valida(v) && !(a.incluir_canceladas && !vendaConta(v))) return false;
      if (!canc && a.status && v.status !== a.status) return false;
      const metodos = [v.metodo, ...lista(v.pagamentos).map((p) => p.metodo)];
      const troca = v.tradeIn ?? v.trade_in;
      return (
        corresponde(a.metodo, ...metodos) &&
        corresponde(a.vendedor, v.vendedor) &&
        (!a.fiado || metodos.includes('fiado') || Number(v.saldoDevedor) > 0) &&
        (!a.com_upgrade ||
          Number(v.valorEntradaTroca) > 0 ||
          (Array.isArray(troca) ? troca.length : troca && Object.keys(troca).length)) &&
        (!a.pendente_assinatura || !assinada(v))
      );
    })
    .sort((x, y) => Date.parse(y.dataPagamento) - Date.parse(x.dataPagamento));
  const itens = filtradas.flatMap((v) => lista(v.itens)).filter((i) => !i.imei || (busca && !i.descricao));
  const aps = porId(
    await ler('aparelhos', 'id,modelo,cor,capacidade,imei', {
      id: [...ids(itens, 'aparelhoId'), ...ids(itens, 'aparelho_id')],
    }),
  );
  const todas = filtradas.map((v) => ({ v, ...detalhesVenda(v, aps, busca) })).filter((r) => r.bate);
  const pagina = todas.slice(0, Math.min(25, Math.max(1, Number(a.limite) || 10)));
  const clientes = porId(
    await ler('clientes', 'id,telefone', {
      id: ids(
        pagina.map((r) => r.v),
        'clienteId',
      ),
    }),
  );
  const vendas = pagina.map(({ v, itens, imei, aparelho }) => ({
    id: v.id,
    aparelho,
    itens,
    imei,
    cliente: v.clienteNome,
    telefone: clientes.get(v.clienteId)?.telefone || v.telefone || null,
    data: diaNoFusoDaLoja(v.dataPagamento),
    assinada: assinada(v),
    reciboLink: origin + '/recibo/' + v.id,
    ...selecionar(
      v,
      'valor metodo vendedor status valorEntradaTroca valorVolta dados_cliente_pendente origem_venda tipoEntrega saldoDevedor valorPago',
    ),
    ...(gestao ? selecionar(v, 'custo lucro percentualLucro') : {}),
    pagamentos: lista(v.pagamentos).map((p) => selecionar(p, 'metodo valor parcelas taxa')),
    historicoAbatimentos: lista(v.historicoAbatimentos).map((p) => selecionar(p, 'data valor metodo registradoPor')),
    tradeIn: trocas(v.tradeIn ?? v.trade_in),
  }));
  return {
    periodoDias: a.venda_id ? null : dias,
    totalVendas: todas.length,
    faturamentoTotal: soma(todas.map((r) => r.v).filter(valida), 'valor'),
    vendas,
  };
}
function assinada(v: Row) {
  return lista(v.anexos).some((i) => i.tipo === 'termo_assinado' && (i.url || i.caminho));
}
function trocas(t: any) {
  const campos =
    'modelo marca descricao capacidade cor imei bateria saudeBateria saude_bateria condicao valor valorAvaliado';
  if (Array.isArray(t)) return lista(t).map((i) => selecionar(i, campos));
  return t ? { ...selecionar(t, campos), adicionais: lista(t.adicionais).map((i) => selecionar(i, campos)) } : null;
}
export function simular(a: Row, perfis: Row[]) {
  const valorBase = Number(a.valor_base ?? a.valorBase ?? a.valor),
    parcelas = Number(a.parcelas);
  if (!Number.isFinite(valorBase) || valorBase <= 0 || !Number.isInteger(parcelas) || parcelas < 1)
    return { erro: 'Informe valor positivo e parcelas inteiras.' };
  const ativos = perfis.filter((p) => p.ativo !== false);
  const taxas: Row[] = ativos.length ? ativos : TAXAS_PADRAO_FALLBACK;
  const opcoes = taxas.filter(
    (p) =>
      Number(p.parcelas) === parcelas &&
      corresponde(a.perfil, p.nome) &&
      p.porcentagem != null &&
      Number(p.porcentagem) >= 0 &&
      Number(p.porcentagem) < 95,
  );
  if (opcoes.length !== 1)
    return { erro: 'Escolha um perfil com taxa disponível para essas parcelas.', perfis: opcoes.map((p) => p.nome) };
  const taxaPercentual = Number(opcoes[0].porcentagem),
    fator = 1 - taxaPercentual / 100;
  const valorTotalCobrar = arred(a.cliente_paga_taxa === false ? valorBase : valorBase / fator);
  return {
    valorBase,
    parcelas,
    taxaPercentual,
    valorTotalCobrar,
    valorParcela: arred(valorTotalCobrar / parcelas),
    valorLiquido: arred(valorTotalCobrar * fator),
    perfil: opcoes[0].nome,
    fonte: ativos.length ? 'loja' : 'padrão',
  };
}

export async function entregasLive(ler: Ler, a: Row, gestao: boolean) {
  const [entregas, motos] = await Promise.all([
    ler(
      'entregas_motoboy',
      'id,motoboy_id,cliente_nome,aparelho_descricao,imei_venda_confirmado,status,valor_corrida,status_pagamento_corrida,origem_aparelho,fornecedor_nome,endereco_entrega,referencia_entrega,tem_upgrade,upgrade_dados,em_rota_em,entregue_em,fotos,created_at',
      {},
      a.dias > 0
        ? ['created_at', somarDias(hojeNaLoja(), 1 - Math.min(3650, Math.floor(a.dias))) + 'T00:00:00-03:00']
        : undefined,
    ),
    ler('motoboys', gestao ? 'id,nome,chave_pix' : 'id,nome'),
  ]);
  const porMoto = porId(motos);
  const rows = entregas
    .map((e) => {
      const m = porMoto.get(e.motoboy_id);
      return {
        ...e,
        motoboy: m?.nome ?? null,
        chave_pix: gestao ? m?.chave_pix : undefined,
        fotos: Array.isArray(e.fotos) ? e.fotos.length : 0,
        upgrade_dados: trocas(e.upgrade_dados),
      } as Row;
    })
    .filter(
      (e) =>
        (!a.status || norm(e.status) === norm(a.status)) &&
        corresponde(a.motoboy, e.motoboy) &&
        corresponde(a.origem_aparelho, e.origem_aparelho) &&
        (!a.apenas_nao_pagas || (e.status_pagamento_corrida === 'pendente' && e.status !== 'cancelada')) &&
        corresponde(
          a.busca,
          e.motoboy,
          e.cliente_nome,
          e.aparelho_descricao,
          e.imei_venda_confirmado,
          e.fornecedor_nome,
          e.endereco_entrega,
        ),
    )
    .sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at));
  const corridas = resumirCorridas(rows);
  return {
    total: rows.length,
    totalPago: corridas.recebido,
    totalPendente: corridas.aReceber,
    entregas: rows.slice(0, Math.min(25, Math.max(1, Number(a.limite) || 10))),
  };
}

export async function garantiasLive(ler: Ler, a: Row) {
  const hoje = hojeNaLoja();
  const garantias = (await ler('garantias')).filter((g) => g.ativo !== false);
  const refs = ids(garantias, 'osId');
  const [vendas, os] = await Promise.all([
    ler('vendas', 'id,clienteId,clienteNome,status,ativo,descricao,itens', { id: refs }),
    ler('ordens_servico', 'id,clienteId,clienteNome,aparelhoModelo,status,ativo', { id: refs }),
  ]);
  const vs = porId(vendas),
    ord = porId(os);
  const cl = porId(
    await ler('clientes', 'id,nome,telefone', { id: ids([...garantias, ...os, ...vendas], 'clienteId') }),
  );
  const rows = garantias
    .flatMap((g) => {
      const v = vs.get(g.osId),
        o = ord.get(g.osId);
      if ((v && !valida(v)) || o?.ativo === false || /^cancel/.test(norm(o?.status))) return [];
      const c = cl.get(g.clienteId || v?.clienteId || o?.clienteId);
      const cliente = g.clienteNome || c?.nome || v?.clienteNome || o?.clienteNome;
      const aparelho = g.aparelhoDescricao || o?.aparelhoModelo || (v && detalhesVenda(v, new Map()).aparelho);
      const dataInicio = String(g.dataInicio || '').slice(0, 10),
        diasGarantia = Number(g.diasGarantia);
      if (
        !corresponde(a.busca, cliente, aparelho, c?.telefone, g.osNumero) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(dataInicio) ||
        !Number.isInteger(diasGarantia) ||
        diasGarantia <= 0
      )
        return [];
      const vencimento = somarDias(dataInicio, diasGarantia);
      const status = vencimento < hoje ? 'vencida' : dataInicio > hoje ? 'futura' : 'ativa';
      if (
        (a.status && !norm(a.status).startsWith(status)) ||
        (a.dias != null && (status !== 'ativa' || vencimento > somarDias(hoje, Math.min(3650, Number(a.dias) || 0))))
      )
        return [];
      return [
        {
          cliente,
          telefone: c?.telefone ?? null,
          aparelho,
          dataInicio,
          diasGarantia,
          vencimento,
          status,
          mensagemPronta:
            'Olá, ' +
            cliente +
            '! A data de vencimento da garantia de ' +
            aparelho +
            ' é ' +
            vencimento.split('-').reverse().join('/') +
            '.',
        },
      ];
    })
    .sort((x, y) => x.vencimento.localeCompare(y.vencimento));
  return {
    total: rows.length,
    ativas: rows.filter((g) => g.status === 'ativa').length,
    garantias: rows.slice(0, Math.min(25, Math.max(1, Number(a.limite) || 10))),
  };
}

export async function financeiroLive(ler: Ler, a: Row, ranking: boolean) {
  const hoje = hojeNaLoja(),
    periodo = limitesDoMes(String(a.mes || ''), hoje);
  const inicio = a.dias > 0 ? somarDias(hoje, 1 - Math.min(3650, Math.floor(a.dias))) : periodo.inicio;
  const fim = a.dias > 0 ? hoje : periodo.fim;
  const desde = ranking ? inicio : [inicio, periodo.inicio, hoje].sort()[0];
  const vendas = await ler(
    'vendas',
    'id,status,ativo,valor,custo,lucro,taxa_cartao,tipoEntrega,dataPagamento,vendedor,descricao,itens,metodo,pagamentos',
    {},
    ['dataPagamento', desde + 'T00:00:00-03:00'],
  );
  if (ranking) {
    const [metas, regras] = await Promise.all([
      ler('crm_metas_vendedores', '*', { mes_referencia: [periodo.mes] }),
      ler('financeiro_comissoes_regras'),
    ]);
    const filtradas = vendas.filter((v) => {
      const dia = diaNoFusoDaLoja(v.dataPagamento);
      return dia && dia >= inicio && dia <= fim && corresponde(a.vendedor, v.vendedor);
    });
    const comissoes = calcularComissoes(filtradas, regras as any, inicio, fim);
    const linhas = calcularRankingVendedores(filtradas, 0);
    for (const m of metas) {
      if (corresponde(a.vendedor, m.vendedor_nome) && !linhas.some((l) => norm(l.vendedor) === norm(m.vendedor_nome)))
        linhas.push({
          vendedor: m.vendedor_nome,
          vendas: 0,
          faturamento: 0,
          lucro: 0,
          ticketMedio: 0,
          progressoMeta: 0,
        });
    }
    return {
      inicio,
      fim,
      ranking: linhas.map(({ progressoMeta, ...l }) => {
        const mesmo = (v: string) => norm(v) === norm(l.vendedor);
        const meta = metas.find((m) => mesmo(m.vendedor_nome));
        const metaMensal = Number(meta?.meta_faturamento) || null;
        const comissao = regras.some((r) => mesmo(r.vendedor))
          ? (comissoes.find((c) => mesmo(c.vendedor))?.comissao ?? 0)
          : meta?.comissao_percentual != null
            ? arred((l.faturamento * meta.comissao_percentual) / 100)
            : null;
        return {
          ...l,
          comissao,
          metaMensal,
          metaQuantidade: meta?.meta_quantidade,
          metaProgresso: metaMensal && !a.dias ? arred((l.faturamento * 100) / metaMensal) : null,
        };
      }),
    };
  }
  const [pendentes, contas, os, contratos, parcelas] = await Promise.all([
    ler(
      'vendas',
      'id,status,ativo,metodo,pagamentos,valor,dataPagamento,saldoDevedor,valorPago,dataVencimento,clienteNome',
      { status: ['pendente', 'parcial'] },
    ),
    ler('financeiro_lancamentos'),
    ler('ordens_servico', 'id,status,ativo,dataEntrada,precoVenda,lucro', {}, [
      'dataEntrada',
      desde + 'T00:00:00-03:00',
    ]),
    ler('crediario_contratos', 'id,status,cliente_nome,parcelas'),
    ler('crediario_parcelas'),
  ]);
  const fiado = vendasComoRecebiveis(pendentes);
  const abertas = parcelasComoRecebiveis(
    contratos.filter((c) => c.status === 'ativo') as any,
    parcelas.filter((p) => p.ativo !== false && !p.pago_em) as any,
  );
  const ativas = contas.filter((c) => c.ativo !== false);
  const saldos = resumoContas([...ativas, ...fiado, ...abertas] as any, hoje);
  const dre = (de: string, ate: string) => calcularDre(vendas, ativas as any, de, ate, os);
  const periodoDre = dre(inicio, fim);
  const vencidas = abertas.filter((p) => p.vencimento < hoje);
  return {
    ...periodoDre,
    faturamento: periodoDre.receitaVendas,
    lucro: periodoDre.resultado,
    hoje: dre(hoje, hoje),
    mes: dre(periodo.inicio, periodo.fim),
    contasAPagar: saldos.pagarAberto,
    contasAReceber: saldos.receberAberto,
    ...saldos,
    saldoDevedor: soma(fiado, 'valor'),
    parcelasVencidas: vencidas.length,
    valorParcelasVencidas: soma(vencidas, 'valor'),
  };
}

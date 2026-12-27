import test from 'node:test';
import assert from 'node:assert/strict';
import { corresponde, detalhesVenda, simular } from './liveQueries';
import { hojeNaLoja } from '../financeiro/regras';

test('atalhos, acentos, AND e exclusão de Max', () => {
  for (const n of [14, 15, 16, 17]) {
    assert.ok(corresponde(n + 'pm joao', 'João', 'iPhone ' + n + ' Pro Max'));
    assert.ok(!corresponde(n + 'p', 'iPhone ' + n + ' Pro Max'));
    assert.ok(corresponde(n + 'p', 'iPhone ' + n + ' Pro'));
  }
  for (const n of [23, 24, 25]) assert.ok(corresponde('s' + n + 'u', 'Samsung S' + n + ' Ultra'));
  assert.ok(corresponde('13m', '13 mini'));
  assert.ok(!corresponde('14pm azul', '14 promax verde'));
});
test('não atribui IMEI de outro item, de um upgrade ou de aparelho semelhante', () => {
  const v = {
    descricao: 'Venda lançada pelo vendedor | Upgrade: 17 Pro Max',
    itens: [
      { descricao: '14 Pro Max', aparelhoId: 'a' },
      { descricao: '15 Pro Max', imei: '2222' },
    ],
  };
  const aps = new Map([
    ['a', { imei: '1111' }],
    ['b', { imei: '3333' }],
  ]);
  assert.equal(detalhesVenda(v, aps).imei, null);
  assert.equal(detalhesVenda(v, aps, '14pm').imei, '1111');
  assert.equal(detalhesVenda(v, new Map(), '14pm').imei, null);
  assert.equal(detalhesVenda(v, aps, '17pm').bate, false);
});
test('taxa repassada, absorvida e sem perfil válido', () => {
  const perfis = [{ parcelas: 2, porcentagem: 10 }];
  const args = { valor_base: 900, parcelas: 2 };
  assert.equal(simular(args, perfis).valorTotalCobrar, 1000);
  assert.equal(simular({ ...args, cliente_paga_taxa: false }, perfis).valorLiquido, 810);
  assert.ok(simular({ ...args, parcelas: 3 }, perfis).erro);
});
test('rota Live com Supabase simulado, paginação, permissões e isolamento', async (t) => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
  const hoje = hojeNaLoja();
  const dataPagamento = hoje + 'T12:00:00Z';
  const venda = {
    id: 'v',
    clienteId: 'c',
    clienteNome: 'Ana',
    valor: 1000,
    custo: 700,
    lucro: 300,
    vendedor: 'Lia',
    dataPagamento,
    status: 'pago',
    descricao: 'Venda lançada pelo vendedor',
    itens: [{ descricao: 'iPhone 14 Pro Max', imei: '356891204512345' }],
  };
  const db: Record<string, any[]> = {
    vendas: [venda, { ...venda, id: 'x', status: 'cancelado' }],
    clientes: [{ id: 'c', nome: 'Ana', telefone: '123456789' }],
    ordens_servico: [
      {
        id: 'o',
        clienteId: 'c',
        tecnico_nome: 'Pedro',
        numero_os: 12,
        status: 'em_andamento',
        aparelho_modelo: '15 pro',
      },
    ],
    motoboys: [{ id: 'm', nome: 'João', chave_pix: 'teste' }],
    entregas_motoboy: [
      {
        id: 'e',
        motoboy_id: 'm',
        status: 'em_rota',
        valor_corrida: 15,
        status_pagamento_corrida: 'pendente',
        fotos: ['foto'],
      },
    ],
    garantias: [{ id: 'g', osId: 'v', dataInicio: hoje, diasGarantia: 10 }],
    crm_metas_vendedores: [
      {
        id: 'meta',
        mes_referencia: hoje.slice(0, 7),
        vendedor_nome: 'Lia',
        meta_faturamento: 2000,
        comissao_percentual: 2,
      },
    ],
    saidas_atacado: Array.from({ length: 1001 }, (_, i) => ({
      id: i,
      lojista_nome: i === 1000 ? 'Imports BH' : 'Outra',
      situacao: 'aberta',
      itens: [{ descricao: '14 Pro Max', situacao: 'fora', preco: 500 }],
      fotos: [],
    })),
    aparelhos: [
      {
        id: 'a',
        ativo: true,
        modelo: '14 Pro Max',
        imei: '0111',
        status: 'disponivel',
        preco: 500,
        saude_bateria: '85%',
        custo: 400,
        dataCadastro: '2022-01-01',
      },
    ],
  };
  let role = 'admin',
    loja: string | null = 'loja';
  t.mock.method(globalThis, 'fetch', async (input: any) => {
    const url = new URL(String(input)),
      table = url.pathname.split('/').pop()!;
    if (table === 'user') return Response.json({ id: 'u', email: 'u@example.com' });
    if (table === 'perfis') return Response.json([{ id: 'u', role, loja_id: loja }]);
    const q = url.searchParams;
    assert.equal(q.get('loja_id'), 'eq.loja');
    const offset = Number(q.get('offset'));
    let rows = db[table] || [];
    for (const [key, value] of q)
      if (value.startsWith('in.')) rows = rows.filter((r) => value.slice(4, -1).split(',').includes(r[key]));
    return Response.json(rows.slice(offset, offset + Number(q.get('limit') || 1000)));
  });
  const { POST } = await import('@/app/api/ai/live/tool/route');
  async function call(name: string, args: any = {}, status = 200) {
    const r = await POST(
      new Request('https://example.invalid/api/ai/live/tool', {
        method: 'POST',
        headers: { authorization: 'Bearer fake' },
        body: JSON.stringify({ name, args }),
      }),
    );
    assert.equal(r.status, status, name);
    return (await r.json()).result;
  }
  const r = await call('consultar_vendas', { busca: '14pm' });
  assert.equal(r.totalVendas, 1);
  assert.equal(r.vendas[0].telefone, '123456789');
  assert.equal((await call('consultar_vendas', { venda_id: r.vendas[0].id })).vendas[0].imei, '356891204512345');
  assert.equal((await call('consultar_vendas', { incluir_canceladas: true })).faturamentoTotal, 1000);
  assert.equal((await call('consultar_vendas', { status: 'cancelado' })).vendas[0].id, 'x');
  assert.equal((await call('consultar_os', { busca: '15p', status: 'abertas' })).ordens[0].tecnicoNome, 'Pedro');
  assert.equal((await call('consultar_clientes', { busca: 'Ana' })).clientes[0].ordens.length, 1);
  assert.equal((await call('consultar_atacado', { lojista: 'imports bh', limite: 1 })).saidas[0].valorTotal, 500);
  assert.equal((await call('consultar_entregas_motoboy', { motoboy: 'joao', status: 'em_rota' })).totalPendente, 15);
  assert.equal((await call('consultar_garantias', { dias: 15 })).ativas, 1);
  assert.equal((await call('consultar_financeiro')).faturamento, 1000);
  assert.equal((await call('consultar_ranking_metas')).ranking[0].comissao, 20);
  assert.equal((await call('resumo_loja')).metaProgresso, 50);
  assert.equal((await call('consultar_aparelhos', { busca: '14pm', bateria_min: 80 })).aparelhos[0].custo, 400);
  role = 'operador';
  await call('consultar_financeiro', {}, 403);
  assert.equal((await call('consultar_vendas')).vendas[0].lucro, undefined);
  assert.equal((await call('consultar_entregas_motoboy')).entregas[0].chave_pix, undefined);
  loja = null;
  await call('consultar_vendas', { loja_id: 'outra' }, 403);
});

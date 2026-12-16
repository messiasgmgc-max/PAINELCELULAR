import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calcularComissoes, calcularDre, type Lancamento } from '../financeiro/regras';
import {
  descricaoDaVenda,
  formatarCelula,
  montarPlanilha,
  nomeDeAba,
  nomeDoArquivo,
  periodoDoAtalho,
  relatorioComissoes,
  relatorioContas,
  relatorioCrediario,
  relatorioEstoque,
  relatorioDre,
  relatorioFormasPagamento,
  relatorioVendas,
  relatorioVendasPorDia,
  relatoriosHtml,
  rotuloPeriodo,
  type VendaRelatorio,
} from './regras';

const INICIO = '2026-12-01';
const FIM = '2026-12-31';

const VENDAS: VendaRelatorio[] = [
  {
    id: 'v1',
    dataPagamento: '2026-12-02T15:00:00-03:00',
    clienteNome: 'Maria',
    vendedor: 'João',
    valor: 3000,
    custo: 2000,
    lucro: 1000,
    taxa_cartao: 100,
    status: 'pago',
    metodo: 'cartao_credito',
    pagamentos: [
      { metodo: 'pix', valor: 1000 },
      { metodo: 'cartao_credito', valor: 2000 },
    ],
    itens: [{ descricao: 'iPhone 13', quantidade: 1 }, { descricao: 'Capa', quantidade: 2 }],
  },
  { id: 'v2', dataPagamento: '2026-12-02T18:00:00-03:00', cliente_nome: 'Ana', vendedor: 'João', valor: 500, custo: 200, status: 'pago', metodo: 'dinheiro', descricao: 'Película' },
  { id: 'v3', dataPagamento: '2026-12-10T10:00:00-03:00', valor: 1000, custo: 600, lucro: 400, status: 'pago', metodo: 'pix' },
  { id: 'v4', dataPagamento: '2026-12-05T10:00:00-03:00', valor: 9000, custo: 1, status: 'cancelado', metodo: 'pix' },
  { id: 'v5', dataPagamento: '2026-11-30T10:00:00-03:00', valor: 7000, custo: 1, status: 'pago', metodo: 'pix' },
  { id: 'v6', dataPagamento: '2026-12-06T10:00:00-03:00', valor: 8000, custo: 1, status: 'pago', metodo: 'pix', ativo: false },
];

function conta(parcial: Partial<Lancamento>): Lancamento {
  return { id: 'l', loja_id: 'l1', tipo: 'pagar', descricao: 'Aluguel', categoria: 'Aluguel', pessoa: '', valor: 100, vencimento: '2026-12-10', recorrencia: 'nenhuma', ...parcial };
}

describe('Períodos', () => {
  it('atalhos', () => {
    assert.deepEqual(periodoDoAtalho('hoje', '2026-12-04'), { inicio: '2026-12-04', fim: '2026-12-04' });
    assert.deepEqual(periodoDoAtalho('7dias', '2026-12-04'), { inicio: '2026-11-28', fim: '2026-12-04' });
    assert.deepEqual(periodoDoAtalho('mes', '2026-12-04'), { inicio: '2026-12-01', fim: '2026-12-04' });
    assert.deepEqual(periodoDoAtalho('mes_passado', '2026-12-04'), { inicio: '2026-11-01', fim: '2026-11-30' });
    assert.deepEqual(periodoDoAtalho('mes_passado', '2027-01-15'), { inicio: '2026-12-01', fim: '2026-12-31' });
    assert.deepEqual(periodoDoAtalho('ano', '2026-12-04'), { inicio: '2026-01-01', fim: '2026-12-04' });
  });

  it('rótulo', () => {
    assert.equal(rotuloPeriodo(INICIO, FIM), '01/12/2026 a 31/12/2026');
    assert.equal(rotuloPeriodo(INICIO, INICIO), '01/12/2026');
  });
});

describe('Vendas', () => {
  it('uma linha por venda válida do período, com total', () => {
    const r = relatorioVendas(VENDAS, INICIO, FIM);
    assert.equal(r.linhas.length, 3);
    assert.deepEqual(r.linhas[0], {
      data: '2026-12-02',
      cliente: 'Maria',
      vendedor: 'João',
      itens: 'iPhone 13; 2x Capa',
      forma: 'Pix + Cartão de crédito',
      valor: 3000,
      custo: 2000,
      taxa: 100,
      lucro: 900,
    });
    assert.equal(r.linhas[1].cliente, 'Ana');
    assert.equal(r.linhas[1].itens, 'Película');
    assert.equal(r.linhas[1].lucro, 300);
    assert.equal(r.linhas[2].cliente, '—');
    assert.equal(r.total?.cliente, '3 vendas');
    assert.equal(r.total?.valor, 4500);
    assert.equal(r.total?.lucro, 1600);
  });

  it('bate com o DRE do mesmo período', () => {
    const dre = calcularDre(VENDAS, [], INICIO, FIM);
    const r = relatorioVendas(VENDAS, INICIO, FIM);
    assert.equal(r.total?.valor, dre.receitaVendas);
    assert.equal(r.total?.lucro, dre.lucroBruto - dre.taxasCartao);
  });

  it('por dia', () => {
    const r = relatorioVendasPorDia(VENDAS, INICIO, FIM);
    assert.deepEqual(r.linhas, [
      { data: '2026-12-02', quantidade: 2, valor: 3500, ticket: 1750, lucro: 1200 },
      { data: '2026-12-10', quantidade: 1, valor: 1000, ticket: 1000, lucro: 400 },
    ]);
    assert.deepEqual(r.total, { data: 'Total', quantidade: 3, valor: 4500, ticket: 1500, lucro: 1600 });
  });

  it('por forma de pagamento divide a venda mista', () => {
    const r = relatorioFormasPagamento(VENDAS, INICIO, FIM);
    assert.deepEqual(r.linhas, [
      { forma: 'Cartão de crédito', quantidade: 1, valor: 2000, participacao: 44.44 },
      { forma: 'Pix', quantidade: 2, valor: 2000, participacao: 44.44 },
      { forma: 'Dinheiro', quantidade: 1, valor: 500, participacao: 11.11 },
    ]);
    assert.equal(r.total?.valor, 4500);
  });

  it('descrição cai no texto da venda quando não há itens', () => {
    assert.equal(descricaoDaVenda({ itens: [], descricao: ' Troca de tela ' }), 'Troca de tela');
    assert.equal(descricaoDaVenda({ itens: 'lixo' as unknown as VendaRelatorio['itens'] }), '');
  });
});

describe('DRE, comissões e contas', () => {
  it('DRE em linhas, com subtotais em negrito', () => {
    const lancamentos = [
      conta({ id: 'a', valor: 800, pago_em: '2026-12-05' }),
      conta({ id: 'b', descricao: 'Fornecedor', valor: 5000, pago_em: '2026-12-05', compra_id: 'c1' }),
    ];
    const r = relatorioDre(calcularDre(VENDAS, lancamentos, INICIO, FIM));
    const valor = (inicioDoTexto: string) => r.linhas.find((l) => String(l.descricao).trim().startsWith(inicioDoTexto))?.valor;
    assert.equal(valor('Receita de vendas (3)'), 4500);
    assert.equal(valor('(−) Custo da mercadoria'), -2800);
    assert.equal(valor('(−) Despesas'), -800);
    assert.equal(valor('Aluguel'), -800);
    assert.equal(valor('= RESULTADO'), 800);
    assert.ok(r.negrito?.includes(r.linhas.length - 1));
    assert.match(r.observacoes!.join(' '), /Margem sobre a receita: 17,78%/);
    assert.match(r.observacoes!.join(' '), /Compras de fornecedor pagas no período: R\$\s5\.000,00/);
  });

  it('comissões', () => {
    const comissoes = calcularComissoes(VENDAS, [{ vendedor: 'joão', percentual: 2, base: 'faturamento' }], INICIO, FIM);
    const r = relatorioComissoes(comissoes, INICIO, FIM);
    assert.deepEqual(r.linhas[0], { vendedor: 'João', quantidade: 2, faturamento: 3500, lucro: 1200, base: 'Faturamento', percentual: 2, comissao: 70 });
    assert.equal(r.total?.comissao, 70);
    assert.equal(r.total?.faturamento, 4500);
  });

  it('contas: vencimento ou pagamento no período', () => {
    const r = relatorioContas(
      [
        conta({ id: 'a', vencimento: '2026-12-10' }),
        conta({ id: 'b', descricao: 'Luz', vencimento: '2026-11-20', pago_em: '2026-12-01', valor_pago: 105 }),
        conta({ id: 'c', descricao: 'Fora', vencimento: '2027-01-10' }),
        conta({ id: 'd', descricao: 'Apagada', ativo: false }),
        conta({ id: 'e', tipo: 'receber', descricao: 'Reembolso', vencimento: '2026-12-01', valor: 50 }),
      ],
      INICIO,
      FIM,
      '2026-12-04'
    );
    assert.deepEqual(r.linhas.map((l) => [l.descricao, l.situacao, l.valorPago]), [
      ['Luz', 'Pago', 105],
      ['Reembolso', 'Vencido', null],
      ['Aluguel', 'A vencer', null],
    ]);
    assert.match(r.observacoes![0], /A pagar: R\$\s200,00\. A receber: R\$\s50,00\. Já baixado: R\$\s105,00\./);
  });
});

describe('Saídas', () => {
  it('células', () => {
    assert.equal(formatarCelula('2026-12-02', 'data'), '02/12/2026');
    assert.equal(formatarCelula('Total', 'data'), 'Total');
    assert.equal(formatarCelula(44.44, 'percentual'), '44,44%');
    assert.match(formatarCelula(1500, 'moeda'), /R\$\s1\.500,00/);
    assert.equal(formatarCelula(null, 'moeda'), '');
    assert.equal(formatarCelula(0, 'numero'), '0');
  });

  it('planilha mantém número como número e data em dd/mm/aaaa', () => {
    const p = montarPlanilha(relatorioVendas(VENDAS, INICIO, FIM));
    assert.equal(p.nome, 'Vendas do período');
    assert.equal(p.linhas[0][0], 'Vendas do período');
    assert.equal(p.linhas[1][0], 'Período: 01/12/2026 a 31/12/2026');
    assert.equal(p.primeiraLinhaDados, 4);
    assert.deepEqual(p.linhas[3].slice(0, 2), ['Data', 'Cliente']);
    assert.deepEqual(p.linhas[4], ['02/12/2026', 'Maria', 'João', 'iPhone 13; 2x Capa', 'Pix + Cartão de crédito', 3000, 2000, 100, 900]);
    assert.deepEqual(p.linhas[7], [null, '3 vendas', null, null, null, 4500, 2800, 100, 1600]);
    assert.deepEqual(p.colunasMoeda, [5, 6, 7, 8]);
    assert.equal(p.larguras.length, 9);
  });

  it('nomes de aba e de arquivo', () => {
    assert.equal(nomeDeAba('Contas a pagar/receber: tudo [2026] e mais um pouco de texto'), 'Contas a pagar receber tudo 202');
    assert.equal(nomeDoArquivo('DRE - Resultado do período', INICIO, FIM, 'xlsx'), 'dre-resultado-do-periodo_2026-12-01_a_2026-12-31.xlsx');
    assert.equal(nomeDoArquivo('Vendas', INICIO, INICIO, 'xlsx'), 'vendas_2026-12-01.xlsx');
  });

  it('HTML escapa o conteúdo e deita a página quando há muitas colunas', () => {
    const vendas = relatorioVendas([{ ...VENDAS[0], clienteNome: '<script>x</script>' }], INICIO, FIM);
    const html = relatoriosHtml([vendas, relatorioVendasPorDia([], INICIO, FIM)], { nome: 'Loja & Cia' }, '04/12/2026 10:00');
    assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('Loja &amp; Cia'));
    assert.ok(html.includes('A4 landscape'));
    assert.ok(html.includes('Nada no período.'));
    assert.equal(html.split('<section>').length - 1, 2);
    assert.ok(relatoriosHtml([relatorioVendasPorDia([], INICIO, FIM)], { nome: 'L' }, '').includes('A4 portrait'));
  });
});

describe('Estoque e crediário', () => {
  it('estoque: custo espelha o atacado quando não há custo, e soma o dinheiro parado', () => {
    const r = relatorioEstoque(
      [
        { marca: 'Apple', modelo: 'iPhone 13', capacidade: '128GB', cor: 'Preto', condicao: 'seminovo', imei: '111', ativo: true, status: 'disponivel', custo: 2000, precoAtacado: 2200, preco: 2550, dataCadastro: '2026-11-04T12:00:00-03:00' },
        { marca: 'Apple', modelo: 'iPhone 11', condicao: 'usado', ativo: true, status: 'disponivel', custo: 0, precoAtacado: 1200, preco: 1500 },
        { marca: 'Capa', modelo: 'Silicone', condicao: 'novo', ativo: true, status: 'disponivel', custo: 10, preco: 40, quantidade: 5 },
        { marca: 'Apple', modelo: 'Vendido', condicao: 'usado', ativo: false, status: 'vendido', custo: 9999, preco: 9999 },
      ],
      '2026-12-04'
    );
    assert.deepEqual(r.linhas.map((l) => [l.produto, l.quantidade, l.dias, l.custo, l.custoTotal]), [
      ['Apple iPhone 11', 1, null, 1200, 1200],
      ['Apple iPhone 13 128GB Preto', 1, 30, 2000, 2000],
      ['Capa Silicone', 5, null, 10, 50],
    ]);
    assert.equal(r.total?.quantidade, 7);
    assert.equal(r.total?.custoTotal, 3250);
    assert.equal(r.total?.vendaTotal, 4250);
    assert.match(r.observacoes!.join(' '), /1 item\(ns\) sem custo registrado/);
  });

  it('crediário: parcelas do período, sem contrato cancelado', () => {
    const contratos = [
      { id: 'c1', status: 'ativo' as const, cliente_nome: 'Maria', parcelas: 3 },
      { id: 'c2', status: 'cancelado' as const, cliente_nome: 'Zé', parcelas: 1 },
    ];
    const p = (parcial: Record<string, unknown>) => ({ id: 'p', loja_id: 'l', contrato_id: 'c1', numero: 1, valor: 100, vencimento: '2026-12-10', ...parcial }) as never;
    const r = relatorioCrediario(
      contratos,
      [
        p({ numero: 1, vencimento: '2026-11-10', pago_em: '2026-12-02', valor_pago: 103 }),
        p({ numero: 2, vencimento: '2026-12-03' }),
        p({ numero: 3, vencimento: '2027-01-10' }),
        p({ contrato_id: 'c2', vencimento: '2026-12-05' }),
      ],
      INICIO,
      FIM,
      '2026-12-04'
    );
    assert.deepEqual(r.linhas.map((l) => [l.parcela, l.situacao, l.valorPago]), [
      ['1/3', 'Paga', 103],
      ['2/3', 'Vencida', null],
    ]);
    assert.match(r.observacoes![0], /Em aberto: R\$\s100,00\. Recebido: R\$\s103,00\./);
  });
});

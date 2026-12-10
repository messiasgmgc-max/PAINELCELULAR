import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularComissoes,
  calcularDre,
  conferirCaixa,
  diferencaCaixa,
  fluxoProjetado,
  lerValorDigitado,
  limitesDoMes,
  mesAnterior,
  proximoVencimentoMensal,
  resumoContas,
  situacaoLancamento,
  somarDias,
  valorEfetivo,
  valorEmDinheiro,
  type Lancamento,
  type VendaFinanceiro,
  vendasComoRecebiveis,
} from './regras';

const HOJE = '2026-12-04';

function conta(parcial: Partial<Lancamento>): Lancamento {
  return {
    id: Math.random().toString(36).slice(2),
    loja_id: 'loja',
    tipo: 'pagar',
    descricao: 'Conta',
    categoria: 'Outros',
    pessoa: '',
    valor: 100,
    vencimento: HOJE,
    recorrencia: 'nenhuma',
    ...parcial,
  };
}

function venda(parcial: Partial<VendaFinanceiro>): VendaFinanceiro {
  return { status: 'pago', dataPagamento: '2026-12-02T15:00:00Z', valor: 1000, custo: 700, lucro: 300, taxa_cartao: 0, metodo: 'pix', ...parcial };
}

describe('Datas', () => {
  it('limites do mês, inclusive fevereiro bissexto e mês inválido', () => {
    assert.deepEqual(limitesDoMes('2026-12', HOJE), { mes: '2026-12', inicio: '2026-12-01', fim: '2026-12-31' });
    assert.equal(limitesDoMes('2028-02', HOJE).fim, '2028-02-29');
    assert.equal(limitesDoMes('2026-13', HOJE).mes, '2026-12');
    assert.equal(limitesDoMes('lixo', HOJE).mes, '2026-12');
  });

  it('mês anterior vira o ano', () => {
    assert.equal(mesAnterior('2026-01'), '2025-12');
    assert.equal(mesAnterior('2026-12', 5), '2026-07');
  });

  it('recorrência mensal respeita mês curto e volta ao dia original', () => {
    assert.equal(proximoVencimentoMensal('2026-12-10'), '2027-01-10');
    assert.equal(proximoVencimentoMensal('2027-01-31'), '2027-02-28');
    assert.equal(proximoVencimentoMensal('2027-02-28', 31), '2027-03-31');
  });

  it('soma dias atravessando o mês', () => {
    assert.equal(somarDias('2026-12-30', 3), '2027-01-02');
  });
});

describe('Situação das contas', () => {
  it('pago, vencido, vence hoje e a vencer', () => {
    assert.equal(situacaoLancamento(conta({ pago_em: '2026-12-01', vencimento: '2026-11-01' }), HOJE), 'pago');
    assert.equal(situacaoLancamento(conta({ vencimento: '2026-12-03' }), HOJE), 'vencido');
    assert.equal(situacaoLancamento(conta({ vencimento: HOJE }), HOJE), 'vence_hoje');
    assert.equal(situacaoLancamento(conta({ vencimento: '2026-12-05' }), HOJE), 'a_vencer');
  });

  it('valor efetivo usa o valor pago quando informado', () => {
    assert.equal(valorEfetivo(conta({ valor: 100, pago_em: HOJE, valor_pago: 95 })), 95);
    assert.equal(valorEfetivo(conta({ valor: 100, pago_em: HOJE, valor_pago: null })), 100);
    assert.equal(valorEfetivo(conta({ valor: 100, valor_pago: 95 })), 100);
  });

  it('resumo soma só o que está em aberto e ativo', () => {
    const r = resumoContas(
      [
        conta({ valor: 100, vencimento: '2026-12-01' }),
        conta({ valor: 50, vencimento: '2026-12-08' }),
        conta({ valor: 70, vencimento: '2026-12-30' }),
        conta({ valor: 999, pago_em: HOJE }),
        conta({ valor: 999, ativo: false }),
        conta({ tipo: 'receber', valor: 300, vencimento: '2026-12-02' }),
        conta({ tipo: 'receber', valor: 200, vencimento: '2026-12-20' }),
      ],
      HOJE
    );
    assert.deepEqual(r, {
      pagarAberto: 220,
      pagarVencido: 100,
      pagarProximos7Dias: 150,
      receberAberto: 500,
      receberVencido: 300,
      quantidadeVencidas: 2,
    });
  });
});

describe('DRE', () => {
  it('resultado = lucro bruto - taxas + outras receitas - despesas pagas no período', () => {
    const dre = calcularDre(
      [
        venda({ valor: 1000, custo: 700, lucro: 300, taxa_cartao: 30 }),
        venda({ valor: 500, custo: 400, lucro: null }),
        venda({ status: 'cancelado', valor: 9000, lucro: 9000 }),
        venda({ dataPagamento: '2026-11-30T15:00:00Z', valor: 9000, lucro: 9000 }),
        venda({ ativo: false, valor: 9000, lucro: 9000 }),
      ],
      [
        conta({ categoria: 'Aluguel', valor: 150, pago_em: '2026-12-05' }),
        conta({ categoria: 'Marketing', valor: 60, pago_em: '2026-12-02', valor_pago: 50 }),
        conta({ categoria: 'Aluguel', valor: 500, pago_em: '2026-11-30' }),
        conta({ categoria: 'Salários', valor: 800 }),
        conta({ tipo: 'receber', categoria: 'Serviços', valor: 80, pago_em: '2026-12-10' }),
      ],
      '2026-12-01',
      '2026-12-31'
    );
    assert.equal(dre.quantidadeVendas, 2);
    assert.equal(dre.receitaVendas, 1500);
    assert.equal(dre.custoMercadoria, 1100);
    assert.equal(dre.lucroBruto, 400);
    assert.equal(dre.taxasCartao, 30);
    assert.equal(dre.outrasReceitas, 80);
    assert.equal(dre.despesas, 200);
    assert.deepEqual(dre.despesasPorCategoria, [
      { categoria: 'Aluguel', valor: 150 },
      { categoria: 'Marketing', valor: 50 },
    ]);
    assert.equal(dre.resultado, 250);
    assert.equal(dre.margem, 16.67);
  });

  it('compra de fornecedor paga não é despesa; OS entregue soma no resultado', () => {
    const dre = calcularDre(
      [venda({ valor: 1000, custo: 700, lucro: 300 })],
      [
        conta({ categoria: 'Fornecedores', valor: 5000, pago_em: '2026-12-03', compra_id: 'c1' }),
        conta({ categoria: 'Aluguel', valor: 100, pago_em: '2026-12-03' }),
      ],
      '2026-12-01',
      '2026-12-31',
      [
        { dataEntrada: '2026-12-02T15:00:00Z', status: 'entregue', precoVenda: 400, lucro: 250 },
        { dataEntrada: '2026-12-02T15:00:00Z', status: 'em_andamento', precoVenda: 900, lucro: 900 },
        { dataEntrada: '2026-11-02T15:00:00Z', status: 'entregue', precoVenda: 900, lucro: 900 },
      ]
    );
    assert.equal(dre.despesas, 100);
    assert.equal(dre.comprasPagas, 5000);
    assert.equal(dre.quantidadeOs, 1);
    assert.equal(dre.receitaServicos, 400);
    assert.equal(dre.custoServicos, 150);
    assert.equal(dre.resultado, 450);
    assert.equal(dre.margem, 32.14);
  });

  it('sem vendas a margem é nula, não divisão por zero', () => {
    const dre = calcularDre([], [conta({ pago_em: '2026-12-02' })], '2026-12-01', '2026-12-31');
    assert.equal(dre.resultado, -100);
    assert.equal(dre.margem, null);
  });
});

describe('Fluxo projetado', () => {
  it('vencidas caem em hoje e o saldo acumula', () => {
    const fluxo = fluxoProjetado(
      [
        conta({ valor: 100, vencimento: '2026-11-20' }),
        conta({ tipo: 'receber', valor: 40, vencimento: HOJE }),
        conta({ valor: 30, vencimento: '2026-12-10' }),
        conta({ tipo: 'receber', valor: 500, vencimento: '2026-12-20' }),
        conta({ valor: 999, vencimento: '2027-02-01' }),
        conta({ valor: 999, vencimento: HOJE, pago_em: HOJE }),
      ],
      HOJE,
      30,
      50
    );
    assert.deepEqual(fluxo.dias, [
      { dia: HOJE, entradas: 40, saidas: 100, saldo: -10, incluiVencidas: true },
      { dia: '2026-12-10', entradas: 0, saidas: 30, saldo: -40, incluiVencidas: false },
      { dia: '2026-12-20', entradas: 500, saidas: 0, saldo: 460, incluiVencidas: false },
    ]);
    assert.equal(fluxo.primeiroDiaNegativo, HOJE);
    assert.equal(fluxo.saldoFinal, 460);
    assert.equal(fluxo.entradas, 540);
    assert.equal(fluxo.saidas, 130);
  });
});

describe('Comissões', () => {
  it('agrupa vendedor sem diferenciar maiúsculas e aplica a base da regra', () => {
    const lista = calcularComissoes(
      [
        venda({ vendedor: 'Ana', valor: 1000, lucro: 300, taxa_cartao: 20 }),
        venda({ vendedor: ' ana ', valor: 500, lucro: 100 }),
        venda({ vendedor: 'Bruno', valor: 2000, lucro: 400 }),
        venda({ vendedor: '', valor: 100, lucro: 10 }),
        venda({ vendedor: 'Ana', status: 'cancelado', valor: 5000 }),
      ],
      [
        { vendedor: 'ANA', percentual: 10, base: 'lucro' },
        { vendedor: 'Bruno', percentual: '2', base: 'faturamento' },
      ],
      '2026-12-01',
      '2026-12-31'
    );
    assert.deepEqual(
      lista.map((c) => [c.vendedor, c.quantidade, c.faturamento, c.lucro, c.comissao]),
      [
        ['Bruno', 1, 2000, 400, 40],
        ['Ana', 2, 1500, 380, 38],
        ['Sem vendedor', 1, 100, 10, 0],
      ]
    );
  });

  it('prejuízo não gera comissão negativa', () => {
    const [c] = calcularComissoes(
      [venda({ vendedor: 'Ana', valor: 500, custo: 600, lucro: -100 })],
      [{ vendedor: 'Ana', percentual: 10, base: 'lucro' }],
      '2026-12-01',
      '2026-12-31'
    );
    assert.equal(c.comissao, 0);
  });

  it('calcula comissão fixa por venda de celulares/eletrônicos (R$ 30) + percentual separado em acessórios (5%)', () => {
    const [c] = calcularComissoes(
      [
        // Venda mista: 1 iPhone (eletrônico = R$ 30) + 1 Capinha e Película (acessório R$ 200 -> 5% = R$ 10)
        venda({
          vendedor: 'Carlos',
          valor: 5200,
          lucro: 1000,
          itens: [
            { tipo: 'aparelho', descricao: 'iPhone 16 Pro 256GB', quantidade: 1, total: 5000, custo: 4100 },
            { tipo: 'acessorio', descricao: 'Capinha MagSafe + Película', quantidade: 1, total: 200, custo: 100 },
          ],
        }),
        // Venda só de acessório (sem itens detalhados, via descrição): R$ 400 -> 5% = R$ 20 (NÃO soma R$ 30 de celular)
        venda({
          vendedor: 'Carlos',
          valor: 400,
          lucro: 200,
          descricao: 'Fonte 20W + Cabo USB-C',
        }),
        // Venda de 1 celular sem itens detalhados: soma R$ 30
        venda({
          vendedor: 'Carlos',
          valor: 3500,
          lucro: 700,
          descricao: 'iPhone 15 128GB Preto',
        }),
      ],
      [
        {
          vendedor: 'Carlos',
          percentual: 0,
          base: 'faturamento',
          tipo_calculo: 'valor_fixo_venda',
          valor_fixo_venda: 30,
          acessorio_percentual: 5,
          acessorio_base: 'faturamento',
        },
      ],
      '2026-12-01',
      '2026-12-31'
    );

    assert.equal(c.vendasEletronicos, 2);
    assert.equal(c.comissaoEletronicos, 60);
    assert.equal(c.faturamentoAcessorios, 600);
    assert.equal(c.comissaoAcessorios, 30);
    assert.equal(c.comissao, 90);
  });

  it('ignora vendas de atacado quando incluir_atacado está desmarcado', () => {
    const [c] = calcularComissoes(
      [
        venda({ vendedor: 'Edgard', valor: 5000, descricao: 'iPhone 16 Pro 256GB' }),
        venda({ vendedor: 'Edgard', valor: 4200, tipoEntrega: 'atacado', descricao: 'Atacado WhatsApp' }),
        venda({ vendedor: 'Edgard', valor: 3800, descricao: 'Venda atacado para lojista' }),
      ],
      [
        {
          vendedor: 'Edgard',
          percentual: 0,
          base: 'faturamento',
          tipo_calculo: 'valor_fixo_venda',
          valor_fixo_venda: 30,
          incluir_atacado: false,
        },
      ],
      '2026-12-01',
      '2026-12-31'
    );

    assert.equal(c.quantidade, 1);
    assert.equal(c.faturamento, 5000);
    assert.equal(c.comissao, 30);
    assert.equal(c.incluir_atacado, false);
  });
});

describe('Caixa', () => {
  it('dinheiro da venda: só a parte paga em dinheiro', () => {
    assert.equal(valorEmDinheiro(venda({ metodo: 'dinheiro', valor: 800 })), 800);
    assert.equal(valorEmDinheiro(venda({ metodo: 'pix', valor: 800 })), 0);
    assert.equal(
      valorEmDinheiro(venda({ metodo: 'pix', valor: 800, pagamentos: [{ metodo: 'dinheiro', valor: 300 }, { metodo: 'pix', valor: 500 }] })),
      300
    );
  });

  it('esperado = abertura + vendas em dinheiro do turno + suprimentos - sangrias', () => {
    const c = conferirCaixa(
      { aberto_em: '2026-12-04T12:00:00Z', fechado_em: null, valor_abertura: 200 },
      [
        venda({ dataPagamento: '2026-12-04T13:00:00Z', metodo: 'dinheiro', valor: 500 }),
        venda({ dataPagamento: '2026-12-04T14:00:00Z', metodo: 'pix', valor: 900 }),
        venda({ dataPagamento: '2026-12-04T11:00:00Z', metodo: 'dinheiro', valor: 700 }),
        venda({ dataPagamento: '2026-12-04T15:00:00Z', metodo: 'dinheiro', valor: 700, status: 'cancelado' }),
        venda({ dataPagamento: '2026-12-04T23:00:00Z', metodo: 'dinheiro', valor: 700 }),
      ],
      [
        { tipo: 'suprimento', valor: 50 },
        { tipo: 'sangria', valor: 300 },
      ],
      new Date('2026-12-04T20:00:00Z')
    );
    assert.deepEqual(c, { abertura: 200, vendasDinheiro: 500, quantidadeVendasDinheiro: 1, crediarioDinheiro: 0, quantidadeCrediario: 0, suprimentos: 50, sangrias: 300, esperado: 450 });
    assert.equal(diferencaCaixa(c.esperado, 440), -10);
    assert.equal(diferencaCaixa(c.esperado, 460), 10);
  });
});

describe('Valor digitado', () => {
  it('aceita formato brasileiro e recusa lixo', () => {
    assert.equal(lerValorDigitado('1.234,56'), 1234.56);
    assert.equal(lerValorDigitado('R$ 50'), 50);
    assert.equal(lerValorDigitado('1234.5'), 1234.5);
    assert.equal(lerValorDigitado(''), null);
    assert.equal(lerValorDigitado('abc'), null);
    assert.equal(lerValorDigitado('-5'), null);
  });
});

describe('Caixa com crediário e fiado', () => {
  it('parcela de crediário paga em dinheiro entra no esperado do caixa', () => {
    const sessao = { aberto_em: '2026-12-04T11:00:00Z', fechado_em: null, valor_abertura: 100 };
    const c = conferirCaixa(sessao, [], [], new Date('2026-12-04T20:00:00Z'), [
      { dia: '2026-12-04', valor: 250 },
      { dia: '2026-12-03', valor: 999 },
      { dia: '2026-12-05', valor: 999 },
      { dia: '2026-12-04', valor: 0 },
    ]);
    assert.equal(c.crediarioDinheiro, 250);
    assert.equal(c.quantidadeCrediario, 1);
    assert.equal(c.esperado, 350);
    assert.equal(conferirCaixa(sessao, [], []).crediarioDinheiro, 0);
  });

  it('fiado em aberto vira conta a receber', () => {
    const r = vendasComoRecebiveis([
      { id: 'a', status: 'pendente', valor: 1000, clienteNome: 'Loja do Zé', dataPagamento: '2026-12-01T15:00:00-03:00', dataVencimento: '2026-12-20' },
      { id: 'b', status: 'parcial', valor: 1000, valorPago: 400, dataPagamento: '2026-12-02T15:00:00-03:00' },
      { id: 'c', status: 'parcial', valor: 1000, valorPago: 400, saldoDevedor: 650, dataPagamento: '2026-12-02T15:00:00-03:00' },
      { id: 'd', status: 'pago', valor: 1000, dataPagamento: '2026-12-02T15:00:00-03:00' },
      { id: 'e', status: 'cancelado', valor: 1000, dataPagamento: '2026-12-02T15:00:00-03:00' },
      { id: 'f', status: 'pendente', valor: 1000, metodo: 'crediario', dataPagamento: '2026-12-02T15:00:00-03:00' },
      { id: 'g', status: 'pendente', valor: 1000, ativo: false, dataPagamento: '2026-12-02T15:00:00-03:00' },
      { id: 'h', status: 'parcial', valor: 500, valorPago: 500, dataPagamento: '2026-12-02T15:00:00-03:00' },
    ]);
    assert.deepEqual(
      r.map((l) => [l.id, l.descricao, l.valor, l.vencimento]),
      [
        ['fiado-a', 'Fiado Loja do Zé', 1000, '2026-12-20'],
        ['fiado-b', 'Fiado', 600, '2026-12-02'],
        ['fiado-c', 'Fiado', 650, '2026-12-02'],
      ]
    );
    assert.equal(resumoContas(r, '2026-12-04').receberAberto, 2250);
  });
});

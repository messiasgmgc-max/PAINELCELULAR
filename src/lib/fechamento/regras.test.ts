import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { diaDoFechamento, formasDaVenda, pendenciasDaVenda, resumoFechamento, type VendaFechamento } from './regras';

const celular = { descricao: 'iPhone 15', quantidade: 1, total: 4000, categoria: 'aparelho' };
const capinha = { descricao: 'Capinha', quantidade: 2, total: 100, categoria: 'acessorio' };

function venda(parcial: Partial<VendaFechamento> = {}): VendaFechamento {
  return {
    id: 'v1',
    valor: 4100,
    lucro: 1000,
    status: 'pago',
    vendedor: 'Lucas',
    metodo: 'pix',
    pagamentos: [{ metodo: 'pix', valor: 4100 }],
    itens: [celular, capinha],
    anexos: [{ tipo: 'termo' }, { tipo: 'comprovante' }],
    ...parcial,
  };
}

describe('pendenciasDaVenda', () => {
  it('venda completa não tem pendência', () => assert.deepEqual(pendenciasDaVenda(venda()), []));
  it('aponta foto, vendedor e pagamento que faltam', () => {
    assert.deepEqual(pendenciasDaVenda(venda({ anexos: [], vendedor: ' ', status: 'pendente' })), ['sem_vendedor', 'sem_termo', 'sem_comprovante', 'pagamento_incompleto']);
  });
  it('só acessório não pede termo', () => {
    assert.deepEqual(pendenciasDaVenda(venda({ itens: [capinha], anexos: [{ tipo: 'comprovante' }] })), []);
  });
  it('item antigo, sem categoria, conta como celular e pede termo', () => {
    assert.deepEqual(pendenciasDaVenda(venda({ itens: [{ descricao: 'iPhone', total: 4100 }], anexos: [{ tipo: 'comprovante' }] })), ['sem_termo']);
  });
  it('pago só em dinheiro não pede comprovante', () => {
    assert.deepEqual(pendenciasDaVenda(venda({ pagamentos: [{ metodo: 'dinheiro', valor: 4100 }], anexos: [{ tipo: 'termo' }] })), []);
  });
  it('pago com upgrade e dinheiro (ou só upgrade) não pede comprovante, mas upgrade + pix pede', () => {
    assert.deepEqual(
      pendenciasDaVenda(venda({ pagamentos: [{ metodo: 'trade_in', valor: 2000 }, { metodo: 'dinheiro', valor: 2100 }], anexos: [{ tipo: 'termo' }] })),
      []
    );
    assert.deepEqual(
      pendenciasDaVenda(venda({ pagamentos: [{ metodo: 'trade_in', valor: 4100 }], anexos: [{ tipo: 'termo' }] })),
      []
    );
    assert.deepEqual(
      pendenciasDaVenda(venda({ pagamentos: [{ metodo: 'trade_in', valor: 2000 }, { metodo: 'pix', valor: 2100 }], anexos: [{ tipo: 'termo' }] })),
      ['sem_comprovante']
    );
  });
  it('pagamento menor que o total é incompleto', () => {
    assert.deepEqual(pendenciasDaVenda(venda({ pagamentos: [{ metodo: 'pix', valor: 1000 }] })), ['pagamento_incompleto']);
  });
  it('cancelada não tem pendência', () => assert.deepEqual(pendenciasDaVenda(venda({ status: 'cancelado', anexos: [] })), []));
});

describe('formasDaVenda', () => {
  it('usa o método único quando não há pagamentos', () => {
    assert.deepEqual(formasDaVenda(venda({ pagamentos: null, metodo: 'dinheiro' })), [{ forma: 'dinheiro', valor: 4100 }]);
  });
});

describe('resumoFechamento', () => {
  const vendas = [
    venda({ origem_venda: 'trafego_pago' }),
    venda({ id: 'v2', valor: 90, lucro: 60, vendedor: 'lucas ', origem_venda: 'organico', itens: [{ ...capinha, total: 100 }], pagamentos: [{ metodo: 'dinheiro', valor: 90 }], anexos: [] }),
    venda({ id: 'v3', valor: 2000, lucro: 300, vendedor: 'Karen', itens: [], pagamentos: [{ metodo: 'cartao_credito', valor: 2000 }], anexos: [] }),
    venda({ id: 'v4', status: 'cancelado', origem_venda: 'organico' }),
  ];
  const r = resumoFechamento(vendas);

  it('soma só as vendas válidas', () => {
    assert.equal(r.quantidade, 3);
    assert.equal(r.canceladas, 1);
    assert.equal(r.faturamento, 6190);
    assert.equal(r.lucro, 1360);
    assert.equal(r.comPendencia, 1);
  });
  it('junta o mesmo vendedor escrito de jeitos diferentes', () => {
    assert.deepEqual(r.porVendedor, [
      { vendedor: 'Lucas', quantidade: 2, faturamento: 4190 },
      { vendedor: 'Karen', quantidade: 1, faturamento: 2000 },
    ]);
  });
  it('separa celular de acessório e rateia o desconto', () => {
    assert.deepEqual(r.porCategoria, [
      { categoria: 'aparelho', unidades: 1, faturamento: 4000 },
      { categoria: 'outro', unidades: 1, faturamento: 2000 },
      { categoria: 'acessorio', unidades: 4, faturamento: 190 },
    ]);
  });
  it('soma por forma de pagamento', () => {
    assert.deepEqual(r.porForma, [
      { forma: 'pix', valor: 4100 },
      { forma: 'cartao_credito', valor: 2000 },
      { forma: 'dinheiro', valor: 90 },
    ]);
  });
  it('separa orgânico, tráfego pago e não informado', () => {
    assert.deepEqual(r.porOrigem, [
      { origem: 'trafego_pago', quantidade: 1, faturamento: 4100 },
      { origem: 'nao_informado', quantidade: 1, faturamento: 2000 },
      { origem: 'organico', quantidade: 1, faturamento: 90 },
    ]);
  });
});

describe('diaDoFechamento', () => {
  it('aceita dia até hoje e recusa futuro ou lixo', () => {
    assert.equal(diaDoFechamento('2026-12-01', '2026-12-06'), '2026-12-01');
    assert.equal(diaDoFechamento('2026-12-31', '2026-12-06'), '2026-12-06');
    assert.equal(diaDoFechamento('ontem', '2026-12-06'), '2026-12-06');
  });
});

describe('pedido de cancelamento', () => {
  const base = { id: 'v1', valor: 100, status: 'pago', vendedor: 'Lucas', pagamentos: [{ metodo: 'dinheiro', valor: 100 }], itens: [{ descricao: 'Película', categoria: 'acessorio' }] };
  it('entra e sai dos anexos sem mexer nas fotos', async () => {
    const { anexosComPedido, pedidoDeCancelamento, pendenciasDaVenda } = await import('./regras');
    const foto = { tipo: 'comprovante', caminho: 'x.jpg' };
    const com = anexosComPedido([foto], { motivo: 'cliente desistiu', enviado_por: 'Lucas', em: '2026-12-06T10:00:00Z' });
    assert.equal(com.length, 2);
    assert.equal(pedidoDeCancelamento({ anexos: com })?.motivo, 'cliente desistiu');
    assert.deepEqual(pendenciasDaVenda({ ...base, anexos: com }), ['cancelamento_pedido']);
    const de_novo = anexosComPedido(com, { motivo: 'outro', enviado_por: 'Lucas', em: '2026-12-06T11:00:00Z' });
    assert.equal(de_novo.length, 2);
    assert.deepEqual(anexosComPedido(de_novo, null), [foto]);
    assert.deepEqual(pendenciasDaVenda({ ...base, anexos: [foto] }), []);
  });
});

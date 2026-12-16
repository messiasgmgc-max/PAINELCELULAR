import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dadosReciboDaVenda, emailValidoParaRecibo, formaDePagamentoDaVenda, telefoneValidoParaRecibo } from './reciboDaVenda';

const venda = {
  id: '11111111-2222-3333-4444-555555abcdef',
  clienteNome: 'Maria',
  vendedor: 'Lucas',
  valor: 5060,
  itens: [
    { descricao: 'iPhone 13 128GB Preto', imei: '356789012345678', quantidade: 1, valorExibir: 5000, total: 5000 },
    { descricao: 'Película', quantidade: 3, valorExibir: 20, total: 0 },
  ],
  pagamentos: [
    { metodo: 'pix', valor: 2000, parcelas: 1 },
    { metodo: 'cartao_credito', valor: 3060, parcelas: 3 },
  ],
};

describe('dadosReciboDaVenda', () => {
  const d = dadosReciboDaVenda({ venda, loja: { nome: 'Lucas Imports', garantia_dias: 180 }, cliente: { nome: 'Maria Silva', telefone: '31999990000' }, linkRecibo: 'https://x/recibo/1' });
  it('leva todos os itens, com quantidade e total', () => {
    assert.deepEqual(d.itens?.map((i) => [i.modelo, i.valor]), [['iPhone 13 128GB Preto', 5000], ['3x Película', 60]]);
    assert.equal(d.aparelho.imei, '356789012345678');
  });
  it('código, pagamento, garantia e cliente do cadastro', () => {
    assert.equal(d.codigoVenda, 'ABCDEF');
    assert.equal(d.pagamento.forma, 'PIX + Cartão de crédito 3x');
    assert.equal(d.pagamento.valorFinal, 5060);
    assert.equal(d.diasGarantia, 180);
    assert.equal(d.cliente.nome, 'Maria Silva');
  });
  it('sem cadastro usa o nome da venda e 90 dias', () => {
    const s = dadosReciboDaVenda({ venda, loja: null, cliente: null });
    assert.equal(s.cliente.nome, 'Maria');
    assert.equal(s.diasGarantia, 90);
  });
  it('venda antiga sem pagamentos usa o método', () => assert.equal(formaDePagamentoDaVenda({ metodo: 'dinheiro' }), 'Dinheiro'));
  it('inclui aparelho de upgrade, valor de entrada e volta líquida quando há pagamento trade_in', () => {
    const r = dadosReciboDaVenda({
      venda: {
        ...venda,
        valor: 5000,
        pagamentos: [
          { metodo: 'trade_in', valor: 2200, parcelas: 1, descricao: 'iPhone 13 128GB Preto', imei: '350000000000001' },
          { metodo: 'pix', valor: 2800, parcelas: 1 },
        ],
      },
      loja: null,
      cliente: null,
    });
    assert.equal(r.pagamento.forma, 'Upgrade + PIX');
    assert.equal(r.pagamento.valorTotal, 5000);
    assert.equal(r.pagamento.valorEntrada, 2200);
    assert.equal(r.pagamento.valorFinal, 2800);
    assert.deepEqual(r.upgrades, [{ modelo: 'iPhone 13 128GB Preto', imei: '350000000000001', valor: 2200 }]);
  });
  it('extrai a assinatura digital do cliente a partir de vendas.anexos (termo_assinado)', () => {
    const assinatura =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const r = dadosReciboDaVenda({
      venda: {
        ...venda,
        anexos: [{ tipo: 'termo_assinado', url: assinatura, caminho: '', cliente_nome: 'Maria Silva' }],
      },
      loja: { nome: 'Lucas Imports', assinatura_url: 'https://exemplo.com/loja.png' },
      cliente: { nome: 'Maria Silva' },
    });
    assert.equal(r.cliente.assinaturaUrl, assinatura);
    assert.equal(r.loja.assinaturaUrl, 'https://exemplo.com/loja.png');
  });
});

describe('contatos do recibo', () => {
  it('telefone', () => {
    assert.equal(telefoneValidoParaRecibo('(31) 99999-0000'), true);
    assert.equal(telefoneValidoParaRecibo('5531999990000'), true);
    assert.equal(telefoneValidoParaRecibo('00000000000'), false);
    assert.equal(telefoneValidoParaRecibo('9999'), false);
    assert.equal(telefoneValidoParaRecibo(''), false);
  });
  it('e-mail', () => {
    assert.equal(emailValidoParaRecibo('a@b.com'), true);
    assert.equal(emailValidoParaRecibo('a@b'), false);
    assert.equal(emailValidoParaRecibo(null), false);
  });
});

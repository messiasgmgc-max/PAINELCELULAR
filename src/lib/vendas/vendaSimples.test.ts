import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Aparelho } from '@/lib/db/types';
import {
  ajustarItem,
  anexosFaltando,
  caminhoDoAnexo,
  categoriaDoItem,
  comissaoDaVenda,
  extensaoDoAnexo,
  garantiasDaVenda,
  itemAvulso,
  itemDoEstoque,
  montarVendaSimples,
  validarVendaSimples,
  type EntradaVendaSimples,
} from './vendaSimples';

function aparelho(parcial: Partial<Aparelho> = {}): Aparelho {
  return {
    id: 'a1',
    marca: 'Apple',
    modelo: 'iPhone 15',
    capacidade: '128GB',
    cor: 'Preto',
    imei: '356789012345678',
    condicao: 'seminovo',
    preco: 4000,
    custo: 3000,
    dataCadastro: '2026-12-01',
    ativo: true,
    lojaId: 'loja',
    ...parcial,
  };
}

const capinha = aparelho({ id: 'a2', categoria: 'acessorio', marca: '', modelo: 'Capinha silicone', capacidade: '', cor: '', imei: '', preco: 50, custo: 10, quantidade: 10 });

function entrada(parcial: Partial<EntradaVendaSimples> = {}): EntradaVendaSimples {
  return {
    itens: [itemDoEstoque(aparelho(), 'i1'), itemDoEstoque(capinha, 'i2', 2)],
    clienteId: 'cli',
    clienteNome: 'Maria',
    vendedor: 'Lucas',
    pagamentos: [{ id: 'p1', metodo: 'pix', valor: 4100, parcelas: 1 }],
    origemVenda: 'organico',
    lojaId: 'loja',
    garantiaDias: 180,
    agora: new Date('2026-12-06T15:00:00Z'),
    ...parcial,
  };
}

describe('categoriaDoItem', () => {
  it('item antigo, sem categoria, conta como celular', () => {
    assert.equal(categoriaDoItem({}), 'aparelho');
    assert.equal(categoriaDoItem({ categoria: 'qualquer' }), 'aparelho');
  });
  it('mantém a categoria gravada', () => {
    assert.equal(categoriaDoItem({ categoria: 'acessorio' }), 'acessorio');
    assert.equal(categoriaDoItem({ categoria: 'Servico' }), 'servico');
  });
});

describe('itens', () => {
  it('leva modelo, capacidade, cor e IMEI do celular avulso para a venda', () => {
    const detalhes = { imei: '35678901 2345678', cor: 'azul', capacidade: '256 GB' };
    const item = itemAvulso('cel-avulso', 'iPhone 15', 4100, 'aparelho', 1, detalhes);
    const resultado = montarVendaSimples(entrada({ itens: [item] }));
    assert.equal(item.descricao, 'iPhone 15 256GB Azul');
    assert.equal(item.imei, '356789012345678');
    assert.deepEqual(resultado.venda.itens, [item]);
    assert.deepEqual(resultado.aparelhoIds, []);
    assert.equal(itemAvulso('outro', 'Película', 50, 'acessorio', 1, detalhes).imei, undefined);
  });
  it('copia categoria, custo, preço e IMEI do estoque', () => {
    const item = itemDoEstoque(aparelho(), 'i1');
    assert.equal(item.categoria, 'aparelho');
    assert.equal(item.descricao, 'Apple iPhone 15 128GB Preto');
    assert.equal(item.total, 4000);
    assert.equal(item.valorInterno, 3000);
    assert.equal(item.imei, '356789012345678');
  });
  it('não deixa vender mais unidades do que o lote tem', () => {
    assert.equal(itemDoEstoque(capinha, 'i', 30).quantidade, 10);
    assert.equal(itemDoEstoque(aparelho(), 'i', 3).quantidade, 1);
    assert.equal(ajustarItem(itemDoEstoque(capinha, 'i'), { quantidade: 99 }, 10).quantidade, 10);
  });
  it('refaz o total ao mudar preço ou quantidade', () => {
    const item = ajustarItem(itemDoEstoque(capinha, 'i'), { valorExibir: 40, quantidade: 3 }, 10);
    assert.equal(item.total, 120);
  });
  it('item avulso entra sem aparelho e com a categoria escolhida', () => {
    const item = itemAvulso('i', ' Troca de tela ', 350, 'servico');
    assert.equal(item.descricao, 'Troca de tela');
    assert.equal(item.aparelhoId, undefined);
    assert.equal(item.categoria, 'servico');
    assert.equal(item.total, 350);
  });
});

describe('validarVendaSimples', () => {
  it('aceita a venda completa', () => assert.equal(validarVendaSimples(entrada()), null));
  it('exige item, vendedor, cliente e origem da venda', () => {
    assert.match(validarVendaSimples(entrada({ itens: [] })) || '', /Adicione/);
    assert.match(validarVendaSimples(entrada({ vendedor: ' ' })) || '', /quem vendeu/);
    assert.match(validarVendaSimples(entrada({ clienteNome: '' })) || '', /cliente/);
    assert.match(validarVendaSimples(entrada({ origemVenda: null })) || '', /orgânico ou tráfego pago/i);
  });
  it('recusa pagamento maior que o total', () => {
    assert.match(validarVendaSimples(entrada({ pagamentos: [{ id: 'p', metodo: 'pix', valor: 5000, parcelas: 1 }] })) || '', /passa do total/);
  });
  it('exige modelo e valida bateria quando há pagamento upgrade', () => {
    assert.match(
      validarVendaSimples(entrada({ pagamentos: [{ id: 't', metodo: 'trade_in', valor: 2000, parcelas: 1 }, { id: 'p', metodo: 'pix', valor: 2100, parcelas: 1 }], upgrade: null })) || '',
      /modelo do aparelho/i
    );
    assert.match(
      validarVendaSimples(entrada({ pagamentos: [{ id: 't', metodo: 'trade_in', valor: 2000, parcelas: 1 }], upgrade: { modelo: 'iPhone 13', bateria: '120' } })) || '',
      /1 a 100/
    );
    assert.equal(
      validarVendaSimples(entrada({ pagamentos: [{ id: 't', metodo: 'trade_in', valor: 0, parcelas: 1 }, { id: 'p', metodo: 'pix', valor: 4100, parcelas: 1 }], upgrade: { modelo: 'iPhone 13', bateria: '88' } })),
      null
    );
  });
});

describe('montarVendaSimples', () => {
  it('soma valor, custo e lucro e lista cada aparelho uma vez', () => {
    const { venda, aparelhoIds, tradeIn } = montarVendaSimples(entrada());
    assert.equal(venda.valor, 4100);
    assert.equal(venda.custo, 3020);
    assert.equal(venda.lucro, 1080);
    assert.equal(venda.status, 'pago');
    assert.equal(venda.metodo, 'pix');
    assert.equal(venda.garantia, '180 dias');
    assert.equal(venda.vendedor, 'Lucas');
    assert.equal(venda.origem_venda, 'organico');
    assert.deepEqual(aparelhoIds, ['a1', 'a2']);
    assert.equal(tradeIn, null);
  });
  it('grava trafego_pago quando escolhido', () => {
    const { venda } = montarVendaSimples(entrada({ origemVenda: 'trafego_pago' }));
    assert.equal(venda.origem_venda, 'trafego_pago');
  });
  it('fica pendente quando o pagamento não fecha o total e ignora forma zerada', () => {
    const { venda } = montarVendaSimples(
      entrada({
        pagamentos: [
          { id: 'p1', metodo: 'dinheiro', valor: 0, parcelas: 1 },
          { id: 'p2', metodo: 'cartao_credito', valor: 1000, parcelas: 3 },
        ],
      })
    );
    assert.equal(venda.status, 'pendente');
    assert.deepEqual(venda.pagamentos, [{ id: 'p2', metodo: 'cartao_credito', valor: 1000, parcelas: 3 }]);
    assert.equal(venda.metodo, 'cartao_credito');
  });
  it('grava dados do upgrade em pagamentos, descricao e payload tradeIn para o estoque', () => {
    const { venda, tradeIn } = montarVendaSimples(
      entrada({
        pagamentos: [
          { id: 't1', metodo: 'trade_in', valor: 2000, parcelas: 1 },
          { id: 'p1', metodo: 'pix', valor: 2100, parcelas: 1 },
        ],
        upgrade: {
          modelo: 'iPhone 13 Pro',
          capacidade: '128GB',
          cor: 'Grafite',
          imei: '351111222233334',
          bateria: '88',
          observacoes: 'Sem riscos',
          entrarNoEstoque: true,
        },
      })
    );
    assert.equal(venda.metodo, 'pix');
    assert.equal(venda.status, 'pago');
    assert.match(String(venda.descricao), /Upgrade: iPhone 13 Pro 128GB Grafite \(IMEI: 351111222233334\) \(Avaliado em R\$ 2000,00\)/);
    assert.deepEqual(venda.pagamentos, [
      {
        id: 't1',
        metodo: 'trade_in',
        valor: 2000,
        parcelas: 1,
        descricao: 'iPhone 13 Pro 128GB Grafite',
        imei: '351111222233334',
        bateria: '88%',
        observacao: 'Sem riscos',
      },
      { id: 'p1', metodo: 'pix', valor: 2100, parcelas: 1 },
    ]);
    assert.equal(tradeIn?.marca, 'Apple');
    assert.equal(tradeIn?.modelo, 'iPhone 13 Pro');
    assert.equal(tradeIn?.custo, 2000);
    assert.equal(tradeIn?.preco, 2600);
    assert.equal(tradeIn?.saude_bateria, '88%');
  });
  it('respeita entrarNoEstoque=false e aceita upgrade com valor 0 marcando CUSTO_PENDENTE quando entra', () => {
    const semEstoque = montarVendaSimples(
      entrada({
        pagamentos: [{ id: 't1', metodo: 'trade_in', valor: 1500, parcelas: 1 }],
        upgrade: { modelo: 'Galaxy S23', entrarNoEstoque: false },
      })
    );
    assert.equal(semEstoque.tradeIn, null);

    const custoZero = montarVendaSimples(
      entrada({
        pagamentos: [
          { id: 't1', metodo: 'trade_in', valor: 0, parcelas: 1 },
          { id: 'p1', metodo: 'pix', valor: 4100, parcelas: 1 },
        ],
        upgrade: { modelo: 'iPhone 12', condicao: 'novo', entrarNoEstoque: true },
      })
    );
    assert.equal((custoZero.venda.pagamentos as Array<{ metodo: string }>).length, 2);
    assert.equal(custoZero.tradeIn?.custo, 0);
    assert.equal(custoZero.tradeIn?.condicao, 'novo');
    assert.match(String(custoZero.tradeIn?.observacoes), /CUSTO_PENDENTE/);
  });

  it('permite dois upgrades mais Pix com dados e valores independentes', () => {
    const e = entrada({
      pagamentos: [
        { id: 't1', metodo: 'trade_in', valor: 1800, parcelas: 1 },
        { id: 't2', metodo: 'trade_in', valor: 1200, parcelas: 1 },
        { id: 'p1', metodo: 'pix', valor: 1100, parcelas: 1 },
      ],
      upgrades: {
        t1: {
          modelo: 'iPhone 13',
          capacidade: '128GB',
          cor: 'Azul',
          imei: '351111222233334',
          bateria: '87',
          observacoes: 'Tela ok',
          entrarNoEstoque: true,
        },
        t2: {
          modelo: 'Galaxy S22',
          capacidade: '256GB',
          cor: 'Preto',
          imei: '359999888877776',
          bateria: '91',
          observacoes: 'Com caixa',
          entrarNoEstoque: true,
        },
      },
    });
    assert.equal(validarVendaSimples(e), null);

    const { venda, tradeIn } = montarVendaSimples(e);
    assert.equal(venda.valor, 4100);
    assert.equal(venda.status, 'pago');
    assert.equal(venda.metodo, 'pix');
    assert.match(
      String(venda.descricao),
      /Upgrade: iPhone 13 128GB Azul \(IMEI: 351111222233334\) \(Avaliado em R\$ 1800,00\) \+ Galaxy S22 256GB Preto \(IMEI: 359999888877776\) \(Avaliado em R\$ 1200,00\)/
    );
    assert.deepEqual(venda.pagamentos, [
      {
        id: 't1',
        metodo: 'trade_in',
        valor: 1800,
        parcelas: 1,
        descricao: 'iPhone 13 128GB Azul',
        imei: '351111222233334',
        bateria: '87%',
        observacao: 'Tela ok',
      },
      {
        id: 't2',
        metodo: 'trade_in',
        valor: 1200,
        parcelas: 1,
        descricao: 'Galaxy S22 256GB Preto',
        imei: '359999888877776',
        bateria: '91%',
        observacao: 'Com caixa',
      },
      { id: 'p1', metodo: 'pix', valor: 1100, parcelas: 1 },
    ]);
    assert.equal(tradeIn?.modelo, 'iPhone 13');
    assert.equal(tradeIn?.custo, 1800);
    const adicionais = tradeIn?.adicionais as Array<Record<string, unknown>>;
    assert.equal(Array.isArray(adicionais), true);
    assert.equal(adicionais.length, 1);
    assert.equal(adicionais[0].marca, 'Samsung');
    assert.equal(adicionais[0].modelo, 'Galaxy S22');
    assert.equal(adicionais[0].custo, 1200);
    assert.equal(adicionais[0].saude_bateria, '91%');
  });

  it('mantem venda pendente quando um dos upgrades esta sem valor avaliado e separa a volta em Pix', () => {
    const e = entrada({
      pagamentos: [
        { id: 't1', metodo: 'trade_in', valor: 1500, parcelas: 1 },
        { id: 't2', metodo: 'trade_in', valor: 0, parcelas: 1 },
        { id: 'p1', metodo: 'pix', valor: 1000, parcelas: 1 },
      ],
      upgrades: {
        t1: { modelo: 'iPhone 12', entrarNoEstoque: true },
        t2: { modelo: 'iPhone 11', bateria: '82', entrarNoEstoque: true },
      },
    });
    assert.equal(validarVendaSimples(e), null);
    const { venda, tradeIn } = montarVendaSimples(e);
    assert.equal(venda.status, 'pendente');
    assert.equal(venda.metodo, 'pix');
    assert.equal((venda.pagamentos as Array<Record<string, unknown>>).length, 3);
    assert.equal(tradeIn?.custo, 1500);
    const adicionais = tradeIn?.adicionais as Array<Record<string, unknown>>;
    assert.equal(adicionais.length, 1);
    assert.equal(adicionais[0].modelo, 'iPhone 11');
    assert.equal(adicionais[0].custo, 0);
    assert.match(String(adicionais[0].observacoes), /CUSTO_PENDENTE/);
  });

  it('valida modelo e bateria de cada aparelho em vendas com multiplos upgrades', () => {
    assert.match(
      validarVendaSimples(
        entrada({
          pagamentos: [
            { id: 't1', metodo: 'trade_in', valor: 1000, parcelas: 1 },
            { id: 't2', metodo: 'trade_in', valor: 1000, parcelas: 1 },
          ],
          upgrades: {
            t1: { modelo: 'iPhone 13' },
            t2: { modelo: ' ' },
          },
        })
      ) || '',
      /aparelho 2/i
    );
    assert.match(
      validarVendaSimples(
        entrada({
          pagamentos: [
            { id: 't1', metodo: 'trade_in', valor: 1000, parcelas: 1 },
            { id: 't2', metodo: 'trade_in', valor: 1000, parcelas: 1 },
            { id: 'p1', metodo: 'pix', valor: 2500, parcelas: 1 },
          ],
          upgrades: {
            t1: { modelo: 'iPhone 13' },
            t2: { modelo: 'iPhone 12' },
          },
        })
      ) || '',
      /passa do total/i
    );
  });
});

describe('garantiasDaVenda', () => {
  it('cria garantia só para os celulares', () => {
    const e = entrada();
    const garantias = garantiasDaVenda(
      { id: '11111111-2222-3333-4444-555555abcdef', clienteId: 'cli', clienteNome: 'Maria', dataPagamento: '2026-12-06T15:00:00Z', loja_id: 'loja' },
      e.itens,
      180
    );
    assert.equal(garantias.length, 1);
    assert.equal(garantias[0].aparelhoDescricao, 'Apple iPhone 15 128GB Preto - IMEI 356789012345678');
    assert.equal(garantias[0].diasGarantia, 180);
    assert.equal(garantias[0].dataInicio, '2026-12-06');
    assert.equal(garantias[0].descricao, 'Garantia da venda #ABCDEF');
  });
  it('usa 90 dias quando a loja não configurou', () => {
    const g = garantiasDaVenda({ id: 'v', loja_id: 'loja' }, [{ descricao: 'iPhone' }]);
    assert.equal(g[0].diasGarantia, 90);
  });
});

describe('comissaoDaVenda', () => {
  it('calcula sobre faturamento ou lucro', () => {
    assert.equal(comissaoDaVenda({ valor: 4100, lucro: 1080 }, 2, 'faturamento'), 82);
    assert.equal(comissaoDaVenda({ valor: 4100, lucro: 1080 }, 10, 'lucro'), 108);
    assert.equal(comissaoDaVenda({ valor: 100, lucro: -50 }, 10, 'lucro'), 0);
  });
});

describe('anexos', () => {
  it('diz quais fotos faltam', () => {
    assert.deepEqual(anexosFaltando(null), ['termo', 'comprovante']);
    assert.deepEqual(anexosFaltando([{ tipo: 'termo' }]), ['comprovante']);
    assert.deepEqual(anexosFaltando([{ tipo: 'termo' }, { tipo: 'comprovante' }]), []);
  });
  it('aceita só imagem e PDF e guarda na pasta da loja e da venda', () => {
    assert.equal(extensaoDoAnexo('image/jpeg'), 'jpg');
    assert.equal(extensaoDoAnexo('application/zip'), null);
    assert.equal(caminhoDoAnexo('loja', 'venda', 'termo', 'jpg', new Date(1000)), 'loja/venda/termo-1000.jpg');
    assert.equal(caminhoDoAnexo('loja', 'venda', 'upgrade', 'jpg', new Date(2000)), 'loja/venda/upgrade-2000.jpg');
  });
});

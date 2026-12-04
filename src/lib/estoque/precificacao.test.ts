import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  anotarServico,
  aplicarServico,
  custoEfetivo,
  custoEhEspelhoDoAtacado,
  custoRegistrado,
  listarServicos,
  precosPeloCusto,
  temCustoRegistrado,
} from './precificacao';

describe('Custo do aparelho', () => {
  it('sem custo registrado, o atacado faz o papel de custo', () => {
    const aparelho = { custo: 0, precoAtacado: 4200, preco: 4600 };
    assert.equal(custoRegistrado(aparelho), 0);
    assert.equal(custoEfetivo(aparelho), 4200);
    assert.equal(custoEhEspelhoDoAtacado(aparelho), true);
    assert.equal(custoEfetivo({ custo: null, preco_atacado: '3900,50' }), 3900.5);
  });

  it('com custo registrado, vale o custo', () => {
    const aparelho = { custo: 4000, precoAtacado: 4200, preco: 4550 };
    assert.equal(custoEfetivo(aparelho), 4000);
    assert.equal(temCustoRegistrado(aparelho), true);
    assert.equal(custoEhEspelhoDoAtacado(aparelho), false);
  });

  it('sem custo e sem atacado não há custo', () => {
    assert.equal(custoEfetivo({ preco: 5000 }), 0);
    assert.equal(custoEhEspelhoDoAtacado({ preco: 5000 }), false);
    assert.equal(custoEfetivo(null), 0);
    assert.equal(custoEfetivo({ custo: -5, precoAtacado: 'abc' }), 0);
  });

  it('preços padrão: atacado = custo + 200, venda = atacado + 350', () => {
    assert.deepEqual(precosPeloCusto(4000), { precoAtacado: 4200, preco: 4550 });
    assert.deepEqual(precosPeloCusto(0), { precoAtacado: 0, preco: 0 });
  });
});

describe('Serviço no aparelho', () => {
  it('com custo registrado, sobe custo, atacado e venda', () => {
    assert.deepEqual(aplicarServico({ custo: 4000, precoAtacado: 4200, preco: 4550 }, 300), {
      somaNoCusto: true,
      custo: 4300,
      precoAtacado: 4500,
      preco: 4850,
    });
  });

  it('mantém a margem que a loja escolheu', () => {
    assert.deepEqual(aplicarServico({ custo: 4000, precoAtacado: 4100, preco: 5000 }, 150.5), {
      somaNoCusto: true,
      custo: 4150.5,
      precoAtacado: 4250.5,
      preco: 5150.5,
    });
  });

  it('quem não tinha atacado ou venda ganha o preço padrão', () => {
    assert.deepEqual(aplicarServico({ custo: 1000 }, 100), { somaNoCusto: true, custo: 1100, precoAtacado: 1300, preco: 1650 });
  });

  it('custo espelho do atacado não sobe', () => {
    assert.deepEqual(aplicarServico({ custo: 0, precoAtacado: 4200, preco: 4600 }, 300), {
      somaNoCusto: false,
      custo: 0,
      precoAtacado: 4200,
      preco: 4600,
    });
  });

  it('serviço sem valor não muda nada', () => {
    assert.equal(aplicarServico({ custo: 4000, precoAtacado: 4200, preco: 4550 }, 0).somaNoCusto, false);
  });

  it('histórico fica nas observações', () => {
    const obs = anotarServico('Aparelho de vitrine', { data: '2026-12-04', descricao: 'Troca de tela | original]', valor: 300, somouNoCusto: true });
    assert.equal(obs, 'Aparelho de vitrine\n[SERVICO:data=2026-12-04|descricao=Troca de tela original|valor=300|somou=1]');
    const dois = anotarServico(obs, { data: '2026-12-05', descricao: 'Bateria', valor: 120.5, somouNoCusto: false });
    assert.deepEqual(listarServicos(dois), [
      { data: '2026-12-04', descricao: 'Troca de tela original', valor: 300, somouNoCusto: true },
      { data: '2026-12-05', descricao: 'Bateria', valor: 120.5, somouNoCusto: false },
    ]);
    assert.deepEqual(listarServicos(null), []);
    assert.equal(anotarServico('', { data: 'x', descricao: 'y', valor: 1, somouNoCusto: false }).startsWith('[SERVICO:'), true);
  });
});

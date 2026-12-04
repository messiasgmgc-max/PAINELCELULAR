import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { adicionarForma, aplicarTroca, receberRestante, restante, somaPagamentos, valorTrocaPelaVolta, type PagamentoPdv } from './pagamentos';

let n = 0;
const p = (metodo: string, valor: number, parcelas = 1): PagamentoPdv => ({ id: `p${(n += 1)}`, metodo, valor, parcelas });
const resumo = (lista: PagamentoPdv[]) => lista.map((x) => [x.metodo, x.valor]);

describe('Formas de pagamento do PDV', () => {
  it('soma e restante', () => {
    assert.equal(somaPagamentos([p('pix', 100.1), p('dinheiro', 200.2)]), 300.3);
    assert.equal(restante([p('pix', 1000)], 4000), 3000);
    assert.equal(restante([p('pix', 5000)], 4000), 0);
  });

  it('adicionar forma já vem com o que falta', () => {
    assert.deepEqual(resumo(adicionarForma([p('pix', 1500)], 4000, p('cartao_credito', 0))), [['pix', 1500], ['cartao_credito', 2500]]);
    assert.deepEqual(resumo(adicionarForma([p('pix', 4000)], 4000, p('dinheiro', 0))), [['pix', 4000], ['dinheiro', 0]]);
  });

  it('só sei a volta: o aparelho vale o total menos a volta', () => {
    assert.equal(valorTrocaPelaVolta(4000, 1500), 2500);
    assert.equal(valorTrocaPelaVolta(1500, 1500), 0);
    assert.equal(valorTrocaPelaVolta(1000, 1500), 0);
  });

  it('aplicar a troca ajusta a outra forma quando é uma só', () => {
    assert.deepEqual(resumo(aplicarTroca([p('pix', 0)], 2500, 4000, p('trade_in', 0))), [['trade_in', 2500], ['pix', 1500]]);
    assert.deepEqual(resumo(aplicarTroca([p('pix', 4000)], 2500, 4000, p('trade_in', 0))), [['trade_in', 2500], ['pix', 1500]]);
  });

  it('troca sem valor é aceita e não mexe no que o cliente paga', () => {
    assert.deepEqual(resumo(aplicarTroca([p('pix', 1500)], 0, 1500, p('trade_in', 0))), [['trade_in', 0], ['pix', 1500]]);
  });

  it('com duas formas digitadas, a troca não altera os valores', () => {
    const r = aplicarTroca([p('pix', 500), p('cartao_credito', 1000, 3)], 2500, 4000, p('trade_in', 0));
    assert.deepEqual(resumo(r), [['trade_in', 2500], ['pix', 500], ['cartao_credito', 1000]]);
    assert.equal(r[2].parcelas, 3);
  });

  it('trocar o aparelho atualiza a linha existente em vez de duplicar', () => {
    const r = aplicarTroca([p('trade_in', 2500), p('pix', 1500)], 2000, 4000, p('trade_in', 0));
    assert.deepEqual(resumo(r), [['trade_in', 2000], ['pix', 2000]]);
  });

  it('carrinho vazio: guarda a troca sem zerar a outra forma', () => {
    assert.deepEqual(resumo(aplicarTroca([p('pix', 300)], 1000, 0, p('trade_in', 0))), [['trade_in', 1000], ['pix', 300]]);
  });

  it('receber valor total mantém a troca', () => {
    assert.deepEqual(resumo(receberRestante([p('trade_in', 2500), p('pix', 10), p('dinheiro', 20)], 4000, p('dinheiro', 0))), [['trade_in', 2500], ['pix', 1500]]);
    assert.deepEqual(resumo(receberRestante([p('cartao_debito', 0)], 4000, p('dinheiro', 0))), [['cartao_debito', 4000]]);
  });
});

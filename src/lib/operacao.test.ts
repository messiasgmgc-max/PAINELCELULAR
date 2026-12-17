import test from 'node:test';
import assert from 'node:assert/strict';
import { conciliar, dataLocal, lerExtrato } from './operacao';

const csv = 'data;forma;bruto;taxa;liquido\n17/12/2026;cartão;150,00;4,50;145,50';
test('concilia em centavos e alerta diferença de taxa registrada', () => {
  const extrato = lerExtrato(csv);
  const resultado = conciliar([{ id: 'v1', data: '2026-12-17', forma: 'cartao', bruto: 15000, taxaEsperada: 400 }], extrato);
  assert.equal(resultado.linhas[0].diferencaTaxa, 50);
  assert.equal(resultado.linhas[0].status, 'Taxa divergente');
  assert.deepEqual(resultado.semExtrato, []);
});
test('extrato duplicado nunca concilia sozinho com pagamento único', () => {
  const [e] = lerExtrato(csv);
  const resultado = conciliar([{ id: 'v1', data: e.data, forma: e.forma, bruto: e.bruto }], [e, { ...e, linha: 3 }]);
  assert.equal(resultado.semExtrato.length, 1);
  assert.ok(resultado.linhas.every(l => l.status === 'Ambíguo' && !l.venda));
});
test('recusa datas e valores inconsistentes e calcula a data em Brasília', () => {
  assert.throws(() => lerExtrato(csv.replace('17/12/2026','31/02/2026')));
  assert.throws(() => lerExtrato(csv.replace('145,50','149,50')));
  assert.equal(dataLocal('2026-12-18T01:10:00Z'), '2026-12-17');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compararUpgradeUsb } from './upgradeUsb';

const fila = { modelo: 'iPhone 13', capacidade: '128GB', saude_bateria: '74%', custo: 900 };
const leitura = {
  modelo: 'iPhone 13', capacidade: '128 GB', bateria: 74, cor: 'azul',
  imei: '351234567890123', marca: 'Apple', observacoes: 'Serial: USB',
};

test('preenche IMEI e dados USB junto ao upgrade selecionado sem substituir valores da venda', () => {
  assert.deepEqual(compararUpgradeUsb(fila, leitura), {
    dados: {
      modelo: 'iPhone 13', capacidade: '128GB', saude_bateria: '74%', cor: 'Azul',
      imei: '351234567890123', marca: 'Apple', observacoes: 'Serial: USB', condicao: 'seminovo',
    },
  });
});

test('bloqueia aparelho de outra variante, capacidade ou IMEI e evita usar serial como IMEI', () => {
  for (const dados of [
    compararUpgradeUsb(fila, { ...leitura, modelo: 'iPhone 13 Pro' }),
    compararUpgradeUsb(fila, { ...leitura, capacidade: '256GB' }),
    compararUpgradeUsb({ ...fila, imei: '4560' }, leitura),
    compararUpgradeUsb(fila, { ...leitura, imei: 'CHED4560' }),
  ]) assert.ok('erro' in dados);
  assert.ok('dados' in compararUpgradeUsb({ ...fila, imei: '0123' }, leitura));
});

test('sinaliza divergência de bateria e indica valores ausentes sem inventar dados', () => {
  const resultado = compararUpgradeUsb(fila, { ...leitura, bateria: 80 });
  assert.ok('dados' in resultado);
  assert.equal(resultado.dados.saude_bateria, '80%');
  assert.match(resultado.bateriaDivergente || '', /74%.*80%/);
  const ausente = compararUpgradeUsb(fila, { ...leitura, bateria: 0, cor: 'Não informada' });
  assert.ok('dados' in ausente);
  assert.equal(ausente.dados.saude_bateria, undefined);
  assert.equal(ausente.dados.cor, undefined);
});

test('reconhece toda a linha 17 mesmo quando um APK antigo envia o ProductType', () => {
  for (const [id, modelo] of [
    ['iPhone18,1', '17 Pro'], ['iPhone18,2', '17 Pro Max'], ['iPhone18,3', '17'],
    ['iPhone18,4', 'iPhone 17 Air'], ['iPhone18,5', 'iPhone 17e'],
  ]) {
    const resultado = compararUpgradeUsb({ ...fila, modelo }, { ...leitura, modelo: id, cor: 'Coral' });
    assert.ok('dados' in resultado, JSON.stringify(resultado));
    assert.equal(resultado.dados.cor, ['iPhone18,1', 'iPhone18,2'].includes(id) ? 'Laranja' : undefined);
  }
  assert.ok('erro' in compararUpgradeUsb({ ...fila, modelo: '17 Pro' }, { ...leitura, modelo: 'iPhone18,2' }));
});

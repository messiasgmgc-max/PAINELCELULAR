import test from 'node:test';
import assert from 'node:assert/strict';
import { analisarContatoNaMensagem, validarCorrecaoContextual } from './correcaoContextual';

test('corrige o campo escolhido a partir de texto literal', () => {
  const entrada = analisarContatoNaMensagem('Na verdade era iPhone 16 Pro Max');
  assert.deepEqual(validarCorrecaoContextual({ acao: 'corrigir', campo: 'modelo', valor: 'iphone 16 pro max' }, entrada),
    { campo: 'modelo', valor: 'iPhone 16 Pro Max' });
  assert.equal(validarCorrecaoContextual({ acao: 'corrigir', campo: 'modelo', valor: 'iPhone 15' }, entrada), null);
});

test('envia marcadores e restaura somente o contato fornecido', () => {
  const entrada = analisarContatoNaMensagem('Troca pra teste@example.com e confere o IMEI 356789012345678');
  assert.equal(entrada.texto.includes('teste@example.com'), false);
  assert.equal(entrada.texto.includes('356789012345678'), false);
  assert.deepEqual(entrada.telefones, []);
  assert.deepEqual(validarCorrecaoContextual({ acao: 'corrigir', campo: 'email', valor: 'CONTATO_EMAIL' }, entrada),
    { campo: 'email', valor: 'teste@example.com' });
  const telefone = analisarContatoNaMensagem('Pode usar +55 (31) 99876-5432');
  assert.deepEqual(validarCorrecaoContextual({ acao: 'corrigir', campo: 'telefone', valor: 'CONTATO_FONE' }, telefone),
    { campo: 'telefone', valor: '5531998765432' });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { descreverCliqueDeTeste, executarTesteDeOpcoes, montarEnviosDeTeste, resumoDoTeste } from './testeOpcoes';

test('monta botões, lista e enquete para o número', () => {
  const envios = montarEnviosDeTeste('5531999999999');
  assert.deepEqual(envios.map((e) => e.caminho), ['/message/sendButtons', '/message/sendList', '/message/sendPoll']);
  assert.ok(envios.every((e) => e.corpo.number === '5531999999999'));
});

test('envia os três e relata o que a Evolution respondeu', async () => {
  const chamadas: string[] = [];
  const fetchFalso = (async (url: string) => {
    chamadas.push(url);
    return url.includes('sendButtons')
      ? new Response('{"error":"not supported"}', { status: 400 })
      : new Response('{}', { status: 201 });
  }) as unknown as typeof fetch;
  const r = await executarTesteDeOpcoes({ url: 'https://evo', apiKey: 'k', instancia: 'loja' }, '5531999999999', fetchFalso);
  assert.deepEqual(chamadas, ['https://evo/message/sendButtons/loja', 'https://evo/message/sendList/loja', 'https://evo/message/sendPoll/loja']);
  assert.deepEqual(r.map((x) => x.ok), [false, true, true]);
  const resumo = resumoDoTeste(r);
  assert.match(resumo, /❌ Botões: recusado \(HTTP 400\) — \{"error":"not supported"\}/);
  assert.match(resumo, /✅ Enquete: a Evolution aceitou \(HTTP 201\)/);
});

test('reconhece o clique de teste', () => {
  assert.equal(descreverCliqueDeTeste('teste-opcao-botao-2'), 'botão 2');
  assert.equal(descreverCliqueDeTeste('teste-opcao-lista-1'), 'item da lista 1');
  assert.equal(descreverCliqueDeTeste('!estoque'), null);
});

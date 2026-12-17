import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchEvolution } from './transporteEvolution';

test('transporta operação e corpo sem repassar a chave da Evolution', async t => {
  const original = { url: process.env.N8N_EVOLUTION_URL, token: process.env.N8N_EVOLUTION_TOKEN };
  process.env.N8N_EVOLUTION_URL = 'https://n8n.example/webhook/evolution';
  process.env.N8N_EVOLUTION_TOKEN = 'ponte-teste';
  t.after(() => {
    if (original.url === undefined) delete process.env.N8N_EVOLUTION_URL;
    else process.env.N8N_EVOLUTION_URL = original.url;
    if (original.token === undefined) delete process.env.N8N_EVOLUTION_TOKEN;
    else process.env.N8N_EVOLUTION_TOKEN = original.token;
  });
  const chamada = t.mock.method(globalThis, 'fetch', async (_url: string, _init: RequestInit) => Response.json({ ok: true }));
  await fetchEvolution('http://evolution.test/chat/findMessages/loja-a?foo=bar', {
    method: 'POST', headers: { apikey: 'chave-interna' }, body: '{"limit":1}',
  });
  const [url, init] = chamada.mock.calls[0].arguments;
  assert.ok(init);
  assert.equal(url, process.env.N8N_EVOLUTION_URL);
  assert.deepEqual(init.headers, { 'Content-Type': 'application/json', 'x-phonecenter-token': 'ponte-teste' });
  assert.deepEqual(JSON.parse(String(init.body)), {
    caminho: '/chat/findMessages/loja-a?foo=bar', metodo: 'POST', dados: { limit: 1 },
  });
  delete process.env.N8N_EVOLUTION_TOKEN;
  assert.throws(() => fetchEvolution('http://evolution.test/instance/fetchInstances'), /não configurada/);
  assert.equal(chamada.mock.calls.length, 1);
});

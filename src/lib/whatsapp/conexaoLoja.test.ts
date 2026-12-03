import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  corpoCriacaoV1,
  corpoCriacaoV2,
  ehInstanciaJaExistente,
  extrairNumeroConectado,
  extrairQr,
  mapearEstado,
  nomeInstanciaLoja,
  urlWebhookLoja,
} from './conexaoLoja';

const LOJA = '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c';
const QR_B64 = 'A'.repeat(300);

describe('Conexão do WhatsApp da loja', () => {
  it('usa o mesmo nome de instância que o webhook reconhece (loja-<id>)', () => {
    assert.equal(nomeInstanciaLoja(LOJA), `loja-${LOJA}`);
    assert.throws(() => nomeInstanciaLoja('lucasimports'));
    assert.throws(() => nomeInstanciaLoja(''));
  });

  it('monta a URL do webhook com o segredo em ?token=', () => {
    assert.equal(urlWebhookLoja('https://app.phonecenter.tech/', ''), 'https://app.phonecenter.tech/api/webhook/evolution');
    assert.equal(
      urlWebhookLoja('https://app.phonecenter.tech', 'a b&c'),
      'https://app.phonecenter.tech/api/webhook/evolution?token=a%20b%26c'
    );
  });

  it('cria a instância com webhook nos dois formatos da Evolution', () => {
    const v2 = corpoCriacaoV2('loja-x', 'https://h/api/webhook/evolution');
    assert.equal(v2.integration, 'WHATSAPP-BAILEYS');
    assert.equal(v2.webhook.url, 'https://h/api/webhook/evolution');
    assert.ok(v2.webhook.events.includes('MESSAGES_UPSERT'));
    assert.equal(v2.groupsIgnore, false);
    const v1 = corpoCriacaoV1('loja-x', 'https://h/api/webhook/evolution');
    assert.equal(v1.webhook, 'https://h/api/webhook/evolution');
    assert.ok(v1.events.includes('QRCODE_UPDATED'));
  });

  it('acha o QR em qualquer formato de resposta', () => {
    assert.equal(extrairQr({ base64: `data:image/png;base64,${QR_B64}` }), `data:image/png;base64,${QR_B64}`);
    assert.equal(extrairQr({ qrcode: { base64: QR_B64 } }), `data:image/png;base64,${QR_B64}`);
    assert.equal(extrairQr({ code: '2@abc', count: 1 }), null);
    assert.equal(extrairQr(null), null);
  });

  it('traduz o estado da instância', () => {
    assert.equal(mapearEstado({ instance: { instanceName: 'loja-x', state: 'open' } }), 'connected');
    assert.equal(mapearEstado({ state: 'connecting' }), 'connecting');
    assert.equal(mapearEstado({ instance: { state: 'close' } }), 'disconnected');
    assert.equal(mapearEstado(undefined), 'disconnected');
  });

  it('lê o número conectado do fetchInstances', () => {
    assert.equal(extrairNumeroConectado([{ name: 'loja-x', ownerJid: '5531999998888@s.whatsapp.net' }]), '5531999998888');
    assert.equal(extrairNumeroConectado([{ name: 'loja-x', ownerJid: null }]), null);
  });

  it('reconhece instância já existente para só reconectar', () => {
    assert.equal(ehInstanciaJaExistente(403, { response: { message: ['This name "loja-x" is already in use.'] } }), true);
    assert.equal(ehInstanciaJaExistente(500, { message: 'already in use' }), false);
    assert.equal(ehInstanciaJaExistente(400, { message: 'instanceName required' }), false);
  });
});

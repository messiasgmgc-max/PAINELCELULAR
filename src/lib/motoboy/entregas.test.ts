import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gerarHashPin,
  gerarLinkMaps,
  gerarTokenEntrega,
  resumirCorridas,
  telefoneParaWhatsApp,
  textoClienteEmRota,
  textoNotificacaoMotoboy,
  validarImeiBasico,
  validarPinMotoboy,
  verificarHashPin,
} from './entregas';

test('token de entrega é único e URL-safe', () => {
  const a = gerarTokenEntrega();
  const b = gerarTokenEntrega();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]{20,}$/);
});

test('PIN de motoboy aceita apenas 4 dígitos e hash verifica corretamente', () => {
  assert.equal(validarPinMotoboy('1234'), '1234');
  assert.equal(validarPinMotoboy('123'), null);
  assert.equal(validarPinMotoboy('12345'), null);
  assert.equal(validarPinMotoboy('abcd'), null);

  const hash = gerarHashPin('4821');
  assert.equal(verificarHashPin('4821', hash), true);
  assert.equal(verificarHashPin('0000', hash), false);
  assert.equal(verificarHashPin('4821', null), false);
});

test('normaliza telefone para WhatsApp com DDI 55 sem duplicar', () => {
  assert.equal(telefoneParaWhatsApp('(31) 99911-2233'), '5531999112233');
  assert.equal(telefoneParaWhatsApp('5531999112233'), '5531999112233');
  assert.equal(telefoneParaWhatsApp('12345'), '');
});

test('mensagem para motoboy inclui fornecedor opcional, upgrade, corrida e link único', () => {
  const msg = textoNotificacaoMotoboy(
    {
      vendaId: 'v1',
      numeroVenda: '4821',
      aparelhoDescricao: 'iPhone 15 Pro Max 256GB',
      origemAparelho: 'fornecedor',
      fornecedorNome: 'BH Imports',
      clienteNome: 'Marcos',
      clienteTelefone: '31991234567',
      enderecoEntrega: 'Av. Amazonas, 1450',
      valorCorrida: 35.5,
      temUpgrade: true,
      upgradeModelo: 'iPhone 13 Pro',
      token: 'tok-123',
    },
    'https://app.phonecenter.tech',
  );

  assert.match(msg, /RETIRAR NO FORNECEDOR/);
  assert.match(msg, /BH Imports/);
  assert.match(msg, /UPGRADE\/TROCA/);
  assert.match(msg, /R\$ 35,50/);
  assert.match(msg, /https:\/\/app\.phonecenter\.tech\/entrega\/tok-123/);
});

test('mensagem ao cliente quando sai em rota inclui aviso de garantia e link do recibo', () => {
  const msg = textoClienteEmRota({
    clienteNome: 'Ana Paula',
    numeroVenda: '4822',
    aparelhoDescricao: 'iPhone 16 Pro',
    motoboyNome: 'Carlos',
    reciboLink: 'https://app.phonecenter.tech/recibo/v2',
  });
  assert.match(msg, /Olá Ana!/);
  assert.match(msg, /saiu para entrega/);
  assert.match(msg, /garantia começa a valer/i);
  assert.match(msg, /https:\/\/app\.phonecenter\.tech\/recibo\/v2/);
});

test('resumo de corridas ignora canceladas e soma pendentes/pagas', () => {
  const r = resumirCorridas([
    { valor_corrida: 25, status_pagamento_corrida: 'pendente', status: 'entregue' },
    { valor_corrida: 40, status_pagamento_corrida: 'pago', status: 'entregue' },
    { valor_corrida: 30, status_pagamento_corrida: 'pendente', status: 'em_rota' },
    { valor_corrida: 99, status_pagamento_corrida: 'pendente', status: 'cancelada' },
  ]);
  assert.deepEqual(r, { total: 3, aReceber: 55, recebido: 40, pendentes: 1, concluidas: 2 });
  assert.equal(validarImeiBasico('359104829104811'), '359104829104811');
  assert.equal(validarImeiBasico('1234'), null);
  assert.match(gerarLinkMaps('Betim MG'), /google\.com\/maps/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extrairInfoChegadaCliente,
  gerarHashPin,
  gerarLinkMaps,
  gerarTokenEntrega,
  mensagemMotoboyChegouParaCliente,
  resumirCorridas,
  telefoneParaWhatsApp,
  textoClienteEmRota,
  textoNotificacaoMotoboy,
  validarImeiBasico,
  validarPinMotoboy,
  verificarHashPin,
} from './entregas';
import { notificarClienteMotoboyChegou } from './notificar';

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

test('mensagem ao cliente quando sai em rota inclui aviso de garantia, link do recibo e link de confirmação opcional', () => {
  const msg = textoClienteEmRota({
    clienteNome: 'Ana Paula',
    numeroVenda: '4822',
    aparelhoDescricao: 'iPhone 16 Pro',
    motoboyNome: 'Carlos',
    reciboLink: 'https://app.phonecenter.tech/recibo/v2',
    confirmacaoLink: 'https://app.phonecenter.tech/confirmar-entrega/tok-4822',
  });
  assert.match(msg, /Olá Ana!/);
  assert.match(msg, /saiu para entrega/);
  assert.match(msg, /garantia começa a valer/i);
  assert.match(msg, /https:\/\/app\.phonecenter\.tech\/recibo\/v2/);
  assert.match(msg, /https:\/\/app\.phonecenter\.tech\/confirmar-entrega\/tok-4822/);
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

test('mensagem de chegada do motoboy inclui cliente, motoboy, aparelho, endereço e link de confirmação opcional', () => {
  const msg = mensagemMotoboyChegouParaCliente({
    clienteNome: 'Fernanda Souza',
    motoboyNome: 'Rafael',
    aparelhoDescricao: 'iPhone 15 Pro 256GB',
    numeroVenda: '9042',
    enderecoEntrega: 'Rua Bahia, 1200',
    confirmacaoLink: 'https://app.phonecenter.tech/confirmar-entrega/tok-9042',
  });

  assert.match(msg, /Olá Fernanda!/);
  assert.match(msg, /\*Rafael\*/);
  assert.match(msg, /acabou de chegar no endereço/i);
  assert.match(msg, /#9042/);
  assert.match(msg, /iPhone 15 Pro 256GB/);
  assert.match(msg, /Rua Bahia, 1200/);
  assert.match(msg, /https:\/\/app\.phonecenter\.tech\/confirmar-entrega\/tok-9042/);

  const fallback = mensagemMotoboyChegouParaCliente({});
  assert.match(fallback, /Olá Cliente!/);
  assert.match(fallback, /Nosso motoboy/);
  assert.match(fallback, /acabou de chegar no endereço/i);
});

test('extrairInfoChegadaCliente lê evento mais recente de chegada sem depender de coluna no banco', () => {
  assert.deepEqual(extrairInfoChegadaCliente([]), {
    chegou_em: null,
    whatsappEnviado: null,
    whatsappErro: null,
  });

  const eventos = [
    { acao: 'Saiu em rota para o cliente', autor: 'Rafael', em: '2026-12-27T14:00:00.000Z' },
    {
      tipo: 'chegada_cliente',
      acao: 'Motoboy chegou no cliente (WhatsApp automático indisponível)',
      autor: 'Rafael',
      em: '2026-12-27T14:15:00.000Z',
      whatsapp_enviado: false,
      whatsapp_erro: 'WhatsApp desconectado',
    },
    {
      tipo: 'chegada_cliente',
      acao: 'Motoboy chegou no cliente (avisado no WhatsApp)',
      autor: 'Rafael',
      em: '2026-12-27T14:17:00.000Z',
      whatsapp_enviado: true,
    },
  ];

  assert.deepEqual(extrairInfoChegadaCliente(eventos), {
    chegou_em: '2026-12-27T14:17:00.000Z',
    whatsappEnviado: true,
    whatsappErro: null,
  });

  assert.deepEqual(extrairInfoChegadaCliente(eventos.slice(0, 2)), {
    chegou_em: '2026-12-27T14:15:00.000Z',
    whatsappEnviado: false,
    whatsappErro: 'WhatsApp desconectado',
  });

  assert.deepEqual(extrairInfoChegadaCliente(null, '2026-12-27T15:00:00.000Z'), {
    chegou_em: '2026-12-27T15:00:00.000Z',
    whatsappEnviado: null,
    whatsappErro: null,
  });
});

test('notificarClienteMotoboyChegou é best-effort e nunca lança exceção', async () => {
  const semTel = await notificarClienteMotoboyChegou({
    telefoneCliente: '123',
    clienteNome: 'Lucas',
  });
  assert.equal(semTel.ok, false);
  assert.ok(semTel.motivo);

  let payloadCapturado: { lojaId?: string | null; telefone: string; texto: string } | null = null;
  const sucesso = await notificarClienteMotoboyChegou({
    telefoneCliente: '(31) 99888-7766',
    clienteNome: 'Lucas Lima',
    motoboyNome: 'Diego',
    aparelhoDescricao: 'iPhone 16',
    numeroVenda: '1122',
    lojaId: 'loja-1',
    token: 'tok-chegada',
    origin: 'https://app.phonecenter.tech',
    enviarTexto: async (p) => {
      payloadCapturado = p;
      return { success: true };
    },
  });
  assert.deepEqual(sucesso, { ok: true });
  assert.ok(payloadCapturado);
  assert.equal((payloadCapturado as { telefone: string }).telefone, '5531998887766');
  assert.match((payloadCapturado as { texto: string }).texto, /Diego/);
  assert.match((payloadCapturado as { texto: string }).texto, /\/confirmar-entrega\/tok-chegada/);

  const falhaApi = await notificarClienteMotoboyChegou({
    telefoneCliente: '31998887766',
    clienteNome: 'Lucas',
    enviarTexto: async () => ({ success: false, error: 'Instância offline' }),
  });
  assert.deepEqual(falhaApi, { ok: false, motivo: 'Instância offline' });

  const excecao = await notificarClienteMotoboyChegou({
    telefoneCliente: '31998887766',
    clienteNome: 'Lucas',
    enviarTexto: async () => {
      throw new Error('Timeout na Evolution');
    },
  });
  assert.deepEqual(excecao, { ok: false, motivo: 'Timeout na Evolution' });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIPO_EVENTO_CONFIRMACAO_ENDERECO,
  TIPO_EVENTO_CONFIRMACAO_ENTREGA,
  extrairConfirmacaoDeEventos,
  extrairPrimeiroNome,
  gerarLinkMapsConfirmacao,
  gerarLinkMapsCoordenadas,
  mensagemPedirConfirmacaoCliente,
  montarEntregaPublicaCliente,
  montarPayloadAtualizacaoEndereco,
  montarPayloadAtualizacaoEntrega,
  urlConfirmacaoEntrega,
  validarCoordenadas,
} from './confirmacao';

test('urlConfirmacaoEntrega monta rota relativa ou absoluta corretamente', () => {
  assert.equal(urlConfirmacaoEntrega('tok_abc123'), '/confirmar-entrega/tok_abc123');
  assert.equal(
    urlConfirmacaoEntrega('tok_abc123', 'https://app.phonecenter.tech/'),
    'https://app.phonecenter.tech/confirmar-entrega/tok_abc123',
  );
  assert.equal(
    urlConfirmacaoEntrega('tok com espaco', 'https://app.phonecenter.tech///'),
    'https://app.phonecenter.tech/confirmar-entrega/tok%20com%20espaco',
  );
});

test('mensagemPedirConfirmacaoCliente inclui primeiro nome, loja, pedido, motoboy e link', () => {
  const msg = mensagemPedirConfirmacaoCliente({
    clienteNome: 'Maria Fernanda',
    lojaNome: 'Phone Center Betim',
    numeroVenda: '4821',
    aparelhoDescricao: 'iPhone 15 Pro 256GB',
    motoboyNome: 'João',
    token: 'tok-xyz',
    baseUrl: 'https://app.phonecenter.tech',
  });

  assert.match(msg, /Olá Maria!/);
  assert.match(msg, /Phone Center Betim/);
  assert.match(msg, /#4821/);
  assert.match(msg, /iPhone 15 Pro 256GB/);
  assert.match(msg, /João/);
  assert.match(msg, /https:\/\/app\.phonecenter\.tech\/confirmar-entrega\/tok-xyz/);
  assert.match(msg, /endereço e localização/i);
  assert.match(msg, /recebimento/i);
});

test('validarCoordenadas aceita lat/lng válidos e rejeita inválidos', () => {
  assert.deepEqual(validarCoordenadas(-19.9677894, -44.1983217, 14.6), {
    lat: -19.967789,
    lng: -44.198322,
    precisao_metros: 15,
  });
  assert.equal(validarCoordenadas(95, -44), null);
  assert.equal(validarCoordenadas(-19, 190), null);
  assert.equal(validarCoordenadas('', -44), null);
  assert.equal(validarCoordenadas(null, null), null);
  assert.equal(validarCoordenadas(true, false), null);
  assert.equal(validarCoordenadas('abc', 'def'), null);
});

test('gerarLinkMapsConfirmacao prioriza coordenadas GPS quando presentes', () => {
  const comGps = gerarLinkMapsConfirmacao('Av. Amazonas, 100', { lat: -19.92, lng: -43.94 });
  assert.equal(comGps, gerarLinkMapsCoordenadas(-19.92, -43.94));
  assert.match(comGps, /query=-19\.920000,-43\.940000/);

  const semGps = gerarLinkMapsConfirmacao('Av. Amazonas, 100, BH');
  assert.match(semGps, /google\.com\/maps\/search\/\?api=1&query=Av\./);
});

test('montarPayloadAtualizacaoEndereco gera patch compatível com colunas existentes e extrairConfirmacaoDeEventos lê de volta', () => {
  const eventosExistentes = [
    { acao: 'Entrega criada', autor: 'Vendedor', em: '2026-12-27T10:00:00.000Z' },
  ];

  const invalido = montarPayloadAtualizacaoEndereco(eventosExistentes, { endereco: 'abc' });
  assert.equal(invalido.ok, false);

  const coordInvalida = montarPayloadAtualizacaoEndereco(eventosExistentes, {
    endereco: 'Rua das Flores, 123',
    lat: 999,
    lng: -44,
  });
  assert.equal(coordInvalida.ok, false);

  const res = montarPayloadAtualizacaoEndereco(eventosExistentes, {
    endereco: 'Rua das Flores, 123 - Centro, Betim',
    referencia: 'Portão preto',
    lat: -19.9678,
    lng: -44.1983,
    precisao_metros: 12,
    autor: 'Ana Clara',
    em: '2026-12-27T11:05:00.000Z',
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.patch.endereco_entrega, 'Rua das Flores, 123 - Centro, Betim');
  assert.equal(res.patch.referencia_entrega, 'Portão preto');
  assert.match(res.patch.maps_url, /-19\.967800,-44\.198300/);
  assert.equal(res.patch.eventos.length, 2);
  assert.equal(res.evento.tipo, TIPO_EVENTO_CONFIRMACAO_ENDERECO);
  assert.equal(res.evento.autor, 'Ana');

  const resumo = extrairConfirmacaoDeEventos(res.patch.eventos);
  assert.equal(resumo.endereco_confirmado, true);
  assert.equal(resumo.endereco_confirmado_em, '2026-12-27T11:05:00.000Z');
  assert.equal(resumo.endereco?.lat, -19.9678);
  assert.equal(resumo.endereco?.lng, -44.1983);
  assert.equal(resumo.endereco?.referencia, 'Portão preto');
  assert.equal(resumo.entrega_confirmada, false);
});

test('montarPayloadAtualizacaoEntrega valida recebedor e persiste evento estruturado sem perder eventos anteriores', () => {
  const invalido = montarPayloadAtualizacaoEntrega([], { recebido_por: 'A' });
  assert.equal(invalido.ok, false);

  const passo1 = montarPayloadAtualizacaoEndereco([], {
    endereco: 'Av. Brasil, 500 - Centro',
    em: '2026-12-27T11:00:00.000Z',
  });
  assert.equal(passo1.ok, true);
  if (!passo1.ok) return;

  const passo2 = montarPayloadAtualizacaoEntrega(passo1.patch.eventos, {
    recebido_por: 'Carla Souza',
    observacao: 'Recebido lacrado na portaria',
    em: '2026-12-27T12:30:00.000Z',
  });
  assert.equal(passo2.ok, true);
  if (!passo2.ok) return;

  assert.equal(passo2.evento.tipo, TIPO_EVENTO_CONFIRMACAO_ENTREGA);
  assert.equal(passo2.patch.eventos.length, 2);

  const resumo = extrairConfirmacaoDeEventos(passo2.patch.eventos);
  assert.equal(resumo.endereco_confirmado, true);
  assert.equal(resumo.entrega_confirmada, true);
  assert.equal(resumo.entrega_confirmada_cliente_em, '2026-12-27T12:30:00.000Z');
  assert.equal(resumo.entrega?.recebido_por, 'Carla Souza');
  assert.equal(resumo.entrega?.observacao, 'Recebido lacrado na portaria');
});

test('montarEntregaPublicaCliente expõe apenas dados públicos seguros e nunca taxa/fornecedor/IMEI', () => {
  const row = {
    id: 'ent-1',
    loja_id: 'loja-1',
    venda_id: '00000000-0000-0000-0000-000000009876',
    motoboy_id: 'mb-1',
    token: 'tok-safe',
    cliente_nome: 'Lucas Pereira',
    cliente_telefone: '31999998888',
    endereco_entrega: 'Rua A, 10',
    referencia_entrega: 'Casa azul',
    maps_url: '',
    aparelho_descricao: 'iPhone 16 Pro 128GB',
    imei_venda_confirmado: '359104829104811',
    valor_corrida: 45,
    status_pagamento_corrida: 'pendente',
    fornecedor_nome: 'Fornecedor Secreto',
    status: 'em_rota',
    eventos: [],
    em_rota_em: '2026-12-27T12:00:00.000Z',
    entregue_em: null,
  };

  const publica = montarEntregaPublicaCliente(row, {
    lojaNome: 'Phone Center',
    motoboyNome: 'Rafael',
  });

  assert.equal(publica.numero_venda, '9876');
  assert.equal(publica.cliente_primeiro_nome, 'Lucas');
  assert.equal(publica.loja_nome, 'Phone Center');
  assert.equal(publica.motoboy_nome, 'Rafael');
  assert.equal(extrairPrimeiroNome(''), 'Cliente');

  const chaves = Object.keys(publica);
  assert.equal(chaves.includes('valor_corrida'), false);
  assert.equal(chaves.includes('status_pagamento_corrida'), false);
  assert.equal(chaves.includes('fornecedor_nome'), false);
  assert.equal(chaves.includes('imei_venda_confirmado'), false);
  assert.equal(chaves.includes('cliente_telefone'), false);
});

test('eventos de confirmação preservam campos extras de chegada_cliente sem sobrescrever', () => {
  const eventosIniciais = [
    {
      tipo: 'chegada_cliente',
      acao: 'Motoboy chegou no cliente (avisado no WhatsApp)',
      autor: 'Rafael',
      em: '2026-12-27T14:15:00.000Z',
      whatsapp_enviado: true,
    },
  ];

  const passo1 = montarPayloadAtualizacaoEndereco(eventosIniciais, {
    endereco: 'Av. Amazonas, 1450 - Centro, BH',
    em: '2026-12-27T14:16:00.000Z',
  });
  assert.equal(passo1.ok, true);
  if (!passo1.ok) return;

  const passo2 = montarPayloadAtualizacaoEntrega(passo1.patch.eventos, {
    recebido_por: 'Lucas Pereira',
    em: '2026-12-27T14:20:00.000Z',
  });
  assert.equal(passo2.ok, true);
  if (!passo2.ok) return;

  assert.equal(passo2.patch.eventos.length, 3);
  assert.equal(passo2.patch.eventos[0].tipo, 'chegada_cliente');
  assert.equal(passo2.patch.eventos[0].whatsapp_enviado, true);

  const resumo = extrairConfirmacaoDeEventos(passo2.patch.eventos);
  assert.equal(resumo.endereco_confirmado, true);
  assert.equal(resumo.entrega_confirmada, true);
});

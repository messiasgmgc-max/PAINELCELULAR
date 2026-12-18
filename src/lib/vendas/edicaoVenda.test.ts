import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { diaEHoraNaLoja, formDaVenda, instanteNaLoja, planejarEdicao, totalDaEdicao, validarEdicao, valorDaTroca, vendaNoCrediario } from './edicaoVenda';

const venda = {
  id: 'v1',
  loja_id: 'l1',
  clienteId: 'c1',
  clienteNome: 'Maria',
  vendedor: 'Lucas',
  valor: 5060,
  custo: 3015,
  descontoTotal: 0,
  dataPagamento: '2026-12-06T19:27:00.000Z',
  status: 'pago',
  metodo: 'pix',
  garantia: '90 dias',
  itens: [
    { id: 'i1', aparelhoId: 'a1', descricao: 'iPhone 13 128GB', imei: '111', quantidade: 1, valorExibir: 5000, valorInterno: 3000, total: 5000, condicaoOriginal: 'seminovo', categoria: 'aparelho' },
    { id: 'i2', aparelhoId: 'lote', descricao: 'Película', quantidade: 3, valorExibir: 20, valorInterno: 5, total: 60, categoria: 'acessorio' },
  ],
  pagamentos: [
    { id: 'p1', metodo: 'trade_in', valor: 1500, parcelas: 1 },
    { id: 'p2', metodo: 'pix', valor: 3560, parcelas: 1 },
  ],
};

describe('data e hora no horário da loja', () => {
  it('vai e volta', () => {
    assert.deepEqual(diaEHoraNaLoja('2026-12-06T19:27:00.000Z'), { data: '2026-12-06', hora: '16:27' });
    assert.equal(instanteNaLoja('2026-12-06', '16:27'), '2026-12-06T19:27:00.000Z');
    assert.deepEqual(diaEHoraNaLoja('2026-12-07T01:30:00.000Z'), { data: '2026-12-06', hora: '22:30' });
    assert.equal(instanteNaLoja('2026-13-40', '10:00'), null);
  });
});

describe('formDaVenda', () => {
  const f = formDaVenda(venda);
  it('preenche tudo como está gravado', () => {
    assert.equal(f.data, '2026-12-06');
    assert.equal(f.hora, '16:27');
    assert.equal(f.itens.length, 2);
    assert.equal(f.itens[1].valorExibir, 20);
    assert.equal(totalDaEdicao(f), 5060);
    assert.equal(valorDaTroca(f.pagamentos), 1500);
  });
  it('venda antiga sem pagamentos ganha uma forma com o total', () => {
    const antiga = formDaVenda({ ...venda, pagamentos: null, metodo: 'dinheiro' });
    assert.deepEqual(antiga.pagamentos, [{ id: 'pg-0', metodo: 'dinheiro', valor: 5060, parcelas: 1 }]);
  });
  it('sem mudar nada, o plano não muda nada', () => {
    const p = planejarEdicao(venda, f, 'l1');
    assert.deepEqual(p.mudancas, []);
    assert.deepEqual(p.devolver, []);
    assert.deepEqual(p.novos, []);
    assert.equal(p.venda.valor, 5060);
    assert.equal(p.venda.status, 'pago');
    assert.equal((p.venda.itens as Array<Record<string, unknown>>)[0].condicaoOriginal, 'seminovo');
  });
});

describe('planejarEdicao', () => {
  it('preserva os dados da troca ao corrigir outra parte da venda e aceita corrigir o IMEI na notinha', () => {
    const troca = { ...venda.pagamentos[0], descricao: 'iPhone 12', imei: '1234', bateria: '89%' };
    const original = { ...venda, pagamentos: [troca, venda.pagamentos[1]] };
    const form = formDaVenda(original);
    form.clienteNome = 'Maria Silva';
    const salvo = planejarEdicao(original, form, 'l1');
    assert.deepEqual((salvo.venda.pagamentos as unknown[])[0], troca);
    form.pagamentos[0].imei = '4321';
    const corrigido = planejarEdicao(original, form, 'l1');
    assert.deepEqual((corrigido.venda.pagamentos as unknown[])[0], { ...troca, imei: '4321' });
    assert.ok(corrigido.mudancas.includes('Dados da troca na notinha alterados'));
  });
  it('troca o aparelho: o antigo volta ao estoque e o novo é baixado', () => {
    const f = formDaVenda(venda);
    f.itens[0] = { id: 'n1', aparelhoId: 'a2', descricao: 'iPhone 14 128GB', imei: '222', quantidade: 1, valorExibir: 5500, valorInterno: 3500, categoria: 'aparelho' };
    f.pagamentos[1].valor = 4060;
    const p = planejarEdicao(venda, f, 'l1');
    assert.deepEqual(p.devolver, [{ aparelhoId: 'a1', quantidade: 1, descricao: 'iPhone 13 128GB' }]);
    assert.deepEqual(p.novos, ['a2']);
    assert.deepEqual(p.aparelhoIds.sort(), ['a2', 'lote']);
    assert.equal(p.venda.valor, 5560);
    assert.equal(p.venda.custo, 3515);
    assert.equal(p.venda.status, 'pago');
  });
  it('diminuir a quantidade do lote devolve só a diferença', () => {
    const f = formDaVenda(venda);
    f.itens[1].quantidade = 1;
    const p = planejarEdicao(venda, f, 'l1');
    assert.deepEqual(p.devolver, [{ aparelhoId: 'lote', quantidade: 2, descricao: 'Película' }]);
    assert.equal(p.venda.valor, 5020);
    // Pagou a mais do que o novo total: validação barra antes de gravar.
    assert.match(validarEdicao(f) || '', /somam mais/);
  });
  it('muda dia, hora, vendedor, origem e pagamento e conta o que mudou', () => {
    const f = formDaVenda({ ...venda, origem_venda: 'organico' });
    assert.equal(f.origemVenda, 'organico');
    f.data = '2026-12-05';
    f.hora = '10:00';
    f.vendedor = 'Karen';
    f.origemVenda = 'trafego_pago';
    f.pagamentos = [{ id: 'p2', metodo: 'cartao_credito', valor: 5060, parcelas: 3 }];
    const p = planejarEdicao({ ...venda, origem_venda: 'organico' }, f, 'l1');
    assert.equal(p.venda.dataPagamento, '2026-12-05T13:00:00.000Z');
    assert.equal(p.venda.vendedor, 'Karen');
    assert.equal(p.venda.origem_venda, 'trafego_pago');
    assert.equal(p.venda.metodo, 'cartao_credito');
    assert.equal(p.mudancas.length, 4);
    assert.ok(p.mudancas.some((m) => m.includes('Origem: Orgânico → Tráfego pago')));
    assert.equal(validarEdicao(f), null);
  });
  it('pagamento menor que o total deixa a venda pendente', () => {
    const f = formDaVenda(venda);
    f.pagamentos[1].valor = 1000;
    assert.equal(planejarEdicao(venda, f, 'l1').venda.status, 'pendente');
  });
  it('venda no crediário não mexe em pagamentos, só no saldo', () => {
    const fiada = { ...venda, saldoDevedor: 2000, valorPago: 3060, status: 'parcial', pagamentos: [{ id: 'p', metodo: 'fiado', valor: 5060 }] };
    assert.equal(vendaNoCrediario(fiada), true);
    const f = formDaVenda(fiada);
    f.itens[0].valorExibir = 4000;
    const p = planejarEdicao(fiada, f, 'l1');
    assert.equal(p.venda.pagamentos, undefined);
    assert.equal(p.venda.saldoDevedor, 1000);
    assert.equal(p.venda.status, 'parcial');
  });
});

describe('validarEdicao', () => {
  it('recusa sem item, sem vendedor e data no futuro', () => {
    const f = formDaVenda(venda);
    assert.match(validarEdicao({ ...f, itens: [] }) || '', /pelo menos um item/);
    assert.match(validarEdicao({ ...f, vendedor: ' ' }) || '', /quem vendeu/);
    assert.match(validarEdicao({ ...f, data: '2999-01-01' }) || '', /futuro/);
  });
});

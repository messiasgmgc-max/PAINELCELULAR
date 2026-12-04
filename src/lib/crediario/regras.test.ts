import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  carneHtml,
  cobrarAutomaticamenteHoje,
  encargosAtraso,
  linkWhatsapp,
  mensagemCobranca,
  parcelaPrice,
  parcelasComoRecebiveis,
  resumoCarteira,
  resumoContrato,
  simularCrediario,
  situacaoParcela,
  telefoneParaWhatsapp,
  type ContratoCrediario,
  type ParcelaCrediario,
} from './regras';

const HOJE = '2026-12-04';

function parcela(parcial: Partial<ParcelaCrediario>): ParcelaCrediario {
  return { id: `p${parcial.numero ?? 1}`, loja_id: 'l1', contrato_id: 'c1', numero: 1, valor: 100, vencimento: HOJE, ...parcial };
}

const CONTRATO: ContratoCrediario = {
  id: 'c1',
  loja_id: 'l1',
  cliente_nome: 'Maria <b>Silva</b>',
  cliente_telefone: '(31) 99999-0000',
  cliente_documento: '123.456.789-00',
  descricao: 'iPhone 13 128GB',
  valor_financiado: 3000,
  entrada: 500,
  taxa_mensal: 0,
  parcelas: 3,
  valor_total: 3000,
  multa_atraso: 2,
  juros_atraso_mensal: 1,
  cobranca_automatica: true,
  status: 'ativo',
};

describe('Simulação', () => {
  it('sem juros divide igual e os centavos vão na última', () => {
    const s = simularCrediario({ valorFinanciado: 1000, taxaMensal: 0, parcelas: 3, primeiroVencimento: '2027-01-31' });
    assert.deepEqual(s.parcelas, [
      { numero: 1, valor: 333.33, vencimento: '2027-01-31' },
      { numero: 2, valor: 333.33, vencimento: '2027-02-28' },
      { numero: 3, valor: 333.34, vencimento: '2027-03-31' },
    ]);
    assert.equal(s.total, 1000);
    assert.equal(s.juros, 0);
  });

  it('com juros usa a Tabela Price', () => {
    // 1000 a 2% a.m. em 10x: parcela de 111,33 (referência de calculadora financeira).
    assert.equal(parcelaPrice(1000, 2, 10), 111.33);
    const s = simularCrediario({ valorFinanciado: 1000, taxaMensal: 2, parcelas: 10, primeiroVencimento: '2027-01-10' });
    assert.equal(s.valorParcela, 111.33);
    assert.equal(s.total, 1113.3);
    assert.equal(s.juros, 113.3);
    assert.equal(s.parcelas.length, 10);
    assert.equal(s.parcelas[9].vencimento, '2027-10-10');
  });

  it('valor zero não gera parcela', () => {
    assert.deepEqual(simularCrediario({ valorFinanciado: 0, taxaMensal: 2, parcelas: 5, primeiroVencimento: HOJE }).parcelas, []);
  });
});

describe('Atraso', () => {
  it('situação da parcela', () => {
    assert.equal(situacaoParcela(parcela({ pago_em: HOJE, vencimento: '2026-11-01' }), HOJE), 'paga');
    assert.equal(situacaoParcela(parcela({ vencimento: '2026-12-03' }), HOJE), 'vencida');
    assert.equal(situacaoParcela(parcela({ vencimento: HOJE }), HOJE), 'vence_hoje');
    assert.equal(situacaoParcela(parcela({ vencimento: '2026-12-05' }), HOJE), 'a_vencer');
  });

  it('multa de 2% mais 1% ao mês por dia de atraso', () => {
    assert.deepEqual(encargosAtraso(300, '2026-11-04', HOJE), { diasAtraso: 30, multa: 6, juros: 3, total: 309 });
    assert.deepEqual(encargosAtraso(300, '2026-11-19', HOJE), { diasAtraso: 15, multa: 6, juros: 1.5, total: 307.5 });
  });

  it('em dia não tem encargo, e os tetos legais valem mesmo com regra maior', () => {
    assert.deepEqual(encargosAtraso(300, HOJE, HOJE), { diasAtraso: 0, multa: 0, juros: 0, total: 300 });
    assert.deepEqual(encargosAtraso(300, '2026-12-10', HOJE), { diasAtraso: 0, multa: 0, juros: 0, total: 300 });
    assert.equal(encargosAtraso(300, '2026-11-04', HOJE, { multa: 10, jurosMensal: 15 }).total, 309);
    assert.equal(encargosAtraso(300, '2026-11-04', HOJE, { multa: 0, jurosMensal: 0 }).total, 300);
  });
});

describe('Resumos', () => {
  const parcelas = [
    parcela({ numero: 1, valor: 100, vencimento: '2026-10-04', pago_em: '2026-10-04' }),
    parcela({ numero: 2, valor: 100, vencimento: '2026-11-04' }),
    parcela({ numero: 3, valor: 100, vencimento: '2026-12-08' }),
    parcela({ numero: 4, valor: 100, vencimento: '2027-01-04' }),
    parcela({ numero: 5, valor: 999, vencimento: '2026-11-04', ativo: false }),
  ];

  it('do contrato', () => {
    const r = resumoContrato(parcelas, HOJE);
    assert.equal(r.pagas, 1);
    assert.equal(r.total, 4);
    assert.equal(r.saldoDevedor, 300);
    assert.equal(r.vencidas, 1);
    assert.equal(r.valorVencido, 100);
    assert.equal(r.maiorAtraso, 30);
    assert.equal(r.proxima?.numero, 2);
    assert.equal(r.quitado, false);
    assert.equal(resumoContrato([parcela({ pago_em: HOJE })], HOJE).quitado, true);
  });

  it('da carteira ignora contrato cancelado', () => {
    const r = resumoCarteira(
      [{ id: 'c1', status: 'ativo' }, { id: 'c2', status: 'cancelado' }],
      [...parcelas, parcela({ id: 'x', contrato_id: 'c2', valor: 5000, vencimento: '2026-11-01' }), parcela({ id: 'y', numero: 6, valor: 80, vencimento: '2026-12-01', pago_em: '2026-12-02', valor_pago: 82 })],
      HOJE
    );
    assert.deepEqual(r, { aReceber: 300, vencido: 100, clientesEmAtraso: 1, vence7Dias: 100, recebidoNoMes: 82 });
  });

  it('parcelas em aberto viram contas a receber do fluxo de caixa', () => {
    const recebiveis = parcelasComoRecebiveis([CONTRATO, { ...CONTRATO, id: 'c2', status: 'cancelado' }], [...parcelas, parcela({ id: 'z', contrato_id: 'c2' })]);
    assert.equal(recebiveis.length, 3);
    assert.equal(recebiveis[0].tipo, 'receber');
    assert.equal(recebiveis[0].descricao, 'Crediário Maria <b>Silva</b> (2/3)');
    assert.equal(recebiveis[0].vencimento, '2026-11-04');
  });
});

describe('Cobrança', () => {
  it('automática: 3 dias antes, no dia, 1, 3, 7, 14... dias depois', () => {
    const tipo = (vencimento: string, ultima?: string) => cobrarAutomaticamenteHoje(parcela({ vencimento, ultima_cobranca_em: ultima }), HOJE);
    assert.equal(tipo('2026-12-07'), 'lembrete');
    assert.equal(tipo('2026-12-06'), null);
    assert.equal(tipo(HOJE), 'hoje');
    assert.equal(tipo('2026-12-03'), 'atraso');
    assert.equal(tipo('2026-12-02'), null);
    assert.equal(tipo('2026-12-01'), 'atraso');
    assert.equal(tipo('2026-11-27'), 'atraso');
    assert.equal(tipo('2026-11-26'), null);
    assert.equal(tipo('2026-11-20'), 'atraso');
  });

  it('não repete no mesmo dia nem cobra parcela paga', () => {
    assert.equal(cobrarAutomaticamenteHoje(parcela({ vencimento: HOJE, ultima_cobranca_em: HOJE }), HOJE), null);
    assert.equal(cobrarAutomaticamenteHoje(parcela({ vencimento: HOJE, pago_em: HOJE }), HOJE), null);
    assert.equal(cobrarAutomaticamenteHoje(parcela({ vencimento: HOJE, ativo: false }), HOJE), null);
  });

  it('mensagens trazem parcela, valor, data e pix', () => {
    const base = { clienteNome: 'Maria Silva', nomeLoja: 'Lucas Imports', numero: 2, totalParcelas: 6, valor: 300, vencimento: '2026-11-04', chavePix: 'pix@loja.com' };
    const lembrete = mensagemCobranca({ ...base, tipo: 'lembrete' });
    assert.match(lembrete, /^Olá, Maria! Aqui é da Lucas Imports\. Lembrete: a parcela 2\/6/);
    assert.match(lembrete, /R\$ 300,00/);
    assert.match(lembrete, /04\/11\/2026/);
    assert.match(lembrete, /Chave Pix: pix@loja\.com/);

    const atraso = mensagemCobranca({ ...base, tipo: 'atraso', encargos: encargosAtraso(300, '2026-11-04', HOJE) });
    assert.match(atraso, /venceu em \*04\/11\/2026\*/);
    assert.match(atraso, /\*R\$ 309,00\* \(30 dias de atraso\)/);

    assert.doesNotMatch(mensagemCobranca({ ...base, tipo: 'hoje', chavePix: '' }), /Chave Pix/);
  });

  it('telefone e link do WhatsApp', () => {
    assert.equal(telefoneParaWhatsapp('(31) 99999-0000'), '5531999990000');
    assert.equal(telefoneParaWhatsapp('5531999990000'), '5531999990000');
    assert.equal(telefoneParaWhatsapp('9999'), '');
    assert.equal(linkWhatsapp('9999', 'oi'), null);
    assert.equal(linkWhatsapp('31999990000', 'oi tudo'), 'https://wa.me/5531999990000?text=oi%20tudo');
  });
});

describe('Carnê', () => {
  it('um canhoto por parcela e nome do cliente escapado', () => {
    const html = carneHtml(
      CONTRATO,
      [parcela({ numero: 1, valor: 1000, vencimento: '2027-01-04' }), parcela({ numero: 2, valor: 1000, vencimento: '2027-02-04', pago_em: '2027-02-03' })],
      { nome: 'Lucas Imports', chavePix: 'pix@loja.com' }
    );
    assert.equal(html.split('class="canhoto"').length - 1, 2);
    assert.ok(html.includes('Maria &lt;b&gt;Silva&lt;/b&gt;'));
    assert.ok(!html.includes('<b>Silva</b>'));
    assert.ok(html.includes('04/01/2027'));
    assert.ok(html.includes('PAGO em 03/02/2027'));
    assert.ok(html.includes('multa de 2% e juros de 1% ao mês'));
  });
});

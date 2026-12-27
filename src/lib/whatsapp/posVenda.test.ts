import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAVE_POS_VENDA,
  CONFIG_POS_VENDA_PADRAO,
  lerConfigPosVenda,
  montarMensagemPosVenda,
  salvarConfigPosVenda,
} from './posVenda';

describe('lerConfigPosVenda', () => {
  it('devolve defaults quando configurações estão vazias ou inválidas', () => {
    assert.deepEqual(lerConfigPosVenda(null), CONFIG_POS_VENDA_PADRAO);
    assert.deepEqual(lerConfigPosVenda('invalido'), CONFIG_POS_VENDA_PADRAO);
    assert.deepEqual(lerConfigPosVenda({ [CHAVE_POS_VENDA]: [] }), CONFIG_POS_VENDA_PADRAO);
  });

  it('faz fallback para defaults quando horários salvos são inválidos e faz trim', () => {
    const cfg = lerConfigPosVenda({
      [CHAVE_POS_VENDA]: {
        regras: { csat_d7: false, garantia_d15: true, upgrade_ciclo: true },
        janelaInicio: '25:00',
        janelaFim: ' 18:30 ',
        googleReviewUrl: '  https://g.page/r/loja-abc  ',
      },
    });
    assert.deepEqual(cfg, {
      regras: { csat_d7: false, garantia_d15: true, upgrade_ciclo: true },
      janelaInicio: '09:00',
      janelaFim: '18:30',
      googleReviewUrl: 'https://g.page/r/loja-abc',
    });
  });
});

describe('salvarConfigPosVenda', () => {
  it('preserva chaves irmãs em lojas.configuracoes e sanitiza horários e URLs', () => {
    const existente = {
      recibo_whatsapp: { mensagem: 'Olá' },
      notificacoes: { email: true },
      vendedor_padrao_bot: 'Ivan',
    };

    const salvo = salvarConfigPosVenda(existente, {
      regras: { csat_d7: true, garantia_d15: false, upgrade_ciclo: true },
      janelaInicio: '9:00', // inválido sem zero à esquerda → default 09:00
      janelaFim: '24:00', // inválido → default 19:00
      googleReviewUrl: 'javascript:alert(1)', // protocolo inseguro → string vazia
    });

    assert.deepEqual(salvo.recibo_whatsapp, { mensagem: 'Olá' });
    assert.deepEqual(salvo.notificacoes, { email: true });
    assert.equal(salvo.vendedor_padrao_bot, 'Ivan');
    assert.deepEqual(salvo[CHAVE_POS_VENDA], {
      regras: { csat_d7: true, garantia_d15: false, upgrade_ciclo: true },
      janelaInicio: '09:00',
      janelaFim: '19:00',
      googleReviewUrl: '',
    });
  });

  it('aceita URLs http/https válidas e horarios HH:MM corretos', () => {
    const salvo = salvarConfigPosVenda(
      { outraChave: 123 },
      {
        regras: { csat_d7: false, garantia_d15: true, upgrade_ciclo: true },
        janelaInicio: '08:30',
        janelaFim: '20:45',
        googleReviewUrl: '  https://g.page/r/phonecenter/review  ',
      }
    );
    assert.equal(salvo.outraChave, 123);
    assert.deepEqual(salvo[CHAVE_POS_VENDA], {
      regras: { csat_d7: false, garantia_d15: true, upgrade_ciclo: true },
      janelaInicio: '08:30',
      janelaFim: '20:45',
      googleReviewUrl: 'https://g.page/r/phonecenter/review',
    });
  });
});

describe('montarMensagemPosVenda', () => {
  const baseCtx = {
    nomeCliente: 'Maria Silva',
    nomeLoja: 'Phone Center',
    modeloAparelho: 'iPhone 15 128GB',
    lojaId: 'loja-42',
    baseUrl: 'https://painel.exemplo.com/',
  };

  it('csat_d7 sem googleReviewUrl pede nota de 1 a 5 e NÃO aponta para /avaliar/', () => {
    const msg = montarMensagemPosVenda('csat_d7', baseCtx);
    assert.ok(msg.includes('Maria'));
    assert.ok(msg.includes('iPhone 15 128GB'));
    assert.ok(msg.includes('1 a 5'));
    assert.ok(!msg.includes('/avaliar/'));
  });

  it('csat_d7 com googleReviewUrl válido usa o link do Google e NÃO aponta para /avaliar/', () => {
    const msg = montarMensagemPosVenda('csat_d7', {
      ...baseCtx,
      googleReviewUrl: 'https://g.page/r/minha-loja/review',
    });
    assert.ok(msg.includes('https://g.page/r/minha-loja/review'));
    assert.ok(!msg.includes('/avaliar/'));
  });

  it('csat_d7 ignora googleReviewUrl com protocolo inválido', () => {
    const msg = montarMensagemPosVenda('csat_d7', {
      ...baseCtx,
      googleReviewUrl: 'ftp://invalido.com/review',
    });
    assert.ok(!msg.includes('ftp://'));
    assert.ok(msg.includes('1 a 5'));
    assert.ok(!msg.includes('/avaliar/'));
  });

  it('garantia_d15 lembra da garantia e oferece checkup', () => {
    const msg = montarMensagemPosVenda('garantia_d15', baseCtx);
    assert.ok(msg.includes('Maria'));
    assert.ok(msg.includes('garantia'));
    assert.ok(msg.includes('iPhone 15 128GB'));
    assert.ok(msg.includes('Phone Center'));
  });

  it('upgrade_ciclo aponta para /avaliar/<lojaId> sem barra dupla', () => {
    const msg = montarMensagemPosVenda('upgrade_ciclo', baseCtx);
    assert.ok(msg.includes('Maria'));
    assert.ok(msg.includes('https://painel.exemplo.com/avaliar/loja-42'));
    assert.ok(!msg.includes('//avaliar/'));
  });
});

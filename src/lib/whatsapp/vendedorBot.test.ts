import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { acharNaEquipe, escolherVendedorBot, lerVendedorPadraoBot, salvarVendedorPadraoBot, vendedorDaVendaBot } from './vendedorBot';

const EQUIPE = ['Edgard Willardy', 'Guilherme Messias Gulart Carvalho', 'Karen Mahara', 'Lucas Oliveira'];

describe('acharNaEquipe', () => {
  it('casa primeiro nome, apelido curto, acento e caixa', () => {
    assert.equal(acharNaEquipe('Edgar', EQUIPE), 'Edgard Willardy');
    assert.equal(acharNaEquipe('EDGARD', EQUIPE), 'Edgard Willardy');
    assert.equal(acharNaEquipe('gui', EQUIPE), 'Guilherme Messias Gulart Carvalho');
    assert.equal(acharNaEquipe('Kárén mahara', EQUIPE), 'Karen Mahara');
    assert.equal(acharNaEquipe('Lucas O.', EQUIPE), null);
    assert.equal(acharNaEquipe('lucas oliveira', EQUIPE), 'Lucas Oliveira');
  });

  it('não chuta quando ninguém casa ou quando há empate', () => {
    assert.equal(acharNaEquipe('Pedro', EQUIPE), null);
    assert.equal(acharNaEquipe('', EQUIPE), null);
    assert.equal(acharNaEquipe('Lucas', ['Lucas Oliveira', 'Lucas Souza']), null);
    assert.equal(acharNaEquipe('Lucas', ['Lucas', 'Lucas Souza']), 'Lucas');
    assert.equal(acharNaEquipe('Ana', ['Ana Paula', 'Mariana Lima']), 'Ana Paula');
  });
});

describe('escolherVendedorBot', () => {
  it('formulário vence o padrão, que vence o remetente', () => {
    assert.equal(escolherVendedorBot({ formulario: 'karen', padrao: 'Edgard Willardy', remetente: 'Lucas', equipe: EQUIPE }), 'Karen Mahara');
    assert.equal(escolherVendedorBot({ formulario: '', padrao: 'Edgard Willardy', remetente: 'Lucas', equipe: EQUIPE }), 'Edgard Willardy');
    assert.equal(escolherVendedorBot({ padrao: '', remetente: 'Lucas', equipe: EQUIPE }), 'Lucas');
  });

  it('mantém o nome do formulário como escrito quando não está na Equipe', () => {
    assert.equal(escolherVendedorBot({ formulario: ' Pedro ', padrao: 'Edgard Willardy', remetente: 'Lucas', equipe: EQUIPE }), 'Pedro');
  });
});

describe('configuração do vendedor padrão', () => {
  it('grava sem apagar as outras chaves e lê de volta', () => {
    const config = salvarVendedorPadraoBot({ recibo_whatsapp: { ativo: true } }, '  Edgard Willardy ');
    assert.deepEqual(config, { recibo_whatsapp: { ativo: true }, vendedor_bot: { nome: 'Edgard Willardy' } });
    assert.equal(lerVendedorPadraoBot(config), 'Edgard Willardy');
    assert.equal(lerVendedorPadraoBot(null), '');
    assert.equal(lerVendedorPadraoBot({ vendedor_bot: 'x' }), '');
  });
});

describe('vendedorDaVendaBot', () => {
  function banco(configuracoes: unknown, falhar = false) {
    return {
      from(tabela: string) {
        if (falhar) throw new Error('fora do ar');
        const cadeia = {
          select: () => cadeia,
          eq: () => (tabela === 'tecnicos' ? Promise.resolve({ data: EQUIPE.map((nome) => ({ nome })) }) : cadeia),
          maybeSingle: () => Promise.resolve({ data: { configuracoes } }),
        };
        return cadeia;
      },
    };
  }

  it('usa o padrão da loja quando o formulário não traz vendedor', async () => {
    assert.equal(await vendedorDaVendaBot(banco({ vendedor_bot: { nome: 'Edgard Willardy' } }), 'loja', { remetente: 'Lucas' }), 'Edgard Willardy');
    assert.equal(await vendedorDaVendaBot(banco({}), 'loja', { remetente: 'Lucas' }), 'Lucas');
  });

  it('procura na Equipe o nome que veio no formulário', async () => {
    assert.equal(await vendedorDaVendaBot(banco({ vendedor_bot: { nome: 'Edgard Willardy' } }), 'loja', { formulario: 'gui', remetente: 'Lucas' }), 'Guilherme Messias Gulart Carvalho');
  });

  it('cai no remetente se a consulta falhar ou não houver loja', async () => {
    assert.equal(await vendedorDaVendaBot(banco({}, true), 'loja', { remetente: 'Lucas' }), 'Lucas');
    assert.equal(await vendedorDaVendaBot(banco({}), null, { remetente: 'Lucas' }), 'Lucas');
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { alternarAcao, lerBloqueios, podeUsar, salvarBloqueios } from './permissoes';

describe('permissões da Minha Área', () => {
  it('sem nada gravado, todo mundo pode tudo', () => {
    const b = lerBloqueios(null);
    assert.deepEqual(b, {});
    assert.equal(podeUsar(b, 'c1', 'transferir'), true);
  });
  it('tirar e devolver uma ação', () => {
    let b = alternarAcao({}, 'c1', 'transferir', false);
    assert.equal(podeUsar(b, 'c1', 'transferir'), false);
    assert.equal(podeUsar(b, 'c1', 'conferir'), true);
    assert.equal(podeUsar(b, 'c2', 'transferir'), true);
    b = alternarAcao(b, 'c1', 'transferir', true);
    assert.deepEqual(b, {});
  });
  it('gestor pode sempre', () => assert.equal(podeUsar({ c1: ['consultar'] }, 'c1', 'consultar', true), true));
  it('grava sem apagar as outras chaves e ignora lixo', () => {
    const cfg = salvarBloqueios({ recibo_whatsapp: { ativo: true }, minha_area: { outra: 1 } }, { c1: ['conferir'] });
    assert.deepEqual(cfg, { recibo_whatsapp: { ativo: true }, minha_area: { outra: 1, bloqueios: { c1: ['conferir'] } } });
    assert.deepEqual(lerBloqueios({ minha_area: { bloqueios: { c1: ['voar', 'conferir', 'conferir'], c2: 'x' } } }), { c1: ['conferir'] });
  });
});

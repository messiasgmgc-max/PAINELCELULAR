import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ORDEM_PADRAO_ABAS } from '../navegacao/grupos';
import { ABAS_LITE, abaNoModoLite, abasDoModo, abasEscondidasNoLite, chaveModoLite, lerModoLite } from './modoLite';

const abas = (ids: string[]) => ids.map((id) => ({ id }));

describe('Modo Lite', () => {
  it('toda aba do Lite existe no menu', () => {
    for (const aba of ABAS_LITE) assert.ok(ORDEM_PADRAO_ABAS.includes(aba), aba);
  });

  it('mostra só o essencial, mais a aba que já está aberta', () => {
    const todas = abas(['dashboard', 'financeiro', 'vendas', 'crediario', 'configuracoes']);
    assert.deepEqual(abasDoModo(todas, true).map((a) => a.id), ['dashboard', 'vendas', 'configuracoes']);
    assert.deepEqual(abasDoModo(todas, true, 'crediario').map((a) => a.id), ['dashboard', 'vendas', 'crediario', 'configuracoes']);
    assert.deepEqual(abasDoModo(todas, false), todas);
    assert.equal(abasEscondidasNoLite(todas), 2);
    assert.equal(abaNoModoLite('relatorios'), false);
  });

  it('abre no Lite até o usuário escolher o Completo', () => {
    assert.equal(lerModoLite(null), true);
    assert.equal(lerModoLite('true'), true);
    assert.equal(lerModoLite('false'), false);
    assert.equal(chaveModoLite('u1'), 'phonecenter_modo_simples_u1');
    assert.equal(chaveModoLite(null), 'phonecenter_modo_simples_guest');
  });
});

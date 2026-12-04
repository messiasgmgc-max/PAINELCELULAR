import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agruparAbas, GRUPOS_MENU, grupoDaAba, ORDEM_PADRAO_ABAS } from './grupos';

const ids = (lista: string[]) => lista.map((id) => ({ id }));

describe('Grupos do menu', () => {
  it('cada aba está em um grupo só', () => {
    assert.equal(new Set(ORDEM_PADRAO_ABAS).size, ORDEM_PADRAO_ABAS.length);
  });

  it('toda aba cadastrada no painel tem grupo', () => {
    const fonte = readFileSync('src/hooks/useTabOrder.ts', 'utf8');
    const abas = [...fonte.matchAll(/\{ id: '([^']+)', label:/g)].map((m) => m[1]);
    assert.ok(abas.length >= 19);
    for (const aba of abas) assert.notEqual(grupoDaAba(aba).id, 'outros', `aba sem grupo: ${aba}`);
  });

  it('respeita a ordem da loja dentro do grupo e esconde grupo vazio', () => {
    const grupos = agruparAbas(ids(['clientes', 'relatorios', 'vendas', 'dashboard', 'financeiro']));
    assert.deepEqual(
      grupos.map((g) => [g.rotulo, g.abas.map((a) => a.id)]),
      [
        ['Início', ['dashboard']],
        ['Vendas', ['clientes', 'vendas']],
        ['Financeiro', ['relatorios', 'financeiro']],
      ]
    );
  });

  it('aba desconhecida vai para Outros, no fim', () => {
    const grupos = agruparAbas(ids(['nova-aba', 'configuracoes']));
    assert.deepEqual(grupos.map((g) => g.id), ['gestao', 'outros']);
    assert.equal(GRUPOS_MENU.some((g) => g.id === 'outros'), false);
  });
});

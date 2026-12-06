import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SEM_COFRE,
  acharUnidadePorCodigo,
  cofreIdParaGravar,
  planejarTransferencia,
  resumoPorCofre,
  unidadesDoCofre,
  validarNomeCofre,
  type Cofre,
  type UnidadeNoCofre,
} from './cofres';

const cofres: Cofre[] = [
  { id: 'c2', nome: 'Cofre 2', ordem: 2 },
  { id: 'c1', nome: 'Cofre 1', ordem: 1 },
  { id: 'c3', nome: 'Antigo', ordem: 3, ativo: false },
];

function unidade(parcial: Partial<UnidadeNoCofre> & { id: string }): UnidadeNoCofre {
  return { ativo: true, status: 'disponivel', condicao: 'seminovo', modelo: 'iPhone 13', custo: 2000, preco: 3000, ...parcial };
}

const estoque: UnidadeNoCofre[] = [
  unidade({ id: 'a1', cofre_id: 'c1', imei: '356789012345678' }),
  unidade({ id: 'a2', cofre_id: 'c1', imei: '356789012340001' }),
  unidade({ id: 'a3', cofre_id: 'c2', imei: '990000000005678' }),
  unidade({ id: 'a4', modelo: 'Capinha', quantidade: 10, custo: 5, preco: 30 }),
  unidade({ id: 'a5', cofre_id: 'apagado' }),
  unidade({ id: 'a6', cofre_id: 'c1', ativo: false, status: 'vendido' }),
];

describe('resumoPorCofre', () => {
  const r = resumoPorCofre(cofres, estoque);
  it('lista os cofres na ordem da loja, esconde o inativo vazio e põe "Sem cofre" no fim', () => {
    assert.deepEqual(r.map((l) => l.id), ['c1', 'c2', SEM_COFRE]);
  });
  it('conta só o que está no estoque e multiplica o lote', () => {
    assert.deepEqual(r[0], { id: 'c1', nome: 'Cofre 1', ativo: true, itens: 2, unidades: 2, custo: 4000, venda: 6000 });
    assert.deepEqual(r[2], { id: SEM_COFRE, nome: 'Sem cofre', ativo: true, itens: 2, unidades: 11, custo: 2050, venda: 3300 });
  });
  it('cofre inativo com unidade dentro continua aparecendo', () => {
    const comAntigo = resumoPorCofre(cofres, [unidade({ id: 'x', cofre_id: 'c3' })]);
    assert.deepEqual(comAntigo.map((l) => l.id), ['c1', 'c2', 'c3']);
  });
});

describe('unidadesDoCofre', () => {
  it('devolve as unidades de um cofre e as sem cofre', () => {
    assert.deepEqual(unidadesDoCofre(estoque, cofres, 'c1').map((a) => a.id), ['a1', 'a2']);
    assert.deepEqual(unidadesDoCofre(estoque, cofres, SEM_COFRE).map((a) => a.id), ['a4', 'a5']);
  });
});

describe('validarNomeCofre', () => {
  it('limpa espaços e aceita', () => assert.deepEqual(validarNomeCofre('  Cofre   3 ', cofres), { ok: true, nome: 'Cofre 3' }));
  it('recusa vazio, repetido e o nome reservado', () => {
    assert.equal(validarNomeCofre(' ', cofres).ok, false);
    assert.equal(validarNomeCofre('cofre 1', cofres).ok, false);
    assert.equal(validarNomeCofre('Sem cofre', cofres).ok, false);
  });
  it('renomear para o próprio nome é permitido', () => assert.equal(validarNomeCofre('Cofre 1', cofres, 'c1').ok, true));
});

describe('acharUnidadePorCodigo', () => {
  it('acha pelo IMEI inteiro', () => {
    const r = acharUnidadePorCodigo(estoque, '356789012345678');
    assert.equal(r.tipo === 'achou' && r.unidade.id, 'a1');
  });
  it('acha pelos últimos dígitos quando só um bate', () => {
    const r = acharUnidadePorCodigo(estoque, '0001');
    assert.equal(r.tipo === 'achou' && r.unidade.id, 'a2');
  });
  it('devolve os candidatos quando o final bate em mais de um', () => {
    const r = acharUnidadePorCodigo(estoque, '5678');
    assert.deepEqual(r.tipo === 'varios' && r.candidatos.map((a) => a.id), ['a1', 'a3']);
  });
  it('não acha o que saiu do estoque nem código curto', () => {
    assert.equal(acharUnidadePorCodigo(estoque, '123').tipo, 'nao_achou');
    assert.equal(acharUnidadePorCodigo([unidade({ id: 'v', imei: '111111111111111', ativo: false, status: 'vendido' })], '111111111111111').tipo, 'nao_achou');
  });
});

describe('planejarTransferencia', () => {
  it('move só quem está no estoque e fora do destino, sem repetir', () => {
    const plano = planejarTransferencia([estoque[0], estoque[0], estoque[2], estoque[3], estoque[5]], cofres, 'c2');
    assert.deepEqual(plano, { mover: ['a1', 'a4'], jaNoDestino: 1, foraDoEstoque: 1, unidades: 11 });
  });
  it('tirar do cofre grava vazio', () => {
    assert.equal(cofreIdParaGravar(SEM_COFRE), null);
    assert.equal(cofreIdParaGravar('c1'), 'c1');
  });
});

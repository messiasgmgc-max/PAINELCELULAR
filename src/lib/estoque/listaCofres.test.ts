import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { gerarListaEstoqueWhatsApp, imeiParaLista } from './listaWhatsapp';

const base = { status: 'disponivel', ativo: true, condicao: 'seminovo', saude_bateria: '90' };
const aparelhos = [
  { ...base, id: '1', modelo: 'iPhone 15 Pro', capacidade: '256GB', cor: 'Preto', imei: '356789012345678', preco_atacado: 4300, cofre_id: 'c1' },
  { ...base, id: '2', modelo: 'iPhone 15 Pro', capacidade: '128GB', cor: 'Azul', imei: '', numeroSerie: '353333333333333', preco_atacado: 4000, cofre_id: 'c2' },
  { ...base, id: '3', modelo: 'iPhone 13', capacidade: '128GB', cor: 'Rosa', imei: '351111111111111', preco_atacado: 2500 },
];
const cofres = [
  { id: 'c2', nome: '1406', ordem: 2 },
  { id: 'c1', nome: 'Cofre 1202', ordem: 1 },
];

describe('Lista de estoque do bot: IMEI e cofres', () => {
  it('!estoque mostra o IMEI de cada aparelho, inclusive o guardado no número de série', () => {
    const lista = gerarListaEstoqueWhatsApp(aparelhos, { nomeLoja: 'Loja' });
    assert.match(lista, /IMEI 356789012345678/);
    assert.match(lista, /IMEI 353333333333333/);
    assert.match(lista, /IMEI 351111111111111/);
  });

  it('série curta e numérica é código de etiqueta, não IMEI', () => {
    assert.equal(imeiParaLista({ numeroSerie: '8665041' }), '');
    assert.equal(imeiParaLista({ observacoes: 'veio do João | IMEI: 359999999999999' }), '359999999999999');
  });

  it('separa por cofre, na ordem dos cofres, com "Sem cofre" no fim', () => {
    const lista = gerarListaEstoqueWhatsApp(aparelhos, { nomeLoja: 'Loja', cofres });
    const posicoes = ['*1202 (1)*', '*1406 (1)*', '*SEM COFRE (1)*'].map((t) => lista.indexOf(t));
    assert.ok(posicoes.every((p) => p >= 0), lista);
    assert.doesNotMatch(lista, /COFRE 1|🔐/);
    assert.deepEqual([...posicoes].sort((a, b) => a - b), posicoes);
    assert.ok(lista.indexOf('IMEI 356789012345678') > posicoes[0] && lista.indexOf('IMEI 356789012345678') < posicoes[1]);
  });

  it('loja sem cofre em uso continua com a lista de sempre', () => {
    const semUso = gerarListaEstoqueWhatsApp(aparelhos.map((a) => ({ ...a, cofre_id: null })), { nomeLoja: 'Loja', cofres });
    assert.doesNotMatch(semUso, /COFRE|━/);
  });

  it('lista de atacado não mostra IMEI nem cofre, mesmo recebendo os cofres', () => {
    const atacado = gerarListaEstoqueWhatsApp(aparelhos, { modoAtacado: true, mostrarQuantidade: false, nomeLoja: 'Loja', cofres });
    assert.doesNotMatch(atacado, /COFRE|IMEI|3567890|3533333|3511111/i);
    assert.equal(atacado, gerarListaEstoqueWhatsApp(aparelhos, { modoAtacado: true, mostrarQuantidade: false, nomeLoja: 'Loja' }));
  });
});

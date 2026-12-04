import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { crc16, gerarPixCopiaECola, normalizarChavePix, textoPix } from './brcode';

describe('Pix copia e cola', () => {
  it('CRC16 do padrão (vetor conhecido)', () => {
    assert.equal(crc16('123456789'), '29B1');
  });

  it('monta o BR Code com chave, valor, nome e cidade', () => {
    const pix = gerarPixCopiaECola({ chave: 'pix@loja.com', valor: 150.5, nome: 'Lucas Imports Ltda. Ação', cidade: 'Betim', identificador: 'VENDA-123' })!;
    assert.ok(pix.startsWith('000201'));
    assert.ok(pix.includes('0014br.gov.bcb.pix0112pix@loja.com'));
    assert.ok(pix.includes('5204000053039865406150.505802BR'));
    assert.ok(pix.includes('5923LUCAS IMPORTS LTDA ACAO'));
    assert.ok(pix.includes('6005BETIM'));
    assert.ok(pix.includes('62120508VENDA123'));
    // Os 4 últimos caracteres são o CRC de tudo o que vem antes.
    assert.equal(pix.slice(-4), crc16(pix.slice(0, -4)));
    assert.match(pix.slice(-8), /^6304[0-9A-F]{4}$/);
  });

  it('sem valor o cliente digita; sem chave não gera', () => {
    const pix = gerarPixCopiaECola({ chave: '12.345.678/0001-90', nome: 'Loja' })!;
    assert.ok(!pix.includes('5802BR') || !/54\d{2}\d+\.\d{2}5802BR/.test(pix));
    assert.ok(pix.includes('011412345678000190'));
    assert.ok(pix.includes('6006BRASIL'));
    assert.ok(pix.includes('62070503***'));
    assert.equal(gerarPixCopiaECola({ chave: '  ', nome: 'Loja' }), null);
  });

  it('chaves', () => {
    assert.equal(normalizarChavePix(' Pix@Loja.com '), 'pix@loja.com');
    assert.equal(normalizarChavePix('(31) 99999-0000'), '+5531999990000');
    assert.equal(normalizarChavePix('+55 31 99999-0000'), '+5531999990000');
    assert.equal(normalizarChavePix('123.456.789-09'), '12345678909');
    assert.equal(normalizarChavePix('31999990000'), '31999990000');
    assert.equal(normalizarChavePix('123E4567-E89B-12D3-A456-426614174000'), '123e4567-e89b-12d3-a456-426614174000');
    assert.equal(textoPix('  São João   del-Rei  ', 15), 'SAO JOAO DEL RE');
  });
});

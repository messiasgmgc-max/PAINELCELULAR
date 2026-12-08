import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectarFormularioOuPedidoVenda, limparNomeModelo, separarAnotacoesDoAparelho } from './notinhaAutomatica';

// O vendedor anota no formulário de quem o aparelho foi comprado ("(GM)", "Adler", "DM").
// Isso não é informação do telefone e não pode entrar no nome do produto vendido.
describe('Anotações que não são do telefone', () => {
  it('descarta o que vem entre parênteses e não descreve o aparelho', () => {
    assert.equal(limparNomeModelo('15 Pro (GM)'), 'iPhone 15 Pro');
    assert.equal(limparNomeModelo('iPhone 13 (Adler)'), 'iPhone 13');
    assert.equal(limparNomeModelo('Galaxy S23 Ultra (GM)'), 'Galaxy S23 Ultra');
  });

  it('descarta a anotação solta depois do modelo de um iPhone', () => {
    assert.equal(limparNomeModelo('15 Pro Max 256gb preto Adler'), 'iPhone 15 Pro Max');
    assert.equal(limparNomeModelo('15 Pro DM 256gb'), 'iPhone 15 Pro');
    assert.equal(limparNomeModelo('15PM GM'), 'iPhone 15 Pro Max');
  });

  it('mantém o que é do modelo', () => {
    assert.equal(limparNomeModelo('iPhone SE 3ª geração'), 'iPhone SE 3ª geração');
    assert.equal(limparNomeModelo('iPhone 15 Pro Max eSIM LL'), 'iPhone 15 Pro Max eSIM LL');
    assert.equal(limparNomeModelo('iPhone 12 Mini'), 'iPhone 12 Mini');
    assert.equal(limparNomeModelo('iPhone 11 (64gb) (branco)'), 'iPhone 11');
  });

  it('defeito sai do nome e vira observação', () => {
    assert.deepEqual(separarAnotacoesDoAparelho('15 Pro (tela quebrada) (GM)'), { texto: '15 Pro', observacoes: ['Tela quebrada'] });
    assert.deepEqual(separarAnotacoesDoAparelho('14 Pro Max traseira trincada 128 roxo'), { texto: '14 Pro Max 128 roxo', observacoes: ['Traseira trincada'] });
    assert.equal(limparNomeModelo('14 Pro Max traseira trincada 128gb roxo'), 'iPhone 14 Pro Max');
  });

  it('formulário com "(GM)": nome limpo, capacidade e cor nos campos certos', () => {
    const venda = detectarFormularioOuPedidoVenda('Venda\nCliente: João Silva\nAparelho: 15 Pro 256 preto (GM)\nValor: 4500\nPix');
    assert.equal(venda?.aparelho?.modelo, 'iPhone 15 Pro');
    assert.equal(venda?.aparelho?.capacidade, '256GB');
    assert.equal(venda?.aparelho?.cor, 'Preto');
  });

  it('formulário com defeito e fornecedor: o defeito fica na observação, o fornecedor some', () => {
    const venda = detectarFormularioOuPedidoVenda('Venda\nCliente: João\nAparelho: 15 Pro 256 preto (tela quebrada) (Adler)\nValor: 4500\nPix');
    assert.equal(venda?.aparelho?.modelo, 'iPhone 15 Pro');
    assert.equal(venda?.aparelho?.observacoes, 'Tela quebrada');
    assert.doesNotMatch(JSON.stringify(venda?.aparelho), /adler/i);
  });
});

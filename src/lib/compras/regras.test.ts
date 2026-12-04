import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { digitoVerificadorImei } from '../pdv/cadastroRapido';
import {
  ITEM_VAZIO,
  contasDaCompra,
  custoMedio,
  gerarParcelas,
  lerIdentificadores,
  linhasDeEstoque,
  ratearCusto,
  resumoPorFornecedor,
  totaisCompra,
  validarItens,
  type ItemCompraForm,
  pecasParaEstornar,
} from './regras';

function imei(base14: string): string {
  return base14 + digitoVerificadorImei(base14);
}

const IMEI_A = imei('35693210000001');
const IMEI_B = imei('35693210000002');

function form(parcial: Partial<ItemCompraForm>): ItemCompraForm {
  return { ...ITEM_VAZIO, modelo: 'iPhone 13', marca: 'Apple', custoUnitario: '2.000,00', precoVenda: '2.600,00', ...parcial };
}

describe('Leitura de IMEIs', () => {
  it('um por linha, completa o dígito de 14 e separa inválidos e repetidos', () => {
    const leitura = lerIdentificadores(`${IMEI_A}\n35693210000002\n${IMEI_A}\n123456789012345\n12345\nF2LXK1ABCD`);
    assert.deepEqual(leitura.identificadores, [{ imei: IMEI_A }, { imei: IMEI_B }, { numeroSerie: 'F2LXK1ABCD' }]);
    assert.deepEqual(leitura.repetidos, [IMEI_A]);
    assert.deepEqual(leitura.invalidos, ['123456789012345', '12345']);
  });
});

describe('Validação dos itens', () => {
  it('aparelho com IMEIs: a quantidade é o número de IMEIs', () => {
    const r = validarItens([form({ identificadores: `${IMEI_A}\n${IMEI_B}`, quantidade: '9', capacidade: '128' })]);
    assert.ok(r.ok);
    assert.equal(r.itens[0].quantidade, 2);
    assert.equal(r.itens[0].capacidade, '128GB');
    assert.equal(r.itens[0].custoUnitario, 2000);
    assert.equal(r.itens[0].descricao, 'Apple iPhone 13 128GB');
  });

  it('recusa IMEI inválido, IMEI em dois itens, custo zero e lista vazia', () => {
    const erro = (forms: ItemCompraForm[]) => {
      const r = validarItens(forms);
      assert.equal(r.ok, false);
      return r.ok ? '' : r.erro;
    };
    assert.match(erro([]), /pelo menos um item/);
    assert.match(erro([form({ identificadores: '123456789012345' })]), /Item 1: IMEI inválido/);
    assert.match(erro([form({ identificadores: IMEI_A }), form({ identificadores: IMEI_A })]), /Item 2: o IMEI .* outro item/);
    assert.match(erro([form({ custoUnitario: '0' })]), /custo unitário/);
    assert.match(erro([form({ modelo: '' })]), /informe o modelo/);
    assert.match(erro([form({ quantidade: '0' })]), /quantidade/);
    assert.match(erro([form({ tipo: 'acessorio', modelo: '' })]), /nome do acessório/);
  });

  it('peça já cadastrada não exige nome', () => {
    const r = validarItens([form({ tipo: 'peca', modelo: '', pecaId: 'p1', quantidade: '3', custoUnitario: '50' })]);
    assert.ok(r.ok);
    assert.equal(r.itens[0].pecaId, 'p1');
  });
});

describe('Totais e rateio', () => {
  it('total = produtos + frete - desconto, e o rateio fecha no custo', () => {
    const r = validarItens([
      form({ identificadores: `${IMEI_A}\n${IMEI_B}`, custoUnitario: '2000' }),
      form({ tipo: 'acessorio', modelo: 'Capinha', quantidade: '10', custoUnitario: '10' }),
    ]);
    assert.ok(r.ok);
    assert.deepEqual(totaisCompra(r.itens, 205, 0), { quantidade: 12, valorProdutos: 4100, frete: 205, desconto: 0, total: 4305 });
    const rateado = ratearCusto(r.itens, 205, 0);
    assert.equal(rateado[0].custoFinal, 2100);
    assert.equal(rateado[1].custoFinal, 10.5);
    assert.equal(rateado[0].custoUnitario, 2000);
  });

  it('desconto maior que a compra não deixa total negativo', () => {
    assert.equal(totaisCompra([{ quantidade: 1, custoUnitario: 100 }], 0, 500).total, 0);
  });
});

describe('Parcelas', () => {
  it('somam o total e vencem no mesmo dia de cada mês', () => {
    const parcelas = gerarParcelas(1000, 3, '2026-12-31');
    assert.deepEqual(parcelas, [
      { numero: 1, valor: 333.33, vencimento: '2026-12-31' },
      { numero: 2, valor: 333.33, vencimento: '2027-01-31' },
      { numero: 3, valor: 333.34, vencimento: '2027-02-28' },
    ]);
    assert.equal(Math.round(parcelas.reduce((t, p) => t + p.valor, 0) * 100), 100000);
  });

  it('compra sem valor não gera conta', () => {
    assert.deepEqual(gerarParcelas(0, 3, '2026-12-10'), []);
  });

  it('à vista já entra paga; a prazo fica em aberto e numerada', () => {
    const dados = { compraId: 'c1', lojaId: 'l1', fornecedorNome: 'Distribuidora X', numeroNota: '123', dataCompra: '2026-12-04', formaPagamento: 'pix', criadoPor: 'Ana' };
    const [vista] = contasDaCompra(gerarParcelas(500, 1, '2026-12-04'), { ...dados, pagoAVista: true });
    assert.equal(vista.descricao, 'Compra NF 123 — Distribuidora X');
    assert.equal(vista.pago_em, '2026-12-04');
    assert.equal(vista.valor_pago, 500);
    assert.equal(vista.compra_id, 'c1');

    const prazo = contasDaCompra(gerarParcelas(500, 2, '2027-01-04'), { ...dados, pagoAVista: false });
    assert.equal(prazo[1].descricao, 'Compra NF 123 — Distribuidora X (2/2)');
    assert.equal(prazo[1].pago_em, null);
    assert.equal(prazo[1].categoria, 'Fornecedores');
  });
});

describe('Entrada no estoque', () => {
  it('um aparelho por IMEI, acessório com quantidade, peça fica de fora', () => {
    const r = validarItens([
      form({ identificadores: `${IMEI_A}\nF2LXK1ABCD`, cor: 'Preto' }),
      form({ quantidade: '2', identificadores: '' }),
      form({ tipo: 'acessorio', marca: '', modelo: 'Película 3D', quantidade: '20', custoUnitario: '3', precoVenda: '25' }),
      form({ tipo: 'peca', modelo: 'Tela iPhone 11', quantidade: '4', custoUnitario: '90' }),
    ]);
    assert.ok(r.ok);
    const linhas = linhasDeEstoque(ratearCusto(r.itens, 0, 0), { lojaId: 'l1', fornecedorNome: 'Distribuidora X', numeroNota: '77', dataCompra: '2026-12-04' });
    assert.equal(linhas.length, 5);
    assert.equal(linhas[0].imei, IMEI_A);
    assert.equal(linhas[1].numeroSerie, 'F2LXK1ABCD');
    assert.equal(linhas[1].imei, undefined);
    assert.equal(linhas[0].cor, 'Preto');
    assert.equal(linhas[2].imei, undefined);
    assert.deepEqual(
      { categoria: linhas[4].categoria, quantidade: linhas[4].quantidade, marca: linhas[4].marca, custo: linhas[4].custo, preco: linhas[4].preco },
      { categoria: 'acessorio', quantidade: 20, marca: 'Acessório', custo: 3, preco: 25 }
    );
    assert.equal(linhas[0].observacoes, 'Compra de Distribuidora X · NF 77 · 04/12/2026');
    assert.ok(linhas.every((l) => l.loja_id === 'l1' && l.status === 'disponivel' && l.ativo === true));
  });

  it('custo médio ponderado da peça', () => {
    assert.equal(custoMedio(10, 100, 10, 120), 110);
    assert.equal(custoMedio(0, 0, 5, 80), 80);
    assert.equal(custoMedio(-3, 100, 5, 80), 80);
  });
});

describe('Resumo por fornecedor', () => {
  it('soma compras válidas e o que ainda está em aberto', () => {
    const mapa = resumoPorFornecedor(
      [
        { id: 'c1', fornecedor_id: 'f1', fornecedor_nome: 'X', data_compra: '2026-11-01', valor_total: 1000, status: 'recebida' },
        { id: 'c2', fornecedor_id: 'f1', fornecedor_nome: 'X', data_compra: '2026-12-01', valor_total: '500.50', status: 'recebida' },
        { id: 'c3', fornecedor_id: 'f1', fornecedor_nome: 'X', data_compra: '2026-12-02', valor_total: 9000, status: 'cancelada' },
      ],
      [
        { compra_id: 'c1', valor: 400, pago_em: null },
        { compra_id: 'c1', valor: 600, pago_em: '2026-11-10' },
        { compra_id: 'c2', valor: 500.5, pago_em: null, ativo: false },
        { compra_id: 'c3', valor: 9000, pago_em: null },
        { compra_id: null, valor: 70, pago_em: null },
      ]
    );
    assert.deepEqual(mapa.get('f1'), { compras: 2, totalComprado: 1500.5, emAberto: 400, ultimaCompra: '2026-12-01' });
  });
});

describe('Cancelamento', () => {
  it('soma as peças que a compra colocou no estoque', () => {
    assert.deepEqual(
      pecasParaEstornar([
        { tipo: 'peca', pecaId: 'p1', quantidade: 3 },
        { tipo: 'peca', pecaId: 'p1', quantidade: 2 },
        { tipo: 'peca', pecaId: null, quantidade: 9 },
        { tipo: 'aparelho', pecaId: 'p9', quantidade: 1 },
        { tipo: 'peca', pecaId: 'p2', quantidade: 0 },
      ]),
      [{ pecaId: 'p1', quantidade: 5 }]
    );
  });
});

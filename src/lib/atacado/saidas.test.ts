import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicarPrecos,
  devolverItens,
  itemAvulsoDaSaida,
  itemDaSaida,
  montarVendaDaSaida,
  pendenciasDaSaida,
  quandoBr,
  resumoDaSaida,
  resumoFinanceiroDaFila,
  textoCobrancaConferenciaParaGrupo,
  textoDaDevolucaoParaGrupo,
  textoDaSaidaParaGrupo,
  validarFechamento,
  validarNovaSaida,
  type SaidaAtacado,
} from './saidas';

const iphone13 = { id: 'a1', marca: 'Apple', modelo: 'iPhone 13', capacidade: '128GB', cor: 'Preto', imei: '356789012345678', custo: 2000 };
const iphone15 = { id: 'a2', modelo: 'iPhone 15 Pro', capacidade: '256GB', imei: '356789012340001', custo: 4500 };

function saida(parcial: Partial<SaidaAtacado> = {}): SaidaAtacado {
  return {
    id: '11111111-2222-3333-4444-555555abc123',
    loja_id: 'loja',
    lojista_nome: 'Junior',
    itens: [itemDaSaida(iphone13), itemDaSaida(iphone15, 5000)],
    fotos: [],
    eventos: [],
    situacao: 'aberta',
    criado_por_nome: 'Ivan',
    created_at: '2026-12-07T17:32:00.000Z',
    ...parcial,
  };
}

describe('validarNovaSaida', () => {
  it('exige lojista e pelo menos um aparelho', () => {
    assert.ok(validarNovaSaida({ lojista: ' ', aparelhos: [iphone13] }));
    assert.ok(validarNovaSaida({ lojista: 'Junior', aparelhos: [] }));
    assert.equal(validarNovaSaida({ lojista: 'Junior', aparelhos: [iphone13, iphone15] }), null);
  });
  it('aceita saída só com item anotado (acessório da foto do grupo)', () => {
    assert.equal(validarNovaSaida({ lojista: 'CL', aparelhos: [], avulsos: 1 }), null);
  });
  it('recusa repetido e lote', () => {
    assert.ok(validarNovaSaida({ lojista: 'Junior', aparelhos: [iphone13, iphone13] }));
    assert.match(validarNovaSaida({ lojista: 'Junior', aparelhos: [{ id: 'p', modelo: 'Película', quantidade: 50 }] }) || '', /lote/);
  });
});

describe('itemDaSaida e resumoDaSaida', () => {
  it('sem preço fica aguardando; com preço soma no total', () => {
    const s = saida();
    assert.equal(s.itens[0].preco, null);
    assert.equal(s.itens[0].descricao, 'Apple iPhone 13 128GB Preto');
    assert.deepEqual(resumoDaSaida(s), { fora: 2, devolvidos: 0, semPreco: 1, total: 5000, custo: 6500 });
  });
});

describe('pendenciasDaSaida', () => {
  it('aponta sem foto, sem preço e parada há dias', () => {
    assert.deepEqual(pendenciasDaSaida(saida(), new Date('2026-12-07T18:00:00Z')), ['sem_foto', 'sem_preco']);
    assert.deepEqual(pendenciasDaSaida(saida(), new Date('2026-12-11T18:00:00Z')), ['sem_foto', 'sem_preco', 'parada']);
  });
  it('saída fechada ou devolvida não tem pendência', () => {
    assert.deepEqual(pendenciasDaSaida(saida({ situacao: 'fechada' })), []);
  });
});

describe('devolverItens', () => {
  it('devolver um mantém a saída aberta; devolver todos encerra como devolvida', () => {
    const um = devolverItens(saida(), ['a1'], 'Ivan', '2026-12-08T12:00:00Z');
    assert.equal(um.situacao, 'aberta');
    assert.equal(um.devolvidos.length, 1);
    assert.equal(um.itens[0].devolvido_por, 'Ivan');
    const todos = devolverItens({ itens: um.itens, situacao: 'aberta' }, ['a1', 'a2'], 'Ivan', '2026-12-08T13:00:00Z');
    assert.equal(todos.situacao, 'devolvida');
    assert.equal(todos.devolvidos.length, 1, 'quem já tinha voltado não volta de novo');
  });
});

describe('fechamento', () => {
  it('não fecha com aparelho sem preço', () => {
    assert.match(validarFechamento(saida()) || '', /Falta o preço de 1/);
  });
  it('preço digitado fecha; devolvido não precisa de preço', () => {
    const comPreco = saida({ itens: aplicarPrecos(saida().itens, { a1: '2600' }) });
    assert.equal(validarFechamento(comPreco), null);
    const devolvido = devolverItens(saida(), ['a1'], 'Ivan', '2026-12-08T12:00:00Z');
    assert.equal(validarFechamento({ itens: devolvido.itens, situacao: 'aberta' }), null);
  });
  it('fiado vira venda pendente com saldo devedor, na data da saída', () => {
    const s = saida({ itens: aplicarPrecos(saida().itens, { a1: 2600 }) });
    const { venda, aparelhoIds } = montarVendaDaSaida(s, { metodo: 'fiado', vencimento: '2026-12-20' }, 'Ivan');
    assert.deepEqual(aparelhoIds, ['a1', 'a2']);
    assert.equal(venda.valor, 7600);
    assert.equal(venda.custo, 6500);
    assert.equal(venda.lucro, 1100);
    assert.equal(venda.status, 'pendente');
    assert.equal(venda.saldoDevedor, 7600);
    assert.equal(venda.dataPagamento, '2026-12-07T17:32:00.000Z');
    assert.equal(venda.tipoEntrega, 'Atacado / Lojista');
    assert.equal((venda.itens as unknown[]).length, 2);
  });
  it('acessório anotado entra na venda sem mexer no estoque', () => {
    const capa = itemAvulsoDaSaida({ descricao: 'Capa iPhone 14 Pro', preco: 50 });
    assert.equal(capa.semEstoque, true);
    assert.equal(capa.categoria, 'acessorio');
    assert.equal(capa.custo, 0);
    const s = saida({ itens: [...aplicarPrecos(saida().itens, { a1: 2600 }), capa] });
    const { venda, aparelhoIds } = montarVendaDaSaida(s, { metodo: 'pix' }, 'Ivan');
    assert.deepEqual(aparelhoIds, ['a1', 'a2']);
    assert.equal(venda.valor, 7650);
    const itens = venda.itens as Array<{ aparelhoId?: string; categoria: string }>;
    assert.equal(itens[2].aparelhoId, undefined);
    assert.equal(itens[2].categoria, 'acessorio');
    assert.equal(itens[0].categoria, 'aparelho');
  });
  it('perfume do estoque e perfume anotado entram na venda como perfume', () => {
    const doEstoque = itemDaSaida({ id: 'pf1', marca: 'Lattafa', modelo: 'Khamrah', capacidade: '100ml', cor: 'Eau de Parfum', categoria: 'perfume', custo: 150 }, 250);
    assert.equal(doEstoque.categoria, 'perfume');
    assert.equal(doEstoque.descricao, 'Lattafa Khamrah 100ml Eau de Parfum');
    assert.equal(itemDaSaida(iphone13).categoria, undefined);
    const anotado = itemAvulsoDaSaida({ descricao: 'Armaf Club de Nuit 105ml', preco: 200, categoria: 'perfume' });
    const s = saida({ itens: [doEstoque, anotado] });
    const { venda, aparelhoIds } = montarVendaDaSaida(s, { metodo: 'pix' }, 'Ivan');
    assert.deepEqual(aparelhoIds, ['pf1']);
    assert.deepEqual((venda.itens as Array<{ categoria: string }>).map((i) => i.categoria), ['perfume', 'perfume']);
    assert.equal(venda.valor, 450);
  });
  it('item anotado sem preço fica aguardando', () => {
    assert.equal(itemAvulsoDaSaida({ descricao: '' }).preco, null);
    assert.equal(itemAvulsoDaSaida({ descricao: '' }).descricao, 'Item da foto');
  });
  it('pago na hora não deixa saldo; devolvido fica fora da venda', () => {
    const base = saida({ itens: aplicarPrecos(saida().itens, { a1: 2600 }) });
    const d = devolverItens(base, ['a2'], 'Ivan', '2026-12-08T12:00:00Z');
    const { venda, aparelhoIds } = montarVendaDaSaida({ ...base, itens: d.itens }, { metodo: 'pix' }, 'Ivan');
    assert.deepEqual(aparelhoIds, ['a1']);
    assert.equal(venda.valor, 2600);
    assert.equal(venda.status, 'pago');
    assert.equal(venda.saldoDevedor, 0);
  });
});

describe('textos', () => {
  it('data com dia, hora e minuto no horário da loja', () => {
    assert.equal(quandoBr('2026-12-07T17:32:00.000Z'), '07/12/2026 14:32');
    assert.equal(quandoBr('2026-12-08T01:05:00.000Z'), '07/12/2026 22:05');
  });
  it('aviso do grupo diz lojista, hora, aparelhos e o que falta', () => {
    const texto = textoDaSaidaParaGrupo(saida(), 'Lucas Imports');
    assert.ok(texto.includes('SAÍDA DE ATACADO #ABC123 - LUCAS IMPORTS'));
    assert.ok(texto.includes('Lojista: *Junior*'));
    assert.ok(texto.includes('07/12/2026 14:32 · entregue por Ivan'));
    assert.ok(texto.includes('IMEI 356789012345678 · _preço a definir_'));
    assert.ok(texto.includes('R$ 5.000,00'));
    assert.ok(texto.includes('1 aparelho(s) aguardando preço'));
    assert.ok(texto.includes('Sem foto anexada'));
  });
  it('aviso de devolução no grupo distingue parcial de total e marca volta ao estoque', () => {
    const base = saida();
    const parcial = devolverItens(base, ['a1'], 'Ivan', '2026-12-08T15:00:00.000Z');
    const textoParcial = textoDaDevolucaoParaGrupo(
      { ...base, itens: parcial.itens, situacao: parcial.situacao },
      parcial.devolvidos,
      'Ivan',
      '2026-12-08T15:00:00.000Z',
      'Lucas Imports'
    );
    assert.ok(textoParcial.includes('DEVOLUÇÃO DE ATACADO #ABC123 - LUCAS IMPORTS'));
    assert.ok(textoParcial.includes('Lojista: *Junior*'));
    assert.ok(textoParcial.includes('08/12/2026 12:00 · devolvido por Ivan'));
    assert.ok(textoParcial.includes('IMEI 356789012345678 · _voltou ao estoque_'));
    assert.ok(textoParcial.includes('Ainda restam 1 item(ns) com o lojista'));

    const avulso = itemAvulsoDaSaida({ descricao: 'Capa Silicone' });
    const comAvulso = saida({ itens: [itemDaSaida(iphone13), avulso] });
    const total = devolverItens(comAvulso, ['a1', avulso.aparelhoId], 'Maria', '2026-12-08T16:30:00.000Z');
    const textoTotal = textoDaDevolucaoParaGrupo(
      { ...comAvulso, itens: total.itens, situacao: total.situacao },
      total.devolvidos,
      'Maria',
      '2026-12-08T16:30:00.000Z',
      'Lucas Imports'
    );
    assert.ok(textoTotal.includes('Todos os itens dessa saída foram devolvidos'));
    assert.ok(textoTotal.includes('Apple iPhone 13 128GB Preto · IMEI 356789012345678 · _voltou ao estoque_'));
    assert.ok(!textoTotal.includes('Capa Silicone · _voltou ao estoque_'));
  });
  it('lembrete de conferência lista itens em aberto e orienta com ou sem preço pendente', () => {
    const dev = devolverItens(saida(), ['a1'], 'Ivan', '2026-12-08T12:00:00.000Z');
    const semPrecoTexto = textoCobrancaConferenciaParaGrupo(saida(), 'Lucas Imports');
    assert.ok(semPrecoTexto.includes('CONFERÊNCIA PENDENTE #ABC123 - LUCAS IMPORTS'));
    assert.ok(semPrecoTexto.includes('Lojista: *Junior*'));
    assert.ok(semPrecoTexto.includes('Saiu em 07/12/2026 14:32'));
    assert.ok(semPrecoTexto.includes('_falta preço_'));
    assert.ok(semPrecoTexto.includes('definir o preço de 1 item(ns)'));

    const comPrecoTexto = textoCobrancaConferenciaParaGrupo({ ...saida(), itens: dev.itens }, 'Lucas Imports');
    assert.ok(!comPrecoTexto.includes('356789012345678'), 'item já devolvido não entra na cobrança');
    assert.ok(comPrecoTexto.includes('R$ 5.000,00'));
    assert.ok(comPrecoTexto.includes('Confirme se já foi pago, jogado no fiado ou devolvido'));
  });
});

describe('resumoFinanceiroDaFila', () => {
  it('consolida apenas saídas abertas com totais, pendências e custo em risco', () => {
    const abertaParada = saida({
      id: 's1',
      created_at: '2026-12-01T12:00:00.000Z',
      fotos: [],
      itens: [itemDaSaida(iphone13), itemDaSaida(iphone15, 5000)],
    });
    const abertaRecenteComFoto = saida({
      id: 's2',
      created_at: '2026-12-07T10:00:00.000Z',
      fotos: [{ caminho: 'f1.jpg', enviado_por: 'Ivan', em: '2026-12-07T10:05:00.000Z' }],
      itens: [itemDaSaida({ id: 'a3', modelo: 'iPhone 14', custo: 3000 }, 3800)],
    });
    const fechada = saida({
      id: 's3',
      situacao: 'fechada',
      itens: [itemDaSaida({ id: 'a4', modelo: 'iPhone 12', custo: 1800 }, 2400)],
    });
    const devolvida = saida({
      id: 's4',
      situacao: 'devolvida',
      itens: [itemDaSaida({ id: 'a5', modelo: 'iPhone 11', custo: 1200 }, 1800)],
    });

    const resumo = resumoFinanceiroDaFila(
      [abertaParada, abertaRecenteComFoto, fechada, devolvida],
      new Date('2026-12-07T18:00:00.000Z')
    );

    assert.deepEqual(resumo, {
      saidasAbertas: 2,
      aparelhosFora: 3,
      semPreco: 1,
      semFoto: 1,
      paradas: 1,
      totalNaRua: 8800,
      custoEmRisco: 9500,
    });
  });

  it('retorna zeros quando não há saídas abertas', () => {
    assert.deepEqual(resumoFinanceiroDaFila([saida({ situacao: 'fechada' })]), {
      saidasAbertas: 0,
      aparelhosFora: 0,
      semPreco: 0,
      semFoto: 0,
      paradas: 0,
      totalNaRua: 0,
      custoEmRisco: 0,
    });
  });
});


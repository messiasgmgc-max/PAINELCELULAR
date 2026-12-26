import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  anexosProntosParaGrupo,
  classificarCanalVendaGrupo,
  textoDoLoteDeAnexos,
  escolherGrupoAtacado,
  extrairAnexosEnviaveisGrupo,
  formatarMensagemVendaGrupo,
  inferirMimeDoAnexo,
  MARCADOR_VENDA_SITE_GRUPO,
} from './notificarVendaGrupo';

describe('lote de anexos da venda no grupo', () => {
  const venda = { id: 'v1', itens: [{ categoria: 'aparelho' }], metodo: 'pix' };
  const fotos = [
    { tipo: 'aparelho', caminho: 'celular.jpg' },
    { tipo: 'comprovante', caminho: 'pix.png' },
  ];
  it('aguarda a assinatura, inclusive quando ela chega pelo mesmo link depois da venda', () => {
    assert.deepEqual(anexosProntosParaGrupo({ ...venda, anexos: fotos }, 'varejo'), []);
    const prontos = anexosProntosParaGrupo({
      ...venda, anexos: [...fotos, { tipo: 'termo_assinado', caminho: 'assinatura.png' }],
    }, 'varejo');
    assert.equal(prontos.length, 3);
    assert.match(textoDoLoteDeAnexos(prontos.map(a => a.tipo)), /assinatura, aparelho vendido e comprovantes de pagamento/);
  });

  it('dispensa comprovante em dinheiro e preserva anexos do atacado', () => {
    const anexos = [fotos[0], { tipo: 'termo', caminho: 'termo.jpg' }];
    assert.equal(anexosProntosParaGrupo({ ...venda, metodo: 'dinheiro', anexos }, 'varejo').length, 2);
    assert.equal(anexosProntosParaGrupo({ ...venda, anexos: fotos }, 'atacado').length, 2);
  });
});

describe('classificarCanalVendaGrupo', () => {
  it('classifica venda normal de balcão/PDV como varejo', () => {
    assert.equal(
      classificarCanalVendaGrupo({
        id: 'v1',
        tipoEntrega: 'Varejo',
        descricao: 'Venda lançada pelo vendedor - 1 item',
      }),
      'varejo'
    );
  });

  it('classifica venda com tipoEntrega/descricao atacado como atacado', () => {
    assert.equal(
      classificarCanalVendaGrupo({
        id: 'v2',
        tipoEntrega: 'Atacado',
        descricao: 'Venda de Lote',
      }),
      'atacado'
    );

    assert.equal(
      classificarCanalVendaGrupo({
        id: 'v3',
        tipoEntrega: 'Retirada',
        descricao: 'Saída de atacado #A1B2C3',
      }),
      'atacado'
    );
  });

  it('classifica origem "atacado" como atacado mesmo sem texto na venda', () => {
    assert.equal(classificarCanalVendaGrupo({ id: 'v4', tipoEntrega: 'Balcão' }, 'atacado'), 'atacado');
  });
});

describe('escolherGrupoAtacado', () => {
  it('prioriza ATACADO - SAÍDAS sobre grupos genéricos de lista de atacado', () => {
    const grupos = [
      { id: '1@g.us', subject: 'VENDAS - SAÍDAS' },
      { id: '2@g.us', subject: 'ESTOQUE' },
      { id: '3@g.us', subject: 'Lista Atacado Clientes' },
      { id: '4@g.us', subject: '📦 ATACADO - SAÍDAS' },
    ];
    assert.deepEqual(escolherGrupoAtacado(grupos, 'Lucas Imports'), {
      id: '4@g.us',
      nome: '📦 ATACADO - SAÍDAS',
    });
  });

  it('desempata pelo nome da loja quando há mais de um grupo de atacado', () => {
    const grupos = [
      { id: '1@g.us', subject: 'Atacado Outra Loja' },
      { id: '2@g.us', subject: 'Atacado Lucas Imports' },
    ];
    assert.deepEqual(escolherGrupoAtacado(grupos, 'Lucas Imports'), {
      id: '2@g.us',
      nome: 'Atacado Lucas Imports',
    });
  });

  it('retorna null quando não existe grupo de atacado', () => {
    const grupos = [
      { id: '1@g.us', subject: 'VENDAS - SAÍDAS' },
      { id: '2@g.us', subject: 'ESTOQUE' },
    ];
    assert.equal(escolherGrupoAtacado(grupos, 'Lucas Imports'), null);
  });
});

describe('formatarMensagemVendaGrupo', () => {
  it('formata venda varejo com item, IMEI, upgrade/troca e múltiplos pagamentos', () => {
    const msg = formatarMensagemVendaGrupo(
      {
        id: '11111111-2222-3333-4444-555555abcdef',
        clienteNome: 'João Silva',
        vendedor: 'Edgard',
        tipoEntrega: 'Varejo',
        origem_venda: 'Instagram',
        valor: 5800,
        dataPagamento: '2026-12-15T15:30:00.000Z',
        itens: [
          {
            descricao: 'iPhone 15 Pro 256GB Titânio',
            imei: '351234567890123',
            quantidade: 1,
            total: 5800,
          },
        ],
        pagamentos: [
          {
            metodo: 'troca',
            valor: 2300,
            descricao: 'iPhone 13 128GB Preto',
            imei: '359876543210987',
            bateria: '87%',
          },
          {
            metodo: 'pix',
            valor: 2000,
          },
          {
            metodo: 'credito',
            valor: 1500,
            parcelas: 6,
          },
        ],
      },
      {
        tipo: 'varejo',
        nomeLoja: 'Lucas Imports',
        telefoneCliente: '(11) 99999-8888',
      }
    );

    assert.match(msg, /🛒 \*VENDA #ABCDEF\* · LUCAS IMPORTS/);
    assert.match(msg, /👤 \*Cliente:\* João Silva/);
    assert.match(msg, /📞 \(11\) 99999-8888/);
    assert.match(msg, /🧑‍💼 \*Vendedor:\* Edgard/);
    assert.match(msg, /• iPhone 15 Pro 256GB Titânio · IMEI 351234567890123 — \*R\$ 5\.800,00\*/);
    assert.match(msg, /🔄 \*UPGRADE \/ TROCA\*/);
    assert.match(msg, /• iPhone 13 128GB Preto · IMEI 359876543210987 · Bat 87% — \*R\$ 2\.300,00\*/);
    assert.match(msg, /💰 \*TOTAL: R\$ 5\.800,00\*/);
    assert.match(msg, /Upgrade \/ Troca \(R\$ 2\.300,00\) \+ PIX \(R\$ 2\.000,00\) \+ Cartão Crédito 6x \(R\$ 1\.500,00\)/);
    assert.match(msg, /📍 Origem: Instagram/);
    assert.ok(msg.includes(MARCADOR_VENDA_SITE_GRUPO));
  });

  it('formata venda atacado com múltiplos itens, fiado e saldo em aberto', () => {
    const msg = formatarMensagemVendaGrupo(
      {
        id: 'aaaaaaaa-bbbb-cccc-dddd-eeee12345678',
        clienteNome: 'CL Celulares',
        vendedor: 'Lucas',
        tipoEntrega: 'Atacado',
        valor: 9400,
        valorPago: 0,
        saldoDevedor: 9400,
        metodo: 'fiado',
        status: 'pendente',
        dataPagamento: '2026-12-15T18:00:00.000Z',
        dataVencimento: '2026-12-22',
        itens: [
          {
            modelo: 'iPhone 14',
            capacidade: '128GB',
            cor: 'Meia-noite',
            quantidade: 2,
            valor: 2700,
            total: 5400,
          },
          {
            descricao: 'iPhone 15 128GB Azul',
            imei: '350000111222333',
            quantidade: 1,
            total: 4000,
          },
        ],
      },
      {
        tipo: 'atacado',
        nomeLoja: 'Lucas Imports',
      }
    );

    assert.match(msg, /📦 \*VENDA ATACADO #345678\* · LUCAS IMPORTS/);
    assert.match(msg, /👤 \*Lojista:\* CL Celulares/);
    assert.match(msg, /• 2x iPhone 14 128GB Meia-noite — \*R\$ 5\.400,00\*/);
    assert.match(msg, /• iPhone 15 128GB Azul · IMEI 350000111222333 — \*R\$ 4\.000,00\*/);
    assert.match(msg, /💰 \*TOTAL: R\$ 9\.400,00\*/);
    assert.match(msg, /💳 \*Pagamento:\* Fiado \/ A Prazo/);
    assert.match(msg, /⚠️ \*Saldo em aberto:\* R\$ 9\.400,00 \(venc\. 22\/12\/2026\)/);
    assert.ok(msg.includes(MARCADOR_VENDA_SITE_GRUPO));
  });
});

describe('anexos enviados no grupo da venda', () => {
  it('filtra comprovante, termo, upgrade e assinatura ignorando marcadores internos', () => {
    const lista = extrairAnexosEnviaveisGrupo([
      { tipo: 'aguardando_ativacao', criado_em: '2026-12-16T10:00:00Z' },
      { tipo: 'pedido_cancelamento', motivo: 'teste' },
      { tipo: 'comprovante', caminho: 'loja/venda/comprovante-1.jpg' },
      { tipo: 'upgrade', caminho: 'loja/venda/upgrade-2.png' },
      { tipo: 'termo_assinado', url: 'data:image/png;base64,abc', caminho: '' },
    ]);
    assert.equal(lista.length, 3);
    assert.deepEqual(
      lista.map((a) => a.tipo),
      ['comprovante', 'upgrade', 'termo_assinado']
    );
  });

  it('infere mimetype e mediatype corretos para imagens e PDF', () => {
    assert.deepEqual(inferirMimeDoAnexo('loja/v1/comprovante-1.pdf'), {
      mimetype: 'application/pdf',
      mediatype: 'document',
      nomeArquivo: 'comprovante-1.pdf',
    });
    assert.deepEqual(inferirMimeDoAnexo('loja/v1/foto.png'), {
      mimetype: 'image/png',
      mediatype: 'image',
      nomeArquivo: 'foto.png',
    });
    assert.deepEqual(inferirMimeDoAnexo('loja/v1/foto.jpg'), {
      mimetype: 'image/jpeg',
      mediatype: 'image',
      nomeArquivo: 'foto.jpg',
    });
  });
});

it('mostra a condição original mesmo depois da baixa e separa fotos dos dois aparelhos', () => {
  const msg = formatarMensagemVendaGrupo({id:'v1', itens:[
    {modelo:'iPhone 16',condicaoOriginal:'novo',condicao:'vendido'},
    {modelo:'iPhone 12',condicaoOriginal:'seminovo'},
  ]});
  assert.match(msg,/iPhone 16 · Novo lacrado/);
  assert.match(msg,/iPhone 12 · Seminovo/);
  const fotos = extrairAnexosEnviaveisGrupo([
    {tipo:'aparelho',caminho:'saida.jpg'}, {tipo:'upgrade',caminho:'entrada.jpg'},
  ]);
  assert.deepEqual(fotos.map(f => f.tipo), ['aparelho','upgrade']);
});

it('mostra cada entrada do PDV mesmo quando o pagamento só tem o valor agregado', () => {
  const msg = formatarMensagemVendaGrupo({
    id: 'v1', itens: [{ modelo: 'iPhone 16' }],
    pagamentos: [{ metodo: 'trade_in', valor: 3000 }],
  }, { upgrades: [
    { estado: 'pendente', dados: { modelo: 'iPhone 13', capacidade: '128GB', cor: 'Azul', condicao: 'seminovo',
      imei: '123456789012345', saude_bateria: '89%', custo: 2000 } },
    { estado: 'aprovado', dados: { modelo: 'Galaxy S21', condicao: 'novo', custo: 1000 } },
  ] });
  assert.match(msg, /iPhone 13 128GB Azul\* · Seminovo\n  IMEI 123456789012345 · Bat 89%\n  Avaliação R\$ 2\.000,00 · Aguardando conferência/);
  assert.match(msg, /Galaxy S21\* · Novo lacrado\n  IMEI a conferir\n  Avaliação R\$ 1\.000,00 · Entrada autorizada/);
  assert.doesNotMatch(msg, /Aparelho na troca/);
});

it('recupera o upgrade da descrição do PDV quando faltar a ficha e o pagamento detalhado', () => {
  const msg = formatarMensagemVendaGrupo({ id: 'v2', itens: [{modelo:'iPhone 16'}],
    descricao: 'Venda lançada pelo vendedor - 1 item | Upgrade: iPhone 12 Azul (IMEI: 12345)' });
  assert.match(msg, /🔄 \*UPGRADE \/ TROCA\*\n• iPhone 12 Azul \(IMEI: 12345\)/);
});

it('mostra entrega por motoboy com origem fornecedor, telefone, endereço e corrida', () => {
  const msg = formatarMensagemVendaGrupo(
    {
      id: 'v3',
      clienteNome: 'Maria Oliveira',
      valor: 4900,
      itens: [{ descricao: 'iPhone 15 128GB Preto', total: 4900 }],
      metodo: 'pix',
    },
    {
      tipo: 'varejo',
      nomeLoja: 'Lucas Imports',
      entrega: {
        origem_aparelho: 'fornecedor',
        fornecedor_nome: 'Mega Distribuidora',
        fornecedor_telefone: '(31) 98888-7777',
        fornecedor_endereco: 'Rua Tupis, 450 - Centro',
        endereco_entrega: 'Av. Afonso Pena, 2000 - Savassi',
        referencia_entrega: 'Prédio comercial, 4º andar',
        motoboy_nome: 'Carlos Moto',
        valor_corrida: 25,
      },
    }
  );
  assert.match(msg, /🛵 \*ENTREGA — MOTOBOY\*/);
  assert.match(msg, /\*Motoboy:\* Carlos Moto · Corrida \*R\$ 25,00\*/);
  assert.match(msg, /\*Origem:\* Fornecedor — \*Mega Distribuidora\*/);
  assert.match(msg, /Tel\. forn\.: \(31\) 98888-7777/);
  assert.match(msg, /Retirada: Rua Tupis, 450 - Centro/);
  assert.match(msg, /\*Endereço:\* Av\. Afonso Pena, 2000 - Savassi/);
  assert.match(msg, /Ref\.: Prédio comercial, 4º andar/);
});

it('mostra entrega por motoboy com origem estoque da loja', () => {
  const msg = formatarMensagemVendaGrupo(
    {
      id: 'v4',
      clienteNome: 'Pedro Santos',
      valor: 3200,
      itens: [{ descricao: 'iPhone 13 128GB Azul', total: 3200 }],
      metodo: 'pix',
    },
    {
      tipo: 'varejo',
      entrega: {
        origem_aparelho: 'estoque',
        endereco_entrega: 'Rua da Bahia, 100 - Lourdes',
        motoboy_nome: 'João Express',
        valor_corrida: 18,
      },
    }
  );
  assert.match(msg, /\*Origem:\* Estoque da loja/);
  assert.match(msg, /\*Endereço:\* Rua da Bahia, 100 - Lourdes/);
  assert.match(msg, /\*Motoboy:\* João Express · Corrida \*R\$ 18,00\*/);
});

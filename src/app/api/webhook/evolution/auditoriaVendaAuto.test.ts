import test from 'node:test';
import assert from 'node:assert/strict';
import {
  construirDescricaoVendaComUpgrade,
  ehRegistroApenasEdicaoEvolution,
  escolherGrupoVendasSaidas,
  escolherLojaPorTexto,
  executarDuplaChecagemVendaAuto,
  extrairTextoMensagemEvolution,
  extrairTimestampMsEvolution,
  formatarMensagemPendenciaGarantiaGrupo,
  interpretarComandoProcessarAuto,
  interpretarRespostaEnvioPendenciasPv,
  mapearEdicoesDoHistoricoEvolution,
  mapearReacoesDoHistoricoEvolution,
  obterDataBrasiliaDeTimestamp,
  type ChamadorAuditoriaIA,
} from './auditoriaVendaAuto';
import {
  construirPropostaNotinha,
  detectarFormularioOuPedidoVenda,
  type AparelhoEstoqueConsulta,
} from './notinhaAutomatica';

const iaAprovaMock: ChamadorAuditoriaIA = async () => ({
  rawText: JSON.stringify({
    aprovado: true,
    motivos: [],
    observacaoAuditoria: 'Todos os dados conferidos com estoque e mensagem original.',
  }),
  modeloUsado: 'gemini-mock',
});

const iaReprovaMock: ChamadorAuditoriaIA = async () => ({
  rawText: JSON.stringify({
    aprovado: false,
    motivos: ['Modelo da nota diverge da foto/estoque'],
    observacaoAuditoria: 'Conflito detectado na conferência cruzada.',
  }),
  modeloUsado: 'gemini-mock',
});

const iaIndisponivelMock: ChamadorAuditoriaIA = async () => null;

const estoqueBase: AparelhoEstoqueConsulta[] = [
  {
    id: 'ap-1',
    modelo: 'iPhone 17 Pro Max',
    capacidade: '256GB',
    cor: 'Laranja',
    imei: '351234567890123',
    status: 'disponivel',
    ativo: true,
    custo: 5900,
    preco: 7250,
  },
  {
    id: 'ap-vendido',
    modelo: 'iPhone 16 Pro Max',
    capacidade: '256GB',
    cor: 'Preto',
    imei: '359999999999999',
    status: 'vendido',
    ativo: false,
    data_saida: '2026-12-08T12:00:00Z',
    cliente: 'Cliente Antigo',
  },
  {
    id: 'ap-dup-1',
    modelo: 'iPhone 17 Air',
    capacidade: '256GB',
    cor: 'Preto',
    imei: '351111111111111',
    status: 'disponivel',
    ativo: true,
  },
  {
    id: 'ap-dup-2',
    modelo: 'iPhone 17 Air',
    capacidade: '256GB',
    cor: 'Preto',
    imei: '352222222222222',
    status: 'disponivel',
    ativo: true,
  },
];

test('dupla checagem aprova venda com upgrade, documenta na descricao e proibe entrada no estoque', async () => {
  const texto = `Para finalizar seu pedido, preencha os dados abaixo 👇
Nome completo: Francislene Moreira Lopes
CPF: 134.806.597-67
Telefone / WhatsApp: 31999855738
E-mail: francislenemoreiralopes@gmail.com
Valor total: R$7250,00
Forma de pagamento:
(X) Pix R$3950,00
( X ) Upgrade - Modelo: iPhone 16 128gb (3300)
Modelo: iPhone 17 pro max 256gb laranja
IMEI: 351234567890123`;

  const venda = detectarFormularioOuPedidoVenda(texto);
  assert.ok(venda);

  const proposta = construirPropostaNotinha({
    id: 'test-1',
    vendaDetectada: venda,
    estoque: estoqueBase,
  });

  const res = await executarDuplaChecagemVendaAuto({
    textoOriginal: texto,
    proposta,
    vendaDetectada: venda,
    estoque: estoqueBase,
    chamarIA: iaAprovaMock,
  });

  assert.equal(res.aprovado, true, `Motivos inesperados: ${res.motivos.join('; ')}`);
  assert.equal(res.motivos.length, 0);
  assert.match(res.descricaoVendaComUpgrade, /Upgrade \(sem entrada no estoque\):/i);
  assert.match(res.descricaoVendaComUpgrade, /iPhone 16/i);
  assert.match(res.descricaoVendaComUpgrade, /3\.300,00/);
  assert.equal((res.payloadJson.upgrade as any).darEntradaNoEstoque, false);
});

test('reprova com 🚨 quando aparelho esta sem estoque, ja vendido ou ambiguo', async () => {
  // 1. Já vendido
  const textoVendido = `Nome completo: Joao da Silva
CPF: 123.456.789-01
Telefone: 31999855738
E-mail: joao@gmail.com
Valor total: R$6500,00
(X) Pix
Modelo: iPhone 16 Pro Max 256gb Preto
IMEI: 359999999999999`;

  const vendaVendido = detectarFormularioOuPedidoVenda(textoVendido)!;
  const propVendido = construirPropostaNotinha({ vendaDetectada: vendaVendido, estoque: estoqueBase });
  const resVendido = await executarDuplaChecagemVendaAuto({
    textoOriginal: textoVendido,
    proposta: propVendido,
    estoque: estoqueBase,
    chamarIA: iaAprovaMock,
  });
  assert.equal(resVendido.aprovado, false);
  assert.ok(resVendido.motivos.some((m) => /indispon[íi]vel|vendido/i.test(m)));

  // 2. Ambíguo (2 aparelhos iguais sem IMEI)
  const textoAmbiguo = `Nome completo: Sabrina Alves
CPF: 103.218.896-06
Telefone / WhatsApp: 31997841895
E-mail: sabrina@hotmail.com
Valor total: R$4850,00
Forma de pagamento:
(X) Dinheiro
Modelo: iPhone 17 Air 256gb Preto`;

  const vendaAmb = detectarFormularioOuPedidoVenda(textoAmbiguo)!;
  const propAmb = construirPropostaNotinha({ vendaDetectada: vendaAmb, estoque: estoqueBase });
  const resAmb = await executarDuplaChecagemVendaAuto({
    textoOriginal: textoAmbiguo,
    proposta: propAmb,
    estoque: estoqueBase,
    chamarIA: iaAprovaMock,
  });
  assert.equal(resAmb.aprovado, false);
  assert.ok(resAmb.motivos.some((m) => /n[aã]o vinculado|existem 2 aparelhos/i.test(m)));
});

test('reprova com 🚨 quando ha erro de digitacao no email, telefone incompleto ou soma financeira divergente', async () => {
  const textoErro = `Nome completo: Renata Kely da Silva
CPF: 09365728681
Telefone / WhatsApp: 3199917
E-mail: natybrrodrigues05@gmail com
Valor total: R$7250,00
(X) Pix R$5000,00
(X) Upgrade - Modelo: iPhone 16 128gb (3300)
Modelo: iPhone 17 pro max 256gb laranja
IMEI: 351234567890123`;

  const venda = detectarFormularioOuPedidoVenda(textoErro)!;
  const proposta = construirPropostaNotinha({ vendaDetectada: venda, estoque: estoqueBase });
  const res = await executarDuplaChecagemVendaAuto({
    textoOriginal: textoErro,
    proposta,
    estoque: estoqueBase,
    chamarIA: iaAprovaMock,
  });

  assert.equal(res.aprovado, false);
  assert.ok(res.motivos.some((m) => /telefone incompleto/i.test(m)));
  assert.ok(res.motivos.some((m) => /e-mail com erro/i.test(m)));
  assert.ok(res.motivos.some((m) => /inconsist[êe]ncia financeira/i.test(m)));
});

test('reprova com 🚨 quando a IA (Passo 2) reprova ou esta indisponivel (fail-closed)', async () => {
  const textoValido = `Nome completo: Francislene Moreira Lopes
CPF: 134.806.597-67
Telefone / WhatsApp: 31999855738
E-mail: francislenemoreiralopes@gmail.com
Valor total: R$7250,00
(X) Pix
Modelo: iPhone 17 pro max 256gb laranja
IMEI: 351234567890123`;

  const venda = detectarFormularioOuPedidoVenda(textoValido)!;
  const proposta = construirPropostaNotinha({ vendaDetectada: venda, estoque: estoqueBase });

  const resReprovada = await executarDuplaChecagemVendaAuto({
    textoOriginal: textoValido,
    proposta,
    estoque: estoqueBase,
    chamarIA: iaReprovaMock,
  });
  assert.equal(resReprovada.aprovado, false);
  assert.ok(resReprovada.motivos.some((m) => /diverge/i.test(m)));

  const resSemIA = await executarDuplaChecagemVendaAuto({
    textoOriginal: textoValido,
    proposta,
    estoque: estoqueBase,
    chamarIA: iaIndisponivelMock,
  });
  assert.equal(resSemIA.aprovado, false);
  assert.ok(resSemIA.motivos.some((m) => /indispon[íi]vel/i.test(m)));
});

test('mapeia reacoes ✅ e 🚨 do historico Evolution e interpreta comando !processar por data', () => {
  const records = [
    { key: { id: 'MSG-1' }, reactions: [{ text: '✅' }] },
    { key: { id: 'MSG-2' } },
    { key: { id: 'REACT-99' }, message: { reactionMessage: { key: { id: 'MSG-2' }, text: '🚨' } } },
    { key: { id: 'MSG-3' } },
  ];

  const mapa = mapearReacoesDoHistoricoEvolution(records);
  assert.equal(mapa.get('MSG-1')?.has('done'), true);
  assert.equal(mapa.get('MSG-2')?.has('urgencia'), true);
  assert.equal(mapa.has('MSG-3'), false);

  const refDate = new Date('2026-12-09T15:00:00Z'); // 12:00 BRT em 09/12/2026
  assert.equal(obterDataBrasiliaDeTimestamp(refDate), '2026-12-09');

  const cmdHoje = interpretarComandoProcessarAuto('!processar', refDate);
  assert.deepEqual(cmdHoje, { dataIso: '2026-12-09', labelData: 'hoje (09/12/2026)', simular: false });

  const cmdOntemSim = interpretarComandoProcessarAuto('!processar ontem simular', refDate);
  assert.deepEqual(cmdOntemSim, { dataIso: '2026-12-08', labelData: 'ontem (08/12/2026)', simular: true });

  const cmdData = interpretarComandoProcessarAuto('!processar 07/12', refDate);
  assert.deepEqual(cmdData, { dataIso: '2026-12-07', labelData: '07/12/2026', simular: false });

  // Construção de descrição sem upgrade
  const descSimples = construirDescricaoVendaComUpgrade(
    {
      id: 'p1',
      lojaId: 'l1',
      remoteJid: 'g1',
      clienteNome: 'Maria',
      modelo: 'iPhone 17',
      valorTotal: 5000,
      formaPagamento: 'pix',
      isUpgrade: false,
      statusEstoque: 'ok',
      criadoEm: Date.now(),
    },
    true
  );
  assert.equal(descSimples, 'Venda WhatsApp - iPhone 17 para Maria');
});

test('extrai timestamps protobuf/ISO, seleciona loja por ditado (Lucas importas) e encontra grupo VENDAS - SAÍDAS', () => {
  // Timestamps em segundos, string, protobuf Long e ISO
  assert.equal(extrairTimestampMsEvolution({ messageTimestamp: 1765200000 }), 1765200000000);
  assert.equal(extrairTimestampMsEvolution({ messageTimestamp: '1765200000' }), 1765200000000);
  assert.equal(extrairTimestampMsEvolution({ messageTimestamp: { low: 1765200000, high: 0 } }), 1765200000000);
  assert.equal(
    obterDataBrasiliaDeTimestamp(extrairTimestampMsEvolution({ createdAt: '2026-12-08T15:00:00.000Z' })),
    '2026-12-08'
  );

  // Texto em ephemeral / edited
  assert.equal(
    extrairTextoMensagemEvolution({
      message: { ephemeralMessage: { message: { extendedTextMessage: { text: 'Pedido 123' } } } },
    }),
    'Pedido 123'
  );

  // Seleção de loja tolerando número e erro de ditado
  const lojas = [
    { id: 'l1', nome: 'Lucas Imports' },
    { id: 'l2', nome: 'Phone Center BH' },
  ];
  assert.equal(escolherLojaPorTexto('1', lojas)?.id, 'l1');
  assert.equal(escolherLojaPorTexto('Lucas Imports', lojas)?.id, 'l1');
  assert.equal(escolherLojaPorTexto('Lucas importas', lojas)?.id, 'l1');
  assert.equal(escolherLojaPorTexto('Phone Center', lojas)?.id, 'l2');

  // Seleção do grupo VENDAS - SAÍDAS (ignorando ESTOQUE e ATACADO)
  const grupos = [
    { id: 'g-est@g.us', subject: 'ESTOQUE - ENTRADAS' },
    { id: 'g-ata@g.us', subject: 'SAIDAS ATACADO' },
    { id: 'g-ven@g.us', subject: 'VENDAS - SAÍDAS' },
  ];
  assert.equal(escolherGrupoVendasSaidas(grupos, 'Lucas Imports')?.id, 'g-ven@g.us');
});

test('aprova aparelho fora do estoque quando possui IMEI valido da foto + acessorio (ex: Lincoln e Sabrina)', async () => {
  const textoLincoln = `Para finalizar seu pedido, preencha os dados abaixo 👇
Data da compra: 07/12/26
Nome completo: Lincoln Ribeiro de Oliveira
CPF: 09854794695
Telefone / WhatsApp: 31992441642
E-mail: lrdoliveirabh@icloud.com
Valor total: R$9550,00
Forma de pagamento:
( X ) Pix
( x) Upgrade - Modelo: 17 pro max 256 branco traseira trincada 91% 4700$
MacBook Pro M1 Touch Bar 3000$
( ) Outro: __
Modelo: IPhone 18 pro Max 256 + AirPods Pro 3`;

  const vendaLincoln = detectarFormularioOuPedidoVenda(textoLincoln)!;
  const propostaLincoln = construirPropostaNotinha({
    id: 'test-lincoln',
    vendaDetectada: vendaLincoln,
    estoque: estoqueBase,
    fotosRecentes: [
      {
        imei: '351270159749534',
        modelo: 'iPhone 18 Pro Max',
        capacidade: '256GB',
        timestamp: Date.now(),
      },
    ],
  });

  const resLincoln = await executarDuplaChecagemVendaAuto({
    textoOriginal: textoLincoln,
    proposta: propostaLincoln,
    vendaDetectada: vendaLincoln,
    estoque: estoqueBase,
    chamarIA: iaAprovaMock,
  });

  assert.equal(resLincoln.aprovado, true, `Motivos inesperados: ${resLincoln.motivos.join('; ')}`);
  assert.equal((resLincoln.payloadJson.upgrade as any).darEntradaNoEstoque, false);
  const saidas = resLincoln.payloadJson.aparelhosSaida as any[];
  assert.equal(saidas[0].permitidoLancarDiretoNaNota, true);
  assert.equal(saidas[1].ehAcessorio, true);
  assert.equal(saidas[1].permitidoLancarDiretoNaNota, true);
});

test('formata reply claro de pendencia de garantia por notinha e interpreta confirmacao no PV', () => {
  const msg = formatarMensagemPendenciaGarantiaGrupo({
    cliente: 'Renata Kely da silva',
    modelo: 'iPhone 18 Pro',
    motivos: [
      'E-mail com erro de digitação ou inválido (natybrrodrigues05@gmail com).',
      'Aparelho sem IMEI válido e não vinculado a um item único disponível no estoque (Existem 5 aparelhos deste modelo no estoque.).',
    ],
  });
  assert.match(msg, /Pendência para emissão da garantia — Renata Kely da silva/);
  assert.match(msg, /Corrigir o \*e-mail\* do cliente/);
  assert.match(msg, /foto legível da etiqueta\/IMEI/);

  assert.equal(interpretarRespostaEnvioPendenciasPv('MANDAR PENDÊNCIAS'), 'enviar');
  assert.equal(interpretarRespostaEnvioPendenciasPv('sim'), 'enviar');
  assert.equal(interpretarRespostaEnvioPendenciasPv('1'), 'enviar');
  assert.equal(interpretarRespostaEnvioPendenciasPv('ignorar'), 'ignorar');
  assert.equal(interpretarRespostaEnvioPendenciasPv('não'), 'ignorar');
  assert.equal(interpretarRespostaEnvioPendenciasPv('bom dia'), null);
});

test('aprova final de IMEI com 4 digitos (ex: 6037 / 9196), upgrade sem valor R$ (valor total = volta) e ignora comentario solto', async () => {
  // 1. Final de IMEI com 4 dígitos (Jonathan 6037 / Gessiton 9196) fora do estoque
  const textoFinalImei = `Para finalizar seu pedido, preencha os dados abaixo 👇
Nome completo: Jonathan Sales da Silva
CPF: 123.456.789-01
Telefone / WhatsApp: 31999855738
E-mail: jonathan.sales@gmail.com
Valor total: R$ 4.200,00
Forma de pagamento:
(X) Pix
Modelo: iPhone 15 Pro 256gb Preto
IMEI: 6037`;

  const vendaFinalImei = detectarFormularioOuPedidoVenda(textoFinalImei)!;
  assert.ok(vendaFinalImei);
  const propostaFinalImei = construirPropostaNotinha({
    id: 'test-4dig',
    vendaDetectada: vendaFinalImei,
    estoque: estoqueBase,
  });

  const resFinalImei = await executarDuplaChecagemVendaAuto({
    textoOriginal: textoFinalImei,
    proposta: propostaFinalImei,
    vendaDetectada: vendaFinalImei,
    estoque: estoqueBase,
    chamarIA: iaAprovaMock,
  });
  assert.equal(resFinalImei.aprovado, true, `Motivos inesperados: ${resFinalImei.motivos.join('; ')}`);
  const saidasFinalImei = resFinalImei.payloadJson.aparelhosSaida as any[];
  assert.equal(saidasFinalImei[0].imei, '6037');
  assert.equal(saidasFinalImei[0].permitidoLancarDiretoNaNota, true);

  // 2. Upgrade sem valor R$ informado (valor total já é o valor de volta — caso Deizy)
  const textoUpgradeSemValor = `Para finalizar seu pedido, preencha os dados abaixo 👇
Nome completo: Deizy Adriana dos Santos Matias
CPF: 123.456.789-01
Telefone / WhatsApp: 31999855738
E-mail: deizy@gmail.com
Valor total: R$ 3.500,00
Forma de pagamento:
(X) Pix
(X) Upgrade - Modelo: iPhone 15 Pro Max 256gb
Modelo: iPhone 18 Pro Max 256gb Azul
IMEI: 9196`;

  const vendaUpgrade = detectarFormularioOuPedidoVenda(textoUpgradeSemValor)!;
  assert.ok(vendaUpgrade);
  const propostaUpgrade = construirPropostaNotinha({
    id: 'test-deizy',
    vendaDetectada: vendaUpgrade,
    estoque: estoqueBase,
  });

  const resUpgrade = await executarDuplaChecagemVendaAuto({
    textoOriginal: textoUpgradeSemValor,
    proposta: propostaUpgrade,
    vendaDetectada: vendaUpgrade,
    estoque: estoqueBase,
    chamarIA: iaAprovaMock,
  });
  assert.equal(resUpgrade.aprovado, true, `Motivos inesperados: ${resUpgrade.motivos.join('; ')}`);
  assert.equal((resUpgrade.payloadJson.upgrade as any).ativo, true);
  assert.equal((resUpgrade.payloadJson.upgrade as any).darEntradaNoEstoque, false);
  assert.equal((resUpgrade.payloadJson.financeiro as any).somaAbatimentoUpgrade, 0);
  assert.equal((resUpgrade.payloadJson.financeiro as any).upgradeSemValorInformado, true);
  assert.match(resUpgrade.descricaoVendaComUpgrade, /Upgrade \(sem entrada no estoque\):/i);

  // 3. Comentário casual no grupo ("Entendi nada desse formulario") NÃO deve ser detectado como pedido
  assert.equal(detectarFormularioOuPedidoVenda('Entendi nada desse formulario'), null);
  assert.equal(detectarFormularioOuPedidoVenda('Cadê o formulário da garantia?'), null);
});

test('mapeia enderecoEntrega completo (caso Gessiton), preserva email com acento e extrai valorTotal em todos os formatos (caso Leticia)', async () => {
  // Caso real exato do Gessiton (print do WhatsApp)
  const textoGessiton = `Para finalizar seu pedido, preencha os dados abaixo 👇

Data da compra: 09/12/26

👤 DADOS PESSOAIS
• Nome completo: Gessiton Philipe da Silva Araújo
• CPF: 09247968631
• Data de nascimento: 10/01/88
• Telefone / WhatsApp: 31975532961
• E-mail:
gessiton.araujo@hotmail.com
🏠 ENDEREÇO PARA ENTREGA
• Rua / Avenida: avenida Alvarenga Peixoto
• Número: 828
• Complemento: comércio
• Bairro: Amazonas
• Cidade: contagem
• CEP: 32223450

💳 FORMA DE PAGAMENTO
Valor total: 2.799,99
Forma de pagamento:
( ) Pix
(X) Cartão de crédito
( ) Cartão de débito
( ) Dinheiro
(X) Upgrade - Modelo: 16 pro max 256gb desert
( ) Outro: __

Modelo: 17 pro max 256gb silver`;

  const vendaGessiton = detectarFormularioOuPedidoVenda(textoGessiton)!;
  assert.ok(vendaGessiton);
  assert.equal(vendaGessiton.cliente.email, 'gessiton.araujo@hotmail.com');
  assert.match(vendaGessiton.cliente.endereco || '', /avenida Alvarenga Peixoto, 828 \(comércio\) - Amazonas, contagem - CEP 32223450/);
  assert.equal(vendaGessiton.valorTotal, 2799.99);

  const propostaGessiton = construirPropostaNotinha({
    id: 'test-gessiton',
    vendaDetectada: vendaGessiton,
    estoque: estoqueBase,
    fotosRecentes: [
      {
        imei: '9196',
        modelo: 'iPhone 17 Pro Max',
        capacidade: '256GB',
        bateria: 96,
        timestamp: Date.now(),
      },
    ],
  });
  assert.match(propostaGessiton.enderecoEntrega || '', /avenida Alvarenga Peixoto, 828/);

  const resGessiton = await executarDuplaChecagemVendaAuto({
    textoOriginal: textoGessiton,
    proposta: propostaGessiton,
    vendaDetectada: vendaGessiton,
    estoque: estoqueBase,
    chamarIA: iaAprovaMock,
  });
  assert.equal(resGessiton.aprovado, true, `Motivos inesperados: ${resGessiton.motivos.join('; ')}`);
  assert.match(String((resGessiton.payloadJson.cliente as any).enderecoEntrega || ''), /avenida Alvarenga Peixoto, 828/);
  assert.equal((resGessiton.payloadJson.financeiro as any).upgradeSemValorInformado, true);

  // Caso Letícia: email com acento + endereço + valor na linha do Pix sem R$ (e com negrito)
  const textoLeticia = `📋 FORMULÁRIO DE PEDIDO — Lucas Imports

Para finalizar seu pedido, preencha os dados abaixo 👇

👤 DADOS PESSOAIS
• Nome completo: Letícia Luciara Santos Fonseca
• CPF: 08710453628
• Data de nascimento: 14/08/1995
• Telefone / WhatsApp: 31997793005
• E-mail: Letícia.luciara@hotmail.com
🏠 ENDEREÇO PARA ENTREGA
• Rua / Avenida: av Belo Horizonte
• Número: 1000
• Complemento: bl 7 ap 103
• Bairro: Centro
• Cidade: Belo Horizonte
• CEP: 30110000

💳 FORMA DE PAGAMENTO
Valor total:
Forma de pagamento:
(X) Pix 7.300,00
( ) Cartão de crédito
( ) Cartão de débito
( ) Dinheiro
( ) Upgrade - Modelo:
Modelo: iPhone 17 Pro Max 256GB Laranja`;

  const vendaLeticia = detectarFormularioOuPedidoVenda(textoLeticia)!;
  assert.ok(vendaLeticia);
  assert.equal(vendaLeticia.cliente.email, 'Letícia.luciara@hotmail.com');
  assert.equal(vendaLeticia.valorTotal, 7300);
  assert.match(vendaLeticia.cliente.endereco || '', /av Belo Horizonte, 1000 \(bl 7 ap 103\)/);

  // Também garante valor em markdown "*Valor total:*" e parcelado "10x de 750,00"
  const vendaMd = detectarFormularioOuPedidoVenda(
    `Nome completo: Maria Teste\nTelefone: 31999998888\nForma de pagamento:\n*Valor total:* 6.500,00\n(X) Pix\nModelo: iPhone 16 Pro 256GB`
  )!;
  assert.equal(vendaMd.valorTotal, 6500);

  const vendaParc = detectarFormularioOuPedidoVenda(
    `Nome completo: Joao Teste\nTelefone: 31999998888\nForma de pagamento:\nValor total:\n(X) Cartão de crédito 10x de 750,00\nModelo: iPhone 17 Pro Max 256GB`
  )!;
  assert.equal(vendaParc.valorTotal, 7500);
});

test('mescla mensagem editada no WhatsApp ("Editada 14:41" - caso Leticia) sobre o texto original sem valor', () => {
  const legendaOriginalSemValor = `📋 FORMULÁRIO DE PEDIDO — Lucas Imports
Nome completo: Letícia Luciara Santos Fonseca
CPF: 08710453628
Telefone / WhatsApp: 31997793005
E-mail: Letícia.luciara@hotmail.com
Valor total:
Forma de pagamento:
( X ) Pix
COD: IPHONE 17 Pro Max 256gb Laranja`;

  const legendaEditadaComValor = `📋 FORMULÁRIO DE PEDIDO — Lucas Imports
Nome completo: Letícia Luciara Santos Fonseca
CPF: 08710453628
Telefone / WhatsApp: 31997793005
E-mail: Letícia.luciara@hotmail.com
Valor total: R$8349,99
Forma de pagamento:
( X ) Pix R$8349,99
COD: IPHONE 17 Pro Max 256gb Laranja`;

  const records = [
    {
      key: { id: 'MSG-LETICIA' },
      messageTimestamp: 1765290000,
      message: { imageMessage: { caption: legendaOriginalSemValor } },
    },
    {
      key: { id: 'EDIT-LETICIA' },
      messageTimestamp: 1765291260,
      message: {
        protocolMessage: {
          key: { id: 'MSG-LETICIA' },
          type: 14,
          editedMessage: { imageMessage: { caption: legendaEditadaComValor } },
        },
      },
    },
  ];

  assert.equal(ehRegistroApenasEdicaoEvolution(records[0]), false);
  assert.equal(ehRegistroApenasEdicaoEvolution(records[1]), true);

  const mapaEdicoes = mapearEdicoesDoHistoricoEvolution(records);
  const textoFinal = mapaEdicoes.get('MSG-LETICIA') || extrairTextoMensagemEvolution(records[0]);
  const venda = detectarFormularioOuPedidoVenda(textoFinal)!;
  assert.ok(venda);
  assert.equal(venda.valorTotal, 8349.99);
  assert.equal(venda.cliente.email, 'Letícia.luciara@hotmail.com');
});




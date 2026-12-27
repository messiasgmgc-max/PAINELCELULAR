import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AJUSTE_FINO_PADRAO,
  PRESETS_ETIQUETA,
  calcularLayoutEtiqueta,
  calcularParcelaDestacada,
  calcularTotalPaginas,
  contarTotalEtiquetas,
  extrairIdentificadorAparelho,
  extrairSaudeBateria,
  filtrarAparelhosEtiqueta,
  formatarCondicaoEtiqueta,
  formatarTituloAparelho,
  gerarDocumentoImpressaoHtml,
  gerarQrCodeSvgString,
  inferirTipoMidia,
  mapearModeloGlobalDb,
  montarDadosEtiqueta,
  obterCopiasDoAparelho,
  paginarEtiquetas,
  validarModeloEtiqueta,
  type AparelhoEtiquetaInput,
} from './formatos';
import { SEM_COFRE, type Cofre } from '@/lib/estoque/cofres';

describe('Presets e layout de etiquetas', () => {
  it('inclui os tamanhos térmicos reais de loja de celular e folhas A4', () => {
    const ids = PRESETS_ETIQUETA.map((p) => p.id);
    for (const esperado of [
      'preset-termica-40x25',
      'preset-termica-50x30',
      'preset-termica-60x40',
      'preset-termica-80x40',
      'preset-termica-100x50',
      'preset-termica-104x22-3col',
      'preset-a4-3col',
      'preset-a4-2col',
      'preset-a4-1col',
    ]) {
      assert.ok(ids.includes(esperado), `Preset ausente: ${esperado}`);
    }
  });

  it('calcula paginação multi-linha correta em A4 (sem desperdiçar 1 linha por folha)', () => {
    const a4_3col = PRESETS_ETIQUETA.find((p) => p.id === 'preset-a4-3col')!;
    const layout = calcularLayoutEtiqueta(a4_3col);

    assert.equal(layout.tipo, 'a4');
    assert.equal(layout.colunas, 3);
    assert.equal(layout.linhasPorPagina, 7);
    assert.equal(layout.etiquetasPorPagina, 21);
    assert.ok(layout.larguraEtiquetaMm > 60 && layout.larguraEtiquetaMm < 65);
    assert.equal(calcularTotalPaginas(21, layout.etiquetasPorPagina), 1);
    assert.equal(calcularTotalPaginas(22, layout.etiquetasPorPagina), 2);
  });

  it('calcula rolo térmico 3 colunas (104x22mm) e térmica 50x30mm sem estourar a página', () => {
    const rolo3 = PRESETS_ETIQUETA.find((p) => p.id === 'preset-termica-104x22-3col')!;
    const layoutRolo = calcularLayoutEtiqueta(rolo3);
    assert.equal(layoutRolo.tipo, 'termica');
    assert.equal(layoutRolo.colunas, 3);
    assert.equal(layoutRolo.linhasPorPagina, 1);
    assert.equal(layoutRolo.etiquetasPorPagina, 3);
    assert.equal(layoutRolo.densidade, 'compacta');
    assert.ok(layoutRolo.larguraEtiquetaMm >= 33 && layoutRolo.larguraEtiquetaMm <= 34);

    const t50x30 = PRESETS_ETIQUETA.find((p) => p.id === 'preset-termica-50x30')!;
    const layout50 = calcularLayoutEtiqueta(t50x30, { deltaMargemMm: 1, escalaFonte: 1.1 });
    assert.equal(layout50.margemMm, 2.5);
    assert.equal(layout50.larguraEtiquetaMm, 45);
    assert.equal(layout50.alturaEtiquetaMm, 25); // clampado na altura útil (30 - 5)
    assert.equal(layout50.fonteTituloPx, 11);
  });

  it('diferencia modelo global A4 3 colunas de rolo térmico 3 colunas pelo tamanho da página', () => {
    assert.equal(inferirTipoMidia(210, 297), 'a4');
    assert.equal(inferirTipoMidia(104, 22), 'termica');
    assert.equal(inferirTipoMidia(50, 30), 'termica');

    const modeloDb = mapearModeloGlobalDb({
      id: 'uuid-a4-3',
      nome: 'A4 3 colunas',
      colunas: 3,
      largura_pagina_mm: 210,
      altura_pagina_mm: 297,
      margem_mm: 8,
      espacamento_mm: 4,
      altura_minima_etiqueta_mm: 32,
      fonte_titulo_px: 12,
      fonte_texto_px: 10,
      fonte_preco_px: 13,
      ativo: true,
    });
    assert.equal(modeloDb.tipo, 'a4');
    const layout = calcularLayoutEtiqueta(modeloDb);
    assert.ok(layout.etiquetasPorPagina >= 21);
  });

  it('valida modelos personalizados com regras de segurança para térmicas pequenas', () => {
    const okTermica = validarModeloEtiqueta({
      nome: 'Térmica 40x25 Custom',
      colunas: 1,
      larguraPaginaMm: 40,
      alturaPaginaMm: 25,
      margemMm: 0,
      espacamentoMm: 0,
      alturaMinimaEtiquetaMm: 23,
    });
    assert.equal(okTermica.valido, true);

    const invalido = validarModeloEtiqueta({
      nome: '',
      colunas: 4 as any,
      larguraPaginaMm: 10,
      alturaPaginaMm: 10,
      margemMm: -1,
      espacamentoMm: -2,
      alturaMinimaEtiquetaMm: 5,
    });
    assert.equal(invalido.valido, false);
    assert.ok(invalido.erros.length >= 4);
  });
});

describe('Formatação de conteúdo e parcelamento', () => {
  const iphone: AparelhoEtiquetaInput = {
    id: 'ap-1',
    marca: 'Apple',
    modelo: 'iPhone 15 Pro Max',
    capacidade: '256GB',
    cor: 'Titânio Natural',
    condicao: 'seminovo',
    saude_bateria: '94',
    imei: '358012345678901',
    codigo: '00421589',
    preco: 5400,
    ativo: true,
    status: 'disponivel',
  };

  it('evita duplicar marca Apple no título mas preserva marca em Android', () => {
    assert.equal(formatarTituloAparelho(iphone), 'iPhone 15 Pro Max');
    assert.equal(formatarTituloAparelho({ id: '2', marca: 'Samsung', modelo: 'Galaxy S24 Ultra' }), 'Samsung Galaxy S24 Ultra');
    assert.equal(formatarTituloAparelho({ id: '3', marca: 'Xiaomi', modelo: 'Xiaomi 14T' }), 'Xiaomi 14T');
  });

  it('extrai identificador, bateria e condição corretamente', () => {
    assert.equal(extrairIdentificadorAparelho(iphone), '358012345678901');
    assert.equal(extrairSaudeBateria(iphone), '94%');
    assert.equal(extrairSaudeBateria({ id: 'x', battery_health: '100% (Lacrado)' }), '100%');
    assert.equal(extrairSaudeBateria({ id: 'y' }), '');
    assert.equal(formatarCondicaoEtiqueta('lacrado'), 'Lacrado');
    assert.equal(formatarCondicaoEtiqueta('seminovo'), 'Seminovo');
  });

  it('calcula parcela sem juros e com repasse ou acréscimo de taxa', () => {
    const semJuros = calcularParcelaDestacada(3600, { parcelas: 12, taxaPercentual: 0 });
    assert.ok(semJuros);
    assert.equal(semJuros.valorParcela, 300);
    assert.equal(semJuros.semJuros, true);
    assert.match(semJuros.textoCompleto, /12x de R\$ 300,00 s\/ juros/);

    const comRepasse = calcularParcelaDestacada(3600, { parcelas: 12, taxaPercentual: 10, modoTaxa: 'repassar' });
    assert.ok(comRepasse);
    assert.equal(comRepasse.totalParcelado, 4000);
    assert.equal(comRepasse.valorParcela, 333.33);
    assert.equal(comRepasse.semJuros, false);

    const comAcrescimo = calcularParcelaDestacada(1000, { parcelas: 10, taxaPercentual: 10, modoTaxa: 'acrescimo' });
    assert.ok(comAcrescimo);
    assert.equal(comAcrescimo.totalParcelado, 1100);
    assert.equal(comAcrescimo.valorParcela, 110);

    assert.equal(calcularParcelaDestacada(0), null);
  });

  it('monta dados da etiqueta respeitando exatamente os toggles selecionados', () => {
    const dados = montarDadosEtiqueta(iphone, {
      campos: ['nomeLoja', 'marcaModelo', 'capacidade', 'cor', 'saudeBateria', 'condicao', 'imei', 'preco', 'parcela'],
      tipoCodigo: 'qr',
      nomeLoja: 'Phone Center Betim',
      parcelamento: { parcelas: 12, taxaPercentual: 0, modoTaxa: 'repassar' },
      densidade: 'media',
    });

    assert.equal(dados.nomeLoja, 'Phone Center Betim');
    assert.equal(dados.titulo, 'iPhone 15 Pro Max');
    assert.deepEqual(dados.badges, ['256GB', 'Titânio Natural', 'Seminovo', 'Bat. 94%']);
    assert.deepEqual(dados.detalhes, ['IMEI: 358012345678901']);
    assert.match(dados.precoTexto, /5\.400,00/);
    assert.match(dados.parcelaTexto, /12x de R\$ 450,00 s\/ juros/);
    assert.equal(dados.valorCodigo, '358012345678901');
  });
});

describe('Filtros, cópias e geração de HTML de impressão', () => {
  const cofres: Cofre[] = [
    { id: 'cofre-vitrine', nome: 'Vitrine Principal', ativo: true },
    { id: 'cofre-estoque', nome: 'Cofre Fundo', ativo: true },
  ];

  const lista: AparelhoEtiquetaInput[] = [
    {
      id: '1',
      marca: 'Apple',
      modelo: 'iPhone 15 Pro',
      cor: 'Titânio Azul',
      capacidade: '256GB',
      condicao: 'seminovo',
      categoria: 'aparelho',
      cofre_id: 'cofre-vitrine',
      imei: '351111111111111',
      etiquetas_impressas: 0,
      ativo: true,
      status: 'disponivel',
    },
    {
      id: '2',
      marca: 'Apple',
      modelo: 'iPhone 16',
      cor: 'Preto',
      capacidade: '128GB',
      condicao: 'lacrado',
      categoria: 'aparelho',
      cofre_id: null,
      imei: '352222222222222',
      etiquetas_impressas: 2,
      ativo: true,
      status: 'disponivel',
    },
    {
      id: '3',
      marca: 'Dior',
      modelo: 'Sauvage',
      tamanho_ml: '100ml',
      condicao: 'novo',
      categoria: 'perfume',
      cofre_id: 'cofre-estoque',
      etiquetas_impressas: 0,
      ativo: true,
      status: 'disponivel',
    },
    {
      id: '4',
      marca: 'Apple',
      modelo: 'iPhone 12 Vendido',
      condicao: 'seminovo',
      ativo: false,
      status: 'vendido',
    },
  ];

  it('filtra por busca sem acento (cor/capacidade/IMEI), condição, cofre, categoria e sem etiqueta', () => {
    const base = { busca: '', apenasSemEtiqueta: false, condicao: 'todas' as const, cofreId: 'todos', categoria: 'todas' as const };
    // Ignora vendido automaticamente via estaNoEstoque
    assert.equal(filtrarAparelhosEtiqueta(lista, base, cofres).length, 3);

    // Busca por cor com acento removido
    const porCor = filtrarAparelhosEtiqueta(lista, { ...base, busca: 'titanio azul' }, cofres);
    assert.deepEqual(porCor.map((a) => a.id), ['1']);

    // Busca por capacidade
    const porCap = filtrarAparelhosEtiqueta(lista, { ...base, busca: '128gb' }, cofres);
    assert.deepEqual(porCap.map((a) => a.id), ['2']);

    // Condição 'novo' inclui 'lacrado'
    const novos = filtrarAparelhosEtiqueta(lista, { ...base, condicao: 'novo' }, cofres);
    assert.deepEqual(novos.map((a) => a.id), ['2', '3']);

    // Cofre específico e SEM_COFRE
    assert.deepEqual(filtrarAparelhosEtiqueta(lista, { ...base, cofreId: 'cofre-vitrine' }, cofres).map((a) => a.id), ['1']);
    assert.deepEqual(filtrarAparelhosEtiqueta(lista, { ...base, cofreId: SEM_COFRE }, cofres).map((a) => a.id), ['2']);

    // Categoria + apenas sem etiqueta
    assert.deepEqual(
      filtrarAparelhosEtiqueta(lista, { ...base, categoria: 'perfume', apenasSemEtiqueta: true }, cofres).map((a) => a.id),
      ['3']
    );
  });

  it('controla cópias por aparelho e contagem total', () => {
    const copias = { a: 3, b: 1 };
    assert.equal(obterCopiasDoAparelho('a', copias), 3);
    assert.equal(obterCopiasDoAparelho('c', copias, 2), 2);
    assert.equal(contarTotalEtiquetas(['a', 'b', 'c'], copias, 2), 6);
  });

  it('gera SVG de QR Code válido e HTML com @page limpo sem páginas em branco extras', () => {
    const qrSvg = gerarQrCodeSvgString('358012345678901');
    assert.ok(qrSvg.startsWith('<svg '));
    assert.ok(qrSvg.includes('<path d="M'));

    const preset = PRESETS_ETIQUETA.find((p) => p.id === 'preset-termica-60x40')!;
    const layout = calcularLayoutEtiqueta(preset);
    const dados = montarDadosEtiqueta(lista[0], {
      campos: ['nomeLoja', 'marcaModelo', 'capacidade', 'imei'],
      tipoCodigo: 'qr',
      nomeLoja: 'Loja <Teste> & Cia',
      densidade: layout.densidade,
    });

    const html = gerarDocumentoImpressaoHtml({
      itens: [dados, dados],
      layout,
      ajuste: { ...AJUSTE_FINO_PADRAO, offsetHorizontalMm: 1, offsetVerticalMm: -0.5 },
    });

    assert.ok(html.includes('@page {\n      size: 60mm 40mm;\n      margin: 0;\n    }'));
    assert.ok(html.includes('.pagina-etiquetas:not(:last-child)'));
    assert.ok(html.includes('transform: translate(1mm, -0.5mm);'));
    assert.ok(html.includes('Loja &lt;Teste&gt; &amp; Cia'));
    assert.equal((html.match(/<section class="pagina-etiquetas">/g) || []).length, 2);
  });

  it('pagina corretamente com e sem preenchimento de células vazias', () => {
    const p1 = paginarEtiquetas(['a', 'b', 'c', 'd'], 3, true);
    assert.equal(p1.length, 2);
    assert.deepEqual(p1[1], ['d', null, null]);

    const p2 = paginarEtiquetas(['a', 'b', 'c', 'd'], 3, false);
    assert.deepEqual(p2[1], ['d']);
  });
});

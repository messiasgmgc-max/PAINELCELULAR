import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deduplicarELimitarSugestoes,
  extrairCep,
  formatarCep,
  formatarSugestaoViaCep,
  formatarSugestoesNominatim,
  formatarSugestoesPhoton,
  normalizarUf,
  sanitizarConsultaEndereco,
  sugestaoEhRuaSemNumero,
  type SugestaoEndereco,
} from './sugestoes';

describe('CEP e sanitização', () => {
  it('detecta CEPs válidos com e sem máscara', () => {
    assert.equal(extrairCep('32600000'), '32600000');
    assert.equal(extrairCep('32600-000'), '32600000');
    assert.equal(extrairCep('32.600-000'), '32600000');
    assert.equal(extrairCep('CEP 30180-001'), '30180001');
    assert.equal(extrairCep('  cep: 01310-100  '), '01310100');
  });

  it('ignora textos que não são CEP de 8 dígitos', () => {
    assert.equal(extrairCep('32600'), null);
    assert.equal(extrairCep('326000001'), null);
    assert.equal(extrairCep('Av Amazonas 1450'), null);
    assert.equal(extrairCep('Rua 32600000'), null);
    assert.equal(extrairCep('   '), null);
  });

  it('formata CEP e sanitiza consulta', () => {
    assert.equal(formatarCep('30180001'), '30180-001');
    assert.equal(formatarCep('123'), undefined);
    assert.equal(sanitizarConsultaEndereco('  Av.\n  Amazonas\t 1450  '), 'Av. Amazonas 1450');
    assert.equal(sanitizarConsultaEndereco('a'.repeat(200)).length, 140);
  });

  it('normaliza estados brasileiros para UF', () => {
    assert.equal(normalizarUf('Minas Gerais'), 'MG');
    assert.equal(normalizarUf('São Paulo'), 'SP');
    assert.equal(normalizarUf('sao paulo'), 'SP');
    assert.equal(normalizarUf('BR-RJ'), 'RJ');
    assert.equal(normalizarUf('ba'), 'BA');
    assert.equal(normalizarUf('California'), undefined);
  });
});

describe('formatarSugestaoViaCep', () => {
  it('formata CEP completo com logradouro, bairro, cidade e UF', () => {
    const s = formatarSugestaoViaCep({
      cep: '30180-001',
      logradouro: 'Avenida Amazonas',
      bairro: 'Centro',
      localidade: 'Belo Horizonte',
      uf: 'MG',
    });

    assert.ok(s);
    assert.equal(s.fonte, 'viacep');
    assert.equal(s.textoPrincipal, 'Avenida Amazonas');
    assert.equal(s.textoSecundario, 'Centro · Belo Horizonte - MG · 30180-001');
    assert.equal(s.label, 'Avenida Amazonas - Centro, Belo Horizonte - MG');
    assert.equal(s.logradouro, 'Avenida Amazonas');
    assert.equal(s.bairro, 'Centro');
    assert.equal(s.cidade, 'Belo Horizonte');
    assert.equal(s.uf, 'MG');
    assert.equal(s.cep, '30180-001');
    assert.equal(sugestaoEhRuaSemNumero(s), true);
  });

  it('aceita CEP único de cidade sem logradouro e rejeita erro', () => {
    const cidadeUnica = formatarSugestaoViaCep({
      cep: '35790-000',
      logradouro: '',
      bairro: '',
      localidade: 'Curvelo',
      uf: 'MG',
    });
    assert.ok(cidadeUnica);
    assert.equal(cidadeUnica.textoPrincipal, 'Curvelo - MG');
    assert.equal(sugestaoEhRuaSemNumero(cidadeUnica), false);

    assert.equal(formatarSugestaoViaCep({ erro: true }), null);
    assert.equal(formatarSugestaoViaCep({ erro: 'true' }), null);
    assert.equal(formatarSugestaoViaCep(null), null);
  });
});

describe('formatarSugestoesPhoton', () => {
  it('formata resultados brasileiros respeitando ordem [lng, lat] e filtra outros países', () => {
    const lista = formatarSugestoesPhoton({
      features: [
        {
          geometry: { coordinates: [-43.9378, -19.9191] },
          properties: {
            osm_id: 101,
            osm_type: 'W',
            street: 'Avenida Amazonas',
            housenumber: '1450',
            district: 'Centro',
            city: 'Belo Horizonte',
            state: 'Minas Gerais',
            postcode: '30180001',
            countrycode: 'BR',
          },
        },
        {
          geometry: { coordinates: [-44.198, -19.967] },
          properties: {
            osm_id: 102,
            osm_type: 'W',
            name: 'Avenida Governador Valadares',
            type: 'street',
            district: 'Centro',
            city: 'Betim',
            state: 'Minas Gerais',
            countrycode: 'BR',
          },
        },
        {
          geometry: { coordinates: [-9.1393, 38.7223] },
          properties: {
            osm_id: 999,
            street: 'Avenida da Liberdade',
            city: 'Lisboa',
            countrycode: 'PT',
          },
        },
      ],
    });

    assert.equal(lista.length, 2);

    assert.equal(lista[0].fonte, 'photon');
    assert.equal(lista[0].textoPrincipal, 'Avenida Amazonas, 1450');
    assert.equal(lista[0].label, 'Avenida Amazonas, 1450 - Centro, Belo Horizonte - MG');
    assert.equal(lista[0].uf, 'MG');
    assert.equal(lista[0].cep, '30180-001');
    assert.equal(lista[0].lat, -19.9191);
    assert.equal(lista[0].lng, -43.9378);
    assert.equal(sugestaoEhRuaSemNumero(lista[0]), false);

    assert.equal(lista[1].logradouro, 'Avenida Governador Valadares');
    assert.equal(lista[1].textoPrincipal, 'Avenida Governador Valadares');
    assert.equal(sugestaoEhRuaSemNumero(lista[1]), true);
  });
});

describe('formatarSugestoesNominatim', () => {
  it('formata endereços do Nominatim com ISO UF e ignora fora do Brasil', () => {
    const lista = formatarSugestoesNominatim([
      {
        place_id: 555,
        lat: '-23.5614',
        lon: '-46.6559',
        address: {
          road: 'Avenida Paulista',
          house_number: '1578',
          suburb: 'Bela Vista',
          city: 'São Paulo',
          'ISO3166-2-lvl4': 'BR-SP',
          postcode: '01310-200',
          country_code: 'br',
        },
      },
      {
        place_id: 556,
        lat: '40.7128',
        lon: '-74.006',
        address: {
          road: 'Broadway',
          city: 'New York',
          country_code: 'us',
        },
      },
    ]);

    assert.equal(lista.length, 1);
    assert.equal(lista[0].fonte, 'nominatim');
    assert.equal(lista[0].textoPrincipal, 'Avenida Paulista, 1578');
    assert.equal(lista[0].label, 'Avenida Paulista, 1578 - Bela Vista, São Paulo - SP');
    assert.equal(lista[0].uf, 'SP');
    assert.equal(lista[0].lat, -23.5614);
    assert.equal(lista[0].lng, -46.6559);
  });
});

describe('deduplicarELimitarSugestoes', () => {
  it('deduplica ignorando acentos/pontuação/caixa e limita ao máximo de 6', () => {
    const base: SugestaoEndereco[] = [
      {
        id: '1',
        label: 'Avenida São João - Centro, São Paulo - SP',
        textoPrincipal: 'Avenida São João',
        fonte: 'viacep',
      },
      {
        id: '2',
        label: 'avenida sao joao, centro, sao paulo sp',
        textoPrincipal: 'Avenida Sao Joao',
        fonte: 'photon',
      },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `n-${i}`,
        label: `Rua Teste ${i + 1} - Centro, Betim - MG`,
        textoPrincipal: `Rua Teste ${i + 1}`,
        fonte: 'nominatim' as const,
      })),
    ];

    const resultado = deduplicarELimitarSugestoes(base);
    assert.equal(resultado.length, 6);
    assert.equal(resultado[0].id, '1');
    assert.equal(resultado[0].fonte, 'viacep');
    assert.equal(resultado.some((s) => s.id === '2'), false);
    assert.equal(deduplicarELimitarSugestoes(base, 3).length, 3);
  });

  it('identifica rua sem número mesmo quando o nome da rua tem número', () => {
    assert.equal(
      sugestaoEhRuaSemNumero({
        id: 'r1',
        label: 'Rua 25 de Março - Centro, São Paulo - SP',
        textoPrincipal: 'Rua 25 de Março',
        logradouro: 'Rua 25 de Março',
        fonte: 'viacep',
      }),
      true
    );
    assert.equal(
      sugestaoEhRuaSemNumero({
        id: 'r2',
        label: 'Rua 25 de Março, 500 - Centro, São Paulo - SP',
        textoPrincipal: 'Rua 25 de Março, 500',
        logradouro: 'Rua 25 de Março',
        fonte: 'photon',
      }),
      false
    );
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  dataUrlParaBlob,
  desenharRetanguloArredondado,
  ehDispositivoIOS,
  estaEmModoStandaloneIOS,
  normalizarNomeArquivoPng,
} from './exportarPng';

describe('exportarPng — compatibilidade iOS / PWA', () => {
  it('detecta iPhone, iPad e iPadOS (MacIntel com touch)', () => {
    assert.equal(
      ehDispositivoIOS(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        'iPhone',
        5,
      ),
      true,
    );
    assert.equal(
      ehDispositivoIOS(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
        'MacIntel',
        5,
      ),
      true,
    );
    assert.equal(
      ehDispositivoIOS(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        'Win32',
        0,
      ),
      false,
    );
    assert.equal(
      ehDispositivoIOS(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
        'Linux armv8l',
        5,
      ),
      false,
    );
  });

  it('detecta modo PWA standalone no iOS', () => {
    assert.equal(estaEmModoStandaloneIOS({ standalone: true }), true);
    assert.equal(
      estaEmModoStandaloneIOS({ standalone: false }, (q) => ({
        matches: q === '(display-mode: standalone)',
      })),
      true,
    );
    assert.equal(
      estaEmModoStandaloneIOS({ standalone: false }, () => ({ matches: false })),
      false,
    );
  });

  it('sanitiza nome de arquivo PNG removendo acentos e caracteres inválidos', () => {
    assert.equal(
      normalizarNomeArquivoPng('Tabela Parcelamento — Phone Center / Loja #1'),
      'Tabela-Parcelamento-Phone-Center-Loja-1.png',
    );
    assert.equal(normalizarNomeArquivoPng('minha-tabela.png'), 'minha-tabela.png');
    assert.equal(normalizarNomeArquivoPng('   '), 'imagem.png');
  });

  it('converte data URL PNG para Blob válido', async () => {
    // 1x1 transparent PNG
    const dataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const blob = dataUrlParaBlob(dataUrl);
    assert.equal(blob.type, 'image/png');
    assert.ok(blob.size > 0);
  });

  it('desenha retângulo arredondado mesmo quando ctx.roundRect não existe (iOS < 15.4)', () => {
    const chamadas: string[] = [];
    const ctxFake = {
      beginPath: () => chamadas.push('beginPath'),
      moveTo: () => chamadas.push('moveTo'),
      lineTo: () => chamadas.push('lineTo'),
      quadraticCurveTo: () => chamadas.push('quadraticCurveTo'),
      closePath: () => chamadas.push('closePath'),
    } as unknown as CanvasRenderingContext2D;

    desenharRetanguloArredondado(ctxFake, 10, 20, 100, 40, 10);
    assert.ok(chamadas.includes('beginPath'));
    assert.ok(chamadas.includes('moveTo'));
    assert.equal(chamadas.filter((c) => c === 'quadraticCurveTo').length, 4);
    assert.ok(chamadas.includes('closePath'));
  });
});

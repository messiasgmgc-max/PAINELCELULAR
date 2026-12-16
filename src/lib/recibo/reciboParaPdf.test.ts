import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escoparHtmlRecibo, removerEstilosDoSistema } from './reciboParaPdf';
import { generateReciboA4Html } from '../reciboA4';

describe('Recibo para PDF', () => {
  it('escopa as regras do recibo e troca body pelo container', () => {
    const html = `<!DOCTYPE html><html><head><style>
      body { font-size: 11px; }
      th, td { border: 1px solid #000; }
      .no-border, .no-border td { border: none; }
    </style></head><body><table><tr><td>Oi</td></tr></table>
    <script>window.onload = function() { window.print(); };</script></body></html>`;

    const saida = escoparHtmlRecibo(html);
    assert.ok(saida.startsWith('<div class="recibo-pdf"><style>'));
    assert.match(saida, /\.recibo-pdf \{ font-size: 11px; \}/);
    assert.match(saida, /\.recibo-pdf th, \.recibo-pdf td \{/);
    assert.match(saida, /\.recibo-pdf \.no-border, \.recibo-pdf \.no-border td \{/);
    assert.ok(saida.includes('<td>Oi</td>'));
    assert.equal(saida.includes('window.print'), false);
    assert.equal(/<(html|head|body)\b/i.test(saida), false);
  });

  it('funciona com o recibo de verdade, sem o script de impressão', () => {
    const html = generateReciboA4Html(
      { id: 'bd1a4e8d-5a3e-4684-aab3-0d30b4106952', valor: 7700, metodo: 'pix', itens: [{ descricao: 'iPhone 17 Pro Max', valorExibir: 7700, quantidade: 1 }] },
      { nome: 'Lucas Imports' },
      { nome: 'Laís Fernandes' },
      false
    );
    const saida = escoparHtmlRecibo(html);
    assert.equal(saida.includes('window.print'), false);
    assert.ok(saida.includes('LUCAS IMPORTS'));
    assert.ok(saida.includes('.recibo-pdf .section-title'));
  });

  it('renderiza a assinatura digital do cliente no campo do cliente igual à da loja', () => {
    const assCliente =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const html = generateReciboA4Html(
      {
        id: 'bd1a4e8d-5a3e-4684-aab3-0d30b4106952',
        valor: 4500,
        metodo: 'pix',
        anexos: [{ tipo: 'termo_assinado', url: assCliente }],
        itens: [{ descricao: 'iPhone 15', valorExibir: 4500, quantidade: 1 }],
      },
      { nome: 'Lucas Imports', assinatura_url: 'https://exemplo.com/assinatura-loja.png' },
      { nome: 'Laís Fernandes' },
      true
    );
    assert.ok(html.includes(`src="${assCliente}"`));
    assert.ok(html.includes('alt="Assinatura do cliente"'));
    assert.ok(html.includes('alt="Assinatura da loja"'));
  });
});

describe('Cópia da página para o PDF', () => {
  it('remove o CSS do sistema e mantém o do recibo', () => {
    const removidos: string[] = [];
    const no = (nome: string, dentroDoRecibo: boolean) => ({
      closest: (seletor: string) => (dentroDoRecibo && seletor === '.recibo-pdf' ? {} : null),
      remove: () => removidos.push(nome),
    });
    const doc = { querySelectorAll: () => [no('tailwind.css', false), no('style-do-tema', false), no('style-do-recibo', true)] };

    assert.equal(removerEstilosDoSistema(doc), 2);
    assert.deepEqual(removidos, ['tailwind.css', 'style-do-tema']);
  });
});

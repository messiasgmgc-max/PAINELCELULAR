import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TERMO_PADRAO } from './termo';
import { generateReciboA4Html } from '../reciboA4';
import { dadosReciboDaVenda } from './reciboDaVenda';

test('o modelo restaurado reproduz o termo padrão gravado no banco', () => {
  const sql = readFileSync('supabase/migrations/20261218_termo_venda.sql','utf8');
  assert.equal(sql.split('$termo$')[1],TERMO_PADRAO);
});
test('recibo preserva texto e prazo da venda, escapando HTML na impressão', () => {
  const venda = {id:'1', garantia:'180 dias', termo_garantia:'Original <script>teste</script>'};
  const loja = {termo_garantia:'Novo modelo',garantia_dias:90};
  const html = generateReciboA4Html(venda,loja,{});
  assert.ok(html.includes('Original &lt;script&gt;teste&lt;/script&gt;'));
  assert.ok(!html.includes('Novo modelo'));
  const pdf = dadosReciboDaVenda({venda,loja,cliente:null});
  assert.equal(pdf.termoGarantia,venda.termo_garantia);
  assert.equal(pdf.prazoGarantia,'180 dias');
  assert.ok(!generateReciboA4Html({...venda,termo_garantia:null},loja,{}).includes('Arrependimento e aceite'));
});

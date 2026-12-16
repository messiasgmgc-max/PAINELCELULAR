import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { grupoDaLoja, vinculoGrupo } from './gruposLoja';

const grupos = ['a','b'].map((loja_id,i) => ({
  loja_id, jid:(100+i)+'@g.us', instancia:'central', nome:'ESTOQUE', finalidade:'estoque',
}));
function banco() {
  return {from() {
    let linhas = grupos;
    return {
      select(){return this;},
      eq(k:keyof typeof grupos[number],v:string){linhas=linhas.filter(g=>g[k]===v);return this;},
      maybeSingle(){return {data:linhas.length===1 ? linhas[0] : null};},
    };
  }} as unknown as SupabaseClient;
}

test('nomes idênticos e bot compartilhado não misturam vendas e estoque', async () => {
  const db=banco();
  assert.equal((await grupoDaLoja('a','estoque',db))?.jid,'100@g.us');
  assert.equal((await grupoDaLoja('b','estoque',db))?.jid,'101@g.us');
  assert.equal(await grupoDaLoja('c','estoque',db),null);
  assert.equal(await grupoDaLoja('a','vendas',db),null);
  assert.equal(await grupoDaLoja(null,'estoque',db),null);
});
test('recusa reenvio para grupo de outra loja e mensagens de instância errada',async()=>{
  const db=banco();
  assert.equal(await vinculoGrupo('100@g.us',{loja:'b'},db),null);
  assert.equal(await vinculoGrupo('100@g.us',{instancia:'outra'},db),null);
  assert.equal((await vinculoGrupo('101@g.us',{instancia:'central'},db))?.loja_id,'b');
  assert.equal(await vinculoGrupo('999@g.us',{instancia:'central'},db),null);
});

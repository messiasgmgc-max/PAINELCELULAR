import test from 'node:test';
import assert from 'node:assert/strict';
import { lerConfig, numeroParticipante, respostaConfig } from './configGrupo';

test('config aceita apenas as cinco ações e preserva o nome da loja', () => {
  for (const canal of ['entradas','estoque','atacado','vendas','off'])
    assert.deepEqual(lerConfig('!CONFIG '+canal+'  Loja São Paulo'), {canal, loja:'Loja São Paulo'});
  for (const s of ['!config','!config completo','!config vendas\n!config off','!config vendas2'])
    assert.equal(lerConfig(s), null);
});
test('config exige número do participante e ignora reentrega', () => {
  assert.equal(numeroParticipante('5511988887777:2@s.whatsapp.net'),'5511988887777');
  for (const jid of ['5511988887777@lid','5511988887777@g.us','5511988887777']) assert.equal(numeroParticipante(jid),undefined);
  assert.equal(respostaConfig('repetido','off'),'');
});

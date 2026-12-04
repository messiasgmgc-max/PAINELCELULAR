import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { enviarCobrancas } from './cobranca';
import type { ParcelaCrediario } from './regras';

const HOJE = '2026-12-04';

function clienteFalso(contratos: Array<Record<string, unknown>>) {
  const atualizacoes: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const supabase = {
    from(tabela: string) {
      if (tabela === 'crediario_parcelas') {
        return {
          update(patch: Record<string, unknown>) {
            return { eq: (_c: string, id: string) => ({ eq: async () => { atualizacoes.push({ id, patch }); return { error: null }; } }) };
          },
        };
      }
      const dados = tabela === 'lojas' ? [{ id: 'l1', nome: 'Lucas Imports', chave_pix: 'pix@loja.com' }] : contratos;
      return { select: () => ({ in: async () => ({ data: dados, error: null }) }) };
    },
  };
  return { supabase: supabase as never, atualizacoes };
}

const contrato = (parcial: Record<string, unknown> = {}) => ({
  id: 'c1', loja_id: 'l1', cliente_nome: 'Maria Silva', cliente_telefone: '31999990000', parcelas: 3,
  multa_atraso: 2, juros_atraso_mensal: 1, cobranca_automatica: true, status: 'ativo', ...parcial,
});
const parcela = (parcial: Partial<ParcelaCrediario>): ParcelaCrediario => ({
  id: 'p1', loja_id: 'l1', contrato_id: 'c1', numero: 1, valor: 300, vencimento: HOJE, cobrancas: 0, ...parcial,
});

describe('Envio de cobranças do crediário', () => {
  it('manual envia, grava a data e conta a cobrança', async () => {
    const { supabase, atualizacoes } = clienteFalso([contrato()]);
    const enviados: Array<{ telefone: string; texto: string }> = [];
    const r = await enviarCobrancas(supabase, async (m) => { enviados.push(m); return { success: true }; }, {
      parcelas: [parcela({ vencimento: '2026-11-04', cobrancas: 2 })], automatica: false, hoje: HOJE, pausaMs: 0,
    });
    assert.deepEqual(r, [{ parcelaId: 'p1', cliente: 'Maria Silva', tipo: 'atraso', enviado: true, erro: undefined }]);
    assert.match(enviados[0].texto, /R\$ 309,00/);
    assert.equal(enviados[0].telefone, '31999990000');
    assert.deepEqual(atualizacoes, [{ id: 'p1', patch: { ultima_cobranca_em: HOJE, cobrancas: 3 } }]);
  });

  it('automática respeita a régua, o contrato desligado e o teto de envios', async () => {
    const { supabase } = clienteFalso([contrato(), contrato({ id: 'c2', cobranca_automatica: false })]);
    let envios = 0;
    const enviar = async () => { envios += 1; return { success: true }; };
    const parcelas = [
      parcela({ id: 'a', vencimento: HOJE }),
      parcela({ id: 'b', vencimento: '2026-12-02' }),
      parcela({ id: 'c', vencimento: HOJE, contrato_id: 'c2' }),
      parcela({ id: 'd', vencimento: '2026-12-03' }),
      parcela({ id: 'e', vencimento: '2026-12-07' }),
    ];
    const r = await enviarCobrancas(supabase, enviar, { parcelas, automatica: true, hoje: HOJE, pausaMs: 0 });
    assert.deepEqual(r.map((x) => [x.parcelaId, x.tipo]), [['a', 'hoje'], ['d', 'atraso'], ['e', 'lembrete']]);

    envios = 0;
    const limitado = await enviarCobrancas(supabase, enviar, { parcelas, automatica: true, hoje: HOJE, pausaMs: 0, maximoEnvios: 2 });
    assert.equal(envios, 2);
    assert.equal(limitado.length, 2);
  });

  it('falha no envio, cliente sem telefone e contrato cancelado não marcam como cobrado', async () => {
    const { supabase, atualizacoes } = clienteFalso([contrato({ cliente_telefone: '' }), contrato({ id: 'c2', status: 'cancelado' }), contrato({ id: 'c3' })]);
    const r = await enviarCobrancas(supabase, async () => ({ success: false, error: 'instância desconectada' }), {
      parcelas: [parcela({ id: 'a' }), parcela({ id: 'b', contrato_id: 'c2' }), parcela({ id: 'c', contrato_id: 'c3' }), parcela({ id: 'd', contrato_id: 'zz' })],
      automatica: false, hoje: HOJE, pausaMs: 0,
    });
    assert.deepEqual(r.map((x) => x.erro), ['Cliente sem telefone.', 'Contrato não está ativo.', 'instância desconectada', 'Contrato não encontrado.']);
    assert.equal(atualizacoes.length, 0);
  });
});

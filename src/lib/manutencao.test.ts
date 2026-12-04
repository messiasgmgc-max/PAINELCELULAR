import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extrairDadosManutencao, montarTagManutencao, montarTagRetornoManutencao } from './manutencao';

const TAG = montarTagManutencao({ tecnicoId: 't1', tecnicoNome: 'João', motivo: 'Tela', dataEnvio: '2026-11-01' });

describe('Aparelho em manutenção', () => {
  it('status manutencao ou tag de envio sem retorno conta', () => {
    assert.equal(extrairDadosManutencao({ status: 'manutencao', ativo: true }).emManutencao, true);
    assert.equal(extrairDadosManutencao({ status: 'disponivel', ativo: true, observacoes: TAG }).emManutencao, true);
    assert.equal(extrairDadosManutencao({ status: 'disponivel', ativo: true, observacoes: TAG }).tecnicoNome, 'João');
  });

  it('retorno registrado depois do envio encerra a manutenção', () => {
    const obs = `${TAG} ${montarTagRetornoManutencao({ dataRetorno: '2026-11-05' })}`;
    assert.equal(extrairDadosManutencao({ status: 'disponivel', ativo: true, observacoes: obs }).emManutencao, false);
  });

  it('vendido, baixado ou de cliente não está com técnico, mesmo com a tag antiga', () => {
    assert.equal(extrairDadosManutencao({ status: 'vendido', ativo: false, observacoes: TAG }).emManutencao, false);
    assert.equal(extrairDadosManutencao({ status: 'baixado', ativo: false, observacoes: TAG }).emManutencao, false);
    assert.equal(extrairDadosManutencao({ status: 'cliente', ativo: true, observacoes: TAG }).emManutencao, false);
    assert.equal(extrairDadosManutencao({ status: 'disponivel', ativo: false, observacoes: TAG }).emManutencao, false);
    assert.equal(extrairDadosManutencao({ condicao: 'vendido', ativo: true, observacoes: TAG }).emManutencao, false);
  });
});

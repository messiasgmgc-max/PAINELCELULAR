import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analisarAntiEncalhe,
  classificarEncalhe,
  DIAS_ATENCAO_ENCALHE,
  DIAS_CRITICO_ENCALHE,
  diasNoEstoque,
  type AparelhoAntiEncalhe,
} from './antiEncalhe';

const AGORA = new Date('2026-12-27T12:00:00.000Z');

function diasAtras(dias: number): string {
  return new Date(AGORA.getTime() - dias * 86400000).toISOString();
}

describe('diasNoEstoque', () => {
  it('calcula dias usando data_entrada (snake_case), dataCadastro (camelCase) e created_at', () => {
    assert.equal(diasNoEstoque({ data_entrada: diasAtras(15) }, AGORA), 15);
    assert.equal(diasNoEstoque({ dataCadastro: diasAtras(25) }, AGORA), 25);
    assert.equal(diasNoEstoque({ created_at: diasAtras(42) }, AGORA), 42);
  });

  it('prioriza data_entrada sobre dataCadastro e created_at', () => {
    assert.equal(
      diasNoEstoque(
        {
          data_entrada: diasAtras(10),
          dataCadastro: diasAtras(30),
          created_at: diasAtras(50),
        },
        AGORA
      ),
      10
    );
  });

  it('retorna 0 para datas ausentes, inválidas ou no futuro', () => {
    assert.equal(diasNoEstoque({}, AGORA), 0);
    assert.equal(diasNoEstoque({ data_entrada: 'invalida' }, AGORA), 0);
    assert.equal(diasNoEstoque({ dataCadastro: diasAtras(-5) }, AGORA), 0);
  });
});

describe('classificarEncalhe', () => {
  it('mantém giro normal abaixo de 20 dias', () => {
    assert.deepEqual(classificarEncalhe(0, 2000, 3000), { nivel: 'normal', acao: 'manter' });
    assert.deepEqual(classificarEncalhe(DIAS_ATENCAO_ENCALHE - 1, 2000, 3000), { nivel: 'normal', acao: 'manter' });
  });

  it('marca atenção entre 20 e 39 dias sugerindo destacar na vitrine', () => {
    assert.deepEqual(classificarEncalhe(DIAS_ATENCAO_ENCALHE, 2000, 3000), {
      nivel: 'atencao',
      acao: 'destacar_vitrine',
    });
    assert.deepEqual(classificarEncalhe(DIAS_CRITICO_ENCALHE - 1, 2000, 2100), {
      nivel: 'atencao',
      acao: 'destacar_vitrine',
    });
  });

  it('marca crítico a partir de 40 dias escolhendo desconto_giro com folga >12% ou empurrar_atacado', () => {
    assert.deepEqual(classificarEncalhe(DIAS_CRITICO_ENCALHE, 2000, 2500), {
      nivel: 'critico',
      acao: 'desconto_giro',
    });
    // Exatamente 12% acima do custo (2240) não é > 1.12x → empurra no atacado
    assert.deepEqual(classificarEncalhe(DIAS_CRITICO_ENCALHE, 2000, 2240), {
      nivel: 'critico',
      acao: 'empurrar_atacado',
    });
    assert.deepEqual(classificarEncalhe(55, 2000, 0), {
      nivel: 'critico',
      acao: 'empurrar_atacado',
    });
    assert.deepEqual(classificarEncalhe(55, 0, 1500), {
      nivel: 'critico',
      acao: 'empurrar_atacado',
    });
  });
});

describe('analisarAntiEncalhe', () => {
  it('suporta camelCase (preco/dataCadastro) e snake_case (preco_venda/data_entrada) e ignora fora do estoque', () => {
    const aparelhos: AparelhoAntiEncalhe[] = [
      {
        id: 'ok-1',
        marca: 'Apple',
        modelo: 'iPhone 14',
        capacidade: '128GB',
        custo: 3000,
        preco: 4200,
        dataCadastro: diasAtras(5),
        ativo: true,
        status: 'disponivel',
      },
      {
        id: 'at-1',
        marca: 'Apple',
        modelo: 'iPhone 13',
        capacidade: '128GB',
        cor: 'Branco',
        custo: 2200,
        preco: 3200,
        dataCadastro: diasAtras(25),
        ativo: true,
        status: 'disponivel',
      },
      {
        id: 'cr-folga',
        marca: 'Samsung',
        modelo: 'Samsung S24',
        capacidade: '256GB',
        custo: 2500,
        preco_venda: 3500,
        data_entrada: diasAtras(45),
        ativo: true,
        status: 'disponivel',
      },
      {
        id: 'cr-apertado',
        marca: 'Xiaomi',
        modelo: 'Note 13',
        custo: 1000,
        preco_venda: 1100,
        data_entrada: diasAtras(60),
        ativo: true,
        status: 'disponivel',
      },
      // Fora do estoque: devem ser ignorados mesmo estando antigos
      {
        id: 'vendido-1',
        modelo: 'iPhone 12',
        custo: 1800,
        preco_venda: 2500,
        data_entrada: diasAtras(90),
        ativo: false,
        status: 'vendido',
      },
      {
        id: 'baixado-1',
        modelo: 'iPhone XR',
        custo: 900,
        preco: 1400,
        dataCadastro: diasAtras(120),
        ativo: true,
        status: 'baixado',
      },
      {
        id: 'cliente-1',
        modelo: 'Moto G84',
        custo: 0,
        preco: 0,
        dataCadastro: diasAtras(80),
        ativo: true,
        status: 'cliente',
      },
    ];

    const resumo = analisarAntiEncalhe(aparelhos, AGORA, 2);
    assert.equal(resumo.totalNoEstoque, 4);
    assert.equal(resumo.emAtencao, 1);
    assert.equal(resumo.criticos, 2);
    assert.equal(resumo.capitalParadoAtencao, 2200);
    assert.equal(resumo.capitalParadoCritico, 3500);

    // Respeita limiteTop e ordena por mais dias parado primeiro
    assert.equal(resumo.topItens.length, 2);
    assert.equal(resumo.topItens[0].id, 'cr-apertado');
    assert.equal(resumo.topItens[0].acaoSugerida, 'empurrar_atacado');
    assert.equal(resumo.topItens[0].precoVenda, 1100);
    assert.equal(resumo.topItens[0].descricao, 'Xiaomi Note 13');

    assert.equal(resumo.topItens[1].id, 'cr-folga');
    assert.equal(resumo.topItens[1].acaoSugerida, 'desconto_giro');
    assert.equal(resumo.topItens[1].precoVenda, 3500);
    // Não duplica marca quando modelo já contém a marca
    assert.equal(resumo.topItens[1].descricao, 'Samsung S24 256GB');

    // Sem limite restritivo, inclui item em atenção vindo de camelCase
    const completo = analisarAntiEncalhe(aparelhos, AGORA);
    assert.equal(completo.topItens.length, 3);
    assert.equal(completo.topItens[2].id, 'at-1');
    assert.equal(completo.topItens[2].precoVenda, 3200);
    assert.equal(completo.topItens[2].acaoSugerida, 'destacar_vitrine');
  });

  it('retorna zeros quando lista está vazia ou só tem vendidos', () => {
    const resumo = analisarAntiEncalhe(
      [{ id: 'v', modelo: 'iPhone 11', status: 'vendido', ativo: false, data_entrada: diasAtras(100), custo: 1500 }],
      AGORA
    );
    assert.deepEqual(resumo, {
      totalNoEstoque: 0,
      emAtencao: 0,
      criticos: 0,
      capitalParadoAtencao: 0,
      capitalParadoCritico: 0,
      topItens: [],
    });
  });
});

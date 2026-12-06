import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { VendaFinanceiro } from '../financeiro/regras';
import {
  calcularDesempenho,
  categoriaFinanceira,
  cobrancasDoMes,
  comissoesParaFechar,
  custoFixoMensal,
  datasDoBeneficio,
  diaNoMes,
  fichasFaltando,
  gerarDicas,
  podeMudarStatus,
  resumoFolha,
  situacaoSolicitacao,
  validarPedido,
  valorDoVale,
  type Beneficio,
  type Colaborador,
  type Solicitacao,
} from './regras';

const HOJE = '2026-12-05';
const MES = '2026-12';

function colaborador(parcial: Partial<Colaborador> = {}): Colaborador {
  return { id: 'c1', loja_id: 'loja', nome: 'Ana', cargo: 'vendedor', salario: 2000, dia_pagamento: 5, ...parcial };
}

function beneficio(parcial: Partial<Beneficio> = {}): Beneficio {
  return { id: 'b1', colaborador_id: 'c1', nome: 'Vale-transporte', valor: 50, recorrencia: 'semanal', dia_semana: 5, ...parcial };
}

function cobranca(parcial: Partial<Solicitacao>): Solicitacao {
  return {
    id: Math.random().toString(36).slice(2),
    loja_id: 'loja',
    colaborador_id: 'c1',
    tipo: 'reembolso',
    origem: 'colaborador',
    titulo: 'Uber',
    valor: 100,
    vencimento: HOJE,
    status: 'pendente',
    ...parcial,
  };
}

function venda(vendedor: string, valor: number, dia: string, lucro = valor * 0.2): VendaFinanceiro {
  return { vendedor, valor, lucro, custo: valor - lucro, taxa_cartao: 0, status: 'pago', dataPagamento: `${dia}T15:00:00-03:00` };
}

describe('fichasFaltando', () => {
  const ID_EDGAR = '11111111-1111-4111-8111-111111111111';
  const ID_KAREN = '22222222-2222-4222-8222-222222222222';

  it('cria uma ficha zerada para cada pessoa da Equipe, com o mesmo id', () => {
    const novas = fichasFaltando(
      [
        { id: ID_EDGAR, nome: ' Edgar ', cargo: 'tecnico', telefone: '31 9999', email: 'Edgar@Loja.com' },
        { id: ID_KAREN, nome: 'Karen' },
      ],
      []
    );
    assert.deepEqual(novas, [
      { id: ID_EDGAR, nome: 'Edgar', cargo: 'tecnico', telefone: '31 9999', email: 'edgar@loja.com' },
      { id: ID_KAREN, nome: 'Karen', cargo: 'vendedor', telefone: '', email: null },
    ]);
  });

  it('não repete quem já tem ficha (por id, e-mail, nome ou nome nas vendas)', () => {
    const equipe = [
      { id: ID_EDGAR, nome: 'Edgar' },
      { id: 'x2', nome: 'Outro Nome', email: 'karen@loja.com' },
      { id: 'x3', nome: 'LUCAS' },
      { id: 'x4', nome: 'Gui' },
    ];
    const fichas = [
      colaborador({ id: ID_EDGAR, nome: 'Edgar Silva' }),
      colaborador({ id: 'c2', nome: 'Karen', email: 'Karen@loja.com' }),
      colaborador({ id: 'c3', nome: 'Lucas', ativo: false }),
      colaborador({ id: 'c4', nome: 'Guilherme', vendedor_nome: 'Gui' }),
    ];
    assert.deepEqual(fichasFaltando(equipe, fichas), []);
  });

  it('não reaproveita e-mail já usado nem duplica nomes repetidos na Equipe', () => {
    const novas = fichasFaltando(
      [
        { id: 'a', nome: 'Bia', email: 'loja@loja.com' },
        { id: 'b', nome: 'Caio', email: 'LOJA@loja.com' },
        { id: 'c', nome: '  ' },
      ],
      []
    );
    assert.deepEqual(novas, [
      { nome: 'Bia', cargo: 'vendedor', telefone: '', email: 'loja@loja.com' },
      { nome: 'Caio', cargo: 'vendedor', telefone: '', email: null },
    ]);
    const semEmail = fichasFaltando([{ id: 'a', nome: 'Bia' }, { id: 'b', nome: 'bia' }], []);
    assert.deepEqual(semEmail, [{ nome: 'Bia', cargo: 'vendedor', telefone: '', email: null }]);
  });
});

describe('diaNoMes', () => {
  it('leva o dia 31 para o último dia de um mês curto', () => {
    assert.equal(diaNoMes('2027-02', 31), '2027-02-28');
    assert.equal(diaNoMes('2026-12', 31), '2026-12-31');
    assert.equal(diaNoMes('2026-12', 5), '2026-12-05');
  });
});

describe('datasDoBeneficio', () => {
  it('semanal: toda sexta do período', () => {
    assert.deepEqual(datasDoBeneficio(beneficio(), '2026-12-01', '2026-12-31'), ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25']);
  });

  it('semanal começa na data de início', () => {
    assert.deepEqual(datasDoBeneficio(beneficio({ data_inicio: '2026-12-10' }), '2026-12-01', '2026-12-31'), ['2026-12-11', '2026-12-18', '2026-12-25']);
  });

  it('mensal: no dia do mês, ajustado em mês curto', () => {
    assert.deepEqual(datasDoBeneficio(beneficio({ recorrencia: 'mensal', dia_mes: 30 }), '2027-02-01', '2027-02-28'), ['2027-02-28']);
  });

  it('quinzenal: de 14 em 14 dias a partir da primeira data', () => {
    const b = beneficio({ recorrencia: 'quinzenal', data_inicio: '2026-11-20' });
    assert.deepEqual(datasDoBeneficio(b, '2026-12-01', '2026-12-31'), ['2026-12-04', '2026-12-18']);
  });

  it('única: só no dia marcado', () => {
    const b = beneficio({ recorrencia: 'unica', data_inicio: '2026-12-20' });
    assert.deepEqual(datasDoBeneficio(b, '2026-12-01', '2026-12-31'), ['2026-12-20']);
    assert.deepEqual(datasDoBeneficio(b, '2027-01-01', '2027-01-31'), []);
  });

  it('benefício desligado não gera nada', () => {
    assert.deepEqual(datasDoBeneficio(beneficio({ ativo: false }), '2026-12-01', '2026-12-31'), []);
  });
});

describe('cobrancasDoMes', () => {
  it('gera o salário do mês com chave estável', () => {
    const lista = cobrancasDoMes(colaborador(), [], MES);
    assert.equal(lista.length, 1);
    assert.deepEqual(
      { chave: lista[0].chave, tipo: lista[0].tipo, valor: lista[0].valor, vencimento: lista[0].vencimento },
      { chave: 'salario:c1:2026-12', tipo: 'salario', valor: 2000, vencimento: '2026-12-05' }
    );
  });

  it('com vale, o salário vem descontado e a soma fecha', () => {
    const c = colaborador({ dia_pagamento: 30, adiantamento_percentual: 40, adiantamento_dia: 15 });
    const lista = cobrancasDoMes(c, [], MES);
    assert.deepEqual(lista.map((l) => [l.tipo, l.valor, l.vencimento]), [
      ['adiantamento', 800, '2026-12-15'],
      ['salario', 1200, '2026-12-30'],
    ]);
    assert.equal(valorDoVale(c), 800);
  });

  it('não gera cobrança anterior à admissão ou ao cadastro', () => {
    assert.deepEqual(cobrancasDoMes(colaborador({ data_admissao: '2026-12-10' }), [], MES), []);
    assert.deepEqual(cobrancasDoMes(colaborador(), [], MES, '2026-12-06'), []);
    assert.equal(cobrancasDoMes(colaborador(), [], MES, '2026-12-05').length, 1);
  });

  it('se o dia do vale já passou no cadastro, o salário vem cheio', () => {
    const c = colaborador({ dia_pagamento: 30, adiantamento_percentual: 40, adiantamento_dia: 15 });
    const lista = cobrancasDoMes(c, [], MES, '2026-12-20');
    assert.deepEqual(lista.map((l) => [l.tipo, l.valor]), [['salario', 2000]]);
  });

  it('inclui os benefícios do próprio colaborador, e só eles', () => {
    const lista = cobrancasDoMes(colaborador({ salario: 0 }), [beneficio(), beneficio({ id: 'b2', colaborador_id: 'outro' })], MES);
    assert.equal(lista.length, 4);
    assert.equal(lista[0].chave, 'beneficio:b1:2026-12-04');
  });

  it('colaborador desligado não gera cobrança', () => {
    assert.deepEqual(cobrancasDoMes(colaborador({ ativo: false }), [beneficio()], MES), []);
  });
});

describe('custoFixoMensal', () => {
  it('soma salário e benefícios recorrentes, sem o benefício único', () => {
    const custo = custoFixoMensal(colaborador(), [
      beneficio({ recorrencia: 'mensal', valor: 300 }),
      beneficio({ id: 'b2', recorrencia: 'unica', valor: 999, data_inicio: HOJE }),
      beneficio({ id: 'b3', recorrencia: 'semanal', valor: 60 }),
    ]);
    assert.equal(custo, 2000 + 300 + 260);
  });
});

describe('status da cobrança', () => {
  it('só anda para a frente', () => {
    assert.equal(podeMudarStatus('pendente', 'aprovado'), true);
    assert.equal(podeMudarStatus('pendente', 'pago'), false);
    assert.equal(podeMudarStatus('aprovado', 'pago'), true);
    assert.equal(podeMudarStatus('pago', 'cancelado'), false);
    assert.equal(podeMudarStatus('recusado', 'aprovado'), false);
  });

  it('situação considera o vencimento só depois de aprovada', () => {
    assert.equal(situacaoSolicitacao({ status: 'pendente', vencimento: '2026-01-01' }, HOJE), 'aguardando');
    assert.equal(situacaoSolicitacao({ status: 'aprovado', vencimento: '2026-12-04' }, HOJE), 'vencida');
    assert.equal(situacaoSolicitacao({ status: 'aprovado', vencimento: HOJE }, HOJE), 'vence_hoje');
    assert.equal(situacaoSolicitacao({ status: 'aprovado', vencimento: '2026-12-06' }, HOJE), 'a_pagar');
    assert.equal(situacaoSolicitacao({ status: 'pago', vencimento: '2026-12-01' }, HOJE), 'paga');
  });

  it('cada tipo cai na categoria certa do Financeiro', () => {
    assert.equal(categoriaFinanceira('salario'), 'Salários');
    assert.equal(categoriaFinanceira('comissao'), 'Comissões');
    assert.equal(categoriaFinanceira('beneficio'), 'Benefícios');
    assert.equal(categoriaFinanceira('reembolso'), 'Outros');
  });
});

describe('resumoFolha', () => {
  it('separa o que espera decisão, o que venceu e o que foi pago', () => {
    const r = resumoFolha(
      [
        cobranca({ status: 'pendente', valor: 100 }),
        cobranca({ status: 'aprovado', valor: 2000, vencimento: '2026-12-04' }),
        cobranca({ status: 'aprovado', valor: 50, vencimento: '2026-12-11' }),
        cobranca({ status: 'aprovado', valor: 50, vencimento: '2026-12-25' }),
        cobranca({ status: 'pago', valor: 300, vencimento: '2026-12-01', pago_em: '2026-12-02' }),
        cobranca({ status: 'recusado', valor: 999 }),
      ],
      MES,
      HOJE
    );
    assert.deepEqual(r.aguardando, { quantidade: 1, total: 100 });
    assert.deepEqual(r.vencidas, { quantidade: 1, total: 2000 });
    assert.deepEqual(r.proximos7, { quantidade: 1, total: 50 });
    assert.deepEqual(r.aPagar, { quantidade: 3, total: 2100 });
    assert.equal(r.pagoNoMes, 300);
    assert.equal(r.previstoNoMes, 2400);
  });
});

describe('validarPedido', () => {
  const base = { tipo: 'reembolso' as const, titulo: 'Uber até o cliente', descricao: 'Entrega do iPhone do João', valor: 32.5, vencimento: HOJE };

  it('aceita um reembolso com motivo e valor', () => {
    assert.equal(validarPedido(base, 'colaborador'), null);
  });

  it('colaborador não lança o próprio salário', () => {
    assert.ok(validarPedido({ ...base, tipo: 'salario' }, 'colaborador'));
    assert.equal(validarPedido({ ...base, tipo: 'salario' }, 'gestor'), null);
  });

  it('pedido de dinheiro precisa de valor; pedido de material não', () => {
    assert.ok(validarPedido({ ...base, valor: 0 }, 'colaborador'));
    assert.equal(validarPedido({ ...base, tipo: 'pedido', valor: 0 }, 'colaborador'), null);
  });

  it('colaborador precisa explicar o motivo', () => {
    assert.ok(validarPedido({ ...base, descricao: '' }, 'colaborador'));
    assert.equal(validarPedido({ ...base, tipo: 'bonus', descricao: '' }, 'gestor'), null);
  });
});

describe('calcularDesempenho', () => {
  const vendas = [
    venda('Ana', 3000, '2026-12-01'),
    venda('ana ', 1000, '2026-12-03'),
    venda('Bruno', 6000, '2026-12-02'),
    venda('', 500, '2026-12-02'),
    { ...venda('Ana', 9999, '2026-12-02'), status: 'cancelado' },
  ];
  const d = calcularDesempenho({
    nomeVendedor: 'Ana',
    vendasMes: vendas,
    vendasMesPassado: [venda('Ana', 2000, '2026-11-02'), venda('Ana', 5000, '2026-11-20')],
    regras: [{ vendedor: 'Ana', percentual: 2, base: 'faturamento' }],
    meta: 10000,
    mes: MES,
    hoje: HOJE,
  });

  it('soma só as vendas válidas do vendedor, sem ligar para maiúsculas', () => {
    assert.equal(d.quantidade, 2);
    assert.equal(d.faturamento, 4000);
    assert.equal(d.ticketMedio, 2000);
    assert.equal(d.comissaoPrevista, 80);
  });

  it('posição no ranking ignora venda sem vendedor', () => {
    assert.equal(d.posicao, 2);
    assert.equal(d.totalVendedores, 2);
  });

  it('meta: quanto falta e o ritmo por dia', () => {
    assert.equal(d.percentualMeta, 40);
    assert.equal(d.faltaParaMeta, 6000);
    assert.equal(d.diasRestantes, 27);
    assert.equal(d.ritmoNecessario, 222.22);
  });

  it('compara com o mesmo trecho do mês passado', () => {
    assert.equal(d.faturamentoMesPassado, 2000);
    assert.equal(d.diasSemVender, 2);
  });

  it('quem não vendeu fica sem posição e recebe o aviso', () => {
    const vazio = calcularDesempenho({ nomeVendedor: 'Carla', vendasMes: vendas, vendasMesPassado: [], regras: [], meta: 0, mes: MES, hoje: HOJE });
    assert.equal(vazio.posicao, null);
    assert.equal(vazio.percentualMeta, null);
    assert.equal(gerarDicas(vazio)[0].tom, 'atencao');
  });

  it('dicas falam da meta e do mês passado', () => {
    const textos = gerarDicas(d).map((x) => x.texto).join(' | ');
    assert.match(textos, /Faltam R\$ 6\.000,00/);
    assert.match(textos, /100% acima/);
  });
});

describe('comissoesParaFechar', () => {
  it('liga a venda ao colaborador pelo nome usado no PDV e pula quem não tem comissão', () => {
    const linhas = comissoesParaFechar(
      [colaborador({ nome: 'Ana Souza', vendedor_nome: 'Ana' }), colaborador({ id: 'c2', nome: 'Bruno' }), colaborador({ id: 'c3', nome: 'Caio', ativo: false })],
      [venda('Ana', 3000, '2026-11-10'), venda('Bruno', 6000, '2026-11-11'), venda('Caio', 1000, '2026-11-12'), venda('Ana', 500, '2026-12-01')],
      [
        { vendedor: 'ana', percentual: 2, base: 'faturamento' },
        { vendedor: 'Caio', percentual: 5, base: 'faturamento' },
      ],
      '2026-11'
    );
    assert.deepEqual(linhas.map((l) => [l.colaborador.id, l.comissao]), [['c1', 60]]);
  });
});

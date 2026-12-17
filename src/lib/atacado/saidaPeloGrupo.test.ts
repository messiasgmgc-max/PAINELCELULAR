import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ehNomeDeGrupoDeAtacado,
  imeiValido,
  lerFotoDaSaida,
  localizarAparelhoPeloImei,
  localizarPerfumeNoEstoque,
  mensagemJaSaiu,
  mensagemNumeroForaDaEquipe,
  mensagemSaidaPendente,
  mensagemSaidaResolvida,
  nomeCadastradoDoLojista,
} from './saidaPeloGrupo';
import { detectarVendaAtacadoComFoto, expandirValorEmMilhar } from '@/app/api/webhook/evolution/notinhaAutomatica';

describe('lerFotoDaSaida', () => {
  it('adesivo "17PM 256 / 5953" é aparelho, com o final do IMEI', () => {
    const l = lerFotoDaSaida({ modelo: 'iPhone 17 Pro Max', capacidade: '256GB', imei: '5953', categoria_item: 'aparelho' });
    assert.equal(l.categoria, 'aparelho');
    assert.equal(l.imei, '5953');
    assert.equal(l.descricao, 'iPhone 17 Pro Max 256GB');
  });
  it('capa na embalagem do iPhone continua acessório e não leva IMEI', () => {
    const l = lerFotoDaSaida({ modelo: null, imei: null, categoria_item: 'acessorio', descricao_item: 'Capa de silicone iPhone 14 Pro branca' });
    assert.equal(l.categoria, 'acessorio');
    assert.equal(l.imei, null);
    assert.equal(l.descricao, 'Capa de silicone iPhone 14 Pro branca');
  });
  it('ignora números da embalagem de acessórios classificados ou descritos pelo OCR', () => {
    for (const l of [
      lerFotoDaSaida({ imei: '356789012345678', categoria_item: 'acessorio' }),
      lerFotoDaSaida({ imei: '5953', categoria_item: 'aparelho', modelo: 'iPhone 17 Pro Max', descricao_item: 'Película 3D para iPhone 17 Pro Max' }),
    ]) {
      assert.equal(l.categoria, 'acessorio');
      assert.equal(l.imei, null);
      assert.equal(l.modelo, null);
    }
  });
  it('foto sem nada legível fica "outro"', () => {
    const l = lerFotoDaSaida({ modelo: 'null', imei: '12', categoria_item: '' });
    assert.equal(l.categoria, 'outro');
    assert.equal(l.descricao, '');
    assert.equal(l.imei, null);
  });
  it('aceita final de 4 a 6 dígitos ou IMEI completo', () => {
    assert.equal(imeiValido('final 5953'), '5953');
    assert.equal(imeiValido('356789012345678'), '356789012345678');
    assert.equal(imeiValido('123'), null);
    assert.equal(imeiValido('1234567890'), null);
  });
});

describe('localizarAparelhoPeloImei', () => {
  const disponivel = { id: 'a1', modelo: 'iPhone 17 Pro Max', imei: '356789012345953', ativo: true, status: 'disponivel' };
  const vendido = { id: 'a2', modelo: 'iPhone 15', imei: '356789012340001', ativo: false, status: 'vendido', data_saida: '2026-12-01T12:00:00Z' };

  it('acha pelo final do IMEI quando está no estoque', () => {
    const r = localizarAparelhoPeloImei([disponivel, vendido], '5953');
    assert.equal(r.status, 'no_estoque');
    assert.equal(r.status === 'no_estoque' && r.aparelho.id, 'a1');
  });
  it('avisa quando o aparelho já saiu', () => {
    assert.equal(localizarAparelhoPeloImei([disponivel, vendido], '0001').status, 'fora_do_estoque');
  });
  it('sem IMEI ou IMEI que não existe', () => {
    assert.equal(localizarAparelhoPeloImei([disponivel], null, 'iPhone 17 Pro Max').status, 'sem_imei');
    assert.equal(localizarAparelhoPeloImei([disponivel], '7777').status, 'nao_encontrado');
  });
  it('dois com o mesmo final: o modelo desempata, senão pergunta', () => {
    const outro = { id: 'a3', modelo: 'iPhone 13', imei: '351111111115953', ativo: true, status: 'disponivel' };
    const r = localizarAparelhoPeloImei([disponivel, outro], '5953', 'iPhone 13');
    assert.equal(r.status === 'no_estoque' && r.aparelho.id, 'a3');
    assert.equal(localizarAparelhoPeloImei([disponivel, outro], '5953').status, 'ambiguo');
  });
  it('não tira do estoque pelo modelo sozinho', () => {
    assert.equal(localizarAparelhoPeloImei([disponivel], undefined, 'iPhone 17 Pro Max').status, 'sem_imei');
  });
});

describe('perfume', () => {
  const emEstoque = { ativo: true, status: 'disponivel' };
  const khamrah = { id: 'p1', marca: 'Lattafa', modelo: 'Khamrah', capacidade: '100ml', quantidade: 1, ...emEstoque };

  it('foto de perfume vira perfume, e o código de barras não vira IMEI', () => {
    const l = lerFotoDaSaida({ categoria_item: 'perfume', descricao_item: 'Lattafa Khamrah Eau de Parfum 100ml', imei: '6291108735411' });
    assert.equal(l.categoria, 'perfume');
    assert.equal(l.imei, null);
    assert.equal(l.descricao, 'Lattafa Khamrah Eau de Parfum 100ml');
  });
  it('acha no estoque pelo nome e tamanho', () => {
    const r = localizarPerfumeNoEstoque([khamrah], 'Lattafa Khamrah Eau de Parfum 100ml');
    assert.equal(r.status === 'no_estoque' && r.perfume.id, 'p1');
  });
  it('tamanho diferente ou nome a mais no cadastro não é o mesmo perfume', () => {
    assert.equal(localizarPerfumeNoEstoque([{ ...khamrah, capacidade: '50ml' }], 'Lattafa Khamrah 100ml').status, 'nao_encontrado');
    const yaraTous = { id: 'p2', marca: 'Lattafa', modelo: 'Yara Tous', capacidade: '100ml', quantidade: 1, ...emEstoque };
    assert.equal(localizarPerfumeNoEstoque([yaraTous], 'Lattafa Yara EDP 100ml').status, 'nao_encontrado');
  });
  it('sem perfume no estoque (ou já vendido) não acha', () => {
    assert.equal(localizarPerfumeNoEstoque([], 'Lattafa Khamrah 100ml').status, 'nao_encontrado');
    assert.equal(localizarPerfumeNoEstoque([{ ...khamrah, ativo: false, status: 'vendido' }], 'Lattafa Khamrah 100ml').status, 'nao_encontrado');
    assert.equal(localizarPerfumeNoEstoque([khamrah], '').status, 'nao_encontrado');
  });
  it('versão diferente na foto não tira o perfume base do estoque', () => {
    const cdn = { id: 'c1', marca: 'Armaf', modelo: 'Club de Nuit', capacidade: '105ml', quantidade: 1, ...emEstoque };
    const intense = { id: 'c2', marca: 'Armaf', modelo: 'Club de Nuit Intense Man', capacidade: '105ml', quantidade: 1, ...emEstoque };
    const r = localizarPerfumeNoEstoque([cdn, intense], 'Armaf Club de Nuit Intense Man EDT 105ml');
    assert.equal(r.status === 'no_estoque' && r.perfume.id, 'c2');
    assert.equal(localizarPerfumeNoEstoque([cdn], 'Armaf Club de Nuit Intense Man EDT 105ml').status, 'nao_encontrado');
    assert.equal(localizarPerfumeNoEstoque([khamrah], 'Lattafa Khamrah Qahwa EDP 100ml').status, 'nao_encontrado');
  });
  it('tamanho em fl oz e palavras de embalagem não atrapalham', () => {
    const r = localizarPerfumeNoEstoque([khamrah], 'LATTAFA KHAMRAH Eau de Parfum Natural Spray 100ml 3.4 fl oz');
    assert.equal(r.status, 'no_estoque');
  });
  it('mesmo tamanho cadastrado vem antes do cadastro sem tamanho', () => {
    const semTamanho = { ...khamrah, id: 'p0', capacidade: '' };
    const r = localizarPerfumeNoEstoque([semTamanho, khamrah], 'Lattafa Khamrah 100ml');
    assert.equal(r.status === 'no_estoque' && r.perfume.id, 'p1');
  });
  it('duas unidades iguais cadastradas separadas: pega uma', () => {
    const r = localizarPerfumeNoEstoque([khamrah, { ...khamrah, id: 'p9' }], 'Lattafa Khamrah 100ml');
    assert.equal(r.status, 'no_estoque');
  });
  it('perfume com quantidade é lote', () => {
    assert.equal(localizarPerfumeNoEstoque([{ ...khamrah, quantidade: 6 }], 'Lattafa Khamrah 100ml').status, 'lote');
  });
  it('foto sem tamanho e o perfume em dois tamanhos no estoque é ambíguo', () => {
    const r = localizarPerfumeNoEstoque([khamrah, { ...khamrah, id: 'p5', capacidade: '50ml' }], 'Lattafa Khamrah Eau de Parfum');
    assert.equal(r.status, 'ambiguo');
  });
});

describe('lojista e grupo', () => {
  it('"cl" vira o nome cadastrado "CL"', () => {
    assert.equal(nomeCadastradoDoLojista('cl', ['Gabriel GR', 'CL']), 'CL');
    assert.equal(nomeCadastradoDoLojista('  Novo  Lojista ', ['CL']), 'Novo Lojista');
  });
  it('reconhece o grupo de atacado pelo nome', () => {
    assert.equal(ehNomeDeGrupoDeAtacado('ATACADO - Saídas'), true);
    assert.equal(ehNomeDeGrupoDeAtacado('Atacado Lucas'), true);
    assert.equal(ehNomeDeGrupoDeAtacado('Vendas da loja'), false);
    assert.equal(ehNomeDeGrupoDeAtacado(null), false);
  });
  it('legenda "CL 7k" é lojista CL e R$ 7.000', () => {
    assert.deepEqual(detectarVendaAtacadoComFoto('CL 7k'), { clienteNome: 'CL', valor: 7000 });
    assert.deepEqual(detectarVendaAtacadoComFoto('Cl'), { clienteNome: 'Cl', valor: 0 });
    assert.deepEqual(detectarVendaAtacadoComFoto('Gabriel GR'), { clienteNome: 'Gabriel GR', valor: 0 });
  });
  it('"k" e "mil" viram milhar só depois de número', () => {
    assert.equal(expandirValorEmMilhar('CL 7k'), 'CL 7000');
    assert.equal(expandirValorEmMilhar('CL 6,5 mil'), 'CL 6500');
    assert.equal(expandirValorEmMilhar('Kaka 7kg'), 'Kaka 7kg');
  });
});

describe('mensagens do grupo', () => {
  const leitura = { categoria: 'aparelho' as const, descricao: 'iPhone 17 Pro Max 256GB', imei: '5953', modelo: 'iPhone 17 Pro Max', capacidade: '256GB', cor: null };

  it('pendência explica o problema e o que fazer', () => {
    const m = mensagemSaidaPendente({ lojista: 'CL', preco: 7000, leitura, motivo: 'nao_encontrado' });
    assert.ok(m.includes('Saída para CL ainda não registrada'));
    assert.ok(m.includes('R$ 7.000,00'));
    assert.ok(m.includes('terminado em *5953*'));
    assert.ok(m.includes('Reaja com ✅'));
    assert.ok(m.includes('Reaja com ❌'));
  });
  it('aparelho que já saiu diz para quem', () => {
    const m = mensagemJaSaiu({ lojista: 'CL', aparelho: { modelo: 'iPhone 15', imei: '0001', cliente: 'Gabriel GR', data_saida: '2026-12-01T15:00:00Z' } });
    assert.ok(m.includes('para *Gabriel GR* em 01/12'));
  });
  it('número fora da equipe: diz o lojista, o número e que os ⚠️ não foram registrados', () => {
    const m = mensagemNumeroForaDaEquipe({ lojista: 'CL', nome: 'Karen', telefone: '5531999996540' });
    assert.ok(m.includes('Não registrei a saída para CL'));
    assert.ok(m.includes('*Karen* (5531999996540)'));
    assert.ok(m.includes('2º WhatsApp'));
    assert.ok(m.includes('marcados com ⚠️ não foram registrados'));
  });
  it('foto sem nome do lojista e número que é LID', () => {
    const m = mensagemNumeroForaDaEquipe({ lojista: null, nome: 'Karen', telefone: '123456789012345' });
    assert.ok(m.includes('Não registrei esta foto'));
    assert.ok(!m.includes('123456789012345'));
  });
  it('confirmação sem preço lembra de acertar no painel', () => {
    const m = mensagemSaidaResolvida({ numero: 'ABC123', lojista: 'CL', descricao: 'Capa', preco: 0, semEstoque: true });
    assert.ok(m.includes('Saída #ABC123 registrada para CL'));
    assert.ok(m.includes('preço a definir no painel'));
    assert.ok(m.includes('sem tirar do estoque'));
  });
});

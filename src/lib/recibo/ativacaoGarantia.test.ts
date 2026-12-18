import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatarCpf,
  formatarTelefoneBr,
  montarAnexosComTermoAssinado,
  statusAtivacaoGarantia,
  validarCpf,
  validarPayloadAtivacao,
} from './ativacaoGarantia';
import { montarReciboPublico } from './publico';
import { lerModoPdvMinhaArea, salvarModoPdvMinhaArea } from '@/lib/vendas/configPdv';
import { montarVendaSimples, validarVendaSimples } from '@/lib/vendas/vendaSimples';
import { pendenciasDaVenda } from '@/lib/fechamento/regras';

describe('configPdv (Modo PDV Rápido da Minha Área)', () => {
  it('usa completo como padrão e alterna para facilitado preservando outras chaves', () => {
    assert.equal(lerModoPdvMinhaArea(null), 'completo');
    assert.equal(lerModoPdvMinhaArea({}), 'completo');

    const salvo = salvarModoPdvMinhaArea({ recibo_whatsapp: { ativo: true } }, 'facilitado');
    assert.equal(lerModoPdvMinhaArea(salvo), 'facilitado');
    assert.deepEqual((salvo as Record<string, unknown>).recibo_whatsapp, { ativo: true });

    const volta = salvarModoPdvMinhaArea(salvo, 'completo');
    assert.equal(lerModoPdvMinhaArea(volta), 'completo');
  });
});

describe('ativacaoGarantia', () => {
  it('valida CPFs reais e rejeita sequências inválidas', () => {
    assert.equal(validarCpf('52998224725'), true);
    assert.equal(validarCpf('529.982.247-25'), true);
    assert.equal(validarCpf('111.111.111-11'), false);
    assert.equal(validarCpf('529.982.247-26'), false);
    assert.equal(formatarCpf('52998224725'), '529.982.247-25');
    assert.equal(formatarTelefoneBr('11998765432'), '(11) 99876-5432');
  });

  it('valida payload completo de ativação digital', () => {
    const erroCpf = validarPayloadAtivacao({
      nome: 'Maria Silva',
      cpf: '111.111.111-11',
      telefone: '(11) 99876-5432',
      email: 'maria@exemplo.com',
      aceiteTermo: true,
    });
    assert.equal(erroCpf.ok, false);

    const erroAceite = validarPayloadAtivacao({
      nome: 'Maria Silva',
      cpf: '529.982.247-25',
      telefone: '(11) 99876-5432',
      email: 'maria@exemplo.com',
      aceiteTermo: false,
    });
    assert.equal(erroAceite.ok, false);

    const ok = validarPayloadAtivacao({
      nome: 'Maria Aparecida Silva',
      cpf: '52998224725',
      telefone: '11998765432',
      email: 'MARIA@EXEMPLO.COM',
      instagram: '@maria.silva',
      aceiteTermo: true,
      assinaturaDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.dados.cpf, '529.982.247-25');
      assert.equal(ok.dados.telefone, '(11) 99876-5432');
      assert.equal(ok.dados.email, 'maria@exemplo.com');
      assert.equal(ok.dados.instagram, 'maria.silva');
    }
  });

  it('trava edição e mascara CPF/telefone/e-mail após ativação digital (LGPD)', () => {
    const anexosAtivados = montarAnexosComTermoAssinado(
      [{ tipo: 'aguardando_ativacao', criado_em: '2026-12-15T10:00:00.000Z' }],
      {
        tipo: 'termo_assinado',
        nome: 'termo-garantia-assinado.png',
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
        caminho: '',
        adicionado_em: '2026-12-15T10:05:00.000Z',
        ativado_em: '2026-12-15T10:05:00.000Z',
        aceite_termo: true,
        cliente_nome: 'Maria Aparecida Silva',
        cliente_cpf_mascarado: '***.***.247-25',
        metodo: 'auto_cadastro_cliente',
      }
    );

    const venda = {
      id: '9ede0ad5-733b-44b7-b303-bf640df12a60',
      clienteNome: 'Maria Aparecida Silva',
      valor: 4200,
      itens: [{ descricao: 'iPhone 15 128GB', quantidade: 1, total: 4200, categoria: 'aparelho' }],
      pagamentos: [{ metodo: 'pix', valor: 4200 }],
      anexos: anexosAtivados,
    };

    const st = statusAtivacaoGarantia(venda, {
      nome: 'Maria Aparecida Silva',
      cpf: '529.982.247-25',
      telefone: '(11) 99876-5432',
      email: 'maria@exemplo.com',
    });
    assert.equal(st.status, 'ativada');
    assert.equal(st.podeAtivar, false);

    const recibo = montarReciboPublico(venda, null, {
      nome: 'Maria Aparecida Silva',
      cpf: '529.982.247-25',
      telefone: '(11) 99876-5432',
      email: 'maria@exemplo.com',
    });
    assert.equal(recibo.cliente?.cpf, '***.***.247-25');
    assert.equal(recibo.cliente?.telefone, '(11) *****-5432');
    assert.equal(recibo.cliente?.email, 'm***@exemplo.com');
    assert.equal(recibo.venda.assinaturaClienteUrl, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');
    assert.equal(recibo.ativacao.assinaturaUrl, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');

    // E zera a pendência de termo no fechamento da loja
    const pend = pendenciasDaVenda({ ...venda, vendedor: 'Edgard' });
    assert.equal(pend.includes('sem_termo'), false);
  });

  it('abre a versão revisada pelo mesmo ID sem expor o aceite arquivado', () => {
    const id = '9ede0ad5-733b-44b7-b303-bf640df12a60';
    const aceiteAnterior = { tipo: 'termo_assinado_anterior', url: 'arquivo-anterior', cliente_nome: 'Maria Silva' };
    const venda = {
      id, revisao_notinha: 'revisao-nova', clienteNome: 'Maria Souza', valor: 4200,
      anexos: [aceiteAnterior, { tipo: 'aguardando_ativacao', criado_em: '2026-12-18T10:00:00Z' }],
    };
    const publico = montarReciboPublico(venda, null, { nome: 'Maria Silva', telefone: '11987654321' });
    assert.equal(publico.venda.id, id);
    assert.equal(publico.prePreenchimento?.nome, 'Maria Souza');
    assert.equal(publico.cliente?.nome, 'Maria Souza');
    assert.equal(publico.ativacao.podeAtivar, true);
    assert.equal(publico.ativacao.assinaturaUrl, null);
    assert.doesNotMatch(JSON.stringify(publico), /arquivo-anterior|revisao-nova/);
    const anexos = montarAnexosComTermoAssinado(venda.anexos, {
      tipo: 'termo_assinado', nome: 'nova.png', caminho: '', url: 'novo-arquivo',
      adicionado_em: '2026-12-18T11:00:00Z', ativado_em: '2026-12-18T11:00:00Z',
      cliente_nome: 'Maria Souza', aceite_termo: true, metodo: 'auto_cadastro_cliente',
    });
    assert.equal(anexos[0], aceiteAnterior);
    assert.equal(statusAtivacaoGarantia({ ...venda, anexos }, null).assinaturaUrl, 'novo-arquivo');
  });

  it('permite lançar venda no PDV Facilitado sem clienteId e grava marcador aguardando_ativacao', () => {
    const entrada = {
      itens: [
        {
          id: 'i1',
          descricao: 'iPhone 15 128GB Preto',
          quantidade: 1,
          valorInterno: 3000,
          valorExibir: 4200,
          desconto: 0,
          tipoDesconto: 'R$' as const,
          total: 4200,
          observacao: '',
          categoria: 'aparelho' as const,
        },
      ],
      clienteId: null,
      clienteNome: '',
      clientePeloLink: true,
      telefoneClienteLink: '(11) 99999-8888',
      vendedor: 'Edgard',
      pagamentos: [{ id: 'p1', metodo: 'pix', valor: 4200, parcelas: 1 }],
      lojaId: 'loja-1',
      origemVenda: 'organico' as const,
    };

    assert.equal(validarVendaSimples(entrada), null);
    const { venda } = montarVendaSimples(entrada);
    assert.equal(venda.clienteNome, 'Cliente (aguardando link)');
    assert.ok(Array.isArray(venda.anexos));
    assert.equal((venda.anexos as Array<Record<string, unknown>>)[0]?.tipo, 'aguardando_ativacao');
  });
});

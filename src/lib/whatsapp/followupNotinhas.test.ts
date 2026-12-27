import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAVE_FOLLOWUP_NOTINHAS,
  CONFIG_FOLLOWUP_NOTINHAS_PADRAO,
  MENSAGEM_FOLLOWUP_NOTINHA_PADRAO,
  TIPO_ANEXO_FOLLOWUP_NOTINHA,
  estaDentroDaJanelaHorario,
  estaElegivelParaFollowupNotinha,
  extrairHistoricoFollowupNotinha,
  lerConfigFollowupNotinhas,
  montarMensagemFollowupNotinha,
  normalizarTelefoneFollowup,
  registrarFollowupNosAnexos,
  salvarConfigFollowupNotinhas,
  type ConfigFollowupNotinhas,
  type VendaParaFollowupNotinha,
} from './followupNotinhas';

const CONFIG_ATIVA_DIARIA: ConfigFollowupNotinhas = {
  ...CONFIG_FOLLOWUP_NOTINHAS_PADRAO,
  ativo: true,
  frequencia: 'diario',
  janelaInicio: '09:00',
  janelaFim: '19:00',
  maxTentativas: 3,
};

const VENDA_PENDENTE_BASE: VendaParaFollowupNotinha = {
  id: '11111111-2222-3333-4444-555555555555',
  ativo: true,
  status: 'pago',
  clienteNome: 'João Pereira',
  descricao: 'iPhone 15 Pro 256GB',
  dados_cliente_pendente: true,
  anexos: [
    {
      tipo: 'aguardando_ativacao',
      criado_em: '2026-12-25T15:00:00.000Z',
      telefone_sugerido: '(31) 99988-7766',
    },
  ],
};

// 2026-12-27T13:00:00Z = 10:00 em America/Sao_Paulo (UTC-3)
const AGORA_DENTRO_JANELA = new Date('2026-12-27T13:00:00.000Z');
// 2026-12-27T01:30:00Z = 22:30 em America/Sao_Paulo (UTC-3)
const AGORA_FORA_JANELA = new Date('2026-12-27T01:30:00.000Z');

describe('lerConfigFollowupNotinhas e salvarConfigFollowupNotinhas', () => {
  it('retorna configuração padrão quando configuracoes é nulo ou inválido', () => {
    assert.deepEqual(lerConfigFollowupNotinhas(null), CONFIG_FOLLOWUP_NOTINHAS_PADRAO);
    assert.deepEqual(lerConfigFollowupNotinhas('invalido'), CONFIG_FOLLOWUP_NOTINHAS_PADRAO);
    assert.deepEqual(lerConfigFollowupNotinhas({ [CHAVE_FOLLOWUP_NOTINHAS]: [] }), CONFIG_FOLLOWUP_NOTINHAS_PADRAO);
  });

  it('preserva todas as outras chaves de lojas.configuracoes e sanitiza campos', () => {
    const existente = {
      pos_venda: { janelaInicio: '09:00' },
      recibo_whatsapp: { ativo: true },
      modo_pdv_minha_area: 'facilitado',
    };

    const salvo = salvarConfigFollowupNotinhas(existente, {
      ativo: true,
      frequencia: 'semanal',
      janelaInicio: '08:30',
      janelaFim: '25:99', // inválido -> fallback 19:00
      maxTentativas: 99, // limitado a 30
      mensagemTemplate: '   ', // vazio -> fallback padrão
      n8nWebhookUrl: 'javascript:alert(1)', // protocolo inválido -> ''
    });

    assert.deepEqual(salvo.pos_venda, { janelaInicio: '09:00' });
    assert.deepEqual(salvo.recibo_whatsapp, { ativo: true });
    assert.equal(salvo.modo_pdv_minha_area, 'facilitado');

    const lida = lerConfigFollowupNotinhas(salvo);
    assert.deepEqual(lida, {
      ativo: true,
      frequencia: 'semanal',
      janelaInicio: '08:30',
      janelaFim: '19:00',
      maxTentativas: 30,
      mensagemTemplate: MENSAGEM_FOLLOWUP_NOTINHA_PADRAO,
      n8nWebhookUrl: '',
    });
  });

  it('aceita webhook n8n http/https válido e preserva template customizado', () => {
    const salvo = salvarConfigFollowupNotinhas(
      { outraChave: 'ok' },
      {
        ativo: true,
        frequencia: 'diario',
        janelaInicio: '10:00',
        janelaFim: '18:00',
        maxTentativas: 5,
        mensagemTemplate: 'Oi {{cliente}}, assine em {{link}}',
        n8nWebhookUrl: '  https://n8n.phonecenter.tech/webhook/followup-notinhas  ',
      }
    );

    assert.equal(salvo.outraChave, 'ok');
    assert.deepEqual(salvo[CHAVE_FOLLOWUP_NOTINHAS], {
      ativo: true,
      frequencia: 'diario',
      janelaInicio: '10:00',
      janelaFim: '18:00',
      maxTentativas: 5,
      mensagemTemplate: 'Oi {{cliente}}, assine em {{link}}',
      n8nWebhookUrl: 'https://n8n.phonecenter.tech/webhook/followup-notinhas',
    });
  });
});

describe('normalizarTelefoneFollowup e janela de horário', () => {
  it('normaliza telefones BR sem duplicar 55 e rejeita inválidos', () => {
    assert.equal(normalizarTelefoneFollowup('(31) 99988-7766'), '5531999887766');
    assert.equal(normalizarTelefoneFollowup('5531999887766'), '5531999887766');
    assert.equal(normalizarTelefoneFollowup('+1 305 555 1234'), '13055551234');
    assert.equal(normalizarTelefoneFollowup('00000000000'), '');
    assert.equal(normalizarTelefoneFollowup('12345'), '');
  });

  it('avalia corretamente janela de horário em America/Sao_Paulo', () => {
    assert.equal(estaDentroDaJanelaHorario('09:00', '19:00', AGORA_DENTRO_JANELA, 'America/Sao_Paulo'), true);
    assert.equal(estaDentroDaJanelaHorario('09:00', '19:00', AGORA_FORA_JANELA, 'America/Sao_Paulo'), false);
  });
});

describe('estaElegivelParaFollowupNotinha', () => {
  it('aprova venda ativa pendente sem assinatura dentro da janela e com telefone', () => {
    const res = estaElegivelParaFollowupNotinha({
      venda: VENDA_PENDENTE_BASE,
      config: CONFIG_ATIVA_DIARIA,
      agora: AGORA_DENTRO_JANELA,
    });
    assert.equal(res.elegivel, true);
    assert.equal(res.tentativasEnviadas, 0);
    assert.equal(res.telefoneNormalizado, '5531999887766');
  });

  it('bloqueia quando feature está desativada, mas libera quando ignorarAtivo=true', () => {
    const desativado = estaElegivelParaFollowupNotinha({
      venda: VENDA_PENDENTE_BASE,
      config: { ...CONFIG_ATIVA_DIARIA, ativo: false },
      agora: AGORA_DENTRO_JANELA,
    });
    assert.equal(desativado.elegivel, false);
    assert.equal(desativado.motivo, 'desativado');

    const preview = estaElegivelParaFollowupNotinha({
      venda: VENDA_PENDENTE_BASE,
      config: { ...CONFIG_ATIVA_DIARIA, ativo: false },
      agora: AGORA_DENTRO_JANELA,
      ignorarAtivo: true,
    });
    assert.equal(preview.elegivel, true);
  });

  it('bloqueia venda cancelada, inativa, de atacado ou já assinada', () => {
    assert.equal(
      estaElegivelParaFollowupNotinha({
        venda: { ...VENDA_PENDENTE_BASE, status: 'cancelado' },
        config: CONFIG_ATIVA_DIARIA,
        agora: AGORA_DENTRO_JANELA,
      }).motivo,
      'venda_inativa_ou_cancelada'
    );

    assert.equal(
      estaElegivelParaFollowupNotinha({
        venda: { ...VENDA_PENDENTE_BASE, ativo: false },
        config: CONFIG_ATIVA_DIARIA,
        agora: AGORA_DENTRO_JANELA,
      }).motivo,
      'venda_inativa_ou_cancelada'
    );

    assert.equal(
      estaElegivelParaFollowupNotinha({
        venda: { ...VENDA_PENDENTE_BASE, tipoEntrega: 'Atacado' },
        config: CONFIG_ATIVA_DIARIA,
        agora: AGORA_DENTRO_JANELA,
      }).motivo,
      'venda_atacado'
    );

    assert.equal(
      estaElegivelParaFollowupNotinha({
        venda: {
          ...VENDA_PENDENTE_BASE,
          anexos: [
            {
              tipo: 'termo_assinado',
              url: 'https://storage.exemplo/assinatura.png',
              ativado_em: '2026-12-26T10:00:00.000Z',
            },
          ],
        },
        config: CONFIG_ATIVA_DIARIA,
        agora: AGORA_DENTRO_JANELA,
      }).motivo,
      'ja_assinada'
    );
  });

  it('bloqueia fora da janela de horário e libera quando ignorarJanela=true', () => {
    const fora = estaElegivelParaFollowupNotinha({
      venda: VENDA_PENDENTE_BASE,
      config: CONFIG_ATIVA_DIARIA,
      agora: AGORA_FORA_JANELA,
    });
    assert.equal(fora.elegivel, false);
    assert.equal(fora.motivo, 'fora_da_janela');

    const forcado = estaElegivelParaFollowupNotinha({
      venda: VENDA_PENDENTE_BASE,
      config: CONFIG_ATIVA_DIARIA,
      agora: AGORA_FORA_JANELA,
      ignorarJanela: true,
    });
    assert.equal(forcado.elegivel, true);
  });

  it('respeita intervalo diário (24h) e semanal (7 dias) desde o último follow-up registrado', () => {
    // Último envio há 12 horas: bloqueia no modo diário
    const anexos12h = registrarFollowupNosAnexos(VENDA_PENDENTE_BASE.anexos, {
      enviado_em: new Date(AGORA_DENTRO_JANELA.getTime() - 12 * 60 * 60 * 1000).toISOString(),
      tentativa: 1,
      canal: 'n8n',
      frequencia: 'diario',
    });

    const bloqueadoDiario = estaElegivelParaFollowupNotinha({
      venda: { ...VENDA_PENDENTE_BASE, anexos: anexos12h },
      config: CONFIG_ATIVA_DIARIA,
      agora: AGORA_DENTRO_JANELA,
    });
    assert.equal(bloqueadoDiario.elegivel, false);
    assert.equal(bloqueadoDiario.motivo, 'aguardando_intervalo');
    assert.ok(bloqueadoDiario.proximoEnvioEm);

    // Último envio há 25 horas: libera no modo diário, bloqueia no modo semanal
    const anexos25h = registrarFollowupNosAnexos(VENDA_PENDENTE_BASE.anexos, {
      enviado_em: new Date(AGORA_DENTRO_JANELA.getTime() - 25 * 60 * 60 * 1000).toISOString(),
      tentativa: 1,
      canal: 'whatsapp',
      frequencia: 'diario',
    });

    const liberadoDiario = estaElegivelParaFollowupNotinha({
      venda: { ...VENDA_PENDENTE_BASE, anexos: anexos25h },
      config: CONFIG_ATIVA_DIARIA,
      agora: AGORA_DENTRO_JANELA,
    });
    assert.equal(liberadoDiario.elegivel, true);
    assert.equal(liberadoDiario.tentativasEnviadas, 1);

    const bloqueadoSemanal = estaElegivelParaFollowupNotinha({
      venda: { ...VENDA_PENDENTE_BASE, anexos: anexos25h },
      config: { ...CONFIG_ATIVA_DIARIA, frequencia: 'semanal' },
      agora: AGORA_DENTRO_JANELA,
    });
    assert.equal(bloqueadoSemanal.elegivel, false);
    assert.equal(bloqueadoSemanal.motivo, 'aguardando_intervalo');

    // Último envio há 8 dias: libera no modo semanal
    const anexos8d = registrarFollowupNosAnexos(VENDA_PENDENTE_BASE.anexos, {
      enviado_em: new Date(AGORA_DENTRO_JANELA.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString(),
      tentativa: 1,
      canal: 'n8n',
      frequencia: 'semanal',
    });
    const liberadoSemanal = estaElegivelParaFollowupNotinha({
      venda: { ...VENDA_PENDENTE_BASE, anexos: anexos8d },
      config: { ...CONFIG_ATIVA_DIARIA, frequencia: 'semanal' },
      agora: AGORA_DENTRO_JANELA,
    });
    assert.equal(liberadoSemanal.elegivel, true);
  });

  it('respeita maxTentativas e preserva anexos existentes ao registrar follow-up', () => {
    let anexos: unknown = VENDA_PENDENTE_BASE.anexos;
    for (let i = 1; i <= 3; i += 1) {
      anexos = registrarFollowupNosAnexos(anexos, {
        enviado_em: new Date(AGORA_DENTRO_JANELA.getTime() - (10 - i) * 24 * 60 * 60 * 1000).toISOString(),
        tentativa: i,
        canal: 'n8n',
      });
    }

    const historico = extrairHistoricoFollowupNotinha(anexos);
    assert.equal(historico.length, 3);
    assert.equal(historico[0].tipo, TIPO_ANEXO_FOLLOWUP_NOTINHA);
    assert.equal((anexos as Array<Record<string, unknown>>).length, 4); // 1 aguardando_ativacao + 3 followups

    const bloqueadoMax = estaElegivelParaFollowupNotinha({
      venda: { ...VENDA_PENDENTE_BASE, anexos },
      config: { ...CONFIG_ATIVA_DIARIA, maxTentativas: 3 },
      agora: AGORA_DENTRO_JANELA,
    });
    assert.equal(bloqueadoMax.elegivel, false);
    assert.equal(bloqueadoMax.motivo, 'limite_tentativas');
  });
});

describe('montarMensagemFollowupNotinha', () => {
  it('gera mensagem completa com nome, aparelho, aviso de garantia e link /recibo/[id]', () => {
    const msg = montarMensagemFollowupNotinha({
      vendaId: 'abcdef12-3456-7890-abcd-ef1234567890',
      nomeCliente: 'Ana Clara Souza',
      nomeLoja: 'Phone Center Betim',
      modeloAparelho: 'iPhone 16 128GB',
      baseUrl: 'https://app.phonecenter.tech/',
    });

    assert.ok(msg.includes('Olá, Ana!'));
    assert.ok(msg.includes('iPhone 16 128GB'));
    assert.ok(msg.includes('Phone Center Betim'));
    assert.ok(msg.includes('garantia'));
    assert.ok(msg.includes('https://app.phonecenter.tech/recibo/abcdef12-3456-7890-abcd-ef1234567890'));
    assert.ok(!msg.includes('//recibo/'));
  });

  it('evita saudação genérica quando cliente ainda não preencheu o nome e garante link mesmo em template customizado', () => {
    const msg = montarMensagemFollowupNotinha({
      vendaId: 'venda-999',
      nomeCliente: 'Cliente balcão',
      nomeLoja: 'Phone Center',
      modeloAparelho: 'iPhone 14',
      baseUrl: 'https://painel.exemplo.com',
      template: 'Olá, {{cliente}}! Lembre-se de ativar sua garantia do {{aparelho}}.',
    });

    assert.ok(msg.startsWith('Olá!'));
    assert.ok(!msg.includes('Olá, Cliente'));
    assert.ok(msg.includes('https://painel.exemplo.com/recibo/venda-999'));
  });
});

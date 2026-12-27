export type TipoPosVenda = 'csat_d7' | 'garantia_d15' | 'upgrade_ciclo';

export interface ContextoMensagemPosVenda {
  nomeCliente: string;
  nomeLoja: string;
  modeloAparelho: string;
  lojaId: string;
  baseUrl?: string;
  /** Link externo opcional (ex.: Google Avaliações). Não aponta para /avaliar/[lojaId], que é a calculadora de troca. */
  googleReviewUrl?: string | null;
}

export interface RegraPosVenda {
  tipo: TipoPosVenda;
  titulo: string;
  descricao: string;
  diasGatilho: number;
  ativoPadrao: boolean;
}

export interface ConfigPosVenda {
  regras: Record<TipoPosVenda, boolean>;
  janelaInicio: string;
  janelaFim: string;
  googleReviewUrl: string;
}

export const CHAVE_POS_VENDA = 'pos_venda';

export const REGRAS_POS_VENDA: RegraPosVenda[] = [
  {
    tipo: 'csat_d7',
    titulo: 'Pesquisa CSAT (D+7)',
    descricao: 'Envia mensagem 7 dias após a venda para medir satisfação (e link do Google Avaliações, se configurado).',
    diasGatilho: 7,
    ativoPadrao: true,
  },
  {
    tipo: 'garantia_d15',
    titulo: 'Checkup antes de vencer garantia (D-15)',
    descricao: 'Convida o cliente para revisão rápida e venda de película/acessório.',
    diasGatilho: 15,
    ativoPadrao: true,
  },
  {
    tipo: 'upgrade_ciclo',
    titulo: 'Convite para Upgrade (6 meses)',
    descricao: 'Aciona clientes antigos com link direto do simulador de troca (/avaliar/[lojaId]).',
    diasGatilho: 180,
    ativoPadrao: false,
  },
];

export const CONFIG_POS_VENDA_PADRAO: ConfigPosVenda = {
  regras: {
    csat_d7: true,
    garantia_d15: true,
    upgrade_ciclo: false,
  },
  janelaInicio: '09:00',
  janelaFim: '19:00',
  googleReviewUrl: '',
};

const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;

function comoObjeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};
}

export function horarioValido(hora: unknown): hora is string {
  return typeof hora === 'string' && HORA_VALIDA.test(hora.trim());
}

export function lerConfigPosVenda(configuracoes: unknown): ConfigPosVenda {
  const salvo = comoObjeto(comoObjeto(configuracoes)[CHAVE_POS_VENDA]);
  const regrasSalvas = comoObjeto(salvo.regras);
  return {
    regras: {
      csat_d7: typeof regrasSalvas.csat_d7 === 'boolean' ? regrasSalvas.csat_d7 : CONFIG_POS_VENDA_PADRAO.regras.csat_d7,
      garantia_d15:
        typeof regrasSalvas.garantia_d15 === 'boolean' ? regrasSalvas.garantia_d15 : CONFIG_POS_VENDA_PADRAO.regras.garantia_d15,
      upgrade_ciclo:
        typeof regrasSalvas.upgrade_ciclo === 'boolean' ? regrasSalvas.upgrade_ciclo : CONFIG_POS_VENDA_PADRAO.regras.upgrade_ciclo,
    },
    janelaInicio: horarioValido(salvo.janelaInicio) ? salvo.janelaInicio.trim() : CONFIG_POS_VENDA_PADRAO.janelaInicio,
    janelaFim: horarioValido(salvo.janelaFim) ? salvo.janelaFim.trim() : CONFIG_POS_VENDA_PADRAO.janelaFim,
    googleReviewUrl: typeof salvo.googleReviewUrl === 'string' ? salvo.googleReviewUrl.trim().slice(0, 300) : '',
  };
}

/** Preserva todas as outras chaves de `lojas.configuracoes` ao salvar pós-venda. */
export function salvarConfigPosVenda(configuracoes: unknown, nova: ConfigPosVenda): Record<string, unknown> {
  const url = String(nova.googleReviewUrl || '').trim().slice(0, 300);
  return {
    ...comoObjeto(configuracoes),
    [CHAVE_POS_VENDA]: {
      regras: {
        csat_d7: nova.regras.csat_d7 === true,
        garantia_d15: nova.regras.garantia_d15 === true,
        upgrade_ciclo: nova.regras.upgrade_ciclo === true,
      },
      janelaInicio: horarioValido(nova.janelaInicio) ? nova.janelaInicio.trim() : CONFIG_POS_VENDA_PADRAO.janelaInicio,
      janelaFim: horarioValido(nova.janelaFim) ? nova.janelaFim.trim() : CONFIG_POS_VENDA_PADRAO.janelaFim,
      googleReviewUrl: url && /^https?:\/\//i.test(url) ? url : '',
    },
  };
}

function primeiroNome(nome: string): string {
  const limpo = String(nome || '').trim().split(/\s+/)[0];
  return limpo || 'cliente';
}

function linkPublico(baseUrl: string | undefined, path: string): string {
  const base = String(baseUrl || 'https://app.phonecenter.tech').replace(/\/+$/, '');
  return `${base}${path}`;
}

/** Gera o texto pronto para disparo de pós-venda no WhatsApp respeitando o contexto da loja. */
export function montarMensagemPosVenda(tipo: TipoPosVenda, ctx: ContextoMensagemPosVenda): string {
  const nome = primeiroNome(ctx.nomeCliente);
  const loja = String(ctx.nomeLoja || 'Phone Center').trim();
  const modelo = String(ctx.modeloAparelho || 'seu aparelho').trim();

  if (tipo === 'csat_d7') {
    const review = String(ctx.googleReviewUrl || '').trim();
    const validReview = /^https?:\/\//i.test(review) ? review : '';
    return [
      `Fala, ${nome}! Tudo certo com o seu *${modelo}*?`,
      `Faz 7 dias que você comprou aqui na *${loja}* e queremos saber como foi sua experiência.`,
      '',
      validReview
        ? `Leva 10 segundos para avaliar a gente no Google:\n${validReview}`
        : 'Responda com uma nota de *1 a 5* — seu feedback ajuda a gente a melhorar sempre!',
    ].join('\n');
  }

  if (tipo === 'garantia_d15') {
    return [
      `Oi, ${nome}! Passando para lembrar que a garantia do seu *${modelo}* aqui na *${loja}* está perto de completar o prazo.`,
      'Se quiser trazer para um checkup rápido ou já renovar película/capinha, é só responder aqui que separamos seu horário!',
    ].join('\n');
  }

  // /avaliar/[lojaId] é a calculadora pública de avaliação/trade-in do aparelho usado.
  return [
    `E aí, ${nome}! Seu *${modelo}* ainda está super valorizado para entrar na troca aqui na *${loja}*.`,
    'Simule quanto ele vale agora no seu próximo upgrade:',
    linkPublico(ctx.baseUrl, `/avaliar/${ctx.lojaId}`),
  ].join('\n');
}

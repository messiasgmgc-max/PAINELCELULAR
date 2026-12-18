import { formatarSaudeBateria, getAparelhoCodigo } from '@/lib/utils';
import { isAparelhoEmManutencao } from '@/lib/manutencao';
import { estaNoEstoque } from '@/lib/estoque/ciclo';

const LIMITE_OBSERVACAO = 40;
const SEGMENTO_TECNICO =
  /^(?:(?:ID|IMEI|SN|S\/N|Serial|C[oó]d(?:igo)?|Bateria|Sa[uú]de|BAIXA_ESTOQUE|Origem)\s*:|(?:ID|IMEI|SN|S\/N|Serial|C[oó]d(?:igo)?)\s+[#A-Za-z0-9]*\d[A-Za-z0-9]*$)/i;
const ORIGEM_SISTEMA =
  /^(?:(?:Entrada|Cadastrad[oa]|Importad[oa])\b.*\bWhatsApp\b|Entrada\s+(?:via|por)\s+(?:WhatsApp|Upgrade|foto|lista|sistema|bot)\b|Cadastrad[oa]\s+via\s+WhatsApp\b|Importad[oa]\s+(?:de\s+lista|via)\s+WhatsApp\b)/i;
const EMOJI = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu;

function escapeRegex(valor: string): string {
  return valor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tirarParentesesDeFora(texto: string): string {
  let atual = texto.trim();
  while (/^\(.*\)$/.test(atual)) {
    atual = atual.slice(1, -1).trim();
  }
  return atual;
}

function limparPontuacaoSobra(texto: string): string {
  return texto
    .replace(/\(\s*\)/g, '')
    .replace(/\s*[-–—|/:]+\s*$/g, '')
    .replace(/^\s*[-–—|/:]+\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const CAPACIDADES_COMUNS = new Set(['32', '64', '128', '256', '512', '1024']);

/**
 * Remove IMEIs, códigos de etiqueta e números de série que possam estar
 * misturados em campos de texto (`cor`, `observacoes`, `capacidade`) quando
 * a lista não deve exibir identificadores (ex.: lista de atacado).
 */
export function removerIdentificadoresDeTexto(
  texto: string,
  codigosDoItem: Array<string | null | undefined> = []
): string {
  let atual = String(texto || '');
  if (!atual.trim()) return '';

  // 1. Remove menções explícitas a IMEI / ID / Serial / Código
  atual = atual.replace(
    /\b(?:imei|sn|s\/n|serial|n[º°]?\s*s[eé]rie|c[oó]d(?:igo)?|id)\s*[:#=-]?\s*[A-Za-z0-9]{3,20}\b/gi,
    ' '
  );

  // 2. Remove códigos/IMEIs conhecidos deste aparelho
  const codigosUnicos = new Set<string>();
  for (const bruto of codigosDoItem) {
    const limpo = String(bruto || '').trim();
    if (limpo.length >= 4 && !CAPACIDADES_COMUNS.has(limpo)) {
      codigosUnicos.add(limpo);
    }
    const apenasDigitos = limpo.replace(/\D/g, '');
    if (apenasDigitos.length >= 4 && !CAPACIDADES_COMUNS.has(apenasDigitos)) {
      codigosUnicos.add(apenasDigitos);
    }
  }

  for (const codigo of codigosUnicos) {
    const escaped = escapeRegex(codigo);
    atual = atual
      .replace(new RegExp(`\\(\\s*${escaped}\\s*\\)`, 'gi'), ' ')
      .replace(new RegExp(`(?:^|[\\s\\-–—:/|#(])${escaped}(?=$|[\\s\\-–—:/|#),.])`, 'gi'), ' ');
  }

  // 3. Remove qualquer sequência numérica longa (8 a 17 dígitos: IMEI completo ou código de etiqueta)
  atual = atual.replace(/(?:^|[\s\-–—:/|#(])\d{8,17}(?=$|[\s\-–—:/|#),.])/g, ' ');

  // 4. Remove sufixo "- 2275" / "- F2L9922" no fim do texto (padrão de IMEI curto colado na cor/obs)
  atual = atual.replace(/\s*[-–—]\s*(?=[A-Za-z0-9]*\d{3,})[A-Za-z0-9]{4,16}\s*$/g, ' ');

  return limparPontuacaoSobra(atual);
}

export function observacaoParaLista(
  observacoes: unknown,
  opcoes: { ocultarIdentificadores?: boolean; codigosDoItem?: Array<string | null | undefined> } = {}
): string {
  if (typeof observacoes !== 'string' || !observacoes.trim()) return '';

  const semTagsManutencao = observacoes.replace(/\[MANUTENCAO:[^\]]*\]/gi, '');

  for (const bruto of semTagsManutencao.split('|')) {
    const segmento = bruto.replace(EMOJI, '').trim();
    if (!segmento || SEGMENTO_TECNICO.test(segmento) || ORIGEM_SISTEMA.test(segmento)) continue;
    if (/^\d{1,3}\s*%(\s*bat[a-z]*)?$/i.test(segmento)) continue;

    const semRotulo = segmento.replace(/^(obs|observa[cç][aã]o|observa[cç][oõ]es)\s*:\s*/i, '');
    let limpo = tirarParentesesDeFora(semRotulo);
    if (!limpo || SEGMENTO_TECNICO.test(limpo) || ORIGEM_SISTEMA.test(limpo)) continue;
    // Um número puro de 4+ dígitos (ex.: "2275", "351234567890123") é IMEI/código, não observação
    if (/^\d{4,}$/.test(limpo)) continue;

    if (opcoes.ocultarIdentificadores) {
      limpo = tirarParentesesDeFora(removerIdentificadoresDeTexto(limpo, opcoes.codigosDoItem));
      if (!limpo || ORIGEM_SISTEMA.test(limpo) || /^\d{4,}$/.test(limpo)) continue;
    }

    if (limpo && limpo.length <= LIMITE_OBSERVACAO) return limpo;
  }
  return '';
}

export function bateriaParaLista(aparelho: object | null | undefined): string {
  if (!aparelho) return '';
  const daColuna = formatarSaudeBateria(aparelho);
  if (daColuna) return daColuna;

  const observacoes = String((aparelho as Record<string, unknown>).observacoes || '');
  const achado =
    observacoes.match(/bateria\s*:\s*(\d{1,3})\s*%?/i) || observacoes.match(/(\d{1,3})\s*%\s*bat/i);
  if (!achado) return '';
  const valor = Number(achado[1]);
  return valor > 0 && valor <= 100 ? `${valor}%` : '';
}

export function getEmojiItem(a: any): string {
  const mod = String(a?.modelo || '').toLowerCase();
  const cor = String(a?.cor || '').toLowerCase();

  if (mod.includes('macbook') || mod.includes('mac book')) return '💻';
  if (mod.includes('watch')) return '⌚️';
  if (mod.includes('pencil')) return '✏️';
  if (mod.includes('ps5') || mod.includes('ps4') || mod.includes('xbox') || mod.includes('nintendo') || mod.includes('switch')) return '🎮';
  if (mod.includes('airpods') || mod.includes('airpod')) return '🎧';

  if (cor.includes('desert') || cor.includes('deserto')) return '🏜';
  if (cor.includes('natural') || cor.includes('cinza') || cor.includes('gray') || cor.includes('grey')) return '🔘';
  if (cor.includes('branco') || cor.includes('white') || cor.includes('silver') || cor.includes('prata') || cor.includes('starlight') || cor.includes('estelar')) return '⚪️';
  if (cor.includes('preto') || cor.includes('black') || cor.includes('grafite') || cor.includes('dark') || cor.includes('midnight') || cor.includes('meia-noite') || cor.includes('space')) return '⚫️';
  if (cor.includes('azul') || cor.includes('blue') || cor.includes('sierra') || cor.includes('pacifico')) return '🔵';
  if (cor.includes('roxo') || cor.includes('purple') || cor.includes('lilás') || cor.includes('lilas') || cor.includes('violeta')) return '🟣';
  if (cor.includes('rosa') || cor.includes('pink') || cor.includes('rose')) return '🌸';
  if (cor.includes('dourado') || cor.includes('gold') || cor.includes('amarelo') || cor.includes('yellow')) return '🟡';
  if (cor.includes('verde') || cor.includes('green') || cor.includes('alpino')) return '🟢';
  if (cor.includes('vermelho') || cor.includes('red')) return '🔴';
  if (cor.includes('laranja') || cor.includes('orange')) return '🟧';

  return '📱';
}

const REGEX_NAO_IPHONE =
  /\b(samsung|galaxy|xiaomi|redmi|poco|motorola|moto|edge|realme|infinix|oppo|oneplus|asus|google|pixel|nokia|huawei|honor|sony|ps5|ps4|playstation|xbox|nintendo|switch|ipad|watch|macbook|mac\s*book|pencil|airpods?|jbl|perfume|capinha|pelicula|pel[ií]cula|cabo|fonte|carregador)\b/i;

const OUTROS_APPLE_ORDEM = ['ipad', 'watch', 'macbook', 'mac book', 'pencil', 'airpod'];

interface ChaveOrdenacaoModelo {
  /** 0 = iPhone, 1 = outros Apple, 2 = demais marcas/modelos */
  tier: number;
  /** Geração numérica (maior = mais novo). Para outros Apple, índice negativo na lista. */
  geracao: number;
  /** Sub-ordem dentro da mesma geração: 0=Pro Max, 1=Pro, 2=Plus, 3=Air, 4=Base, 5=e, 6=Mini */
  variante: number;
  texto: string;
}

export function extrairChaveOrdenacaoModelo(modelo: string): ChaveOrdenacaoModelo {
  const limpo = String(modelo || '')
    .replace(/^Apple\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = limpo.toLowerCase();

  // 1. Outros produtos Apple (iPad, Watch, MacBook, Pencil, AirPods)
  const idxApple = OUTROS_APPLE_ORDEM.findIndex((p) => lower.includes(p));
  if (idxApple !== -1) {
    return { tier: 1, geracao: -idxApple, variante: 0, texto: lower };
  }

  // 2. Linha iPhone (suporta qualquer geração numérica: 20, 19, 18, 17, 16, 16e, 15... até 6, X/XR/XS/SE)
  if (!REGEX_NAO_IPHONE.test(lower)) {
    // 2a. Gerações numéricas (ex: iPhone 18 Pro Max, 18 Pro, 17 Air, iPhone 16e, 16e, iPhone 13 Mini)
    const matchNum = lower.match(
      /^(?:iphone\s*|ip\s*)?(2\d|1\d|[6-9])(?:\s*(e)\b|\s+(pro\s*max|promax|p\s*max|pm|pro|plus|\+|air|mini)\b|\b)/i
    );
    if (matchNum) {
      const geracao = Number(matchNum[1]);
      const sufixoE = Boolean(matchNum[2]);
      const sufixo = (matchNum[3] || '').toLowerCase().replace(/\s+/g, '');

      let variante = 4; // Base (ex: iPhone 16, iPhone 18)
      if (sufixoE || /\b\d+\s*e\b/.test(lower)) {
        variante = 5; // iPhone 16e logo abaixo do iPhone 16 (dentro da família 16)
      } else if (['promax', 'pmax', 'pm'].includes(sufixo) || /\bpro\s*max\b/.test(lower)) {
        variante = 0;
      } else if (sufixo === 'pro' || /\bpro\b/.test(lower)) {
        variante = 1;
      } else if (sufixo === 'plus' || sufixo === '+' || /\bplus\b/.test(lower)) {
        variante = 2;
      } else if (sufixo === 'air' || /\bair\b/.test(lower)) {
        variante = 3;
      } else if (sufixo === 'mini' || /\bmini\b/.test(lower)) {
        variante = 6;
      }

      return { tier: 0, geracao, variante, texto: lower };
    }

    // 2b. Linha X (XS Max, XS, XR, X)
    const matchX = lower.match(/^(?:iphone\s*|ip\s*)?(xs\s*max|xs|xr|x)\b/i);
    if (matchX) {
      const tok = matchX[1].replace(/\s+/g, '');
      const geracao = tok === 'xsmax' ? 10.4 : tok === 'xs' ? 10.3 : tok === 'xr' ? 10.2 : 10.1;
      return { tier: 0, geracao, variante: 0, texto: lower };
    }

    // 2c. Linha SE (SE 3, SE 2, SE)
    const matchSe = lower.match(/^(?:iphone\s*|ip\s*)?se(?:\s*(?:\(?(\d)))?/i);
    if (matchSe) {
      const sub = matchSe[1] ? Number(matchSe[1]) : 0;
      return { tier: 0, geracao: 6 + sub * 0.1, variante: 0, texto: lower };
    }
  }

  // 3. Demais marcas / modelos
  return { tier: 2, geracao: 0, variante: 0, texto: lower };
}

export function sortGruposModelos(a: string, b: string): number {
  const ka = extrairChaveOrdenacaoModelo(a);
  const kb = extrairChaveOrdenacaoModelo(b);

  if (ka.tier !== kb.tier) return ka.tier - kb.tier;
  if (ka.geracao !== kb.geracao) return kb.geracao - ka.geracao;
  if (ka.variante !== kb.variante) return ka.variante - kb.variante;
  return a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });
}

function normalizarNomeGrupoModelo(modeloBruto: unknown): { chave: string; titulo: string } {
  const raw = String(modeloBruto || '')
    .replace(/^Apple\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!raw) return { chave: 'outros', titulo: 'Outros' };

  const keyInfo = extrairChaveOrdenacaoModelo(raw);
  let titulo = raw;

  if (keyInfo.tier === 0) {
    // Garante prefixo consistente "iPhone " e padroniza sufixo "16e", "Pro Max", "Pro", "Plus", "Air", "Mini"
    if (/^ip\s+/i.test(titulo)) {
      titulo = titulo.replace(/^ip\s+/i, 'iPhone ');
    } else if (/^iphone\b/i.test(titulo)) {
      titulo = titulo.replace(/^iphone\b/i, 'iPhone');
    } else {
      titulo = `iPhone ${titulo}`;
    }

    titulo = titulo
      .replace(/\b(\d{1,2})\s*e\b/gi, '$1e')
      .replace(/\bpro\s*max\b/gi, 'Pro Max')
      .replace(/\bpromax\b/gi, 'Pro Max')
      .replace(/\bpro\b/gi, 'Pro')
      .replace(/\bplus\b/gi, 'Plus')
      .replace(/\bair\b/gi, 'Air')
      .replace(/\bmini\b/gi, 'Mini')
      .replace(/\bxs\s*max\b/gi, 'XS Max')
      .replace(/\bxs\b/gi, 'XS')
      .replace(/\bxr\b/gi, 'XR')
      .replace(/\bse\b/gi, 'SE')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return {
    chave: titulo.toLowerCase(),
    titulo,
  };
}

function quantidadeItem(a: any): number {
  const q = Number(a?.quantidade);
  return Number.isFinite(q) && q > 1 ? Math.floor(q) : 1;
}

function capacidadeParaNumero(capacidade: unknown): number {
  const txt = String(capacidade || '').toLowerCase().trim();
  if (!txt || txt === 'n/a') return Number.MAX_SAFE_INTEGER;
  const matchTb = txt.match(/(\d+(?:[.,]\d+)?)\s*tb/);
  if (matchTb) return parseFloat(matchTb[1].replace(',', '.')) * 1024;
  const matchGb = txt.match(/(\d+)/);
  if (matchGb) return parseInt(matchGb[1], 10);
  return Number.MAX_SAFE_INTEGER;
}

function bateriaParaNumero(a: any): number {
  const str = bateriaParaLista(a);
  const num = parseInt(str.replace(/\D/g, ''), 10);
  return Number.isFinite(num) ? num : -1;
}

type TipoSecaoEstoque =
  | 'lacrado'
  | 'seminovo'
  | 'danificado'
  | 'acessorio'
  | 'perfume'
  | 'outro'
  | 'manutencao';

interface DefinicaoSecao {
  id: TipoSecaoEstoque;
  emoji: string;
  tituloSecao: string;
  rotuloResumo: string;
}

const SECOES_ESTOQUE: DefinicaoSecao[] = [
  { id: 'lacrado', emoji: '🆕', tituloSecao: 'LACRADOS / NOVOS', rotuloResumo: 'Lacrados/Novos' },
  { id: 'seminovo', emoji: '📱', tituloSecao: 'SEMINOVOS', rotuloResumo: 'Seminovos' },
  { id: 'danificado', emoji: '⚠️', tituloSecao: 'COM DETALHE', rotuloResumo: 'Com detalhe' },
  { id: 'acessorio', emoji: '🎧', tituloSecao: 'ACESSÓRIOS', rotuloResumo: 'Acessórios' },
  { id: 'perfume', emoji: '🧴', tituloSecao: 'PERFUMES', rotuloResumo: 'Perfumes' },
  { id: 'outro', emoji: '📦', tituloSecao: 'OUTROS', rotuloResumo: 'Outros' },
  { id: 'manutencao', emoji: '🔧', tituloSecao: 'EM MANUTENÇÃO', rotuloResumo: 'Em manutenção' },
];

export function classificarTipoEstoque(a: any): TipoSecaoEstoque {
  if (isAparelhoEmManutencao(a)) return 'manutencao';

  const cat = String(a?.categoria || '').toLowerCase().trim();
  if (cat === 'acessorio' || cat === 'acessório') return 'acessorio';
  if (cat === 'perfume') return 'perfume';
  if (cat === 'outro') return 'outro';

  const cond = String(a?.condicao || '').toLowerCase().trim();
  if (cond === 'novo' || cond === 'lacrado' || cond === 'novo/lacrado' || cond === 'lacrado/novo' || cond === 'new' || cond === 'sealed') {
    return 'lacrado';
  }
  if (cond === 'danificado') {
    return 'danificado';
  }
  if (!cond) {
    const modObs = `${a?.modelo || ''} ${a?.observacoes || ''}`.toLowerCase();
    if (/\blacrado\b/.test(modObs)) return 'lacrado';
  }

  return 'seminovo';
}

export interface OpcoesListaEstoque {
  modoAtacado?: boolean;
  mostrarPrecoVarejo?: boolean;
  nomeLoja?: string;
  /** Inclui IMEI/código no modo atacado (usado em `!estoque completo`). Padrão: false no atacado, true no estoque normal. */
  incluirCodigo?: boolean;
  /** Inclui aparelhos em manutenção na lista (usado em `!estoque completo`). Padrão: false. */
  incluirManutencao?: boolean;
  /** Exibe quantidades no cabeçalho, seções, modelos e itens. Padrão: false no atacado, true no estoque normal. */
  mostrarQuantidade?: boolean;
  /**
   * Cofres da loja (lugar físico de cada unidade). Quando informados, a lista sai separada por
   * cofre, na ordem dos cofres, com "Sem cofre" no fim. Só para a lista interna: a de atacado
   * vai para o cliente e nunca mostra onde o aparelho está guardado.
   */
  cofres?: Array<{ id: string; nome: string; ordem?: number | null; ativo?: boolean | null }>;
}

/**
 * IMEI (ou número de série) de um aparelho para a lista interna. Procura no campo IMEI, na
 * observação ("IMEI: ...") e no número de série, que em cadastro antigo guarda o IMEI.
 * Sem nenhum deles devolve '' e a lista cai no código da etiqueta.
 */
export function imeiParaLista(a: any): string {
  const direto = String(a?.imei || '').trim();
  if (direto) return direto;
  const naObservacao = String(a?.observacoes || '').match(/IMEI:\s*([A-Za-z0-9]+)/i);
  if (naObservacao) return naObservacao[1];
  const serie = String(a?.numeroSerie || a?.numero_serie || '').trim();
  // Série curta e só numérica é o código da etiqueta, não o IMEI.
  return serie.length >= 11 || (serie.length >= 8 && /[A-Za-z]/.test(serie)) ? serie : '';
}

export type ModoComandoListaEstoque = 'estoque' | 'atacado' | 'completo';

/**
 * Identifica se uma mensagem do WhatsApp pede a lista de estoque
 * (`!estoque`, `!lista`, `!lista atacado`, `!estoque completo`, etc.)
 * e retorna o modo correspondente, ou `null` se não for um pedido de lista.
 */
export function detectarComandoListaEstoque(texto: string): ModoComandoListaEstoque | null {
  const lower = String(texto || '').trim().toLowerCase();
  if (!lower) return null;

  const ehPedido =
    /^!\s*estoque\b/i.test(lower) ||
    /^!\s*lista(?:\s*atacado)?\b/i.test(lower) ||
    lower === 'estoque' ||
    lower === 'cardapio' ||
    lower === 'cardápio' ||
    lower === 'tabela' ||
    /^(?:manda|envia|gera|passa|ver|quero)?\s*(?:a\s+)?lista(?:\s+(?:atualizada|de\s+estoque|do\s+estoque|(?:de\s+|do\s+|no\s+)?atacado))?$/i.test(
      lower
    );

  if (!ehPedido) return null;

  if (/\batacado\b/i.test(lower) || /^!\s*listaatacado\b/i.test(lower)) {
    return 'atacado';
  }
  if (lower.includes('complet') || lower.includes('detalhe')) {
    return 'completo';
  }
  return 'estoque';
}

function valorAtacadoItem(a: any): number {
  const candidatos = [a?.precoAtacado, a?.preco_atacado, a?.preco];
  for (const c of candidatos) {
    const num = Number(c);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return 0;
}

/**
 * Gera a mensagem formatada de estoque para WhatsApp (Estoque geral ou Atacado).
 * Aparelhos com técnico / em manutenção são excluídos por padrão (exceto quando `incluirManutencao: true`).
 * No modo atacado, oculta IMEI/código e quantidades, exibindo o valor de atacado + observação.
 */
export function gerarListaEstoqueWhatsApp(
  aparelhos: any[],
  opcoes: OpcoesListaEstoque = {}
): string {
  const modoAtacado = Boolean(opcoes.modoAtacado);
  const incluirCodigo = opcoes.incluirCodigo ?? !modoAtacado;
  const incluirManutencao = Boolean(opcoes.incluirManutencao);
  const mostrarQuantidade = opcoes.mostrarQuantidade ?? !modoAtacado;
  const nomeLoja = (opcoes.nomeLoja || 'PHONE CENTER').trim().toUpperCase();

  // 1. Filtra aparelhos ativos no estoque
  const disponiveis = (aparelhos || []).filter((a) => {
    if (!a) return false;
    if (a.ativo === false) return false;
    if (a.status === 'vendido' || a.status === 'baixado' || a.condicao === 'vendido') return false;
    if (typeof estaNoEstoque === 'function' && !estaNoEstoque(a)) return false;

    // Aparelhos com técnicos / em manutenção não entram na lista de venda (varejo nem atacado)
    if (!incluirManutencao && isAparelhoEmManutencao(a)) {
      return false;
    }
    return true;
  });

  if (disponiveis.length === 0) {
    return modoAtacado
      ? `📦 *ESTOQUE ATACADO - ${nomeLoja}*\n\nNenhum aparelho disponível em estoque no momento.`
      : `📋 *ESTOQUE DISPONÍVEL - ${nomeLoja}*\n\nNenhum aparelho disponível no momento.`;
  }

  const dataCurta = new Date().toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
  });

  // 2. Separa por tipo (Lacrados/Novos, Seminovos, Acessórios, Perfumes, etc.) com contagem real de unidades
  const porSecao = new Map<TipoSecaoEstoque, any[]>();
  let totalUnidades = 0;

  disponiveis.forEach((a) => {
    const secao = classificarTipoEstoque(a);
    const lista = porSecao.get(secao);
    if (lista) lista.push(a);
    else porSecao.set(secao, [a]);
    totalUnidades += quantidadeItem(a);
  });

  const secoesAtivas = SECOES_ESTOQUE
    .map((def) => {
      const itens = porSecao.get(def.id) || [];
      const qtd = itens.reduce((acc, item) => acc + quantidadeItem(item), 0);
      return { def, itens, qtd };
    })
    .filter((s) => s.itens.length > 0);

  const labelUnidade = totalUnidades === 1 ? 'aparelho' : 'aparelhos';
  const resumoTipos = secoesAtivas
    .map((s) => `${s.def.emoji} ${s.def.rotuloResumo}: *${s.qtd}*`)
    .join(' | ');

  const tituloPrincipal = modoAtacado
    ? `📦 *ESTOQUE ATACADO - ${nomeLoja} (${dataCurta})*`
    : `🔄 *ESTOQUE DISPONÍVEL - ${nomeLoja} (${dataCurta})*`;

  let texto = mostrarQuantidade
    ? `${tituloPrincipal}\nTotal: *${totalUnidades} ${labelUnidade}* em estoque\n${resumoTipos}\n\n`
    : `${tituloPrincipal}\n\n`;

  const escreverSecoes = (secoes: typeof secoesAtivas) => secoes.forEach(({ def, itens: itensSecao, qtd: qtdSecao }) => {
    texto += mostrarQuantidade
      ? `${def.emoji} *${def.tituloSecao} (${qtdSecao})*\n\n`
      : `${def.emoji} *${def.tituloSecao}*\n\n`;

    // Agrupa por modelo normalizado dentro de cada tipo
    const grupos = new Map<string, { titulo: string; itens: any[] }>();
    itensSecao.forEach((a) => {
      const { chave, titulo } = normalizarNomeGrupoModelo(a.modelo);
      const grupo = grupos.get(chave);
      if (grupo) grupo.itens.push(a);
      else grupos.set(chave, { titulo, itens: [a] });
    });

    Array.from(grupos.values())
      .sort((a, b) => sortGruposModelos(a.titulo, b.titulo))
      .forEach(({ titulo: modeloHeader, itens }) => {
        const qtdModelo = itens.reduce((acc, item) => acc + quantidadeItem(item), 0);
        texto += mostrarQuantidade
          ? `*${modeloHeader} (${qtdModelo})*\n`
          : `*${modeloHeader}*\n`;

        // Ordena itens dentro do modelo por capacidade, cor e bateria (maior primeiro)
        const itensOrdenados = [...itens].sort((a, b) => {
          const capDiff = capacidadeParaNumero(a.capacidade) - capacidadeParaNumero(b.capacidade);
          if (capDiff !== 0) return capDiff;
          const corDiff = String(a.cor || '').localeCompare(String(b.cor || ''), 'pt-BR', { sensitivity: 'base' });
          if (corDiff !== 0) return corDiff;
          return bateriaParaNumero(b) - bateriaParaNumero(a);
        });

        itensOrdenados.forEach((a) => {
          const emoji = getEmojiItem(a);

          const imeiReal = imeiParaLista(a);

          const codigoEtiqueta = getAparelhoCodigo(a) || '';
          const codigoDisplay = imeiReal ? imeiReal : codigoEtiqueta;
          // No !estoque fica claro o que é IMEI e o que é só o código da etiqueta.
          const codigoRotulado = imeiReal ? `IMEI ${imeiReal}` : codigoEtiqueta ? `cód. ${codigoEtiqueta}` : '';
          const codigosDoItem = [
            imeiReal,
            a.imei,
            a.codigo,
            a.numeroSerie,
            a.numero_serie,
            codigoEtiqueta,
          ];

          let capacidadeStr = a.capacidade && a.capacidade !== 'N/A' ? String(a.capacidade).trim() : '';
          if (!incluirCodigo && capacidadeStr) {
            capacidadeStr = removerIdentificadoresDeTexto(capacidadeStr, codigosDoItem);
          }

          let corLimpa = String(a.cor || '')
            .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F]/gu, '')
            .trim();
          if (!incluirCodigo && corLimpa) {
            corLimpa = removerIdentificadoresDeTexto(corLimpa, codigosDoItem);
          }
          if (corLimpa.toLowerCase() === 'padrão' || corLimpa.toLowerCase() === 'padrao') {
            corLimpa = '';
          }

          const bateriaStr = bateriaParaLista(a);

          const valAtacado = valorAtacadoItem(a);
          const precoAtacadoStr = valAtacado > 0
            ? `*R$ ${valAtacado.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}*`
            : '';

          const obsCurta = observacaoParaLista(a.observacoes, {
            ocultarIdentificadores: !incluirCodigo,
            codigosDoItem,
          });
          const obsExtra = obsCurta ? ` (${obsCurta})` : '';
          const qtdUnit = quantidadeItem(a);
          const qtdTag = mostrarQuantidade && qtdUnit > 1 ? ` (x${qtdUnit})` : '';

          const partes = [];
          if (capacidadeStr) partes.push(capacidadeStr);
          if (corLimpa) partes.push(corLimpa);
          if (bateriaStr) partes.push(bateriaStr);

          const detalheItem = partes.length > 0 ? ` ${partes.join(' ')}` : '';

          let linhaItem = '';
          if (modoAtacado) {
            const precoTag = precoAtacadoStr ? ` - ${precoAtacadoStr}` : '';
            const tagCodigo = incluirCodigo && codigoDisplay ? ` (${codigoDisplay})` : '';
            linhaItem = `${emoji}${detalheItem}${qtdTag}${precoTag}${tagCodigo}${obsExtra}`;
          } else {
            const tagCodigo = incluirCodigo && codigoRotulado ? ` - ${codigoRotulado}` : '';
            const preco = Number(a.preco);
            const precoTag = opcoes.mostrarPrecoVarejo && preco > 0
              ? ` - *${preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}*`
              : '';
            linhaItem = `${emoji}${detalheItem}${qtdTag}${tagCodigo}${precoTag}${obsExtra}`;
          }

          texto += `${linhaItem}\n`;
        });
        texto += '\n';
      });
  });

  const secoesDe = (lista: any[]) =>
    SECOES_ESTOQUE.map((def) => {
      const itens = lista.filter((a) => classificarTipoEstoque(a) === def.id);
      return { def, itens, qtd: itens.reduce((acc, item) => acc + quantidadeItem(item), 0) };
    }).filter((s) => s.itens.length > 0);

  // Lista interna separada por cofre. No atacado os cofres são ignorados de propósito.
  const cofres = modoAtacado && !incluirCodigo ? [] : (opcoes.cofres || []).filter((c) => c && c.id && c.ativo !== false);
  const idsDosCofres = new Set(cofres.map((c) => c.id));
  if (cofres.length > 0 && disponiveis.some((a) => idsDosCofres.has(a.cofre_id))) {
    const blocos = [...cofres]
      .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))
      .map((c) => ({ titulo: c.nome.trim(), itens: disponiveis.filter((a) => a.cofre_id === c.id) }));
    blocos.push({ titulo: 'Sem cofre', itens: disponiveis.filter((a) => !idsDosCofres.has(a.cofre_id)) });

    blocos
      .filter((b) => b.itens.length > 0)
      .forEach((bloco) => {
        const qtd = bloco.itens.reduce((acc, item) => acc + quantidadeItem(item), 0);
        // Só o nome do cofre, como o lojista cadastrou ("1202"), sem a palavra "cofre" nem emoji.
        const nome = bloco.titulo.replace(/^cofre\s+/i, '').trim() || bloco.titulo;
        texto += `━━━━━━━━━━━━━━\n*${nome.toUpperCase()}${mostrarQuantidade ? ` (${qtd})` : ''}*\n━━━━━━━━━━━━━━\n\n`;
        escreverSecoes(secoesDe(bloco.itens));
      });
  } else {
    escreverSecoes(secoesAtivas);
  }

  return texto.trim();
}

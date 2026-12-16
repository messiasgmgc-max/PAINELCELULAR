import { inferirMarcaPorModelo } from '@/lib/marcaUtils';

export interface ParsedCliente {
  nome?: string | null;
  cpf?: string | null;
  dataNascimento?: string | null;
  telefone?: string | null;
  email?: string | null;
  endereco?: string | null;
}

export interface ParsedAparelho {
  codigo?: string | null;
  marca?: string | null;
  modelo?: string | null;
  capacidade?: string | null;
  cor?: string | null;
  condicao?: 'novo' | 'seminovo' | string | null;
  imei?: string | null;
  bateria?: number | null;
  observacoes?: string | null;
  preco?: number | null;
  custo?: number | null;
  tradeIn?: ParsedTradeIn | null;
}

export interface ParsedTradeIn {
  marca?: string | null;
  modelo?: string | null;
  capacidade?: string | null;
  cor?: string | null;
  imei?: string | null;
  bateria?: number | null;
  valor?: number | null;
  condicao?: string | null;
  observacoes?: string | null;
}

export interface ParsedPagamentoItem {
  metodo: string;
  valor: number;
  parcelas?: number;
}

export interface ParsedVenda {
  cliente: ParsedCliente;
  aparelho: ParsedAparelho;
  aparelhos?: ParsedAparelho[];
  isUpgrade: boolean;
  tradeIn: ParsedTradeIn | null;
  tradeIns?: ParsedTradeIn[];
  vendedor?: string | null;
  formaPagamento?: string | null;
  pagamentos?: ParsedPagamentoItem[] | null;
  valorTotal?: number | null;
  valorEntradaTroca?: number | null;
  valorVolta?: number | null;
  dataVenda?: string | null;
  dataVendaInformada?: boolean;
  observacoes?: string | null;
  camposFaltantes?: string[];
}

/**
 * Retorna a data de hoje no fuso oficial de Brasília (America/Sao_Paulo) no formato YYYY-MM-DD.
 */
export function obterDataAtualBrasiliaIso(referencia: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(referencia);

  const ano = partes.find((p) => p.type === 'year')?.value || String(referencia.getUTCFullYear());
  const mes = partes.find((p) => p.type === 'month')?.value || String(referencia.getUTCMonth() + 1).padStart(2, '0');
  const dia = partes.find((p) => p.type === 'day')?.value || String(referencia.getUTCDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function criarDataIsoValida(ano: number, mes: number, dia: number): string | null {
  if (!Number.isInteger(ano) || !Number.isInteger(mes) || !Number.isInteger(dia)) return null;
  if (ano < 2020 || ano > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;

  const dt = new Date(Date.UTC(ano, mes - 1, dia));
  if (dt.getUTCFullYear() !== ano || dt.getUTCMonth() + 1 !== mes || dt.getUTCDate() !== dia) {
    return null;
  }

  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/**
 * Converte datas flexíveis do padrão brasileiro (DD/MM, DD/MM/AA, DD/MM/AAAA) ou ISO (YYYY-MM-DD)
 * para YYYY-MM-DD validado. Para DD/MM sem ano, usa o ano atual em Brasília (recuando 1 ano se a
 * data cair mais de 60 dias no futuro, ex.: lançar 28/12 no início de janeiro).
 */
export function parseDataFlexivelBr(raw?: string | null, hojeBrPadrao?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const limpo = raw.trim().replace(/\s*([/.-])\s*/g, '$1');
  if (!limpo) return null;

  const hojeBr = hojeBrPadrao || obterDataAtualBrasiliaIso();

  const matchIso = limpo.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (matchIso) {
    return criarDataIsoValida(Number(matchIso[1]), Number(matchIso[2]), Number(matchIso[3]));
  }

  const matchBr = limpo.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/);
  if (!matchBr) return null;

  const dia = Number(matchBr[1]);
  const mes = Number(matchBr[2]);
  const anoBruto = matchBr[3];

  let ano: number;
  if (!anoBruto) {
    const anoAtual = Number(hojeBr.slice(0, 4));
    ano = anoAtual;
    const candidata = criarDataIsoValida(ano, mes, dia);
    if (!candidata) return null;

    const diffDias =
      (new Date(`${candidata}T12:00:00Z`).getTime() - new Date(`${hojeBr}T12:00:00Z`).getTime()) /
      (1000 * 60 * 60 * 24);
    if (diffDias > 60) {
      return criarDataIsoValida(anoAtual - 1, mes, dia);
    }
    return candidata;
  }

  ano = anoBruto.length === 2 ? 2000 + Number(anoBruto) : Number(anoBruto);
  return criarDataIsoValida(ano, mes, dia);
}

/**
 * Extrai a data explícita do formulário (Data da compra, Data de entrada, Data da venda, Data do pedido, Data: ...)
 * aceitando DD/MM, DD/MM/AA, DD/MM/AAAA e YYYY-MM-DD, sem jamais confundir com Data de nascimento.
 */
export function extrairDataFormularioTexto(texto: string, hojeBrPadrao?: string): string | null {
  if (!texto || typeof texto !== 'string') return null;

  const linhas = texto.split(/\r?\n/);
  const regexRotuloData =
    /^(?:[\p{Extended_Pictographic}\uFE0F\u200D•*_\-\s]*)(?:data\s+(?:d[aeo]\s+)?(?:compra|venda|entrada|pedido|entrega)|data\s*(?:compra|venda|entrada|pedido)|(?:venda|compra|entrada)\s+realizada\s+em|entrada\s+em|data)\s*[:=-]?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}\s*[/.-]\s*\d{1,2}(?:\s*[/.-]\s*(?:\d{4}|\d{2}))?)\b/iu;

  for (const linha of linhas) {
    const semInvisiveis = linha.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '').trim();
    if (!semInvisiveis) continue;
    // Nunca confunde data de nascimento com data da venda/entrada
    if (/\b(?:nascimento|dt\.?\s*nasc|anivers[aá]rio)\b/i.test(semInvisiveis)) continue;

    const match = semInvisiveis.match(regexRotuloData);
    if (match?.[1]) {
      const iso = parseDataFlexivelBr(match[1], hojeBrPadrao);
      if (iso) return iso;
    }
  }

  return null;
}

/**
 * Normaliza nomes de modelos Apple sem o prefixo "iPhone" (ex: "17 pro max" -> "iPhone 17 Pro Max")
 */
export function normalizarNomeModelo(modeloBruto: string): string {
  let m = (modeloBruto || '').trim();
  if (!m) return '';

  // Separa número colado com pro/plus/max/mini (ex: "15pro" -> "15 Pro")
  m = m
    .replace(/\b(\d+)(pro\s*max|promax)\b/gi, '$1 Pro Max')
    .replace(/\b(\d+)(pro)\b/gi, '$1 Pro')
    .replace(/\b(\d+)(plus)\b/gi, '$1 Plus')
    .replace(/\b(\d+)(mini)\b/gi, '$1 Mini');

  // Se já tem iPhone, Galaxy, Xiaomi, Poco, Redmi, etc., apenas ajusta espaços
  if (/^(?:iPhone|iPad|MacBook|Galaxy|Samsung|Xiaomi|Poco|Redmi|Motorola|Moto)/i.test(m)) {
    return m.replace(/^iphone\b/i, 'iPhone').replace(/\s+/g, ' ').trim();
  }

  // Se começa com número de iPhone (ex: 11, 12, 13, 14, 15, 16, 17, X, XR, XS)
  if (/^(?:1[1-9]|[4-9]|X|XR|XS)(?:\s*(?:pro\s*max|pro|plus|max|mini))?\b/i.test(m)) {
    return `iPhone ${m}`.replace(/\s+/g, ' ').trim();
  }

  return m;
}

/**
 * Extrai o nome padronizado da cor a partir de texto ou emoji.
 * Suporta emojis de coração, círculos, símbolos de fornecedor e termos populares (inclusive Desert e Titânio Natural).
 */
export function extrairCorDeTexto(texto?: string | null): string | undefined {
  if (!texto) return undefined;
  const t = String(texto);
  const lower = t.toLowerCase();

  // 1. Emojis de cor (com ou sem seletor de variação unicode)
  if (/🖤|⚫|⬛|◾|◼️|◼|♠️|🕶️/.test(t)) return 'Preto';
  if (/🤍|⚪|⬜|◽|◻️|◻|❄️|🕊️/.test(t)) return 'Branco';
  if (/🏜️|🏜|🐪|🐫|🤎|🟤|🟫/.test(t)) return 'Desert';
  if (/🔘|🩶|💿|🪙|🥈/.test(t)) return 'Titânio Natural';
  if (/💙|🔵|🟦|🔷|🔹|🌊/.test(t)) return 'Azul';
  if (/💛|🟡|🟨|🥇|👑|⭐|🌟|✨/.test(t)) return 'Dourado';
  if (/🩷|🌸|🌺|🌷|🎀/.test(t)) return 'Rosa';
  if (/💚|🟢|🟩|🍏|🍃|🌿/.test(t)) return 'Verde';
  if (/💜|🟣|🟪|🍇/.test(t)) return 'Roxo';
  if (/❤️|❤|🔴|🟥|🍎|🍒/.test(t)) return 'Vermelho';
  if (/🧡|🟠|🟧|📙/.test(t)) return 'Laranja';

  // 2. Termos compostos prioritários
  if (/\b(?:desert\s*titanium|tit[aâ]nio\s*deserto?|desert|deserto)\b/i.test(lower)) return 'Desert';
  if (/\b(?:natural\s*titanium|tit[aâ]nio\s*natural|natural)\b/i.test(lower)) return 'Titânio Natural';
  if (/\b(?:space\s*black|preto\s*espacial|tit[aâ]nio\s*preto|black\s*titanium|meia\s*noite|meia-noite|midnight|grafite|graphite)\b/i.test(lower)) return 'Preto';
  if (/\b(?:white\s*titanium|tit[aâ]nio\s*branco|estelar|starlight|prata|silver)\b/i.test(lower)) return 'Branco';
  if (/\b(?:blue\s*titanium|tit[aâ]nio\s*azul|sierra\s*blue|pacific\s*blue|deep\s*blue|ultramarine|ultramarino)\b/i.test(lower)) return 'Azul';
  if (/\b(?:space\s*gr[ae]y|cinza\s*espacial)\b/i.test(lower)) return 'Cinza';
  if (/\b(?:deep\s*purple|violeta|lil[aá]s)\b/i.test(lower)) return 'Roxo';
  if (/\b(?:product\s*red)\b/i.test(lower)) return 'Vermelho';

  // 3. Cores simples
  if (/\b(?:bord[oô]|burgundy|vinho|wine)\b/i.test(lower)) return 'Bordô';
  if (/\b(?:preto|preta|black|dark)\b/i.test(lower)) return 'Preto';
  if (/\b(?:branco|branca|white)\b/i.test(lower)) return 'Branco';
  if (/\b(?:azul|blue)\b/i.test(lower)) return 'Azul';
  if (/\b(?:dourado|dourada|gold|amarelo|yellow|ouro)\b/i.test(lower)) return 'Dourado';
  if (/\b(?:rosa|pink|rose)\b/i.test(lower)) return 'Rosa';
  if (/\b(?:verde|green|alpine|teal)\b/i.test(lower)) return 'Verde';
  if (/\b(?:roxo|purple)\b/i.test(lower)) return 'Roxo';
  if (/\b(?:vermelho|vermelha|red)\b/i.test(lower)) return 'Vermelho';
  if (/\b(?:cinza|gray|grey|titanium|tit[aâ]nio|titanio)\b/i.test(lower)) return 'Titânio Natural';
  if (/\b(?:laranja|orange|coral)\b/i.test(lower)) return 'Laranja';
  if (/\b(?:bronze)\b/i.test(lower)) return 'Bronze';

  return undefined;
}

/**
 * Sanitiza e complementa os dados brutos ou retornados da IA utilizando
 * regras estritas de pós-processamento, regex e suporte a templates de mensagens/pedidos.
 */
export function sanitizarECompletarVendaParsed(
  parsedJsonInput: Partial<ParsedVenda> | null | undefined,
  rawInputText: string
): ParsedVenda {
  // Remove menções numéricas de WhatsApp/LID (ex: @5531994986029 ou @105278892703905) e caracteres invisíveis
  const trimmedText = String(rawInputText || '')
    .replace(/[\u200B-\u200D\uFEFF\u2060]/g, '')
    .replace(/(^|[\s,;(])@\d{6,22}\b/g, '$1')
    .trim();

  const result: ParsedVenda = {
    cliente: parsedJsonInput?.cliente ? { ...parsedJsonInput.cliente } : {},
    aparelho: parsedJsonInput?.aparelho ? { ...parsedJsonInput.aparelho } : {},
    isUpgrade: Boolean(parsedJsonInput?.isUpgrade),
    tradeIn: parsedJsonInput?.tradeIn ? { ...parsedJsonInput.tradeIn } : null,
    vendedor: parsedJsonInput?.vendedor || null,
    formaPagamento: parsedJsonInput?.formaPagamento || null,
    pagamentos: Array.isArray(parsedJsonInput?.pagamentos) ? [...parsedJsonInput.pagamentos] : null,
    valorTotal: parsedJsonInput?.valorTotal ?? null,
    valorEntradaTroca: parsedJsonInput?.valorEntradaTroca ?? null,
    valorVolta: parsedJsonInput?.valorVolta ?? null,
    dataVenda: parsedJsonInput?.dataVenda || null,
    observacoes: parsedJsonInput?.observacoes || null,
    camposFaltantes: parsedJsonInput?.camposFaltantes ? [...parsedJsonInput.camposFaltantes] : [],
  };

  // 1. CLIENTE - E-mail Regex (aceita acento comum de autocorretor antes do @, ex: Letícia.luciara@hotmail.com)
  if (!result.cliente.email || result.cliente.email === 'sem@email.com') {
    const emailMatch = trimmedText.match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9._%+-]+@[A-Za-z0-9.-]+\.[a-zA-Z]{2,}/i);
    if (emailMatch) {
      result.cliente.email = emailMatch[0].trim();
    }
  }

  // 2. CLIENTE - Nome
  if (!result.cliente.nome) {
    const nameMatch = trimmedText.match(/(?:Nome|Nome completo|Cliente)\s*:\s*([^\n\r•]+)/i);
    if (nameMatch) {
      result.cliente.nome = nameMatch[1].trim();
    }
  }

  // 3. CLIENTE - CPF
  if (!result.cliente.cpf) {
    const cpfMatch = trimmedText.match(/(?:CPF)\s*:\s*([0-9.-]+)/i);
    if (cpfMatch) {
      result.cliente.cpf = cpfMatch[1].trim();
    }
  }

  // 4. CLIENTE - Data de Nascimento
  if (!result.cliente.dataNascimento) {
    const nascMatch = trimmedText.match(/(?:Data de nascimento|Nascimento|Dt Nasc)\s*:\s*([0-9/.-]+)/i);
    if (nascMatch) {
      const raw = nascMatch[1].trim();
      // Formata se for apenas 8 dígitos (ex: 22011999 -> 22/01/1999)
      if (/^\d{8}$/.test(raw)) {
        result.cliente.dataNascimento = `${raw.slice(0, 2)}/${raw.slice(2, 4)}/${raw.slice(4)}`;
      } else {
        result.cliente.dataNascimento = raw;
      }
    }
  }

  // 5. CLIENTE - Telefone
  if (!result.cliente.telefone) {
    const telMatch = trimmedText.match(/(?:Telefone\s*\/\s*WhatsApp|Telefone|WhatsApp|Tel|Celular)\s*:\s*([0-9\s()-]+)/i);
    if (telMatch) {
      result.cliente.telefone = telMatch[1].trim();
    }
  }

  // 5.1 CLIENTE - Endereço de Entrega (Rua/Avenida, Número, Complemento, Bairro, Cidade, CEP)
  if (!result.cliente.endereco) {
    const linhasEnd = trimmedText.split(/\r?\n/);
    const extrairCampoEnd = (regexLabel: RegExp): string => {
      for (let i = 0; i < linhasEnd.length; i++) {
        const lin = linhasEnd[i].trim();
        const m = lin.match(regexLabel);
        if (!m) continue;
        let val = (m[1] || '').replace(/^[*_~\s-]+|[*_~\s]+$/g, '').trim();
        if (!val && i + 1 < linhasEnd.length) {
          const prox = linhasEnd[i + 1].trim();
          if (
            prox &&
            !/^[•*-]\s*/.test(prox) &&
            !/^(?:Rua|Avenida|Logradouro|N[úu]mero|N[°º]|Complemento|Bairro|Cidade|CEP|Forma\s+de\s+pagamento|Valor|Dados|Endere[cç]o|Modelo|Entrega|Hor[aá]rio)/i.test(
              prox
            )
          ) {
            val = prox;
          }
        }
        if (val && !/^[-_./]+$/.test(val) && !/^(?:n\/a|nao|n[aã]o|nenhum|sem)$/i.test(val)) {
          return val;
        }
      }
      return '';
    };

    const rua = extrairCampoEnd(/^[•*\-\s]*(?:Rua\s*\/\s*Avenida|Rua|Avenida|Logradouro|Endere[cç]o(?:\s+completo)?)[ \t]*:[ \t]*(.*)$/i);
    const numero = extrairCampoEnd(/^[•*\-\s]*(?:N[úu]mero|N[°º])[ \t]*:[ \t]*(.*)$/i);
    const complemento = extrairCampoEnd(/^[•*\-\s]*Complemento[ \t]*:[ \t]*(.*)$/i);
    const bairro = extrairCampoEnd(/^[•*\-\s]*Bairro[ \t]*:[ \t]*(.*)$/i);
    const cidade = extrairCampoEnd(/^[•*\-\s]*Cidade[ \t]*:[ \t]*(.*)$/i);
    const cep = extrairCampoEnd(/^[•*\-\s]*CEP[ \t]*:[ \t]*(.*)$/i);

    const partesEnd: string[] = [];
    if (rua) {
      const ruaJaTemNumero = Boolean(numero && new RegExp(`\\b${numero.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(rua));
      let baseRua = numero && !ruaJaTemNumero ? `${rua}, ${numero}` : rua;
      if (complemento) baseRua += ` (${complemento})`;
      partesEnd.push(baseRua);
    } else if (numero) {
      partesEnd.push(`Nº ${numero}${complemento ? ` (${complemento})` : ''}`);
    }
    const localidade = [bairro, cidade].filter(Boolean).join(', ');
    if (localidade) partesEnd.push(localidade);
    if (cep) partesEnd.push(`CEP ${cep}`);

    if (partesEnd.length > 0) {
      result.cliente.endereco = partesEnd.join(' - ');
    }
  }

  // 6. DETECÇÃO ROBUSTA DE UPGRADE / TROCA (TRADE-IN)
  // 6.1 Checkbox marcado específico: (X) Upgrade - Modelo: ... ou [X] Upgrade: ...
  const checkboxUpgradeMatch = trimmedText.match(
    /(?:\(\s*(?:[Xx]|✔|✓)\s*\)|\[\s*(?:[Xx]|✔|✓)\s*\])\s*(?:Upgrade|Troca)(?:\s*-\s*Modelo|\s*\/\s*Troca)?\s*:?\s*([^\n\r]+)/i
  );

  // 6.2 Linha de texto com modelo de troca (mesmo que o checkbox esteja "( )" sem X mas o usuário preencheu após "Upgrade - Modelo:")
  const linhasParaTroca = trimmedText.split(/\r?\n/);
  let textoTrocaMatch: RegExpMatchArray | null = checkboxUpgradeMatch;
  let idxLinhaTroca = -1;

  if (!textoTrocaMatch) {
    for (let i = 0; i < linhasParaTroca.length; i++) {
      if (/^\s*[\p{Extended_Pictographic}\uFE0F\u200D•*_\-\s]*data\s+(?:d[aeo]\s+)?entrada\s*:/iu.test(linhasParaTroca[i])) {
        continue;
      }
      const m = linhasParaTroca[i].match(
        /(?:Trade[- ]?in|Upgrade|Troca|Aparelho na troca|Aparelho de entrada|Entrada de troca|Entrada)(?:\s*-\s*Modelo|\s*\/\s*Troca)?\s*:\s*([^\n\r]+)/i
      );
      if (m) {
        textoTrocaMatch = m;
        idxLinhaTroca = i;
        break;
      }
    }
  } else {
    const matchTexto = textoTrocaMatch[0];
    idxLinhaTroca = linhasParaTroca.findIndex((l) => l.includes(matchTexto));
  }

  let rawConteudoTroca = textoTrocaMatch ? textoTrocaMatch[1].trim() : '';
  if (idxLinhaTroca !== -1 && rawConteudoTroca && idxLinhaTroca + 1 < linhasParaTroca.length) {
    const proxLinha = linhasParaTroca[idxLinhaTroca + 1].trim();
    if (
      proxLinha &&
      !/^(?:\(\s*[xX✔✓]?\s*\)|\[\s*[xX✔✓]?\s*\])/.test(proxLinha) &&
      !/(?:^|\s)(?:Modelo|Aparelho|Produto|Valor|Forma de pagamento|Entrega|Obs|Data)\s*:/i.test(proxLinha) &&
      (/^\d{4,16}$/.test(proxLinha) || /^(?:imei|cor|bateria|bat)\b/i.test(proxLinha))
    ) {
      rawConteudoTroca = `${rawConteudoTroca} ${proxLinha}`.trim();
    }
  }

  // Validação estrita se o texto capturado NÃO é apenas checkbox vazio, sublinhado ou negativa (ex: "( ) Outro:", "( ) Não", "-", "__")
  let conteudoTrocaValido = '';
  if (rawConteudoTroca) {
    const ehVazioOuNegativa =
      /^(?:\(\s*\)|\[\s*\]|\(\s*\)\s*outro:?|\(\s*\)\s*n[aã]o:?|n[aã]o|nao|nenhum|-+|_+|nao possui|n[aã]o possui|sem troca|na|n\/a)$/i.test(rawConteudoTroca) ||
      /^R?\$?\s*[\d.,]+$/.test(rawConteudoTroca) ||
      rawConteudoTroca.length < 2;

    if (!ehVazioOuNegativa) {
      conteudoTrocaValido = rawConteudoTroca;
    }
  }

  const ehTextoUpgrade =
    Boolean(checkboxUpgradeMatch) ||
    Boolean(conteudoTrocaValido) ||
    /trade[- ]?in|base de troca|na troca|deu na troca|pegou na troca|aparelho de entrada|entrada de um/i.test(
      trimmedText
    );

  if (ehTextoUpgrade) {
    result.isUpgrade = true;

    let modeloTrocaExtraido = '';
    let valorTroca = 0;
    let capTroca = '';
    let corTroca = '';
    let imeiTroca: string | null = null;

    const parsearTrechoTroca = (trecho: string): ParsedTradeIn => {
      let valor = 0;
      const valMatch =
        trecho.match(/R\$\s*([0-9.,]+)/i) ||
        trecho.match(/\b([0-9][0-9.,]*)\s*\$(?!\w)/) ||
        trecho.match(/\(\s*(\d{3,5}(?:[.,]\d{2})?)\s*\)/);
      if (valMatch) {
        const rawV = valMatch[1].trim();
        const parsedV = rawV.includes(',')
          ? parseFloat(rawV.replace(/\./g, '').replace(',', '.'))
          : parseFloat(rawV.replace(/\./g, ''));
        if (!isNaN(parsedV) && parsedV >= 100 && parsedV < 100000) {
          valor = parsedV;
        }
      }

      let capacidade = '';
      const capMatch =
        trecho.match(/\b(\d+\s*(?:GB|TB|G))\b/i) ||
        trecho.match(/\b(64|128|256|512)\b/);
      if (capMatch) {
        const rawCap = capMatch[1].replace(/\s+/g, '').toUpperCase();
        capacidade = /^\d+$/.test(rawCap) ? `${rawCap}GB` : rawCap.replace(/(\d+)G$/i, '$1GB');
      }

      let bateria: number | null = null;
      const batMatch = trecho.match(/\b(100|[5-9]\d)\s*%/);
      if (batMatch) {
        bateria = parseInt(batMatch[1], 10);
      }

      let imei: string | null = null;
      const imeiMatchTroca =
        trecho.match(/(?:imei|final|serial)\s*[:=-]?\s*#?(\d{4,16})\b/i) ||
        trecho.match(/\b(\d{14,16})\b/) ||
        trecho.match(/\s(\d{4})\s*$/);
      if (imeiMatchTroca) {
        imei = imeiMatchTroca[1].trim();
      }

      const cor = extrairCorDeTexto(trecho) || '';

      const coresTrocaRemover = [
        cor,
        'desert', 'deserto', 'natural', 'titanium', 'titânio', 'titanio', 'preto', 'preta', 'branco', 'branca',
        'azul', 'dourado', 'dourada', 'rosa', 'verde', 'roxo', 'cinza', 'grafite', 'silver', 'prata', 'gold',
        'black', 'white', 'blue', 'laranja', 'orange', 'coral', 'vermelho', 'vermelha', 'red', 'amarelo', 'bord[oô]', 'bordo', 'vinho'
      ].filter(Boolean).join('|');

      const modLimpo = trecho
        .replace(/\(\s*R?\$?\s*[0-9.,]+\s*\$?\s*\)/gi, '')
        .replace(/R\$\s*[0-9.,]+/gi, '')
        .replace(/\b[0-9][0-9.,]*\s*\$(?!\w)/g, '')
        .replace(/\b(\d+\s*(?:GB|TB|G))\b/gi, '')
        .replace(/\b(?:bateria\s*)?(100|[5-9]\d)\s*%/gi, '')
        .replace(/(?:imei|final|serial)\s*[:=-]?\s*#?\d{4,16}\b/gi, '')
        .replace(/\b\d{14,16}\b/g, '')
        .replace(imei ? new RegExp(`\\b${imei}\\b`, 'g') : /(?!)/, '')
        .replace(new RegExp(`\\b(?:${coresTrocaRemover})\\b`, 'gi'), '')
        .replace(/(?:por|de|valor|entrada)\s*[:=]?\s*/gi, '')
        .replace(/[()•_]/g, ' ')
        .replace(/^\s*-\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();

      const modeloFinal = modLimpo ? normalizarNomeModelo(modLimpo) : 'Aparelho na Troca';
      return {
        marca: inferirMarcaPorModelo(modeloFinal, 'Apple'),
        modelo: modeloFinal,
        capacidade: capacidade || '',
        cor,
        imei,
        bateria,
        valor,
        condicao: 'seminovo',
        observacoes: 'Recebido como troca (upgrade) no pedido',
      };
    };

    if (textoTrocaMatch && conteudoTrocaValido) {
      const linhaTroca = conteudoTrocaValido;
      // Coleta linhas de continuação logo abaixo da linha de Upgrade (antes de "( ) Outro:" / "Modelo:" / linha vazia)
      const linhasExtrasTroca: string[] = [];
      const todasLinhasRaw = trimmedText.split(/\r?\n/);
      const idxLinhaUpg = todasLinhasRaw.findIndex((l) =>
        /(?:Upgrade|Troca)(?:\s*-\s*Modelo|\s*\/\s*Troca)?\s*:/i.test(l)
      );
      if (idxLinhaUpg >= 0) {
        for (let i = idxLinhaUpg + 1; i < todasLinhasRaw.length && i <= idxLinhaUpg + 5; i++) {
          const cand = todasLinhasRaw[i].trim();
          if (!cand) break;
          if (/^(?:\(|\[|Modelo\s*:|Entrega\b|Hor[aá]rio\b|Valor\b|Forma\b)/i.test(cand)) break;
          if (/[a-zA-Z]/.test(cand) && cand.length >= 3) {
            linhasExtrasTroca.push(cand);
          }
        }
      }

      const partesTroca = [
        ...linhaTroca.split(/\s+\+\s+/),
        ...linhasExtrasTroca.flatMap((l) => l.split(/\s+\+\s+/)),
      ]
        .map((p) => p.trim())
        .filter((p) => p.length >= 2 && /[a-zA-Z]/.test(p));

      if (partesTroca.length > 1) {
        const listaMulti = partesTroca.map(parsearTrechoTroca);
        result.tradeIns = listaMulti;
        result.tradeIn = listaMulti[0];
      } else {
        const unico = parsearTrechoTroca(linhaTroca);
        modeloTrocaExtraido = unico.modelo ?? '';
        valorTroca = unico.valor ?? 0;
        capTroca = unico.capacidade ?? '';
        corTroca = unico.cor ?? '';
        imeiTroca = unico.imei ?? null;

        if (!result.tradeIn || !result.tradeIn.modelo) {
          result.tradeIn = {
            ...unico,
            capacidade: unico.capacidade || '128GB',
            valor: unico.valor || (result.tradeIn?.valor ?? 0),
          };
        } else {
          if (modeloTrocaExtraido && (!result.tradeIn.modelo || result.tradeIn.modelo === 'Aparelho na Troca')) {
            result.tradeIn.modelo = modeloTrocaExtraido;
          }
          if (!result.tradeIn.cor && corTroca) result.tradeIn.cor = corTroca;
          if (!result.tradeIn.imei && imeiTroca) result.tradeIn.imei = imeiTroca;
          if (!result.tradeIn.capacidade && capTroca) result.tradeIn.capacidade = capTroca;
          if (!result.tradeIn.valor && valorTroca) result.tradeIn.valor = valorTroca;
          result.tradeIn.marca = inferirMarcaPorModelo(result.tradeIn.modelo, result.tradeIn.marca || 'Apple');
        }
      }
    } else if (!result.tradeIn || !result.tradeIn.modelo) {
      result.tradeIn = {
        marca: inferirMarcaPorModelo(modeloTrocaExtraido, 'Apple'),
        modelo: modeloTrocaExtraido || 'Aparelho na Troca',
        capacidade: capTroca || '128GB',
        cor: corTroca,
        imei: imeiTroca,
        bateria: null,
        valor: valorTroca || (result.tradeIn?.valor ?? 0),
        condicao: 'seminovo',
        observacoes: 'Recebido como troca (upgrade) no pedido',
      };
    }
  }

  // 7. FORMA DE PAGAMENTO (PRIORIZANDO CHECKBOX MARCADO)
  // Importante: verificar (X) ou [X] antes de strings genéricas para não confundir opções vazias ( )
  if (/(?:\(\s*(?:[Xx]|✔|✓)\s*\)|\[\s*(?:[Xx]|✔|✓)\s*\])\s*Cart[aã]o de cr[eé]dito/i.test(trimmedText)) {
    result.formaPagamento = 'cartao_credito';
  } else if (/(?:\(\s*(?:[Xx]|✔|✓)\s*\)|\[\s*(?:[Xx]|✔|✓)\s*\])\s*Cart[aã]o de d[eé]bito/i.test(trimmedText)) {
    result.formaPagamento = 'cartao_debito';
  } else if (/(?:\(\s*(?:[Xx]|✔|✓)\s*\)|\[\s*(?:[Xx]|✔|✓)\s*\])\s*Pix/i.test(trimmedText)) {
    result.formaPagamento = 'pix';
  } else if (/(?:\(\s*(?:[Xx]|✔|✓)\s*\)|\[\s*(?:[Xx]|✔|✓)\s*\])\s*Dinheiro/i.test(trimmedText)) {
    result.formaPagamento = 'dinheiro';
  } else if (!result.formaPagamento) {
    if (/\b(?:no\s+|via\s+)?pix\b/i.test(trimmedText) && !/\(\s*\)\s*pix/i.test(trimmedText)) {
      result.formaPagamento = 'pix';
    } else if (/\bcart[aã]o de cr[eé]dito\b/i.test(trimmedText) && !/\(\s*\)\s*cart[aã]o de cr[eé]dito/i.test(trimmedText)) {
      result.formaPagamento = 'cartao_credito';
    } else if (/\bcart[aã]o de d[eé]bito\b/i.test(trimmedText) && !/\(\s*\)\s*cart[aã]o de d[eé]bito/i.test(trimmedText)) {
      result.formaPagamento = 'cartao_debito';
    } else if (/\bdinheiro\b/i.test(trimmedText) && !/\(\s*\)\s*dinheiro/i.test(trimmedText)) {
      result.formaPagamento = 'dinheiro';
    }
  }

  // 8. VALOR TOTAL / VOLTA
  const parseNumeroMonetarioBr = (raw: string): number => {
    const s = String(raw || '')
      .trim()
      .replace(/[.,]+$/, '');
    if (!s || !/\d/.test(s)) return 0;
    let normalized = s;
    if (s.includes(',')) {
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else if (/^\d+\.\d{2}$/.test(s)) {
      normalized = s;
    } else {
      normalized = s.replace(/\./g, '');
    }
    const v = parseFloat(normalized);
    return Number.isFinite(v) && v > 0 ? v : 0;
  };

  const extrairValorDeTrechoMonetario = (trecho: string): number => {
    const limpo = String(trecho || '').replace(/[*_~]/g, ' ').trim();
    if (!limpo) return 0;

    // 1. Parcelado explícito: "10x de R$ 750,00" ou "12x 650" (quando não há valor total maior antes)
    const mParcelado = limpo.match(/\b(\d{1,2})\s*x\s*(?:de\s*)?(?:R\s*\$\s*)?([0-9][0-9.,]*)/i);
    // Remove trecho "10x de ..." temporariamente para ver se há um valor total explícito separado (ex: "R$ 7.500,00 (10x de 750)")
    const semParcela = mParcelado ? limpo.replace(mParcelado[0], ' ') : limpo;

    const mReais =
      semParcela.match(/R\s*\$\s*([0-9][0-9.,]*)/i) ||
      semParcela.match(/\b([0-9][0-9.,]*)\s*\$(?!\w)/);
    if (mReais) {
      const v = parseNumeroMonetarioBr(mReais[1]);
      if (v > 0) return v;
    }

    // Número solto no trecho (ex: "2.799,99", "7200", "7.200") — evita confundir "10x"
    const mNum = semParcela.match(/(?:^|[\s:=\-(])([0-9]{1,3}(?:\.[0-9]{3})+(?:,[0-9]{1,2})?|[0-9]+,[0-9]{1,2}|[0-9]{3,})(?!\s*(?:x|gb|tb|%|mah|mm)\b)/i);
    if (mNum) {
      const v = parseNumeroMonetarioBr(mNum[1]);
      if (v > 0) return v;
    }

    if (mParcelado) {
      const qtd = parseInt(mParcelado[1], 10);
      const valParcela = parseNumeroMonetarioBr(mParcelado[2]);
      if (qtd >= 2 && qtd <= 36 && valParcela > 0) {
        return Number((qtd * valParcela).toFixed(2));
      }
    }

    return 0;
  };

  // Extrai valor do texto se não veio da IA
  if (!result.valorTotal || result.valorTotal <= 0) {
    const linhasVal = trimmedText.split(/\r?\n/);

    // 8.1 Rótulo explícito ("Valor total:", "*Valor total:*", "Valor da compra:", "Preço:", etc.)
    const regexRotuloValor =
      /^[•*\-_\s]*(?:valor\s+total|total\s+a\s+pagar|valor\s+a\s+pagar|valor\s+da\s+compra|valor\s+da\s+venda|valor\s+final|valor\s+do\s+aparelho|pre[cç]o\s+total|pre[cç]o|total|valor)(?:\s*\(\s*R\$\s*\))?[*_~\s]*(?:[:=-]|(?=\s+(?:R\s*\$|[0-9])))[ \t]*(.*)$/i;

    for (let i = 0; i < linhasVal.length; i++) {
      const linSemEmoji = linhasVal[i].replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '').trim();
      const mRot = linSemEmoji.match(regexRotuloValor);
      if (!mRot) continue;
      let resto = (mRot[1] || '').trim();
      let val = extrairValorDeTrechoMonetario(resto);
      if (val <= 0 && (!resto || /^[*_~\-\sR$]+$/i.test(resto)) && i + 1 < linhasVal.length) {
        const prox = linhasVal[i + 1].trim();
        if (prox && !/^(?:forma\s+de\s+pagamento|dados|endere[cç]o|modelo|\(|\[)/i.test(prox)) {
          val = extrairValorDeTrechoMonetario(prox);
        }
      }
      if (val > 0) {
        result.valorTotal = val;
        break;
      }
    }

    // 8.2 Fallback: soma valores explícitos nas linhas de pagamento marcadas com (X) (com ou sem R$)
    if (!result.valorTotal || result.valorTotal <= 0) {
      let somaPagamentosMarcados = 0;
      for (const raw of linhasVal) {
        const l = raw.trim();
        const mCheckPgto = l.match(
          /^(?:\(\s*[xX✓✔]\s*\)|\[\s*[xX✓✔]\s*\])\s*(?:pix|cart[aã]o(?:\s+de\s+(?:cr[eé]dito|d[eé]bito))?|dinheiro|transfer[eê]ncia|outro)\b(.*)$/i
        );
        if (!mCheckPgto) continue;
        const vLinha = extrairValorDeTrechoMonetario(mCheckPgto[1] || '');
        if (vLinha > 0) {
          somaPagamentosMarcados += vLinha;
        }
      }
      if (somaPagamentosMarcados > 0) {
        const listaTrocasAtual =
          Array.isArray(result.tradeIns) && result.tradeIns.length > 0
            ? result.tradeIns
            : result.tradeIn
              ? [result.tradeIn]
              : [];
        const somaTrocasAtual = listaTrocasAtual.reduce((acc, tr) => acc + Number(tr?.valor || 0), 0);
        result.valorTotal = Number((somaPagamentosMarcados + somaTrocasAtual).toFixed(2));
      }
    }

    // 8.3 Fallback genérico de R$ / $ apenas fora das linhas de Upgrade/Troca (para não confundir valor da troca com valor total)
    if (!result.valorTotal || result.valorTotal <= 0) {
      for (const raw of linhasVal) {
        const l = raw.trim();
        if (!l) continue;
        if (/(?:upgrade|troca|trade[- ]?in)/i.test(l)) continue;
        const mMoeda = l.match(/R\s*\$\s*([0-9][0-9.,]*)/i) || l.match(/\b([0-9][0-9.,]*)\s*\$(?!\w)/);
        if (mMoeda) {
          const v = parseNumeroMonetarioBr(mMoeda[1]);
          if (v > 0) {
            result.valorTotal = v;
            break;
          }
        }
      }
    }
  }

  // Se houver menção explícita a Volta / Restante
  const voltaMatch = trimmedText.match(/(?:Volta|Restante|Diferen[cç]a|Saldo a pagar)\s*:\s*R?\$?\s*([0-9][0-9.,]*)/i);
  if (voltaMatch) {
    const valVolta = parseNumeroMonetarioBr(voltaMatch[1]);
    if (valVolta > 0) {
      result.valorVolta = valVolta;
    }
  }

  // Em negociação com Upgrade onde o valor do pedido corresponde ao montante pago no cartão/pix
  if (result.isUpgrade) {
    if ((!result.valorVolta || result.valorVolta <= 0) && result.valorTotal && result.valorTotal > 0) {
      result.valorVolta = result.valorTotal;
    }
  } else {
    result.valorVolta = result.valorTotal;
  }

  // Se pagamentos estiver vazio, inicializa com a forma de pagamento e valor
  if (result.formaPagamento && (!result.pagamentos || result.pagamentos.length === 0)) {
    const vPgto = result.valorVolta || result.valorTotal || 0;
    if (vPgto > 0) {
      result.pagamentos = [{ metodo: result.formaPagamento, valor: vPgto, parcelas: 1 }];
    }
  }

  // 9. APARELHOS VENDIDOS - Suporta 1 ou múltiplos modelos (em linha ou em bloco abaixo de "Modelo:")
  const extrairCapFormatada = (str?: string | null): string | null => {
    if (!str) return null;
    let cap = str.toUpperCase().replace(/\s+/g, '');
    if (/^\d+$/.test(cap)) return `${cap}GB`;
    if (/^\d+G$/.test(cap)) return `${cap}B`;
    if (/^\d+T$/.test(cap)) return `${cap}B`;
    return cap;
  };

  const ehLinhaDeRodapeOuOutroCampo = (lin: string): boolean => {
    const t = lin.trim();
    if (!t) return false;
    if (
      /^(?:pagamento|forma\s+de\s+pagamento|valor\s+total|total\s+a\s+pagar|vendedor|data\s+da|dados\s+pessoais|endere[cç]o|obs(?:erva[cç][oõ]es)?|status|pix\s+confirmado|comprovante)\b/i.test(
        t
      )
    ) {
      return true;
    }
    if (/^(?:\(\s*[xX✔✓]?\s*\)|\[\s*[xX✔✓]?\s*\])/.test(t)) return true;
    if (/^[•*-]?\s*(?:Nome|CPF|Data|Telefone|WhatsApp|E-mail|Rua|N[úu]mero|Complemento|Bairro|Cidade|CEP)\s*:/i.test(t)) {
      return true;
    }
    return false;
  };

  const parseLinhaAparelhoIndividual = (
    textoLinha: string,
    aparelhoBase?: Partial<ParsedAparelho>
  ): ParsedAparelho | null => {
    let limpo = textoLinha
      .replace(/^\s*(?:\d+\s*(?:[-–—.)]|x|un|unid(?:ades?)?)\s*|[•*-]\s*)/i, '')
      .replace(/^\s*(?:upgrade|troca|trade[- ]?in|entrada|deu|pegou|levou|saiu)\s*[:=-]?\s*/i, '')
      .trim();
    if (!limpo || ehLinhaDeRodapeOuOutroCampo(limpo)) return null;

    const item: ParsedAparelho = {
      ...(aparelhoBase ? { ...aparelhoBase } : {}),
    };

    // 1. Capacidade de armazenamento
    const romExplicito =
      limpo.match(/\b(\d+\s*(?:gb|tb|g|t)?)\s*(?:de\s+)?(?:mem[oó]ria|armazenamento|rom)\b/i) ||
      limpo.match(/(?:mem[oó]ria|armazenamento|rom)\s*[:=]?\s*(\d+\s*(?:gb|tb|g|t)?)\b/i);

    if (romExplicito) {
      item.capacidade = extrairCapFormatada(romExplicito[1]);
    } else {
      const romSemRam = limpo.match(/\b(\d+\s*(?:gb|tb|g))\b(?!\s*(?:de\s+)?ram\b)/i);
      if (romSemRam) {
        item.capacidade = extrairCapFormatada(romSemRam[1]);
      } else {
        const romMatch = limpo.match(/\b(\d+\s*(?:gb|tb|g))\b/i);
        if (romMatch) {
          item.capacidade = extrairCapFormatada(romMatch[1]);
        }
      }
    }

    // 2. IMEI na linha de modelo
    const imeiMatch =
      limpo.match(/(?:final\s*(?:do\s*)?imei|imei\s*final|imei|serial|n[ºo°]\s*s[eé]rie):\s*#?([0-9A-Za-z]{4,18})/i) ||
      limpo.match(/\b([0-9]{14,16})\b/);
    if (imeiMatch) {
      item.imei = imeiMatch[1].trim();
    }

    // 3. Saúde da Bateria (ex: "94%", "bateria 92%", "bat: 88%")
    const batMatch =
      limpo.match(/(?:bateria|bat|sa[úu]de(?:\s*da\s*bateria)?)\s*[:=]?\s*(\d{2,3})\s*%?/i) ||
      limpo.match(/\b(\d{2,3})\s*%/);
    if (batMatch) {
      const batNum = parseInt(batMatch[1], 10);
      if (batNum >= 50 && batNum <= 100) {
        item.bateria = batNum;
      }
    }

    // 4. Observações específicas do item (ex: "garantia Apple", "com detalhes", "sem detalhes")
    const obsPartes: string[] = [];
    if (/\bgarantia\s+apple\b/i.test(limpo)) {
      obsPartes.push('Garantia Apple');
    }
    if (/\bcom\s+detalhes?\b/i.test(limpo)) {
      obsPartes.push('Com detalhes');
    } else if (/\bsem\s+detalhes?\b/i.test(limpo)) {
      obsPartes.push('Sem detalhes');
    }
    if (obsPartes.length > 0) {
      item.observacoes = obsPartes.join(' | ');
    }

    // 5. Condição na linha de modelo
    if (/lacrado|novo|caixa fechada/i.test(limpo)) {
      item.condicao = 'novo';
    } else if (/usado|seminovo|\bcom\s+detalhes?\b/i.test(limpo) || (item.bateria && item.bateria < 100)) {
      item.condicao = 'seminovo';
    }

    // 6. Cor na linha de modelo
    const corEncontrada = extrairCorDeTexto(limpo);
    if (corEncontrada) {
      item.cor = corEncontrada;
    }

    // 7. Preço / Volta individual na linha se houver (ex: "+ R$2.000,00" ou "R$ 5.200")
    const precoItemMatch = limpo.match(/R\$\s*([0-9.,]+)/i);
    if (precoItemMatch) {
      const valItem = parseFloat(precoItemMatch[1].replace(/\./g, '').replace(',', '.'));
      if (!isNaN(valItem) && valItem > 0) {
        item.preco = valItem;
      }
    }

    // 8. Nome limpo do modelo: remove dados técnicos, bateria, garantia, detalhes, RAM, memória, IMEI, lacrado, cores
    const coresParaRemover = [
      item.cor,
      'deep\\s*blue', 'sierra\\s*blue', 'pacific\\s*blue', 'space\\s*black', 'space\\s*grey', 'space\\s*gray',
      'meia\\s*noite', 'meia-noite', 'midnight', 'starlight', 'estelar', 'ultramarine', 'ultramarino', 'alpine', 'teal',
      'desert', 'deserto', 'natural', 'titanium', 'titânio', 'titanio', 'preto', 'preta', 'branco', 'branca', 'azul',
      'dourado', 'dourada', 'rosa', 'verde', 'roxo', 'cinza', 'grafite', 'silver', 'prata', 'gold', 'black', 'white',
      'blue', 'laranja', 'orange', 'coral', 'vermelho', 'vermelha', 'red', 'amarelo', 'yellow', 'purple', 'pink', 'green',
      'bord[oô]', 'bordo', 'burgundy', 'vinho', 'wine', 'bronze'
    ].filter(Boolean).join('|');

    let modNome = limpo
      .replace(/^\s*(?:\d+\s*(?:[-–—.)]|x|un|unid(?:ades?)?)\s*|[•*-]\s*)/i, '')
      .replace(/\b(?:upgrade|troca|trade[- ]?in)\b\s*[:=-]?/gi, '')
      .replace(/(?:->|-->|=>|➔|➜|➡️|➡)/g, ' ')
      .replace(/\b(\d+)(pro\s*max|promax)\b/gi, '$1 Pro Max')
      .replace(/\b(\d+)(pro)\b/gi, '$1 Pro')
      .replace(/\b(\d+)(plus)\b/gi, '$1 Plus')
      .replace(/\b(\d+)(mini)\b/gi, '$1 Mini')
      .replace(/(?:final\s*(?:do\s*)?imei|imei\s*final|imei|serial|n[ºo°]\s*s[eé]rie):\s*#?[0-9A-Za-z]+/gi, '')
      .replace(/\b[0-9]{14,16}\b/g, '')
      .replace(/\+?\s*R\$\s*[0-9.,]+/gi, '')
      .replace(/(?:bateria|bat|sa[úu]de(?:\s*da\s*bateria)?)\s*[:=]?\s*\d{1,3}\s*%?/gi, '')
      .replace(/\b\d{1,3}\s*%/g, '')
      .replace(/\bgarantia\s+apple\b/gi, '')
      .replace(/\b(?:com\s+)?garantia\b/gi, '')
      .replace(/\b(?:com|sem)\s+detalhes?\b/gi, '')
      .replace(/\b\d+\s*(?:gb|tb|g)\s*(?:de\s+)?(?:ram|mem[oó]ria|armazenamento|rom)\b/gi, '')
      .replace(/\b\d+\s*(?:gb|tb|g)\b/gi, '')
      .replace(/(?:,\s*)?(?:de\s+)?ram\s*(?:e\s*)?(?:de\s+)?(?:mem[oó]ria|armazenamento|rom)?\b/gi, '')
      .replace(/\b(?:de\s+)?(?:ram|mem[oó]ria|armazenamento|rom)\b/gi, '')
      .replace(/\b(?:lacrado|novo|seminovo|usado|caixa\s*fechada)\b/gi, '')
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
      .replace(new RegExp(`\\b(?:${coresParaRemover})\\b`, 'gi'), '')
      .replace(/[+]/g, ' ')
      .replace(/[,\s]+e\s*$/i, '')
      .replace(/\s*,\s*e\s+/gi, ' ')
      .replace(/\s+e\s*$/i, '')
      .replace(/(?:,\s*de|\s+de)+$/gi, '')
      .replace(/^[,\s-]+|[,\s-]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (modNome) {
      item.modelo = normalizarNomeModelo(modNome);
    }
    item.marca = inferirMarcaPorModelo(item.modelo, item.marca);

    if (!item.modelo) return null;
    return item;
  };

  const linhasTexto = trimmedText.split(/\r?\n/);
  const linhasAparelhosRaw: string[] = [];
  let idxSecaoModelo = -1;

  for (let i = 0; i < linhasTexto.length; i++) {
    const lin = linhasTexto[i];
    // Ignora linha de opção de pagamento "( ) Upgrade - Modelo:"
    if (/^\s*(?:\(\s*[xX✔✓]?\s*\)|\[\s*[xX✔✓]?\s*\])\s*(?:upgrade|troca|trade[- ]?in)/i.test(lin)) continue;
    if (/(?:upgrade|trade[- ]?in)\s*-\s*modelo\s*:/i.test(lin)) continue;
    const m =
      lin.match(/^\s*[•*-\s]*\b(?:Modelos?|Aparelhos?|Produtos?)\s*:\s*(.*)$/i) ||
      lin.match(/^\s*[•*-\s]*\bComprou\s*:?\s+(.+)$/i);
    if (m) {
      idxSecaoModelo = i;
      const naMesmaLinha = m[1].trim();
      if (naMesmaLinha && !ehLinhaDeRodapeOuOutroCampo(naMesmaLinha)) {
        linhasAparelhosRaw.push(naMesmaLinha);
      }
      break;
    }
  }

  // Coleta também linhas subsequentes após "Modelo:" que descrevam aparelhos ou upgrades (ex: "Upgrade 15 pro max -> 17 pro max...")
  if (idxSecaoModelo !== -1) {
    for (let j = idxSecaoModelo + 1; j < linhasTexto.length; j++) {
      const linSub = linhasTexto[j].trim();
      if (!linSub) continue;
      if (ehLinhaDeRodapeOuOutroCampo(linSub)) break;

      const pareceLinhaAparelho =
        /^\d+\s*(?:[-–—.)]|x|un)\s*\S+/i.test(linSub) ||
        /^(?:upgrade|troca|trade[- ]?in)\b/i.test(linSub) ||
        /(?:->|-->|=>|➔|➜|➡️|➡)/.test(linSub) ||
        /^[•*-]\s*(?:iPhone|iPad|MacBook|AirPods|Apple|Galaxy|Samsung|Xiaomi|Redmi|Poco|Motorola|Moto|Upgrade|\d{2}\b)/i.test(linSub) ||
        /\b(?:iPhone|iPad|MacBook|AirPods|Watch|Galaxy|Samsung|Xiaomi|Redmi|Poco|Motorola|Moto|\d+\s*(?:gb|tb))\b/i.test(linSub);

      if (pareceLinhaAparelho) {
        linhasAparelhosRaw.push(linSub);
      } else if (linhasAparelhosRaw.length > 0) {
        break;
      }
    }
  }

  // Se uma única linha contiver múltiplos aparelhos separados por " + " (ex: "1x iPhone 15 128gb + 1x iPhone 14 Pro Max 128gb"),
  // mas NÃO divide se for seta de upgrade ("-> ... + R$2.000,00") ou se o que vier após "+" for apenas valor monetário ("+ R$ 2.000")
  const linhasExpandidas: string[] = [];
  for (const rawLine of linhasAparelhosRaw) {
    const temSetaUpgrade = /(?:->|-->|=>|➔|➜|➡️|➡)/.test(rawLine);
    if (!temSetaUpgrade && /\s+\+\s+/.test(rawLine)) {
      const partes = rawLine
        .split(/\s+\+\s+/)
        .map((p) => p.trim())
        .filter(Boolean);
      const todasPartesParecemAparelhos =
        partes.length > 1 &&
        partes.every(
          (p) =>
            !/^(?:volta|diferen[cç]a|valor|pix|cart[aã]o|dinheiro)?\s*R?\$?\s*[\d.,]+$/i.test(p) &&
            /\b(?:iPhone|iPad|MacBook|AirPods|Watch|Pencil|MagSafe|Galaxy|Samsung|Xiaomi|Redmi|Poco|Motorola|Moto|1[1-9]\b|\d+\s*(?:gb|tb))/i.test(p)
        );
      if (todasPartesParecemAparelhos) {
        linhasExpandidas.push(...partes);
        continue;
      }
    }
    linhasExpandidas.push(rawLine);
  }

  const aparelhosExtraidos: ParsedAparelho[] = [];
  const tradeInsExtraidos: ParsedTradeIn[] = [];
  const usarResultAparelhoComoBase = linhasExpandidas.length <= 1;

  for (const rawLine of linhasExpandidas) {
    // Verifica se a linha é um Upgrade em formato de seta:
    // Ex: "Upgrade 15 pro max 512gb preto -> 17 pro max 256gb laranja com detalhes + R$2.000,00"
    const matchSetaUpgrade = rawLine.match(/^(.+?)\s*(?:->|-->|=>|➔|➜|➡️|➡)\s*(.+)$/);
    if (matchSetaUpgrade) {
      const parteEntradaRaw = matchSetaUpgrade[1].trim();
      const parteSaidaRaw = matchSetaUpgrade[2].trim();

      const parsedEntrada = parseLinhaAparelhoIndividual(parteEntradaRaw);
      const parsedSaida = parseLinhaAparelhoIndividual(
        parteSaidaRaw,
        usarResultAparelhoComoBase ? result.aparelho : undefined
      );

      if (parsedSaida) {
        let tradeInVinculado: ParsedTradeIn | null = null;
        if (parsedEntrada && parsedEntrada.modelo) {
          tradeInVinculado = {
            marca: inferirMarcaPorModelo(parsedEntrada.modelo, parsedEntrada.marca || 'Apple'),
            modelo: parsedEntrada.modelo,
            capacidade: parsedEntrada.capacidade || '',
            cor: parsedEntrada.cor || '',
            imei: parsedEntrada.imei || null,
            bateria: parsedEntrada.bateria ?? null,
            valor: parsedEntrada.preco ?? 0,
            condicao: 'seminovo',
            observacoes: parsedEntrada.observacoes || 'Recebido como troca (upgrade) no pedido',
          };
          tradeInsExtraidos.push(tradeInVinculado);
          result.isUpgrade = true;
        }

        aparelhosExtraidos.push({
          ...parsedSaida,
          tradeIn: tradeInVinculado,
        });
        continue;
      }
    }

    // Verifica se a linha indica quantidade explícita > 1 para o mesmo modelo (ex: "2x iPhone 17 Pro Max 256gb" ou linha única "2 - iPhone 17 Pro Max")
    const qtdExplicitaMatch = rawLine.match(/^\s*(\d+)\s*(?:x|un|unid(?:ades?)?)\b/i);
    const qtdTracoMatch = rawLine.match(/^\s*(\d+)\s*[-–—]\s+/);
    let quantidade = 1;
    if (qtdExplicitaMatch) {
      quantidade = Math.min(Math.max(parseInt(qtdExplicitaMatch[1], 10) || 1, 1), 10);
    } else if (qtdTracoMatch && linhasExpandidas.length === 1) {
      const n = parseInt(qtdTracoMatch[1], 10);
      if (n > 1 && n <= 10) {
        quantidade = n;
      }
    }

    const parsedItem = parseLinhaAparelhoIndividual(
      rawLine,
      usarResultAparelhoComoBase ? result.aparelho : undefined
    );
    if (parsedItem) {
      for (let q = 0; q < quantidade; q++) {
        aparelhosExtraidos.push({
          ...parsedItem,
          imei: q === 0 ? parsedItem.imei : null,
        });
      }
    }
  }

  // Consolida múltiplos trade-ins (vindos das linhas "Upgrade X -> Y" ou do campo de troca superior)
  if (tradeInsExtraidos.length > 0) {
    result.isUpgrade = true;
    result.tradeIns = tradeInsExtraidos;

    const formatarResumoTradeIn = (t: ParsedTradeIn) =>
      [t.modelo, t.capacidade, t.cor].filter(Boolean).join(' ').trim();

    const somaValorTrocas = tradeInsExtraidos.reduce((acc, t) => acc + Number(t.valor || 0), 0);
    result.tradeIn = {
      ...tradeInsExtraidos[0],
      modelo:
        tradeInsExtraidos.length > 1
          ? tradeInsExtraidos.map(formatarResumoTradeIn).join(' + ')
          : tradeInsExtraidos[0].modelo,
      valor: somaValorTrocas || (result.tradeIn?.valor ?? 0),
    };
  } else if (result.isUpgrade && result.tradeIn) {
    if (!result.tradeIns || result.tradeIns.length === 0) {
      result.tradeIns = [result.tradeIn];
    } else if (result.tradeIns.length > 1) {
      const formatarResumoTradeIn = (t: ParsedTradeIn) =>
        [t.modelo, t.capacidade, t.cor].filter(Boolean).join(' ').trim();
      const somaValorTrocas = result.tradeIns.reduce((acc, t) => acc + Number(t.valor || 0), 0);
      result.tradeIn = {
        ...result.tradeIns[0],
        modelo: result.tradeIns.map(formatarResumoTradeIn).join(' + '),
        valor: somaValorTrocas || (result.tradeIn?.valor ?? 0),
      };
    }
    if (aparelhosExtraidos.length === 1 && !aparelhosExtraidos[0].tradeIn) {
      aparelhosExtraidos[0].tradeIn = result.tradeIn;
    }
  }

  // Se a IA já retornou array `aparelhos` e o texto não tinha seção Modelo explícita
  if (aparelhosExtraidos.length === 0 && Array.isArray(parsedJsonInput?.aparelhos) && parsedJsonInput.aparelhos.length > 0) {
    for (const ap of parsedJsonInput.aparelhos) {
      aparelhosExtraidos.push({
        ...ap,
        modelo: ap.modelo ? normalizarNomeModelo(ap.modelo) : ap.modelo,
        cor: extrairCorDeTexto(ap.cor) || ap.cor,
        marca: inferirMarcaPorModelo(ap.modelo, ap.marca),
      });
    }
  }

  const extraiuMultiplosOuUpgradeSeta = aparelhosExtraidos.length > 1 || tradeInsExtraidos.length > 0;

  if (aparelhosExtraidos.length > 0) {
    result.aparelho = {
      ...result.aparelho,
      ...aparelhosExtraidos[0],
    };
  }

  // Texto sem as linhas de Upgrade / Troca para que cor, capacidade ou IMEI do aparelho de entrada
  // nunca vazem acidentalmente para o aparelho vendido (ex: "Upgrade - Modelo: iPhone 17 pro 256gb laranja").
  const textoSemLinhasUpgrade = trimmedText
    .split(/\r?\n/)
    .filter((lin) => !/(?:upgrade|trade[- ]?in|aparelho na troca|aparelho de entrada|entrada de troca)/i.test(lin))
    .join('\n');

  // Linha explícita de cor no formulário (ex: "Cor: 🖤", "Cor: Desert", "Cor: Preto")
  if (!result.aparelho.cor && !extraiuMultiplosOuUpgradeSeta) {
    const linhaCorMatch = textoSemLinhasUpgrade.match(/(?:^|\n|\r)\s*(?:Cor|Cores)\s*:\s*([^\n\r]+)/i);
    if (linhaCorMatch) {
      const corExtraida = extrairCorDeTexto(linhaCorMatch[1]);
      if (corExtraida) {
        result.aparelho.cor = corExtraida;
      }
    }
  }

  // Fallback geral de cor no texto se não identificou acima (apenas para venda simples de 1 aparelho sem seta de upgrade)
  if (!result.aparelho.cor && !extraiuMultiplosOuUpgradeSeta) {
    const corFallback = extrairCorDeTexto(textoSemLinhasUpgrade);
    if (corFallback) {
      result.aparelho.cor = corFallback;
    }
  } else if (result.aparelho.cor) {
    // Normaliza caso a IA tenha retornado um emoji puro no campo de cor
    const norm = extrairCorDeTexto(result.aparelho.cor);
    if (norm) {
      result.aparelho.cor = norm;
    }
  }

  // Normalização do modelo caso a IA tenha retornado sem o prefixo
  if (result.aparelho.modelo) {
    result.aparelho.modelo = normalizarNomeModelo(result.aparelho.modelo);
  }

  // Capacidade geral fallback (apenas para venda simples de 1 aparelho)
  if (!result.aparelho.capacidade && !extraiuMultiplosOuUpgradeSeta) {
    const romMatch = textoSemLinhasUpgrade.match(/\b(\d+GB|\d+TB)\b/i);
    if (romMatch) {
      result.aparelho.capacidade = romMatch[1].toUpperCase();
    }
  }

  // IMEI geral fallback (reconhece IMEI completo de 15 dígitos ou final de 4 dígitos)
  if (!result.aparelho.imei && aparelhosExtraidos.length <= 1) {
    const imeiRotuloMatch =
      textoSemLinhasUpgrade.match(/(?:final\s*(?:do\s*)?imei|imei\s*final|imei\s*\(?\s*(?:últimos\s*)?4\s*(?:d[íi]gitos)?\s*\)?|imei|imei\s*1|n[ºo°]\s*s[eé]rie|serial)\s*:\s*#?([0-9A-Za-z]{4,18})/i) ||
      textoSemLinhasUpgrade.match(/(?:final)\s*:\s*#?([0-9]{4,6})\b/i) ||
      textoSemLinhasUpgrade.match(/\b([0-9]{14,16})\b/);
    if (imeiRotuloMatch) {
      result.aparelho.imei = imeiRotuloMatch[1].trim();
    }
  }

  // Condição geral fallback
  if (!result.aparelho.condicao) {
    result.aparelho.condicao = /lacrado|novo|caixa fechada/i.test(trimmedText) ? 'novo' : 'seminovo';
  }

  // Código / ID do aparelho fallback
  if (!result.aparelho.codigo) {
    const codMatch =
      trimmedText.match(/(?:COD|CÓD|CODIGO|CÓDIGO|ID|ID APARELHO)\s*:\s*#?([0-9A-Za-z]{6,12})/i) ||
      trimmedText.match(/(?:COD|CÓD)\s+([0-9A-Za-z]{6,12})/i) ||
      trimmedText.match(/#([0-9]{6,10})/);
    if (codMatch) {
      result.aparelho.codigo = codMatch[1].trim();
    }
  }

  // Marcas inferidas
  result.aparelho.marca = inferirMarcaPorModelo(result.aparelho.modelo, result.aparelho.marca);
  if (result.tradeIn && result.tradeIn.modelo) {
    result.tradeIn.marca = inferirMarcaPorModelo(result.tradeIn.modelo, result.tradeIn.marca);
  }

  // Sincroniza lista consolidada `result.aparelhos`
  if (aparelhosExtraidos.length > 0) {
    if (aparelhosExtraidos.length === 1) {
      aparelhosExtraidos[0] = {
        ...aparelhosExtraidos[0],
        ...result.aparelho,
      };
    }
    result.aparelhos = aparelhosExtraidos.map((item) => ({
      ...item,
      condicao: item.condicao || result.aparelho.condicao || 'seminovo',
      marca: inferirMarcaPorModelo(item.modelo, item.marca || result.aparelho.marca),
    }));
  } else if (result.aparelho.modelo) {
    result.aparelhos = [{ ...result.aparelho }];
  } else {
    result.aparelhos = [];
  }

  // Sanitização de Data da Venda / Compra / Entrada (evitando data de nascimento ou anos remotos)
  const nascNorm = (result.cliente?.dataNascimento || '').replace(/\D/g, '');
  const dataExplicitaFormulario = extrairDataFormularioTexto(trimmedText);

  if (dataExplicitaFormulario) {
    result.dataVenda = dataExplicitaFormulario;
    result.dataVendaInformada = true;
  } else if (result.dataVenda) {
    const dataVendaLimpa = String(result.dataVenda).replace(/\D/g, '');
    const normalizada = parseDataFlexivelBr(result.dataVenda);
    if (!normalizada || (nascNorm && dataVendaLimpa === nascNorm)) {
      result.dataVenda = null;
      result.dataVendaInformada = false;
    } else {
      result.dataVenda = normalizada;
      result.dataVendaInformada = true;
    }
  }

  if (!result.dataVenda) {
    result.dataVenda = obterDataAtualBrasiliaIso();
    result.dataVendaInformada = false;
  }

  // Fallback para pedidos informais sem cabeçalho de formulário (ex: nome na 1ª linha + CPF + "Pagamento no Pix R$6800,00" + linhas de troca + "Comprou ...")
  const temSinalDePedidoParaNomeSolto = Boolean(
    result.aparelho?.modelo ||
      result.valorTotal ||
      result.cliente.cpf ||
      result.cliente.telefone ||
      result.cliente.email ||
      /\bcomprou\b/i.test(trimmedText)
  );
  if (!result.cliente.nome && temSinalDePedidoParaNomeSolto) {
    const primeiraLinhaNome = linhasTexto
      .map((l) => l.trim())
      .find(
        (l) =>
          l.length >= 5 &&
          l.length <= 60 &&
          /^[A-Za-zÀ-ÖØ-öø-ÿ]{2,}(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ]{1,}){1,5}$/.test(l) &&
          !/^(?:Para\s+finalizar|Dados\s+pessoais|Endere[cç]o|Forma\s+de\s+pagamento|Pagamento|Comprou|Entrega|Modelo)/i.test(l)
      );
    if (primeiraLinhaNome) {
      result.cliente.nome = primeiraLinhaNome;
    }
  }

  if (!result.cliente.cpf && /\bcomprou\b/i.test(trimmedText)) {
    const cpfSolto = linhasTexto
      .map((l) => l.trim())
      .find((l) => /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(l));
    if (cpfSolto) {
      result.cliente.cpf = cpfSolto;
    }
  }

  if (!result.isUpgrade && /\bcomprou\b/i.test(trimmedText)) {
    const trocasSoltas: ParsedTradeIn[] = [];
    for (const linRaw of linhasTexto) {
      const l = linRaw.trim();
      if (!l || /^\s*(?:pagamento|pix|cart[aã]o|dinheiro|valor|comprou|rua|av|cep)/i.test(l)) continue;
      const mVal = l.match(/R\$\s*([0-9.,]+)/i) || l.match(/\b([0-9][0-9.,]*)\s*\$(?!\w)/);
      if (!mVal) continue;
      if (!/\b(?:iphone|ipad|macbook|galaxy|samsung|xiaomi|redmi|poco|motorola|1[1-9]\b|xr\b|xs\b)/i.test(l)) continue;
      const rawV = mVal[1].trim();
      const valNum = rawV.includes(',')
        ? parseFloat(rawV.replace(/\./g, '').replace(',', '.'))
        : parseFloat(rawV.replace(/\./g, ''));
      const capM = l.match(/\b(\d+\s*(?:GB|TB|G))\b/i);
      const batM = l.match(/\b(100|[5-9]\d)\s*%/);
      const modLimpo = l
        .replace(/R\$\s*[0-9.,]+/gi, '')
        .replace(/\b[0-9][0-9.,]*\s*\$(?!\w)/g, '')
        .replace(/\b(\d+\s*(?:GB|TB|G))\b/gi, '')
        .replace(/\b(100|[5-9]\d)\s*%/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (modLimpo && valNum > 0) {
        const modeloNorm = normalizarNomeModelo(modLimpo);
        trocasSoltas.push({
          marca: inferirMarcaPorModelo(modeloNorm, 'Apple'),
          modelo: modeloNorm,
          capacidade: capM ? capM[1].replace(/\s+/g, '').toUpperCase().replace(/(\d+)G$/i, '$1GB') : '',
          cor: extrairCorDeTexto(l) || '',
          imei: null,
          bateria: batM ? parseInt(batM[1], 10) : null,
          valor: valNum,
          condicao: 'seminovo',
          observacoes: 'Recebido como troca (upgrade) no pedido',
        });
      }
    }
    if (trocasSoltas.length > 0) {
      result.isUpgrade = true;
      result.tradeIns = trocasSoltas;
      const somaTrocas = trocasSoltas.reduce((acc, tr) => acc + Number(tr.valor || 0), 0);
      result.tradeIn = {
        ...trocasSoltas[0],
        modelo:
          trocasSoltas.length > 1
            ? trocasSoltas.map((tr) => [tr.modelo, tr.capacidade].filter(Boolean).join(' ').trim()).join(' + ')
            : trocasSoltas[0].modelo,
        valor: somaTrocas,
      };
      const mPgto = trimmedText.match(/pagamento\s+(?:no|em|via)\s+(pix|dinheiro|cart[aã]o(?:\s+de\s+(?:cr[eé]dito|d[eé]bito))?)\s*R?\$?\s*([0-9.,]+)/i);
      if (mPgto) {
        const tipo = mPgto[1].toLowerCase();
        if (tipo.includes('pix')) result.formaPagamento = 'pix';
        else if (tipo.includes('cr')) result.formaPagamento = 'cartao_credito';
        else if (tipo.includes('d')) result.formaPagamento = 'cartao_debito';
        else if (tipo.includes('dinheiro')) result.formaPagamento = 'dinheiro';
        const rawP = mPgto[2].trim();
        const valPgto = rawP.includes(',')
          ? parseFloat(rawP.replace(/\./g, '').replace(',', '.'))
          : parseFloat(rawP.replace(/\./g, ''));
        if ((!result.valorTotal || Math.abs(result.valorTotal - valPgto) < 0.01) && valPgto > 0) {
          result.valorTotal = valPgto + somaTrocas;
        }
      }
    }
  }

  return result;
}

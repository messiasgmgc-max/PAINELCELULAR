/**
 * Saída de atacado pela foto no grupo de atacado do WhatsApp.
 *
 * Como o grupo funciona: o vendedor posta a foto do que o lojista levou (caixa com a
 * etiqueta, adesivo "17PM 256 / 5953", capa, carregador) e escreve na legenda o nome do
 * lojista, às vezes com o preço ("CL", "Gabriel GR", "CL 7k"). Cada post vira uma saída
 * aberta: o aparelho sai do estoque na hora e o preço é acertado depois no painel.
 *
 * Aqui ficam só as regras (sem banco): o que a foto mostra, qual aparelho do estoque é,
 * e os textos que o bot manda quando algo não bate.
 */
import { estaNoEstoque, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';

export type CategoriaFoto = 'aparelho' | 'acessorio' | 'perfume' | 'outro';

export interface ItemFotoSaida {
  categoria: CategoriaFoto;
  descricao: string;
  quantidade: number;
}

export interface LeituraFotoSaida {
  categoria: CategoriaFoto;
  /** O que aparece na foto, em poucas palavras ("Capa de silicone iPhone 14 Pro branca"). */
  descricao: string;
  imei: string | null;
  modelo: string | null;
  capacidade: string | null;
  cor: string | null;
  /** Preenchido quando a foto contém 2+ itens distintos (ex: capinha + película na mesma mão). */
  itens?: ItemFotoSaida[];
}

function texto(valor: unknown): string | null {
  const limpo = String(valor ?? '').replace(/\s+/g, ' ').trim();
  return limpo && !/^(?:null|undefined|n\/?a|-)$/i.test(limpo) ? limpo : null;
}

function digitos(valor: unknown): string {
  return String(valor ?? '').replace(/\D/g, '');
}

/** IMEI aceito: final de 4 a 6 dígitos (adesivo da loja) ou completo (14 a 16). */
export function imeiValido(valor: unknown): string | null {
  const d = digitos(valor);
  return (d.length >= 4 && d.length <= 6) || (d.length >= 14 && d.length <= 16) ? d : null;
}

function normalizarCategoriaItem(raw: unknown): CategoriaFoto {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.startsWith('perf')) return 'perfume';
  if (s.startsWith('acess')) return 'acessorio';
  if (s === 'aparelho') return 'aparelho';
  return 'outro';
}

function extrairItensMultiplosDaFoto(vision: Record<string, unknown>): ItemFotoSaida[] | undefined {
  const rawList = Array.isArray(vision.itens_foto) ? vision.itens_foto : [];
  if (rawList.length === 0) return undefined;

  const itens: ItemFotoSaida[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const desc = texto(r.descricao_item ?? r.descricao);
    if (!desc) continue;
    const qtdNum = Number(r.quantidade);
    const quantidade = Number.isFinite(qtdNum) && qtdNum >= 1 ? Math.min(20, Math.trunc(qtdNum)) : 1;
    itens.push({
      categoria: normalizarCategoriaItem(r.categoria_item ?? r.categoria ?? vision.categoria_item),
      descricao: desc,
      quantidade,
    });
  }

  const totalUnidades = itens.reduce((acc, it) => acc + it.quantidade, 0);
  return totalUnidades >= 2 ? itens : undefined;
}

/**
 * Junta o OCR da foto. A categoria do objeto tem precedência sobre números na embalagem.
 */
export function lerFotoDaSaida(vision: Record<string, unknown> | null | undefined): LeituraFotoSaida {
  const v = vision || {};
  const itensMultiplos = extrairItensMultiplosDaFoto(v);
  const bruta = normalizarCategoriaItem(v.categoria_item);
  const descricaoLida = texto(v.descricao_item) || texto(v.modelo) || '';
  const descricaoNormalizada = descricaoLida.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const evidenciaAcessorio = /^(?:(?:kit|caixa|embalagem) (?:de |com )?)?(?:capinha|capa|pelicula|carregador|fonte|cabo|fone|adaptador|suporte|case)\b/.test(descricaoNormalizada);
  const soAcessorios = itensMultiplos?.every(item => item.categoria === 'acessorio');

  if (bruta.startsWith('perf')) {
    const descricao =
      texto(v.descricao_item) ||
      (itensMultiplos ? itensMultiplos.map((i) => i.descricao).join(' + ') : '') ||
      [texto(v.modelo), texto(v.capacidade)].filter(Boolean).join(' ');
    return {
      categoria: 'perfume',
      descricao,
      imei: null,
      modelo: null,
      capacidade: null,
      cor: null,
      ...(itensMultiplos ? { itens: itensMultiplos } : {}),
    };
  }

  const imei = imeiValido(v.imei);
  const modelo = texto(v.modelo);
  const capacidade = texto(v.capacidade);
  const cor = texto(v.cor);

  let categoria: CategoriaFoto;
  if (bruta === 'acessorio' || soAcessorios || evidenciaAcessorio) categoria = 'acessorio';
  else if (imei) categoria = 'aparelho';
  else if (bruta === 'aparelho' || modelo) categoria = 'aparelho';
  else if (itensMultiplos && itensMultiplos.length > 0) categoria = itensMultiplos[0].categoria;
  else categoria = 'outro';

  const descricao =
    texto(v.descricao_item) ||
    (itensMultiplos ? itensMultiplos.map((i) => i.descricao).join(' + ') : '') ||
    [modelo, capacidade, cor].filter(Boolean).join(' ');

  return {
    categoria,
    descricao,
    imei: categoria === 'aparelho' ? imei : null,
    modelo: categoria === 'aparelho' ? modelo : null,
    capacidade: categoria === 'aparelho' ? capacidade : null,
    cor: categoria === 'aparelho' ? cor : null,
    ...(itensMultiplos ? { itens: itensMultiplos } : {}),
  };
}

export interface AparelhoCandidato extends EstadoCicloAparelho {
  id: string;
  imei?: string | null;
  modelo?: string | null;
  capacidade?: string | null;
  cor?: string | null;
  cliente?: string | null;
  data_saida?: string | null;
}

export type LocalizacaoAparelho<A extends AparelhoCandidato = AparelhoCandidato> =
  | { status: 'no_estoque'; aparelho: A }
  | { status: 'fora_do_estoque'; aparelho: A }
  | { status: 'ambiguo'; candidatos: A[] }
  | { status: 'nao_encontrado' }
  | { status: 'sem_imei' };

function modeloComparavel(m: unknown): string {
  return String(m ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\b(apple|samsung|xiaomi|motorola)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Acha o aparelho do estoque pelo IMEI da foto. Só pelo IMEI: um "iPhone 14 Pro" lido na
 * embalagem de uma capa não pode tirar do estoque um iPhone 14 Pro qualquer.
 */
export function localizarAparelhoPeloImei<A extends AparelhoCandidato>(
  candidatos: A[],
  imei: string | null | undefined,
  modelo?: string | null
): LocalizacaoAparelho<A> {
  const alvo = imeiValido(imei);
  if (!alvo) return { status: 'sem_imei' };

  let iguais = candidatos.filter((a) => {
    const cad = digitos(a.imei);
    if (cad.length < 4) return false;
    if (alvo.length >= 14 && cad.length >= 14) return cad === alvo;
    return cad.endsWith(alvo) || alvo.endsWith(cad);
  });

  // Dois aparelhos com o mesmo final: o modelo da foto desempata.
  if (iguais.length > 1 && modelo) {
    const m = modeloComparavel(modelo);
    const doModelo = iguais.filter((a) => {
      const c = modeloComparavel(a.modelo);
      return Boolean(c) && (c === m || c.includes(m) || m.includes(c));
    });
    if (doModelo.length > 0) iguais = doModelo;
  }

  const disponiveis = iguais.filter((a) => estaNoEstoque(a));
  if (disponiveis.length === 1) return { status: 'no_estoque', aparelho: disponiveis[0] };
  if (disponiveis.length > 1) return { status: 'ambiguo', candidatos: disponiveis };
  if (iguais.length > 0) {
    const maisRecente = [...iguais].sort((a, b) => String(b.data_saida || '').localeCompare(String(a.data_saida || '')))[0];
    return { status: 'fora_do_estoque', aparelho: maisRecente };
  }
  return { status: 'nao_encontrado' };
}

export interface PerfumeCandidato extends EstadoCicloAparelho {
  id: string;
  marca?: string | null;
  modelo?: string | null;
  capacidade?: string | null;
  quantidade?: number | null;
}

export type LocalizacaoPerfume<P extends PerfumeCandidato = PerfumeCandidato> =
  | { status: 'no_estoque'; perfume: P }
  | { status: 'lote'; perfume: P }
  | { status: 'ambiguo'; candidatos: P[] }
  | { status: 'nao_encontrado' };

/** Palavras que não dizem qual é o perfume (tipo, gênero, embalagem, "perfume"). */
const PALAVRAS_GENERICAS_PERFUME = new Set([
  'perfume', 'perfumes', 'eau', 'de', 'du', 'la', 'le', 'parfum', 'toilette', 'cologne', 'edp', 'edt', 'edc',
  'spray', 'vaporisateur', 'vaporizador', 'natural', 'masculino', 'feminino', 'unissex', 'unisex', 'men', 'man',
  'homme', 'women', 'woman', 'femme', 'for', 'pour', 'the', 'by', 'ml', 'original', 'importado', 'lacrado', 'novo',
  'fragrance', 'fragrancia', 'tester', 'caixa', 'frasco',
]);

function semAcento(t: unknown): string {
  return String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function tamanhoMl(t: unknown): number | null {
  const m = semAcento(t).match(/(\d{1,4})\s*ml\b/);
  return m ? Number(m[1]) : null;
}

/** Palavras que dizem qual é o perfume: sem tamanho ("100ml", "3.4 fl oz") e sem as genéricas. */
function palavrasDoPerfume(t: unknown): Set<string> {
  const limpo = semAcento(t)
    .replace(/\d{1,4}\s*ml\b/g, ' ')
    .replace(/\d+(?:[.,]\d+)?\s*(?:fl\.?\s*)?oz\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ');
  return new Set(limpo.split(' ').filter((p) => p && !PALAVRAS_GENERICAS_PERFUME.has(p)));
}

function mesmasPalavras(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((p) => b.has(p));
}

/**
 * Acha o perfume da foto no estoque pelo nome: as palavras do nome cadastrado (marca +
 * fragrância) têm de ser as mesmas da foto, e o tamanho em ml, se os dois tiverem, também.
 * Na dúvida não acha: a saída é anotada sem mexer no estoque, nunca tira o perfume errado
 * ("Khamrah Qahwa" na foto não tira um "Khamrah" do estoque).
 */
export function localizarPerfumeNoEstoque<P extends PerfumeCandidato>(candidatos: P[], descricaoDaFoto: string): LocalizacaoPerfume<P> {
  const naFoto = palavrasDoPerfume(descricaoDaFoto);
  const mlFoto = tamanhoMl(descricaoDaFoto);
  if (naFoto.size === 0) return { status: 'nao_encontrado' };

  const mlDo = (p: P) => tamanhoMl(`${p.capacidade || ''} ${p.modelo || ''}`);
  const iguais = candidatos.filter((p) => {
    if (!estaNoEstoque(p)) return false;
    const mlEstoque = mlDo(p);
    return mesmasPalavras(palavrasDoPerfume(`${p.marca || ''} ${p.modelo || ''}`), naFoto) && !(mlFoto && mlEstoque && mlFoto !== mlEstoque);
  });
  // Com o tamanho na foto, quem tem o mesmo tamanho cadastrado vem antes de quem não tem tamanho.
  const comTamanho = mlFoto ? iguais.filter((p) => mlDo(p) === mlFoto) : [];
  const melhor = comTamanho.length > 0 ? comTamanho : iguais;

  if (melhor.length === 0) return { status: 'nao_encontrado' };
  // Unidades iguais cadastradas uma a uma (dois Khamrah 100ml) são a mesma coisa; tamanhos diferentes não.
  if (new Set(melhor.map((p) => mlDo(p) ?? '')).size > 1) return { status: 'ambiguo', candidatos: melhor };
  const achado = melhor.find((p) => Math.floor(Number(p.quantidade) || 0) <= 1) || melhor[0];
  return Math.floor(Number(achado.quantidade) || 0) > 1 ? { status: 'lote', perfume: achado } : { status: 'no_estoque', perfume: achado };
}

export function descricaoCurta(a: { modelo?: string | null; capacidade?: string | null; cor?: string | null }): string {
  return [a.modelo, a.capacidade, a.cor].map((p) => String(p || '').trim()).filter(Boolean).join(' ') || 'Aparelho';
}

function dataBr(iso: unknown): string {
  const d = new Date(String(iso || ''));
  if (Number.isNaN(d.getTime())) return '';
  const local = new Date(d.getTime() - 3 * 60 * 60 * 1000).toISOString();
  return `${local.slice(8, 10)}/${local.slice(5, 7)}`;
}

function reais(valor: number): string {
  return `R$ ${valor.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/** Por que a foto não virou saída sozinha. */
export type MotivoPendencia = 'sem_imei' | 'nao_encontrado' | 'ambiguo' | 'nao_identificado';

/**
 * Mensagem do bot no grupo quando a saída não pôde ser registrada sozinha. Ela fica
 * esperando: responder com o final do IMEI, reagir ✅ (anota sem estoque) ou ❌ (descarta).
 */
export function mensagemSaidaPendente(e: {
  lojista: string;
  preco: number;
  leitura: LeituraFotoSaida;
  motivo: MotivoPendencia;
  quantos?: number;
}): string {
  const naFoto = e.leitura.descricao || (e.leitura.categoria === 'acessorio' ? 'acessório' : 'não identifiquei');
  const imei = e.leitura.imei ? ` · final ${e.leitura.imei.slice(-4)}` : '';
  const porque =
    e.motivo === 'nao_encontrado'
      ? `Não achei no estoque um aparelho com IMEI terminado em *${(e.leitura.imei || '').slice(-4)}*.`
      : e.motivo === 'ambiguo'
        ? `Tem ${e.quantos || 'mais de um'} aparelhos no estoque com IMEI terminado em *${(e.leitura.imei || '').slice(-4)}*.`
        : e.motivo === 'sem_imei'
          ? 'Não consegui ler o IMEI na foto.'
          : 'Não consegui identificar o produto na foto.';
  return [
    `⚠️ *Saída para ${e.lojista} ainda não registrada*`,
    `📷 Na foto: ${naFoto}${imei}${e.preco > 0 ? ` · ${reais(e.preco)}` : ''}`,
    porque,
    '',
    e.motivo === 'nao_identificado'
      ? 'Se for acessório, você pode confirmar abaixo para anotar a saída com a foto. Se for aparelho, responda com o IMEI.'
      : `💬 Responda esta mensagem com o IMEI${e.motivo === 'ambiguo' ? ' completo' : ' (ou o final, ex.: *imei 5953*)'}.`,
    '✅ Reaja com ✅ para anotar a saída sem tirar do estoque.',
    '❌ Reaja com ❌ para descartar.',
  ].join('\n');
}

/** O aparelho da foto já tinha saído e não está numa saída aberta: não registra de novo. */
export function mensagemJaSaiu(e: {
  lojista: string;
  aparelho: { modelo?: string | null; capacidade?: string | null; cor?: string | null; imei?: string | null; cliente?: string | null; data_saida?: string | null };
}): string {
  const quando = dataBr(e.aparelho.data_saida);
  const praQuem = e.aparelho.cliente ? ` para *${e.aparelho.cliente}*` : '';
  return [
    `⚠️ *Saída para ${e.lojista} não registrada*`,
    `📱 ${descricaoCurta(e.aparelho)}${e.aparelho.imei ? ` · IMEI ${e.aparelho.imei}` : ''}`,
    `Esse aparelho já tinha saído do estoque${praQuem}${quando ? ` em ${quando}` : ''}. Confira no painel.`,
  ].join('\n');
}

/** Confirmação curta, usada quando a pendência é resolvida pela resposta de alguém. */
export function mensagemSaidaResolvida(e: { numero: string; lojista: string; descricao: string; preco: number; semEstoque?: boolean }): string {
  return (
    `✅ *Saída #${e.numero} registrada para ${e.lojista}*\n` +
    `📦 ${e.descricao}${e.preco > 0 ? ` · ${reais(e.preco)}` : ' · preço a definir no painel'}` +
    (e.semEstoque ? '\n_Anotada sem tirar do estoque: dê a baixa no painel se precisar._' : '')
  );
}

/** Post no grupo de atacado de um número que não está na equipe: o que fazer para passar a registrar. */
export function mensagemNumeroForaDaEquipe(e: { lojista?: string | null; nome: string; telefone: string }): string {
  const lojista = String(e.lojista || '').trim();
  const numero = /^55\d{10,11}$/.test(e.telefone) ? ` (${e.telefone})` : '';
  return [
    `⚠️ *Não registrei ${lojista ? `a saída para ${lojista}` : 'esta foto'}*: o número de *${e.nome || 'quem postou'}*${numero} não está na equipe da loja.`,
    'Cadastre em Configurações → Equipe. Se a pessoa usa o WhatsApp pessoal e o da loja, ponha o outro no campo *2º WhatsApp*.',
    'Os posts marcados com ⚠️ não foram registrados: depois do cadastro, mande de novo.',
  ].join('\n');
}

function normalizarNome(nome: string): string {
  return nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
}

/** "cl" vira "CL" quando o lojista já está cadastrado assim; senão fica como foi escrito. */
export function nomeCadastradoDoLojista(digitado: string, cadastrados: Array<string | null | undefined>): string {
  const alvo = normalizarNome(digitado);
  const achado = cadastrados.map((n) => String(n || '').trim()).find((n) => n && normalizarNome(n) === alvo);
  return achado || digitado.replace(/\s+/g, ' ').trim();
}

/** Nome do grupo é de atacado ("ATACADO - Saídas", "Atacado Lucas"). */
export function ehNomeDeGrupoDeAtacado(nome: string | null | undefined): boolean {
  return /\batacado\b/i.test(String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, ''));
}

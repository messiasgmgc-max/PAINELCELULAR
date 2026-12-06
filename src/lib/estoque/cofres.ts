import { estaNoEstoque, type EstadoCicloAparelho } from './ciclo';

/**
 * Cofres do estoque: os lugares físicos onde as unidades ficam guardadas.
 * Aqui ficam só as contas e as regras; quem fala com o banco é a tela.
 */

export interface Cofre {
  id: string;
  loja_id?: string;
  nome: string;
  descricao?: string | null;
  ordem?: number | null;
  ativo?: boolean | null;
  /** Regra do cofre: guarda iPhones da linha `iphone_de` até a `iphone_ate` (vazio = sem limite). */
  iphone_de?: number | null;
  iphone_ate?: number | null;
}

export interface UnidadeNoCofre extends EstadoCicloAparelho {
  id: string;
  cofre_id?: string | null;
  marca?: string | null;
  modelo?: string | null;
  capacidade?: string | null;
  cor?: string | null;
  imei?: string | null;
  numeroSerie?: string | null;
  codigo?: string | null;
  categoria?: string | null;
  quantidade?: number | null;
  custo?: number | null;
  preco?: number | null;
}

/** Identificador usado nas telas para "unidades que ainda não estão em nenhum cofre". */
export const SEM_COFRE = 'sem-cofre';

function numero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function unidades(a: UnidadeNoCofre): number {
  return Math.max(1, Math.floor(numero(a.quantidade)) || 1);
}

function digitos(valor: unknown): string {
  return String(valor ?? '').replace(/\D/g, '');
}

/**
 * Linha (geração) de um iPhone: "iPhone 13 Pro Max" = 13. X, XR e XS contam como 10 e o SE
 * como 8, a linha de que ele deriva. Não é iPhone = null.
 */
export function linhaDoIphone(modelo: unknown): number | null {
  const texto = String(modelo || '').toLowerCase();
  if (!texto.includes('iphone')) return null;
  const numero = /iphone\s*(\d{1,2})\b/.exec(texto);
  if (numero) return Number(numero[1]);
  if (/iphone\s*x/.test(texto)) return 10;
  return 8;
}

function temRegra(c: Cofre): boolean {
  return c.iphone_de != null || c.iphone_ate != null;
}

function cabeNaRegra(c: Cofre, linha: number): boolean {
  return (c.iphone_de == null || linha >= c.iphone_de) && (c.iphone_ate == null || linha <= c.iphone_ate);
}

/** Texto da regra de um cofre, para mostrar na tela; '' quando ele não tem regra. */
export function regraDoCofre(c: Cofre): string {
  if (c.iphone_de != null && c.iphone_ate != null) return `iPhone ${c.iphone_de} ao ${c.iphone_ate}`;
  if (c.iphone_ate != null) return `iPhone até a linha ${c.iphone_ate}`;
  if (c.iphone_de != null) return `iPhone da linha ${c.iphone_de} para cima`;
  return '';
}

/**
 * Regra digitada pelo lojista ("da linha" / "até a linha"), pronta para gravar. Os dois campos
 * vazios = cofre sem regra: guarda qualquer coisa e nada é apontado como fora do lugar.
 */
export function validarRegraCofre(
  de: string,
  ate: string
): { ok: true; iphone_de: number | null; iphone_ate: number | null } | { ok: false; erro: string } {
  const ler = (texto: string): number | null | 'erro' => {
    const limpo = String(texto ?? '').trim();
    if (!limpo) return null;
    if (!/^\d{1,2}$/.test(limpo) || Number(limpo) < 1) return 'erro';
    return Number(limpo);
  };
  const iphone_de = ler(de);
  const iphone_ate = ler(ate);
  if (iphone_de === 'erro' || iphone_ate === 'erro') return { ok: false, erro: 'Na regra, use só o número da linha do iPhone (ex.: 13). Deixe vazio para não ter regra.' };
  if (iphone_de != null && iphone_ate != null && iphone_de > iphone_ate) return { ok: false, erro: 'Na regra, a primeira linha não pode ser maior que a última.' };
  return { ok: true, iphone_de, iphone_ate };
}

/**
 * Cofre onde a unidade deveria estar pela regra das linhas de iPhone. null quando ela não é
 * iPhone, é acessório, ou nenhum cofre ativo tem regra que a cubra.
 */
export function cofreEsperado(a: Pick<UnidadeNoCofre, 'modelo' | 'categoria'>, cofres: Cofre[]): Cofre | null {
  if (a.categoria && a.categoria !== 'aparelho') return null;
  const linha = linhaDoIphone(a.modelo);
  if (linha === null) return null;
  return cofres.find((c) => c.ativo !== false && temRegra(c) && cabeNaRegra(c, linha)) || null;
}

/** A unidade está guardada num cofre diferente do que a regra manda? Sem cofre não conta. */
export function foraDoLugar(a: UnidadeNoCofre, cofres: Cofre[]): Cofre | null {
  const esperado = cofreEsperado(a, cofres);
  if (!esperado || !a.cofre_id || a.cofre_id === esperado.id) return null;
  return esperado;
}

/** Cofre em que a unidade está. Cofre apagado ou desconhecido conta como "sem cofre". */
export function cofreDaUnidade(a: Pick<UnidadeNoCofre, 'cofre_id'>, cofres: Cofre[]): string {
  return a.cofre_id && cofres.some((c) => c.id === a.cofre_id) ? a.cofre_id : SEM_COFRE;
}

export function unidadesDoCofre<T extends UnidadeNoCofre>(aparelhos: T[], cofres: Cofre[], cofreId: string): T[] {
  return aparelhos.filter((a) => estaNoEstoque(a) && cofreDaUnidade(a, cofres) === cofreId);
}

export interface ResumoCofre {
  id: string;
  nome: string;
  ativo: boolean;
  /** Registros do estoque (um celular ou um lote de acessórios). */
  itens: number;
  /** Unidades físicas: lote de 10 capinhas conta 10. */
  unidades: number;
  custo: number;
  venda: number;
  /** iPhones que, pela regra, deveriam estar em outro cofre. */
  foraDoLugar: number;
  regra: string;
}

/**
 * Quanto há em cada cofre. Cofres ativos primeiro, na ordem da loja; "Sem cofre"
 * aparece no fim e só quando tem unidade.
 */
export function resumoPorCofre(cofres: Cofre[], aparelhos: UnidadeNoCofre[]): ResumoCofre[] {
  const linhas = new Map<string, ResumoCofre>();
  const ordenados = [...cofres].sort(
    (a, b) => numero(a.ordem) - numero(b.ordem) || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true, sensitivity: 'base' })
  );
  for (const c of ordenados) linhas.set(c.id, { id: c.id, nome: c.nome, ativo: c.ativo !== false, itens: 0, unidades: 0, custo: 0, venda: 0, foraDoLugar: 0, regra: regraDoCofre(c) });
  const semCofre: ResumoCofre = { id: SEM_COFRE, nome: 'Sem cofre', ativo: true, itens: 0, unidades: 0, custo: 0, venda: 0, foraDoLugar: 0, regra: '' };

  for (const a of aparelhos) {
    if (!estaNoEstoque(a)) continue;
    const linha = linhas.get(cofreDaUnidade(a, cofres)) || semCofre;
    const qtd = unidades(a);
    linha.itens += 1;
    linha.unidades += qtd;
    linha.custo += numero(a.custo) * qtd;
    linha.venda += numero(a.preco) * qtd;
    if (foraDoLugar(a, cofres)) linha.foraDoLugar += 1;
  }

  const lista = [...linhas.values()].filter((l) => l.ativo || l.itens > 0);
  if (semCofre.itens > 0) lista.push(semCofre);
  return lista.map((l) => ({ ...l, custo: Math.round(l.custo * 100) / 100, venda: Math.round(l.venda * 100) / 100 }));
}

/** Nome pronto para gravar, ou a mensagem do que está errado. */
export function validarNomeCofre(nome: string, cofres: Cofre[], idAtual?: string): { ok: true; nome: string } | { ok: false; erro: string } {
  const limpo = String(nome || '').replace(/\s+/g, ' ').trim();
  if (limpo.length < 2) return { ok: false, erro: 'Dê um nome ao cofre (ex.: Cofre 1, Vitrine).' };
  if (limpo.length > 40) return { ok: false, erro: 'Nome muito longo: use até 40 letras.' };
  if (limpo.toLowerCase() === 'sem cofre') return { ok: false, erro: 'Esse nome é usado pelo sistema. Escolha outro.' };
  const repetido = cofres.some((c) => c.id !== idAtual && c.nome.trim().toLowerCase() === limpo.toLowerCase());
  if (repetido) return { ok: false, erro: 'Já existe um cofre com esse nome.' };
  return { ok: true, nome: limpo };
}

export type LeituraTransferencia<T> =
  | { tipo: 'achou'; unidade: T }
  | { tipo: 'varios'; candidatos: T[] }
  | { tipo: 'nao_achou' };

/**
 * Unidade que um código lido ou digitado indica: IMEI ou número de série inteiro,
 * código da etiqueta, ou os últimos dígitos do IMEI (4 ou mais). Só olha o que está no estoque.
 */
export function acharUnidadePorCodigo<T extends UnidadeNoCofre>(aparelhos: T[], lido: string): LeituraTransferencia<T> {
  const texto = String(lido || '').trim().toLowerCase();
  const numeros = digitos(lido);
  if (!texto) return { tipo: 'nao_achou' };
  const noEstoque = aparelhos.filter((a) => estaNoEstoque(a));

  const exatos = noEstoque.filter(
    (a) =>
      (numeros.length >= 6 && (digitos(a.imei) === numeros || digitos(a.codigo) === numeros)) ||
      String(a.numeroSerie || '').trim().toLowerCase() === texto ||
      String(a.imei || '').trim().toLowerCase() === texto
  );
  if (exatos.length === 1) return { tipo: 'achou', unidade: exatos[0] };
  if (exatos.length > 1) return { tipo: 'varios', candidatos: exatos };

  if (numeros.length >= 4 && numeros === texto) {
    const porFinal = noEstoque.filter((a) => digitos(a.imei).endsWith(numeros) || digitos(a.codigo).endsWith(numeros));
    if (porFinal.length === 1) return { tipo: 'achou', unidade: porFinal[0] };
    if (porFinal.length > 1) return { tipo: 'varios', candidatos: porFinal };
  }
  return { tipo: 'nao_achou' };
}

export interface PlanoTransferencia {
  /** Ids que mudam de cofre. */
  mover: string[];
  jaNoDestino: number;
  foraDoEstoque: number;
  unidades: number;
}

/** O que a transferência vai fazer de fato: quem já está no destino ou saiu do estoque fica de fora. */
export function planejarTransferencia(selecionados: UnidadeNoCofre[], cofres: Cofre[], destinoId: string): PlanoTransferencia {
  const plano: PlanoTransferencia = { mover: [], jaNoDestino: 0, foraDoEstoque: 0, unidades: 0 };
  const vistos = new Set<string>();
  for (const a of selecionados) {
    if (vistos.has(a.id)) continue;
    vistos.add(a.id);
    if (!estaNoEstoque(a)) plano.foraDoEstoque += 1;
    else if (cofreDaUnidade(a, cofres) === destinoId) plano.jaNoDestino += 1;
    else {
      plano.mover.push(a.id);
      plano.unidades += unidades(a);
    }
  }
  return plano;
}

/** Valor gravado em aparelhos.cofre_id para um destino escolhido na tela. */
export function cofreIdParaGravar(destinoId: string): string | null {
  return destinoId === SEM_COFRE ? null : destinoId;
}

export function nomeDoCofre(cofres: Cofre[], id: string | null | undefined): string {
  return cofres.find((c) => c.id === id)?.nome || 'Sem cofre';
}

export function descricaoDaUnidade(a: UnidadeNoCofre): string {
  const texto = [a.modelo, a.capacidade, a.cor].map((p) => String(p || '').trim()).filter(Boolean).join(' ');
  return texto || 'Produto';
}

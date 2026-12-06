/**
 * Quem fica como vendedor nas vendas lançadas pelo bot do WhatsApp.
 *
 * Ordem:
 *   1. o vendedor escrito no formulário, casado com a aba Equipe ("Edgar" → "Edgard Willardy");
 *   2. o vendedor padrão escolhido em Configurações;
 *   3. quem mandou a mensagem (como era antes).
 *
 * O padrão fica em lojas.configuracoes.vendedor_bot = { nome }.
 */

export const CHAVE_VENDEDOR_BOT = 'vendedor_bot';
const LIMITE_NOME = 80;

function comoObjeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};
}

/** Vendedor padrão salvo na loja ('' = quem mandou a mensagem). */
export function lerVendedorPadraoBot(configuracoes: unknown): string {
  const nome = comoObjeto(comoObjeto(configuracoes)[CHAVE_VENDEDOR_BOT]).nome;
  return typeof nome === 'string' ? nome.trim().slice(0, LIMITE_NOME) : '';
}

/** `configuracoes` com o padrão novo, preservando as demais chaves. */
export function salvarVendedorPadraoBot(configuracoes: unknown, nome: string): Record<string, unknown> {
  return { ...comoObjeto(configuracoes), [CHAVE_VENDEDOR_BOT]: { nome: String(nome || '').trim().slice(0, LIMITE_NOME) } };
}

function palavras(nome: string): string[] {
  return String(nome || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** "edgar" casa com "edgard" e "gui" com "guilherme"; pedaços de 1 ou 2 letras só casam por igualdade. */
function palavraCasa(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 3) return false;
  return a.startsWith(b) || b.startsWith(a);
}

/**
 * Nome da Equipe que corresponde ao que foi escrito no formulário, ou null se
 * ninguém casar ou se mais de uma pessoa casar igualmente (não chuta).
 */
export function acharNaEquipe(escrito: string, equipe: string[]): string | null {
  const alvo = palavras(escrito);
  if (alvo.length === 0) return null;
  const nomes = Array.from(new Set(equipe.map((n) => String(n || '').trim()).filter(Boolean)));

  const iguais = nomes.filter((n) => palavras(n).join(' ') === alvo.join(' '));
  if (iguais.length === 1) return iguais[0];

  const candidatos = nomes.filter((n) => {
    const partes = palavras(n);
    return alvo.every((a) => partes.some((p) => palavraCasa(a, p)));
  });
  if (candidatos.length === 1) return candidatos[0];
  if (candidatos.length > 1) {
    const primeiroNomeIgual = candidatos.filter((n) => palavras(n)[0] === alvo[0]);
    if (primeiroNomeIgual.length === 1) return primeiroNomeIgual[0];
  }
  return null;
}

export function escolherVendedorBot(e: { formulario?: string | null; padrao?: string | null; remetente?: string | null; equipe: string[] }): string {
  const formulario = String(e.formulario || '').trim();
  // Nome do formulário que não está na Equipe fica como foi escrito: a informação não se perde.
  if (formulario) return acharNaEquipe(formulario, e.equipe) || formulario.slice(0, LIMITE_NOME);
  const padrao = String(e.padrao || '').trim();
  if (padrao) return padrao;
  return String(e.remetente || '').trim();
}

interface ClienteBanco {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(tabela: string): any;
}

/**
 * Resolve o vendedor de uma venda do bot consultando a loja. Nunca falha: se a
 * consulta der erro, a venda sai com quem mandou a mensagem, como antes.
 */
export async function vendedorDaVendaBot(
  supabase: ClienteBanco,
  lojaId: string | null | undefined,
  e: { formulario?: string | null; remetente: string }
): Promise<string> {
  const formulario = String(e.formulario || '').trim();
  if (!lojaId) return formulario || e.remetente;
  try {
    let equipe: string[] = [];
    let padrao = '';
    if (formulario) {
      const { data } = await supabase.from('tecnicos').select('nome').eq('loja_id', lojaId);
      equipe = Array.isArray(data) ? data.map((t: { nome?: string }) => String(t?.nome || '')) : [];
    } else {
      const { data } = await supabase.from('lojas').select('configuracoes').eq('id', lojaId).maybeSingle();
      padrao = lerVendedorPadraoBot(data?.configuracoes);
    }
    return escolherVendedorBot({ formulario, padrao, remetente: e.remetente, equipe }) || e.remetente;
  } catch (erro) {
    console.warn('Não consegui resolver o vendedor da venda do bot:', erro);
    return formulario || e.remetente;
  }
}

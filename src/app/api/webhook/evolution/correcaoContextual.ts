type Campo = 'modelo' | 'cor' | 'email' | 'telefone';
export type CorrecaoContextual = { campo: Campo; valor: string };

export function analisarContatoNaMensagem(mensagem: string) {
  const emails = mensagem.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) || [];
  const telefones: string[] = [];
  const texto = mensagem.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, 'CONTATO_EMAIL')
    .replace(/(?<!\d)(?:\+?55[ -]?)?(?:\(\d{2}\)|\d{2})[ -]?9?\d{4}[ -]?\d{4}(?!\d)/g, (s) => {
      telefones.push(s.replace(/\D/g, ''));
      return 'CONTATO_FONE';
    })
    .replace(/\d{7,}/g, 'IDENTIFICADOR');
  return { texto, emails, telefones };
}

export function validarCorrecaoContextual(decisao: unknown, entrada: ReturnType<typeof analisarContatoNaMensagem>): CorrecaoContextual | null {
  if (!decisao || typeof decisao !== 'object') return null;
  const { acao, campo, valor } = decisao as Record<string, unknown>;
  if (acao !== 'corrigir' || typeof valor !== 'string') return null;
  if (campo === 'email' && valor === 'CONTATO_EMAIL' && entrada.emails.length === 1) return { campo, valor: entrada.emails[0] };
  if (campo === 'telefone' && valor === 'CONTATO_FONE' && entrada.telefones.length === 1) return { campo, valor: entrada.telefones[0] };
  if (campo !== 'modelo' && campo !== 'cor') return null;
  const literal = valor.trim();
  const trecho = entrada.texto.toLowerCase().indexOf(literal.toLowerCase());
  if (literal.length < 2 || literal.length > 90 || trecho < 0 || /CONTATO_|IDENTIFICADOR|https?:|[\r\n]/i.test(literal)) return null;
  return { campo, valor: entrada.texto.slice(trecho, trecho + literal.length) };
}

export async function interpretarCorrecaoContextual(mensagem: string, contexto: { modelo?: string; cor?: string; capacidade?: string }) {
  const url = process.env.N8N_POS_VENDA_URL;
  const token = process.env.N8N_NOTINHA_TOKEN;
  if (!url || !token) return null;
  const entrada = analisarContatoNaMensagem(mensagem.slice(0, 700));
  try {
    const r = await fetch(new URL('phonecenter-corrigir-notinha', url), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-phonecenter-token': token },
      body: JSON.stringify({ texto: entrada.texto, contexto }), cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(9500),
    });
    if (!r.ok) return null;
    return validarCorrecaoContextual(await r.json(), entrada);
  } catch {
    return null;
  }
}

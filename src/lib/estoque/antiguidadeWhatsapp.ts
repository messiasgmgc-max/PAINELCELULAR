import { estaNoEstoque, type EstadoCicloAparelho } from './ciclo';
import { bateriaParaLista, classificarTipoEstoque, getEmojiItem, removerIdentificadoresDeTexto } from './listaWhatsapp';

export function pediuEstoquePorAntiguidade(mensagem: string): boolean {
  const texto = mensagem.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return /\bestoque\b/.test(texto) && (
    /\bmais\s+tempo\b|\bmais\s+antig[oa]s?\b|\bestoque\s+parado\b/.test(texto)
  );
}

interface AparelhoComData extends EstadoCicloAparelho {
  modelo: string;
  capacidade?: string | null;
  cor?: string | null;
  categoria?: string | null;
  dataCadastro?: string | null;
}

const dataBrasilia = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });

function diaCivil(data: string): number {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : null;
  if (iso) return Date.parse(iso);
  const timestamp = Date.parse(data);
  if (!Number.isFinite(timestamp)) return NaN;
  const [dia, mes, ano] = dataBrasilia.format(timestamp).split('/').map(Number);
  return Date.UTC(ano, mes - 1, dia);
}

const FORA_CELULARES = /\b(?:ipad|tablet|macbook|notebook|watch|airpods?|pencil|playstation|ps[45]|xbox|nintendo)\b/i;

export function formatarEstoquePorAntiguidade(aparelhos: AparelhoComData[], nomeLoja: string, agora = new Date()): string {
  const hoje = diaCivil(agora.toISOString());
  const estoque = aparelhos.filter(item =>
    estaNoEstoque(item) &&
    ['lacrado', 'seminovo', 'danificado'].includes(classificarTipoEstoque(item)) &&
    !FORA_CELULARES.test(item.modelo)
  );
  const ranking = estoque
    .map(item => ({ item, entrada: diaCivil(item.dataCadastro || '') }))
    .filter(({ entrada }) => Number.isFinite(entrada) && entrada <= hoje)
    .sort((a, b) => a.entrada - b.entrada);
  const titulo = `🕒 *MAIS TEMPO EM ESTOQUE - ${nomeLoja.trim().toUpperCase()}*`;
  if (!estoque.length) return `${titulo}\n\nNenhum celular em estoque no momento.`;
  if (!ranking.length) return `${titulo}\n\nOs celulares em estoque estão sem data de entrada válida no cadastro.`;

  const linhas = ranking.slice(0, 10).map(({ item, entrada }) => {
    const dias = (hoje - entrada) / 86_400_000;
    const entradaFormatada = new Date(entrada).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
    const modelo = removerIdentificadoresDeTexto(item.modelo);
    const detalhes = [item.capacidade, item.cor].filter(Boolean)
      .map(valor => removerIdentificadoresDeTexto(String(valor).replace(/\s+/g, ' ')));
    const condicao = classificarTipoEstoque(item);
    detalhes.push(bateriaParaLista(item), condicao === 'lacrado' ? 'Lacrado' : condicao === 'danificado' ? 'Danificado' : 'Seminovo');
    return `${getEmojiItem(item)} *${modelo}* ${detalhes.filter(Boolean).join(' ')}\n   *${dias} ${dias === 1 ? 'dia' : 'dias'}* em estoque · entrada em ${entradaFormatada}`;
  });
  const semData = estoque.length - ranking.length;
  return [titulo, ...linhas,
    ...(ranking.length > linhas.length ? [`_Mostrando os ${linhas.length} mais antigos de ${ranking.length} com data de entrada._`] : []),
    ...(semData ? [`_Sem data de entrada válida: ${semData}._`] : []),
  ].join('\n\n');
}

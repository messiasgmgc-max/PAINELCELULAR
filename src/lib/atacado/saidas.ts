/**
 * Saída de atacado: o lojista leva o aparelho na hora e o preço pode vir depois.
 *
 *   aberta     saiu da loja; pode estar sem preço e sem foto
 *   fechada    o gestor pôs o preço: virou venda de atacado (venda_id)
 *   devolvida  tudo voltou ao estoque
 *
 * Aqui ficam só as contas e as regras; quem fala com o banco é a rota /api/atacado/saidas.
 */

export type SituacaoSaida = 'aberta' | 'fechada' | 'devolvida';

/** O mesmo que a venda usa para o item (vendaSimples): perfume e acessório não geram garantia. */
export type CategoriaItemSaida = 'aparelho' | 'acessorio' | 'perfume' | 'outro';

export interface ItemSaida {
  aparelhoId: string;
  descricao: string;
  imei: string;
  /** Custo unitário na hora da saída. */
  custo: number;
  /** Preço combinado; null enquanto o gestor não define. */
  preco: number | null;
  /** 'fora' = com o lojista; 'devolvido' = voltou ao estoque. */
  situacao: 'fora' | 'devolvido';
  devolvido_em?: string | null;
  devolvido_por?: string | null;
  /**
   * Item anotado sem vínculo com o estoque (acessório da foto do grupo, aparelho que o bot
   * não achou). Nesse caso `aparelhoId` é só a chave do item: nada sai nem volta ao estoque.
   */
  semEstoque?: boolean;
  categoria?: CategoriaItemSaida;
}

export interface FotoSaida {
  caminho: string;
  enviado_por: string;
  em: string;
}

/** Tudo o que aconteceu com a saída, com quem fez e quando (dia, hora e minuto). */
export interface EventoSaida {
  tipo: 'saida' | 'foto' | 'preco' | 'devolucao';
  por: string;
  em: string;
  detalhe: string;
}

export interface SaidaAtacado {
  id: string;
  loja_id: string;
  lojista_nome: string;
  lojista_telefone?: string | null;
  itens: ItemSaida[];
  fotos: FotoSaida[];
  eventos: EventoSaida[];
  situacao: SituacaoSaida;
  observacao?: string | null;
  criado_por_id?: string | null;
  criado_por_nome: string;
  created_at: string;
  venda_id?: string | null;
  fechada_em?: string | null;
  fechada_por?: string | null;
}

export interface AparelhoParaSaida {
  id: string;
  marca?: string | null;
  modelo?: string | null;
  capacidade?: string | null;
  cor?: string | null;
  imei?: string | null;
  custo?: number | null;
  preco_atacado?: number | null;
  quantidade?: number | null;
  categoria?: string | null;
}

function numero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function dinheiro(valor: unknown): number {
  return Math.round(numero(valor) * 100) / 100;
}

export function numeroDaSaida(id: string): string {
  return String(id || '').replace(/-/g, '').slice(-6).toUpperCase();
}

export function descricaoDoAparelho(a: AparelhoParaSaida): string {
  const modelo = String(a.modelo || '').trim();
  const marca = String(a.marca || '').trim();
  const comMarca = marca && !modelo.toLowerCase().includes(marca.toLowerCase()) ? `${marca} ${modelo}` : modelo;
  return [comMarca, a.capacidade, a.cor].map((p) => String(p || '').trim()).filter(Boolean).join(' ') || 'Aparelho';
}

/** Lote (película, capa com quantidade) não sai por aqui: a saída é de aparelho, um a um. */
export function ehLote(a: Pick<AparelhoParaSaida, 'quantidade'>): boolean {
  return Math.floor(numero(a.quantidade)) > 1;
}

function categoriaDoEstoque(valor: unknown): CategoriaItemSaida | null {
  const c = String(valor || '').toLowerCase();
  return c === 'acessorio' || c === 'perfume' || c === 'outro' ? c : null;
}

export function itemDaSaida(a: AparelhoParaSaida, preco?: number | null): ItemSaida {
  const combinado = dinheiro(preco);
  const categoria = categoriaDoEstoque(a.categoria);
  return {
    aparelhoId: a.id,
    descricao: descricaoDoAparelho(a),
    imei: String(a.imei || '').trim(),
    custo: dinheiro(a.custo),
    preco: combinado > 0 ? combinado : null,
    situacao: 'fora',
    ...(categoria ? { categoria } : {}),
  };
}

/** Item anotado na saída sem mexer no estoque (acessório, perfume que não está no estoque). */
export function itemAvulsoDaSaida(e: {
  descricao: string;
  preco?: number | null;
  imei?: string | null;
  categoria?: CategoriaItemSaida;
}): ItemSaida {
  const combinado = dinheiro(e.preco);
  return {
    aparelhoId: `avulso-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    descricao: String(e.descricao || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Item da foto',
    imei: String(e.imei || '').replace(/\D/g, ''),
    custo: 0,
    preco: combinado > 0 ? combinado : null,
    situacao: 'fora',
    semEstoque: true,
    categoria: e.categoria || 'acessorio',
  };
}

/** O item saiu do estoque de verdade (e volta para ele numa devolução). */
export function mexeNoEstoque(i: Pick<ItemSaida, 'semEstoque'>): boolean {
  return !i.semEstoque;
}

export function nomeDoLojista(nome: unknown): string {
  return String(nome ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function validarNovaSaida(e: { lojista: string; aparelhos: AparelhoParaSaida[]; avulsos?: number }): string | null {
  if (nomeDoLojista(e.lojista).length < 2) return 'Diga para qual lojista os aparelhos saíram.';
  if (e.aparelhos.length === 0 && !((e.avulsos || 0) > 0)) return 'Bipe ou escolha pelo menos um aparelho.';
  if (new Set(e.aparelhos.map((a) => a.id)).size !== e.aparelhos.length) return 'Tem aparelho repetido na lista.';
  const lote = e.aparelhos.find(ehLote);
  if (lote) return `${descricaoDoAparelho(lote)} é um lote com várias unidades. Lote sai pela venda em lote da aba Atacado.`;
  return null;
}

export interface ResumoSaida {
  fora: number;
  devolvidos: number;
  semPreco: number;
  /** Soma dos preços já definidos dos aparelhos que estão com o lojista. */
  total: number;
  custo: number;
}

export function resumoDaSaida(s: Pick<SaidaAtacado, 'itens'>): ResumoSaida {
  const fora = s.itens.filter((i) => i.situacao === 'fora');
  return {
    fora: fora.length,
    devolvidos: s.itens.length - fora.length,
    semPreco: fora.filter((i) => !(numero(i.preco) > 0)).length,
    total: dinheiro(fora.reduce((t, i) => t + numero(i.preco), 0)),
    custo: dinheiro(fora.reduce((t, i) => t + numero(i.custo), 0)),
  };
}

export type PendenciaSaida = 'sem_foto' | 'sem_preco' | 'parada';

export const ROTULO_PENDENCIA_SAIDA: Record<PendenciaSaida, string> = {
  sem_foto: 'Sem foto',
  sem_preco: 'Aguardando preço',
  parada: 'Parada há dias',
};

/** Dias sem o gestor fechar a saída a partir dos quais ela aparece como parada. */
export const DIAS_PARADA = 3;

export function pendenciasDaSaida(s: Pick<SaidaAtacado, 'itens' | 'fotos' | 'situacao' | 'created_at'>, agora: Date = new Date()): PendenciaSaida[] {
  if (s.situacao !== 'aberta') return [];
  const lista: PendenciaSaida[] = [];
  if (s.fotos.length === 0) lista.push('sem_foto');
  if (resumoDaSaida(s).semPreco > 0) lista.push('sem_preco');
  const dias = (agora.getTime() - new Date(s.created_at).getTime()) / 86400000;
  if (dias >= DIAS_PARADA) lista.push('parada');
  return lista;
}

/** Itens depois de devolver alguns aparelhos, e como fica a saída. */
export function devolverItens(
  s: Pick<SaidaAtacado, 'itens' | 'situacao'>,
  aparelhoIds: string[],
  por: string,
  em: string
): { itens: ItemSaida[]; situacao: SituacaoSaida; devolvidos: ItemSaida[] } {
  const alvo = new Set(aparelhoIds);
  const devolvidos: ItemSaida[] = [];
  const itens = s.itens.map((i) => {
    if (i.situacao !== 'fora' || !alvo.has(i.aparelhoId)) return i;
    const novo: ItemSaida = { ...i, situacao: 'devolvido', devolvido_em: em, devolvido_por: por };
    devolvidos.push(novo);
    return novo;
  });
  const situacao: SituacaoSaida = itens.some((i) => i.situacao === 'fora') ? s.situacao : 'devolvida';
  return { itens, situacao, devolvidos };
}

/** Preços digitados pelo gestor aplicados aos aparelhos que estão com o lojista. */
export function aplicarPrecos(itens: ItemSaida[], precos: Record<string, unknown>): ItemSaida[] {
  return itens.map((i) => {
    if (i.situacao !== 'fora' || !(i.aparelhoId in precos)) return i;
    const preco = dinheiro(precos[i.aparelhoId]);
    return { ...i, preco: preco > 0 ? preco : null };
  });
}

export interface PagamentoDoFechamento {
  /** 'fiado' = fica devendo (entra nos devedores do atacado). */
  metodo: string;
  /** Vencimento do fiado, AAAA-MM-DD. */
  vencimento?: string | null;
}

export function validarFechamento(s: Pick<SaidaAtacado, 'itens' | 'situacao'>): string | null {
  if (s.situacao !== 'aberta') return 'Essa saída já foi fechada.';
  const r = resumoDaSaida(s);
  if (r.fora === 0) return 'Não sobrou aparelho com o lojista nessa saída.';
  if (r.semPreco > 0) return `Falta o preço de ${r.semPreco} aparelho(s). Ponha o preço ou marque como devolvido.`;
  return null;
}

/**
 * Venda de atacado que nasce quando o gestor fecha a saída. A data é a da saída (foi quando o
 * aparelho foi vendido), não a do preço. Os aparelhos já estão fora do estoque.
 */
export function montarVendaDaSaida(
  s: SaidaAtacado,
  pagamento: PagamentoDoFechamento,
  vendedor: string
): { venda: Record<string, unknown>; aparelhoIds: string[] } {
  const fora = s.itens.filter((i) => i.situacao === 'fora');
  const valor = dinheiro(fora.reduce((t, i) => t + numero(i.preco), 0));
  const custo = dinheiro(fora.reduce((t, i) => t + numero(i.custo), 0));
  const lucro = dinheiro(valor - custo);
  const fiado = pagamento.metodo === 'fiado';
  const numeroSaida = numeroDaSaida(s.id);

  return {
    aparelhoIds: fora.filter(mexeNoEstoque).map((i) => i.aparelhoId),
    venda: {
      loja_id: s.loja_id,
      clienteNome: s.lojista_nome,
      vendedor: vendedor.trim() || s.criado_por_nome,
      tipoEntrega: 'Atacado / Lojista',
      tipo_entrega: 'Atacado / Lojista',
      valor,
      custo,
      lucro,
      percentualLucro: valor > 0 ? Math.round((lucro / valor) * 1000) / 10 : 0,
      dataPagamento: s.created_at,
      dataVencimento: fiado && pagamento.vencimento ? new Date(`${pagamento.vencimento}T12:00:00-03:00`).toISOString() : null,
      status: fiado ? 'pendente' : 'pago',
      metodo: pagamento.metodo,
      valorPago: fiado ? 0 : valor,
      saldoDevedor: fiado ? valor : 0,
      historicoAbatimentos: [],
      descricao: `Venda ATACADO (${fora.length} un) para ${s.lojista_nome} · saída #${numeroSaida}`,
      garantia: 'Garantia de Atacado (Teste)',
      descontoTotal: 0,
      taxa_cartao: 0,
      itens: fora.map((i, n) => ({
        id: `saida-${numeroSaida}-${n + 1}`,
        aparelhoId: mexeNoEstoque(i) ? i.aparelhoId : undefined,
        descricao: i.descricao,
        imei: i.imei || undefined,
        categoria: i.categoria || 'aparelho',
        quantidade: 1,
        valorInterno: dinheiro(i.custo),
        valorExibir: dinheiro(i.preco),
        desconto: 0,
        tipoDesconto: 'R$',
        total: dinheiro(i.preco),
        observacao: `Saída de atacado #${numeroSaida}`,
      })),
      pagamentos: [{ id: `saida-${numeroSaida}`, metodo: pagamento.metodo, valor: fiado ? 0 : valor, parcelas: 1 }],
    },
  };
}

/** Dia, hora e minuto no horário da loja (Brasília): "07/12/2026 14:32". */
export function quandoBr(iso: unknown): string {
  const d = new Date(typeof iso === 'string' ? iso : '');
  if (Number.isNaN(d.getTime())) return '';
  const local = new Date(d.getTime() - 3 * 60 * 60 * 1000).toISOString();
  return `${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(0, 4)} ${local.slice(11, 16)}`;
}

function reais(valor: number): string {
  return `R$ ${valor.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/** Aviso que o bot manda no grupo de atacado quando a saída é registrada. */
export function textoDaSaidaParaGrupo(s: SaidaAtacado, nomeLoja: string): string {
  const r = resumoDaSaida(s);
  const linhas = [
    `📤 *SAÍDA DE ATACADO #${numeroDaSaida(s.id)} - ${nomeLoja.toUpperCase()}*`,
    `👤 Lojista: *${s.lojista_nome}*`,
    `🕒 ${quandoBr(s.created_at)} · entregue por ${s.criado_por_nome}`,
    '',
    ...s.itens.map((i, n) => `${n + 1}. ${i.descricao}${i.imei ? ` · IMEI ${i.imei}` : ''}${numero(i.preco) > 0 ? ` · ${reais(numero(i.preco))}` : ' · _preço a definir_'}`),
    '',
    r.semPreco > 0 ? `💬 ${r.semPreco} aparelho(s) aguardando preço.` : `💰 Total: ${reais(r.total)}`,
    s.fotos.length === 0 ? '📷 Sem foto anexada.' : `📷 ${s.fotos.length} foto(s) guardada(s) no painel.`,
    ...(s.observacao ? [`📝 ${s.observacao}`] : []),
    '',
    '_Relatório gerado pelo Painel Phone Center_',
  ];
  return linhas.join('\n');
}

/** Aviso que o bot manda no grupo de atacado quando um ou mais aparelhos voltam ao estoque. */
export function textoDaDevolucaoParaGrupo(
  s: SaidaAtacado,
  devolvidos: ItemSaida[],
  por: string,
  em: string,
  nomeLoja: string
): string {
  const todosDevolvidos = s.itens.every((i) => i.situacao === 'devolvido');
  const linhas = [
    `↩️ *DEVOLUÇÃO DE ATACADO #${numeroDaSaida(s.id)} - ${nomeLoja.toUpperCase()}*`,
    `👤 Lojista: *${s.lojista_nome}*`,
    `🕒 ${quandoBr(em)} · devolvido por ${por}`,
    '',
    ...devolvidos.map((i, n) => `${n + 1}. ${i.descricao}${i.imei ? ` · IMEI ${i.imei}` : ''}${mexeNoEstoque(i) ? ' · _voltou ao estoque_' : ''}`),
    '',
    todosDevolvidos
      ? '✅ Todos os itens dessa saída foram devolvidos.'
      : `ℹ️ Ainda restam ${s.itens.filter((i) => i.situacao === 'fora').length} item(ns) com o lojista nessa saída.`,
    '',
    '_Aviso gerado pelo Painel Phone Center_',
  ];
  return linhas.join('\n');
}

export interface ResumoFilaAtacado {
  saidasAbertas: number;
  aparelhosFora: number;
  semPreco: number;
  semFoto: number;
  paradas: number;
  totalNaRua: number;
  custoEmRisco: number;
}

/** Visão consolidada da fila aberta de atacado para o topo do painel. */
export function resumoFinanceiroDaFila(saidas: SaidaAtacado[], agora: Date = new Date()): ResumoFilaAtacado {
  const abertas = saidas.filter((s) => s.situacao === 'aberta');
  let aparelhosFora = 0;
  let semPreco = 0;
  let semFoto = 0;
  let paradas = 0;
  let totalNaRua = 0;
  let custoEmRisco = 0;

  for (const s of abertas) {
    const r = resumoDaSaida(s);
    const pend = pendenciasDaSaida(s, agora);
    aparelhosFora += r.fora;
    semPreco += r.semPreco;
    totalNaRua += r.total;
    custoEmRisco += r.custo;
    if (pend.includes('sem_foto')) semFoto += 1;
    if (pend.includes('parada')) paradas += 1;
  }

  return {
    saidasAbertas: abertas.length,
    aparelhosFora,
    semPreco,
    semFoto,
    paradas,
    totalNaRua: dinheiro(totalNaRua),
    custoEmRisco: dinheiro(custoEmRisco),
  };
}

/** Lembrete enviado ao grupo de atacado quando uma saída está parada aguardando preço ou conferência. */
export function textoCobrancaConferenciaParaGrupo(s: SaidaAtacado, nomeLoja: string): string {
  const r = resumoDaSaida(s);
  const fora = s.itens.filter((i) => i.situacao === 'fora');
  const linhas = [
    `⏰ *CONFERÊNCIA PENDENTE #${numeroDaSaida(s.id)} - ${nomeLoja.toUpperCase()}*`,
    `👤 Lojista: *${s.lojista_nome}*`,
    `🕒 Saiu em ${quandoBr(s.created_at)}`,
    '',
    ...fora.map((i, n) => `${n + 1}. ${i.descricao}${i.imei ? ` · IMEI ${i.imei}` : ''}${numero(i.preco) > 0 ? ` · ${reais(numero(i.preco))}` : ' · _falta preço_'}`),
    '',
    r.semPreco > 0
      ? `💬 Precisamos definir o preço de ${r.semPreco} item(ns) ou confirmar devolução no painel.`
      : '💬 Confirme se já foi pago, jogado no fiado ou devolvido.',
    '',
    '_Lembrete gerado pelo Painel Phone Center_',
  ];
  return linhas.join('\n');
}



import { METODO_TROCA, ehTroca } from '@/lib/pdv/pagamentos';
import { ROTULO_ORIGEM_VENDA, origemVendaValida, type OrigemVenda } from '@/lib/vendas/vendaSimples';

/**
 * Edição completa de uma venda já gravada: dia e hora, vendedor, cliente, itens (trocar,
 * tirar, incluir, mudar valor e quantidade), formas de pagamento e a troca.
 *
 * Aqui ficam só as contas: o que vai para o banco, o que precisa voltar ao estoque e o
 * resumo do que mudou. Quem grava é a tela (registrar_venda_atomica + devolução).
 */

type Linha = Record<string, unknown>;

export interface ItemEdicao {
  /** Chave da linha na tela. */
  id: string;
  aparelhoId?: string;
  descricao: string;
  imei: string;
  quantidade: number;
  /** Preço unitário de venda. */
  valorExibir: number;
  /** Custo unitário. */
  valorInterno: number;
  categoria?: string;
  /** Item como estava gravado: as chaves que a tela não edita são preservadas. */
  original?: Linha;
}

export interface PagamentoEdicao {
  id: string;
  metodo: string;
  valor: number;
  parcelas: number;
  descricao?: string;
  imei?: string;
  original?: Linha;
}

export interface FormEdicaoVenda {
  /** AAAA-MM-DD e HH:MM no horário da loja (Brasília). */
  data: string;
  hora: string;
  vendedor: string;
  clienteId: string | null;
  clienteNome: string;
  itens: ItemEdicao[];
  pagamentos: PagamentoEdicao[];
  desconto: number;
  garantia: string;
  origemVenda?: OrigemVenda | null;
}

function numero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function dinheiro(valor: unknown): number {
  return Math.round(numero(valor) * 100) / 100;
}

function texto(valor: unknown): string {
  return String(valor ?? '').trim();
}

function lista(valor: unknown): Linha[] {
  return Array.isArray(valor) ? (valor as Linha[]) : [];
}

function quantidadeDe(item: { quantidade?: unknown }): number {
  return Math.max(1, Math.floor(numero(item.quantidade)) || 1);
}

/** Dia e hora de um instante, no horário da loja (UTC-3, sem horário de verão). */
export function diaEHoraNaLoja(iso: unknown): { data: string; hora: string } {
  const instante = new Date(typeof iso === 'string' && iso ? iso : Date.now());
  const valido = Number.isNaN(instante.getTime()) ? new Date() : instante;
  const local = new Date(valido.getTime() - 3 * 60 * 60 * 1000).toISOString();
  return { data: local.slice(0, 10), hora: local.slice(11, 16) };
}

/** Instante (ISO, UTC) de um dia e hora digitados no horário da loja. null se inválido. */
export function instanteNaLoja(data: string, hora: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !/^\d{2}:\d{2}$/.test(hora)) return null;
  const instante = new Date(`${data}T${hora}:00-03:00`);
  return Number.isNaN(instante.getTime()) ? null : instante.toISOString();
}

export function totalDoItemEditado(item: Pick<ItemEdicao, 'quantidade' | 'valorExibir'>): number {
  return dinheiro(numero(item.valorExibir) * quantidadeDe(item));
}

export function totalDaEdicao(form: Pick<FormEdicaoVenda, 'itens' | 'desconto'>): number {
  const bruto = form.itens.reduce((t, i) => t + totalDoItemEditado(i), 0);
  return dinheiro(Math.max(0, bruto - Math.max(0, numero(form.desconto))));
}

/** Venda no crediário: os pagamentos dela são mexidos pela aba Crediário, não aqui. */
export function vendaNoCrediario(venda: Linha): boolean {
  return (
    numero(venda.saldoDevedor) > 0.009 ||
    lista(venda.historicoAbatimentos).length > 0 ||
    lista(venda.pagamentos).some((p) => texto(p.metodo) === 'fiado') ||
    texto(venda.metodo) === 'fiado'
  );
}

/** Formulário preenchido com a venda como está gravada. */
export function formDaVenda(venda: Linha): FormEdicaoVenda {
  const { data, hora } = diaEHoraNaLoja(venda.dataPagamento);
  const itens = lista(venda.itens).map((item, i): ItemEdicao => {
    const quantidade = quantidadeDe(item);
    const total = numero(item.total);
    // Item antigo pode ter só o total: o unitário sai dele.
    const unitario = numero(item.valorExibir) || (total > 0 ? total / quantidade : 0);
    return {
      id: texto(item.id) || `item-${i}`,
      aparelhoId: texto(item.aparelhoId) || undefined,
      descricao: texto(item.descricao) || 'Produto',
      imei: texto(item.imei),
      quantidade,
      valorExibir: dinheiro(total > 0 ? total / quantidade : unitario),
      valorInterno: dinheiro(item.valorInterno),
      categoria: texto(item.categoria) || undefined,
      original: item,
    };
  });

  let pagamentos = lista(venda.pagamentos)
    .filter((p) => numero(p.valor) > 0 || ehTroca(p))
    .map((p, i): PagamentoEdicao => ({
      id: texto(p.id) || `pg-${i}`, metodo: texto(p.metodo) || 'pix',
      valor: dinheiro(p.valor), parcelas: Math.max(1, Math.round(numero(p.parcelas)) || 1),
      ...(ehTroca(p) ? { descricao: texto(p.descricao) || texto(p.observacao), imei: texto(p.imei) } : {}),
      original: p,
    }));
  if (pagamentos.length === 0 && numero(venda.valor) > 0) {
    pagamentos = [{ id: 'pg-0', metodo: texto(venda.metodo) || 'pix', valor: dinheiro(venda.valor), parcelas: 1 }];
  }

  return {
    data,
    hora,
    vendedor: texto(venda.vendedor),
    clienteId: texto(venda.clienteId) || null,
    clienteNome: texto(venda.clienteNome),
    itens,
    pagamentos,
    desconto: dinheiro(venda.descontoTotal),
    garantia: texto(venda.garantia),
    origemVenda: origemVendaValida(venda.origem_venda),
  };
}

export function validarEdicao(form: FormEdicaoVenda, opcoes: { crediario?: boolean } = {}): string | null {
  if (!instanteNaLoja(form.data, form.hora)) return 'Informe o dia e a hora da venda.';
  if (instanteNaLoja(form.data, form.hora)! > new Date(Date.now() + 5 * 60 * 1000).toISOString()) return 'A venda não pode ficar no futuro.';
  if (!form.vendedor.trim()) return 'Diga quem vendeu.';
  if (!form.clienteNome.trim()) return 'Informe o cliente.';
  if (form.itens.length === 0) return 'A venda precisa de pelo menos um item. Para desfazer a venda, cancele.';
  if (form.itens.some((i) => !i.descricao.trim())) return 'Tem item sem descrição.';
  if (form.itens.some((i) => !(numero(i.valorExibir) >= 0) || !(numero(i.valorInterno) >= 0))) return 'Tem item com valor inválido.';
  const total = totalDaEdicao(form);
  if (!opcoes.crediario) {
    if (form.pagamentos.some((p) => !(numero(p.valor) >= 0))) return 'Tem pagamento com valor inválido.';
    const pago = dinheiro(form.pagamentos.reduce((t, p) => t + numero(p.valor), 0));
    if (pago > total + 0.009) return `Os pagamentos somam mais que o total da venda (sobram R$ ${(pago - total).toFixed(2).replace('.', ',')}).`;
  }
  return null;
}

export interface PlanoEdicao {
  /** Chaves da venda a gravar (as demais ficam como estão). */
  venda: Linha;
  /** Todos os produtos do estoque que ficam na venda. */
  aparelhoIds: string[];
  /** Produtos do estoque que entraram agora na venda. */
  novos: string[];
  /** Unidades que saem da venda e voltam ao estoque. */
  devolver: Array<{ aparelhoId: string; quantidade: number; descricao: string }>;
  /** O que mudou, em português, para o histórico. */
  mudancas: string[];
}

function unidadesPorProduto(itens: Array<{ aparelhoId?: unknown; quantidade?: unknown }>): Map<string, number> {
  const mapa = new Map<string, number>();
  for (const i of itens) {
    const id = texto(i.aparelhoId);
    if (id) mapa.set(id, (mapa.get(id) || 0) + quantidadeDe(i));
  }
  return mapa;
}

function reais(valor: number): string {
  return `R$ ${valor.toFixed(2).replace('.', ',')}`;
}

function resumoPagamentos(pagamentos: Array<{ metodo?: unknown; valor?: unknown; parcelas?: unknown }>): string {
  return pagamentos
    .filter((p) => numero(p.valor) > 0)
    .map((p) => `${texto(p.metodo)} ${reais(dinheiro(p.valor))}${Math.round(numero(p.parcelas)) > 1 ? ` ${Math.round(numero(p.parcelas))}x` : ''}`)
    .join(' + ');
}

/** O que gravar, o que baixar e o que devolver ao estoque para a venda ficar como no formulário. */
export function planejarEdicao(original: Linha, form: FormEdicaoVenda, lojaId: string): PlanoEdicao {
  const crediario = vendaNoCrediario(original);
  const itens = form.itens.map((i) => {
    const quantidade = quantidadeDe(i);
    const valorExibir = dinheiro(i.valorExibir);
    return {
      ...(i.original || { desconto: 0, tipoDesconto: 'R$', observacao: '' }),
      id: i.id,
      ...(i.aparelhoId ? { aparelhoId: i.aparelhoId } : {}),
      descricao: i.descricao.trim(),
      quantidade,
      valorExibir,
      valorInterno: dinheiro(i.valorInterno),
      // O valor unitário já é o valor cobrado: desconto por item antigo deixa de valer.
      desconto: 0,
      total: dinheiro(valorExibir * quantidade),
      ...(i.imei.trim() ? { imei: i.imei.trim() } : {}),
      ...(i.categoria ? { categoria: i.categoria } : {}),
    } as Linha;
  });
  if (itens.some((i, n) => !form.itens[n].imei.trim())) for (const [n, i] of itens.entries()) if (!form.itens[n].imei.trim()) delete i.imei;

  const valor = totalDaEdicao(form);
  const custo = dinheiro(itens.reduce((t, i) => t + numero(i.valorInterno) * quantidadeDe(i), 0));
  const lucro = dinheiro(valor - custo);
  const dataPagamento = instanteNaLoja(form.data, form.hora) as string;

  const venda: Linha = {
    loja_id: lojaId,
    clienteId: form.clienteId || null,
    clienteNome: form.clienteNome.trim(),
    vendedor: form.vendedor.trim(),
    itens,
    valor,
    custo,
    lucro,
    percentualLucro: valor > 0 ? dinheiro((lucro / valor) * 100) : 0,
    dataPagamento,
    descontoTotal: Math.max(0, dinheiro(form.desconto)),
    garantia: form.garantia.trim(),
    ...(form.origemVenda !== undefined ? { origem_venda: origemVendaValida(form.origemVenda) } : {}),
  };

  if (crediario) {
    // Só o saldo acompanha o valor novo; quem já pagou e quanto não muda por aqui.
    const pago = numero(original.valorPago);
    const saldo = dinheiro(Math.max(0, valor - pago));
    venda.saldoDevedor = saldo;
    venda.status = saldo <= 0.01 ? 'pago' : pago > 0 ? 'parcial' : 'pendente';
  } else {
    const pagamentos = form.pagamentos
      .filter((p) => numero(p.valor) > 0 || p.metodo === METODO_TROCA)
      .map((p) => ({
        ...(p.original?.metodo === p.metodo ? p.original : {}),
        id: p.id, metodo: p.metodo, valor: dinheiro(p.valor), parcelas: Math.max(1, Math.round(numero(p.parcelas)) || 1),
        ...(ehTroca(p) ? { descricao: texto(p.descricao), imei: texto(p.imei) } : {}),
      }));
    const pago = dinheiro(pagamentos.reduce((t, p) => t + p.valor, 0));
    venda.pagamentos = pagamentos;
    venda.metodo = pagamentos.find((p) => !ehTroca(p))?.metodo || pagamentos[0]?.metodo || texto(original.metodo) || 'dinheiro';
    venda.status = pago + 0.009 >= valor ? 'pago' : 'pendente';
  }

  const antes = unidadesPorProduto(lista(original.itens));
  const depois = unidadesPorProduto(form.itens);
  const descricaoAntes = new Map(lista(original.itens).map((i) => [texto(i.aparelhoId), texto(i.descricao) || 'Produto']));
  const devolver = [...antes.entries()]
    .map(([aparelhoId, qtd]) => ({ aparelhoId, quantidade: qtd - (depois.get(aparelhoId) || 0), descricao: descricaoAntes.get(aparelhoId) || 'Produto' }))
    .filter((d) => d.quantidade > 0);
  const novos = [...depois.keys()].filter((id) => !antes.has(id));

  const mudancas: string[] = [];
  const antesForm = formDaVenda(original);
  if (antesForm.data !== form.data || antesForm.hora !== form.hora) mudancas.push(`Data: ${antesForm.data} ${antesForm.hora} → ${form.data} ${form.hora}`);
  if (antesForm.vendedor !== form.vendedor.trim()) mudancas.push(`Vendedor: ${antesForm.vendedor || 'sem vendedor'} → ${form.vendedor.trim()}`);
  if (antesForm.clienteNome !== form.clienteNome.trim() || antesForm.clienteId !== (form.clienteId || null)) mudancas.push(`Cliente: ${antesForm.clienteNome || 'sem nome'} → ${form.clienteNome.trim()}`);
  for (const d of devolver) mudancas.push(`Saiu da venda: ${d.quantidade > 1 ? `${d.quantidade}x ` : ''}${d.descricao} (voltou ao estoque)`);
  for (const i of form.itens) {
    const era = antesForm.itens.find((a) => a.id === i.id);
    if (!era) mudancas.push(`Entrou na venda: ${quantidadeDe(i) > 1 ? `${quantidadeDe(i)}x ` : ''}${i.descricao.trim()} por ${reais(totalDoItemEditado(i))}`);
    else {
      if (era.descricao !== i.descricao.trim() || era.imei !== i.imei.trim()) mudancas.push(`Item: ${era.descricao} → ${i.descricao.trim()}${i.imei.trim() ? ` (IMEI ${i.imei.trim()})` : ''}`);
      if (totalDoItemEditado(era) !== totalDoItemEditado(i) || era.quantidade !== quantidadeDe(i)) mudancas.push(`${i.descricao.trim()}: ${reais(totalDoItemEditado(era))} → ${reais(totalDoItemEditado(i))}`);
      if (era.valorInterno !== dinheiro(i.valorInterno)) mudancas.push(`Custo de ${i.descricao.trim()}: ${reais(era.valorInterno)} → ${reais(dinheiro(i.valorInterno))}`);
    }
  }
  for (const a of antesForm.itens) if (!a.aparelhoId && !form.itens.some((i) => i.id === a.id)) mudancas.push(`Saiu da venda: ${a.descricao}`);
  if (antesForm.desconto !== Math.max(0, dinheiro(form.desconto))) mudancas.push(`Desconto: ${reais(antesForm.desconto)} → ${reais(Math.max(0, dinheiro(form.desconto)))}`);
  if (dinheiro(original.valor) !== valor) mudancas.push(`Total: ${reais(dinheiro(original.valor))} → ${reais(valor)}`);
  if (!crediario) {
    const antesPg = resumoPagamentos(antesForm.pagamentos);
    const depoisPg = resumoPagamentos(form.pagamentos);
    if (antesPg !== depoisPg) mudancas.push(`Pagamento: ${antesPg || 'nenhum'} → ${depoisPg || 'nenhum'}`);
    const dadosDaTroca = (lista: PagamentoEdicao[]) => lista.filter(ehTroca).map(p => [texto(p.descricao), texto(p.imei)]).filter(campos => campos.some(Boolean));
    if (JSON.stringify(dadosDaTroca(antesForm.pagamentos)) !== JSON.stringify(dadosDaTroca(form.pagamentos))) {
      mudancas.push('Dados da troca na notinha alterados');
    }
  }
  if (antesForm.garantia !== form.garantia.trim()) mudancas.push(`Garantia: ${antesForm.garantia || 'sem'} → ${form.garantia.trim() || 'sem'}`);
  if (form.origemVenda !== undefined && (antesForm.origemVenda ?? null) !== (origemVendaValida(form.origemVenda) ?? null)) {
    const antesRot = antesForm.origemVenda ? ROTULO_ORIGEM_VENDA[antesForm.origemVenda] : 'não informada';
    const depoisVal = origemVendaValida(form.origemVenda);
    const depoisRot = depoisVal ? ROTULO_ORIGEM_VENDA[depoisVal] : 'não informada';
    mudancas.push(`Origem: ${antesRot} → ${depoisRot}`);
  }

  return { venda, aparelhoIds: [...depois.keys()], novos, devolver, mudancas };
}

/** Valor da troca dentro dos pagamentos (0 se a venda não teve troca). */
export function valorDaTroca(pagamentos: Array<{ metodo?: unknown; valor?: unknown }>): number {
  return dinheiro(pagamentos.filter(ehTroca).reduce((t, p) => t + numero(p.valor), 0));
}

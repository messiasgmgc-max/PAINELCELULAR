import type { Aparelho, VendaItem } from '@/lib/db/types';
import { ehTroca, somaPagamentos, type PagamentoPdv } from '@/lib/pdv/pagamentos';
import { MARCADORES, normalizarCapacidade, normalizarCor } from '@/lib/pdv/cadastroRapido';
import { totalDoItem } from './itemVenda';
import { GARANTIA_DIAS_PADRAO, textoGarantiaPadrao } from './garantia';

/**
 * Regras do "Lançar venda": o lançamento curto que o vendedor faz pelo site no
 * lugar do formulário do WhatsApp. Nada aqui fala com o banco.
 */

export type CategoriaItem = 'aparelho' | 'acessorio' | 'perfume' | 'servico' | 'outro';

export type OrigemVenda = 'organico' | 'trafego_pago';

export const ROTULO_ORIGEM_VENDA: Record<OrigemVenda, string> = {
  organico: 'Orgânico',
  trafego_pago: 'Tráfego pago',
};

export function origemVendaValida(valor: unknown): OrigemVenda | null {
  const v = String(valor || '').trim().toLowerCase();
  return v === 'organico' || v === 'trafego_pago' ? v : null;
}

export const ROTULO_CATEGORIA: Record<CategoriaItem, string> = {
  aparelho: 'Celular',
  acessorio: 'Acessório',
  perfume: 'Perfume',
  servico: 'Serviço',
  outro: 'Outro',
};

const CATEGORIAS = Object.keys(ROTULO_CATEGORIA) as CategoriaItem[];

export type ItemVendaSimples = VendaItem & { categoria: CategoriaItem };

export type TipoAnexo = 'aparelho' | 'termo' | 'comprovante' | 'upgrade';

export interface AnexoVenda {
  tipo: TipoAnexo;
  caminho: string;
  url?: string | null;
  nome?: string | null;
  enviado_por?: string | null;
  em: string;
}

export interface UpgradeVendaSimples {
  condicao?: 'novo' | 'seminovo';
  modelo: string;
  marca?: string;
  capacidade?: string;
  cor?: string;
  imei?: string;
  bateria?: string;
  observacoes?: string;
  entrarNoEstoque?: boolean;
}

export function inferirMarcaUpgrade(modelo: string, marca?: string): string | null {
  const m = String(marca || '').trim();
  if (m) return m;
  const mod = String(modelo || '').trim();
  if (/iphone|ipad|apple|macbook|airpods|watch/i.test(mod)) return 'Apple';
  if (/samsung|galaxy/i.test(mod)) return 'Samsung';
  if (/xiaomi|redmi|poco/i.test(mod)) return 'Xiaomi';
  if (/motorola|moto\s/i.test(mod)) return 'Motorola';
  return null;
}

export function descricaoDoUpgrade(u: Pick<UpgradeVendaSimples, 'modelo' | 'capacidade' | 'cor'>): string {
  return [u.modelo, u.capacidade, u.cor].map((p) => String(p || '').trim()).filter(Boolean).join(' ');
}

function dinheiro(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/** Categoria de um item de venda. Venda antiga, sem categoria gravada, conta como celular. */
export function categoriaDoItem(item: { categoria?: unknown } | null | undefined): CategoriaItem {
  const c = String(item?.categoria || '').toLowerCase();
  return (CATEGORIAS as string[]).includes(c) ? (c as CategoriaItem) : 'aparelho';
}

/** Quantas unidades de um produto do estoque ainda dá para vender. */
export function unidadesDisponiveis(aparelho: Pick<Aparelho, 'quantidade'>): number {
  return Math.max(1, Math.floor(Number(aparelho.quantidade) || 1));
}

export function descricaoDoAparelho(a: Pick<Aparelho, 'marca' | 'modelo' | 'capacidade' | 'cor'>): string {
  const modelo = String(a.modelo || '').trim();
  const marca = String(a.marca || '').trim();
  const comMarca = marca && !modelo.toLowerCase().includes(marca.toLowerCase()) ? `${marca} ${modelo}` : modelo;
  return [comMarca, a.capacidade, a.cor].map((p) => String(p || '').trim()).filter(Boolean).join(' ') || 'Produto';
}

/** Item da venda a partir de um produto do estoque, já com a categoria dele. */
export function itemDoEstoque(aparelho: Aparelho, id: string, quantidade = 1): ItemVendaSimples {
  const item: ItemVendaSimples = {
    id,
    aparelhoId: aparelho.id,
    descricao: descricaoDoAparelho(aparelho),
    quantidade: Math.min(Math.max(1, Math.floor(quantidade) || 1), unidadesDisponiveis(aparelho)),
    valorInterno: dinheiro(aparelho.custo),
    valorExibir: dinheiro(aparelho.preco),
    desconto: 0,
    tipoDesconto: 'R$',
    total: 0,
    observacao: '',
    imei: aparelho.imei || aparelho.numeroSerie || undefined,
    categoria: categoriaDoItem(aparelho),
  };
  item.total = totalDoItem(item);
  return item;
}

/** Item digitado na hora (serviço, acessório que não está cadastrado). */
export function itemAvulso(
  id: string, descricao: string, valor: number, categoria: CategoriaItem, quantidade = 1,
  celular?: { imei: string; capacidade: string; cor: string },
): ItemVendaSimples {
  const detalhes = categoria === 'aparelho' && celular ? celular : null;
  const imei = detalhes?.imei.replace(/\D/g, '');
  const nome = descricao.trim() || 'Item avulso';
  const item: ItemVendaSimples = {
    id,
    descricao: [nome, normalizarCapacidade(detalhes?.capacidade), normalizarCor(detalhes?.cor)].filter(Boolean).join(' '),
    quantidade: imei ? 1 : Math.max(1, Math.floor(quantidade) || 1),
    ...(imei ? { imei } : {}),
    valorInterno: 0,
    valorExibir: Math.max(0, dinheiro(valor)),
    desconto: 0,
    tipoDesconto: 'R$',
    total: 0,
    observacao: '',
    categoria,
  };
  item.total = totalDoItem(item);
  return item;
}

/** Mesmo item com outro preço ou quantidade; o total é refeito. */
export function ajustarItem(item: ItemVendaSimples, mudanca: { valorExibir?: number; quantidade?: number }, maximo?: number): ItemVendaSimples {
  const quantidade = Math.max(1, Math.floor(mudanca.quantidade ?? item.quantidade) || 1);
  const novo = {
    ...item,
    valorExibir: Math.max(0, dinheiro(mudanca.valorExibir ?? item.valorExibir)),
    quantidade: maximo ? Math.min(quantidade, maximo) : quantidade,
  };
  novo.total = totalDoItem(novo);
  return novo;
}

export function totalDosItens(itens: Array<Pick<VendaItem, 'total'>>): number {
  return dinheiro(itens.reduce((t, i) => t + (Number(i.total) || 0), 0));
}

export interface EntradaVendaSimples {
  itens: ItemVendaSimples[];
  clienteId: string | null;
  clienteNome: string;
  /** Quando true (PDV Facilitado), o cliente preencherá os próprios dados e assinará pelo link/QR Code. */
  clientePeloLink?: boolean;
  /** WhatsApp opcional informado pelo vendedor para pré-preencher ou disparar o link de ativação. */
  telefoneClienteLink?: string | null;
  vendedor: string;
  pagamentos: PagamentoPdv[];
  lojaId: string | null;
  origemVenda?: OrigemVenda | null;
  /** Compatibilidade para vendas com um único upgrade. */
  upgrade?: UpgradeVendaSimples | null;
  /** Mapa de dados de cada aparelho de upgrade por id da linha de pagamento. */
  upgrades?: Record<string, UpgradeVendaSimples> | null;
  garantiaDias?: number;
  agora?: Date;
}

function resolverUpgradeDaLinha(
  e: Pick<EntradaVendaSimples, 'pagamentos' | 'upgrade' | 'upgrades'>,
  p: PagamentoPdv
): UpgradeVendaSimples | null {
  if (e.upgrades && e.upgrades[p.id]) return e.upgrades[p.id];
  const linhasTroca = e.pagamentos.filter(ehTroca);
  if (linhasTroca.length === 1 && e.upgrade) return e.upgrade;
  return null;
}

function montarPayloadTradeIn(
  u: UpgradeVendaSimples,
  valorUpgrade: number,
  clienteNome: string,
  imeiUpgrade: string,
  bateriaUpgrade: string,
  obsUpgrade: string
): Record<string, unknown> {
  return {
    marca: inferirMarcaUpgrade(u.modelo, u.marca),
    modelo: u.modelo.trim(),
    capacidade: String(u.capacidade || '').trim() || null,
    cor: String(u.cor || '').trim() || null,
    imei: imeiUpgrade || null,
    saude_bateria: bateriaUpgrade ? `${bateriaUpgrade}%` : null,
    condicao: u.condicao || 'seminovo',
    custo: valorUpgrade,
    preco: valorUpgrade > 0 ? Math.round(valorUpgrade * 1.3) : 0,
    precoAtacado: valorUpgrade > 0 ? Math.round(valorUpgrade * 1.15) : 0,
    preco_atacado: valorUpgrade > 0 ? Math.round(valorUpgrade * 1.15) : 0,
    observacoes: [
      `Recebido como upgrade (troca) de ${clienteNome.trim() || 'cliente'}`,
      obsUpgrade,
      valorUpgrade > 0 ? '' : MARCADORES.custoPendente,
    ]
      .filter(Boolean)
      .join(' | '),
  };
}

/** O que impede a venda de ser gravada, em palavras do vendedor; null se está tudo certo. */
export function validarVendaSimples(e: EntradaVendaSimples): string | null {
  if (!e.lojaId) return 'Não identifiquei a sua loja. Entre de novo e tente outra vez.';
  if (e.itens.length === 0) return 'Adicione o que foi vendido.';
  if (!e.vendedor.trim()) return 'Diga quem vendeu.';
  if (!e.clientePeloLink && !e.clienteNome.trim()) return 'Escolha ou cadastre o cliente.';
  if (!origemVendaValida(e.origemVenda)) return 'Informe se a venda foi de orgânico ou tráfego pago.';
  const total = totalDosItens(e.itens);
  if (total <= 0) return 'A venda está com valor zerado. Confira os preços.';
  const pago = somaPagamentos(e.pagamentos);
  if (pago > total + 0.009) return 'O valor recebido passa do total da venda. Ajuste as formas de pagamento.';
  const linhasTroca = e.pagamentos.filter(ehTroca);
  for (let i = 0; i < linhasTroca.length; i += 1) {
    const u = resolverUpgradeDaLinha(e, linhasTroca[i]);
    if (!u?.modelo?.trim()) {
      return linhasTroca.length > 1
        ? `Informe o modelo do aparelho ${i + 1} que entrou no upgrade.`
        : 'Informe o modelo do aparelho que entrou no upgrade.';
    }
    const bateria = String(u.bateria || '').replace(/\D/g, '');
    if (bateria && (Number(bateria) < 1 || Number(bateria) > 100)) {
      return linhasTroca.length > 1
        ? `A bateria do aparelho ${i + 1} do upgrade vai de 1 a 100%.`
        : 'A bateria do aparelho do upgrade vai de 1 a 100%.';
    }
  }
  return null;
}

/** Registro da venda no mesmo formato que o PDV grava, mais a categoria em cada item. */
export function montarVendaSimples(e: EntradaVendaSimples): {
  venda: Record<string, unknown>;
  aparelhoIds: string[];
  tradeIn: Record<string, unknown> | null;
} {
  const valor = totalDosItens(e.itens);
  const custo = dinheiro(e.itens.reduce((t, i) => t + (Number(i.valorInterno) || 0) * i.quantidade, 0));
  const lucro = dinheiro(valor - custo);

  const upgradesPorLinha = new Map<
    string,
    { u: UpgradeVendaSimples; desc: string; imei: string; bateria: string; obs: string; valor: number }
  >();
  for (const p of e.pagamentos) {
    if (!ehTroca(p)) continue;
    const u = resolverUpgradeDaLinha(e, p);
    if (!u) continue;
    const desc = u.modelo?.trim() ? descricaoDoUpgrade(u) : '';
    upgradesPorLinha.set(p.id, {
      u,
      desc,
      imei: String(u.imei || '').trim(),
      bateria: String(u.bateria || '').replace(/\D/g, ''),
      obs: String(u.observacoes || '').trim(),
      valor: dinheiro(p.valor),
    });
  }

  const pagamentos = e.pagamentos
    .filter((p) => {
      if (Number(p.valor) > 0) return true;
      if (!ehTroca(p)) return false;
      return Boolean(upgradesPorLinha.get(p.id)?.desc);
    })
    .map((p) => {
      const base = {
        id: p.id,
        metodo: p.metodo,
        valor: dinheiro(p.valor),
        parcelas: ehTroca(p) ? 1 : Math.max(1, Number(p.parcelas) || 1),
      };
      const info = ehTroca(p) ? upgradesPorLinha.get(p.id) : undefined;
      if (info?.desc) {
        return {
          ...base,
          descricao: info.desc,
          ...(info.imei ? { imei: info.imei } : {}),
          ...(info.bateria ? { bateria: `${info.bateria}%` } : {}),
          ...(info.obs ? { observacao: info.obs } : {}),
        };
      }
      return base;
    });
  const pago = somaPagamentos(pagamentos);
  const aparelhoIds = [...new Set(e.itens.map((i) => i.aparelhoId).filter((id): id is string => Boolean(id)))];
  const origemVenda = origemVendaValida(e.origemVenda);

  const partesDescricaoUpgrade: string[] = [];
  const tradeInsParaEstoque: Array<Record<string, unknown>> = [];
  for (const p of pagamentos) {
    if (!ehTroca(p)) continue;
    const info = upgradesPorLinha.get(p.id);
    if (!info?.desc) continue;
    partesDescricaoUpgrade.push(
      `${info.desc}${info.imei ? ` (IMEI: ${info.imei})` : ''}${info.valor > 0 ? ` (Avaliado em R$ ${info.valor.toFixed(2).replace('.', ',')})` : ''}`
    );
    if (info.u.entrarNoEstoque !== false) {
      tradeInsParaEstoque.push(
        montarPayloadTradeIn(info.u, info.valor, e.clienteNome, info.imei, info.bateria, info.obs)
      );
    }
  }
  const descricaoUpgrade =
    partesDescricaoUpgrade.length > 0 ? ` | Upgrade: ${partesDescricaoUpgrade.join(' + ')}` : '';

  const tradeIn: Record<string, unknown> | null =
    tradeInsParaEstoque.length === 0
      ? null
      : tradeInsParaEstoque.length === 1
        ? tradeInsParaEstoque[0]
        : {
            ...tradeInsParaEstoque[0],
            adicionais: tradeInsParaEstoque.slice(1),
          };

  const agoraIso = (e.agora || new Date()).toISOString();
  const nomeClienteFinal = e.clienteNome.trim() || (e.clientePeloLink ? 'Cliente (aguardando link)' : '');
  const anexosIniciais = e.clientePeloLink
    ? [
        {
          tipo: 'aguardando_ativacao',
          criado_em: agoraIso,
          nome_sugerido: e.clienteNome.trim() || null,
          telefone_sugerido: String(e.telefoneClienteLink || '').trim() || null,
        },
      ]
    : undefined;

  return {
    venda: {
      clienteId: e.clienteId || null,
      clienteNome: nomeClienteFinal,
      vendedor: e.vendedor.trim(),
      tipoEntrega: 'Varejo',
      itens: e.itens,
      valor,
      custo,
      lucro,
      percentualLucro: valor > 0 ? (lucro / valor) * 100 : 0,
      dataPagamento: agoraIso,
      status: pago + 0.009 >= valor ? 'pago' : 'pendente',
      metodo: pagamentos.find((p) => !ehTroca(p))?.metodo || pagamentos[0]?.metodo || 'dinheiro',
      descricao: `Venda lançada pelo vendedor - ${e.itens.length} ${e.itens.length === 1 ? 'item' : 'itens'}${descricaoUpgrade}`,
      garantia: textoGarantiaPadrao(e.garantiaDias),
      descontoTotal: 0,
      pagamentos,
      ...(anexosIniciais ? { anexos: anexosIniciais } : {}),
      ...(origemVenda ? { origem_venda: origemVenda } : {}),
      loja_id: e.lojaId,
    },
    aparelhoIds,
    tradeIn,
  };
}

export interface GarantiaNova {
  osId: string;
  osNumero: number;
  clienteId: string | null;
  clienteNome: string;
  aparelhoDescricao: string;
  dataInicio: string;
  diasGarantia: number;
  descricao: string;
  historico: never[];
  ativo: boolean;
  loja_id: string;
}

/** Uma garantia por celular vendido. Acessório, perfume e serviço não geram termo. */
export function garantiasDaVenda(
  venda: { id: string; clienteId?: string | null; clienteNome?: string | null; dataPagamento?: string | null; loja_id: string },
  itens: Array<Pick<VendaItem, 'descricao' | 'imei'> & { categoria?: unknown }>,
  garantiaDias?: number
): GarantiaNova[] {
  const dias = Math.round(Number(garantiaDias));
  const numero = venda.id.replace(/-/g, '').slice(-6).toUpperCase();
  return itens
    .filter((i) => categoriaDoItem(i) === 'aparelho')
    .map((i) => ({
      osId: venda.id,
      osNumero: 0,
      clienteId: venda.clienteId || null,
      clienteNome: String(venda.clienteNome || '').trim() || 'Cliente',
      aparelhoDescricao: [i.descricao, i.imei ? `IMEI ${i.imei}` : ''].filter(Boolean).join(' - '),
      dataInicio: String(venda.dataPagamento || new Date().toISOString()).slice(0, 10),
      diasGarantia: Number.isFinite(dias) && dias > 0 ? dias : GARANTIA_DIAS_PADRAO,
      descricao: `Garantia da venda #${numero}`,
      historico: [],
      ativo: true,
      loja_id: venda.loja_id,
    }));
}

/** Quanto o vendedor ganha nesta venda, pela regra de comissão dele. */
export function comissaoDaVenda(venda: { valor: number; lucro: number }, percentual: number, base: 'faturamento' | 'lucro'): number {
  const sobre = base === 'lucro' ? Math.max(0, venda.lucro) : venda.valor;
  return dinheiro(sobre * (Math.max(0, Number(percentual) || 0) / 100));
}

/** O que ainda falta de foto numa venda. */
export function anexosFaltando(anexos: unknown): TipoAnexo[] {
  const lista = Array.isArray(anexos) ? (anexos as Array<{ tipo?: unknown }>) : [];
  return (['termo', 'comprovante'] as TipoAnexo[]).filter((t) => !lista.some((a) => a?.tipo === t));
}

const EXTENSAO: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' };

export const TAMANHO_MAXIMO_ANEXO = 8 * 1024 * 1024;

/** Extensão aceita para um anexo, ou null se o tipo de arquivo não serve. */
export function extensaoDoAnexo(mime: string): string | null {
  return EXTENSAO[String(mime || '').toLowerCase()] || null;
}

export function caminhoDoAnexo(lojaId: string, vendaId: string, tipo: TipoAnexo, extensao: string, agora: Date): string {
  return `${lojaId}/${vendaId}/${tipo}-${agora.getTime()}.${extensao}`;
}

import type { DadosReciboPdf } from './gerarReciboPdf';
import { extrairAssinaturaClienteDaVenda } from './ativacaoGarantia';

/**
 * Monta os dados do recibo em PDF a partir de uma venda já gravada, para o servidor gerar e
 * mandar o recibo sem depender da tela (Lançar venda, reenvio).
 */

const ROTULO_FORMA: Record<string, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_credito: 'Cartão de crédito',
  cartao_debito: 'Cartão de débito',
  boleto: 'Boleto',
  crediario: 'Crediário',
  troca: 'Troca',
  trade_in: 'Upgrade',
};

type Linha = Record<string, unknown>;

function texto(valor: unknown): string | null {
  const t = String(valor ?? '').trim();
  return t || null;
}

function numero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/** "PIX + Cartão de crédito 3x", na ordem em que foi pago. */
export function formaDePagamentoDaVenda(venda: Linha): string {
  const pagamentos = Array.isArray(venda.pagamentos) ? (venda.pagamentos as Linha[]) : [];
  const partes = pagamentos
    .filter((p) => numero(p.valor) > 0)
    .map((p) => {
      const metodo = String(p.metodo || '');
      const rotulo = ROTULO_FORMA[metodo] || metodo || 'Outro';
      const parcelas = Math.round(numero(p.parcelas));
      return parcelas > 1 ? `${rotulo} ${parcelas}x` : rotulo;
    });
  if (partes.length > 0) return [...new Set(partes)].join(' + ');
  const metodo = String(venda.metodo || '');
  return ROTULO_FORMA[metodo] || metodo || 'Não informado';
}

export function itensDoRecibo(venda: Linha): NonNullable<DadosReciboPdf['itens']> {
  const itens = Array.isArray(venda.itens) ? (venda.itens as Linha[]) : [];
  return itens.map((i) => {
    const quantidade = Math.max(1, Math.floor(numero(i.quantidade)) || 1);
    const descricao = texto(i.descricao) || 'Produto';
    return {
      modelo: quantidade > 1 ? `${quantidade}x ${descricao}` : descricao,
      condicao: texto(i.condicao),
      imei: texto(i.imei),
      observacao: texto(i.observacao),
      valor: numero(i.total) || numero(i.valorExibir) * quantidade,
    };
  });
}

export function dadosReciboDaVenda(e: {
  venda: Linha;
  loja: Linha | null | undefined;
  cliente: Linha | null | undefined;
  linkRecibo?: string | null;
}): DadosReciboPdf {
  const { venda, loja, cliente } = e;
  const id = String(venda.id || '');
  const itens = itensDoRecibo(venda);
  const valor = numero(venda.valor) || itens.reduce((t, i) => t + i.valor, 0);
  const primeiro = itens[0] || { modelo: 'Produto', valor };
  const dias = Math.round(numero(loja?.garantia_dias) || numero(loja?.dias_garantia));
  const pagamentosLista = Array.isArray(venda.pagamentos) ? (venda.pagamentos as Linha[]) : [];
  const upgrades = pagamentosLista
    .filter((p) => String(p.metodo || '') === 'trade_in')
    .map((p) => ({
      modelo: texto(p.descricao) || texto(p.observacao) || 'Aparelho na troca',
      imei: texto(p.imei),
      valor: numero(p.valor) > 0 ? numero(p.valor) : null,
    }));
  const valorEntrada =
    Math.round(
      pagamentosLista.filter((p) => String(p.metodo || '') === 'trade_in').reduce((t, p) => t + Math.max(0, numero(p.valor)), 0) * 100
    ) / 100;
  const valorFinal = Math.max(0, Math.round((valor - valorEntrada) * 100) / 100);

  return {
    vendaId: id,
    codigoVenda: id.replace(/-/g, '').slice(-6).toUpperCase(),
    loja: {
      nome: texto(loja?.nome) || 'Loja',
      cnpj: texto(loja?.cnpj),
      telefone: texto(loja?.telefone),
      endereco: texto(loja?.endereco),
      cidade: texto(loja?.cidade),
      logoUrl: texto(loja?.logo_url),
      assinaturaUrl: texto(loja?.assinatura_url),
    },
    cliente: {
      nome: (venda.revisao_notinha ? texto(venda.clienteNome) : '') || texto(cliente?.nome) || texto(venda.clienteNome) || 'Cliente',
      cpf: texto(cliente?.cpf),
      telefone: texto(cliente?.telefone),
      email: texto(cliente?.email),
      endereco: texto(cliente?.endereco),
      assinaturaUrl: extrairAssinaturaClienteDaVenda(venda),
    },
    aparelho: { modelo: primeiro.modelo, imei: primeiro.imei ?? null, valor: primeiro.valor },
    itens,
    ...(upgrades.length > 0 ? { upgrades } : {}),
    pagamento: { forma: formaDePagamentoDaVenda(venda), valorTotal: valor, valorEntrada, valorFinal },
    termoGarantia: venda.termo_garantia == null ? venda.termo_garantia as null | undefined : String(venda.termo_garantia),
    prazoGarantia: String(venda.garantia || ''),
    diasGarantia: dias > 0 ? dias : 90,
    vendedor: texto(venda.vendedor),
    linkRecibo: e.linkRecibo || null,
  };
}

/** Telefone que dá para mandar WhatsApp: com DDD e sem ser o "00000000000" de preenchimento. */
export function telefoneValidoParaRecibo(telefone: unknown): boolean {
  const d = String(telefone ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return d.length >= 10 && d.length <= 11 && !/^0/.test(d) && !/^(\d)\1+$/.test(d);
}

export function emailValidoParaRecibo(email: unknown): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email ?? '').trim());
}

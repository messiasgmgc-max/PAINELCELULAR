/**
 * Regras do crediário próprio (tabelas em supabase/migrations/20261204_crediario.sql).
 *
 *   - parcela calculada pela Tabela Price; taxa 0 divide o valor em partes iguais;
 *   - as parcelas somam exatamente o total (os centavos que sobram vão na última);
 *   - atraso: multa única (até 2%) + juros de mora por dia (até 1% ao mês), os
 *     tetos do Código de Defesa do Consumidor para venda a consumidor;
 *   - cobrança automática: 3 dias antes, no dia, 1, 3 e 7 dias depois e então a
 *     cada 7 dias. Nunca duas vezes no mesmo dia para a mesma parcela.
 */
import { numeroSeguro } from '../dashboard/resumo';
import { diasEntre, hojeNaLoja, proximoVencimentoMensal, somarDias } from '../financeiro/regras';

export const MULTA_MAXIMA = 2;
export const JUROS_ATRASO_MAXIMO = 1;
export const DIAS_LEMBRETE = 3;

export interface ContratoCrediario {
  id: string;
  loja_id: string;
  venda_id?: string | null;
  cliente_id?: string | null;
  cliente_nome: string;
  cliente_telefone: string;
  cliente_documento: string;
  descricao: string;
  valor_financiado: number | string;
  entrada: number | string;
  taxa_mensal: number | string;
  parcelas: number;
  valor_total: number | string;
  multa_atraso: number | string;
  juros_atraso_mensal: number | string;
  cobranca_automatica: boolean;
  status: 'ativo' | 'quitado' | 'cancelado';
  observacao?: string | null;
  criado_por?: string | null;
  created_at?: string;
}

export interface ParcelaCrediario {
  id: string;
  loja_id: string;
  contrato_id: string;
  numero: number;
  valor: number | string;
  vencimento: string;
  pago_em?: string | null;
  valor_pago?: number | string | null;
  forma_pagamento?: string | null;
  ultima_cobranca_em?: string | null;
  cobrancas?: number | null;
  ativo?: boolean | null;
}

export type SituacaoParcela = 'paga' | 'vencida' | 'vence_hoje' | 'a_vencer';

function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function aberta(p: Pick<ParcelaCrediario, 'pago_em' | 'ativo'>): boolean {
  return p.ativo !== false && !p.pago_em;
}

// ---------------------------------------------------------------------------
// Simulação
// ---------------------------------------------------------------------------

/** Valor da parcela pela Tabela Price. Taxa em % ao mês; 0 divide em partes iguais. */
export function parcelaPrice(valorFinanciado: number, taxaMensal: number, parcelas: number): number {
  const n = Math.max(1, Math.trunc(parcelas) || 1);
  const i = Math.max(0, taxaMensal || 0) / 100;
  if (valorFinanciado <= 0) return 0;
  if (i === 0) return arredondar(valorFinanciado / n);
  return arredondar((valorFinanciado * i) / (1 - Math.pow(1 + i, -n)));
}

export interface ParcelaSimulada {
  numero: number;
  valor: number;
  vencimento: string;
}

export interface Simulacao {
  parcelas: ParcelaSimulada[];
  valorParcela: number;
  total: number;
  juros: number;
}

export function simularCrediario(dados: {
  valorFinanciado: number;
  taxaMensal: number;
  parcelas: number;
  primeiroVencimento: string;
}): Simulacao {
  const n = Math.min(Math.max(1, Math.trunc(dados.parcelas) || 1), 48);
  const financiado = Math.max(0, arredondar(dados.valorFinanciado || 0));
  if (financiado <= 0) return { parcelas: [], valorParcela: 0, total: 0, juros: 0 };

  const valorParcela = parcelaPrice(financiado, dados.taxaMensal, n);
  // Sem juros, a soma tem que fechar no valor financiado; com juros, no total da Price.
  const totalCentavos = dados.taxaMensal > 0 ? Math.round(valorParcela * 100) * n : Math.round(financiado * 100);
  const baseCentavos = Math.floor(totalCentavos / n);
  const diaOriginal = Number(dados.primeiroVencimento.slice(8, 10));

  const parcelas: ParcelaSimulada[] = [];
  let vencimento = dados.primeiroVencimento;
  for (let numero = 1; numero <= n; numero += 1) {
    parcelas.push({ numero, valor: (numero === n ? totalCentavos - baseCentavos * (n - 1) : baseCentavos) / 100, vencimento });
    vencimento = proximoVencimentoMensal(vencimento, diaOriginal);
  }
  const total = totalCentavos / 100;
  return { parcelas, valorParcela: parcelas[0].valor, total, juros: arredondar(total - financiado) };
}

// ---------------------------------------------------------------------------
// Situação e atraso
// ---------------------------------------------------------------------------

export function situacaoParcela(p: Pick<ParcelaCrediario, 'pago_em' | 'vencimento'>, hoje: string = hojeNaLoja()): SituacaoParcela {
  if (p.pago_em) return 'paga';
  if (p.vencimento > hoje) return 'a_vencer';
  return p.vencimento === hoje ? 'vence_hoje' : 'vencida';
}

export interface Encargos {
  diasAtraso: number;
  multa: number;
  juros: number;
  /** Valor da parcela + multa + juros. */
  total: number;
}

export function encargosAtraso(
  valor: number,
  vencimento: string,
  hoje: string,
  regras: { multa?: number | string; jurosMensal?: number | string } = {}
): Encargos {
  const base = Math.max(0, numeroSeguro(valor));
  const dias = Math.max(0, diasEntre(vencimento, hoje));
  if (dias === 0 || base === 0) return { diasAtraso: 0, multa: 0, juros: 0, total: arredondar(base) };

  const multaPct = Math.min(MULTA_MAXIMA, Math.max(0, regras.multa === undefined ? MULTA_MAXIMA : numeroSeguro(regras.multa)));
  const jurosPct = Math.min(
    JUROS_ATRASO_MAXIMO,
    Math.max(0, regras.jurosMensal === undefined ? JUROS_ATRASO_MAXIMO : numeroSeguro(regras.jurosMensal))
  );
  const multa = arredondar((base * multaPct) / 100);
  const juros = arredondar((base * (jurosPct / 100) * dias) / 30);
  return { diasAtraso: dias, multa, juros, total: arredondar(base + multa + juros) };
}

/** Quanto cobrar hoje por uma parcela em aberto (com encargos, se vencida). */
export function valorAtualizado(
  parcela: Pick<ParcelaCrediario, 'valor' | 'vencimento'>,
  contrato: Pick<ContratoCrediario, 'multa_atraso' | 'juros_atraso_mensal'>,
  hoje: string = hojeNaLoja()
): Encargos {
  return encargosAtraso(numeroSeguro(parcela.valor), parcela.vencimento, hoje, {
    multa: contrato.multa_atraso,
    jurosMensal: contrato.juros_atraso_mensal,
  });
}

// ---------------------------------------------------------------------------
// Resumos
// ---------------------------------------------------------------------------

export interface ResumoContrato {
  pagas: number;
  total: number;
  saldoDevedor: number;
  vencidas: number;
  valorVencido: number;
  maiorAtraso: number;
  proxima: ParcelaCrediario | null;
  quitado: boolean;
}

export function resumoContrato(parcelas: ParcelaCrediario[], hoje: string = hojeNaLoja()): ResumoContrato {
  const validas = parcelas.filter((p) => p.ativo !== false).sort((a, b) => a.numero - b.numero);
  const abertas = validas.filter(aberta);
  const vencidas = abertas.filter((p) => p.vencimento < hoje);
  return {
    pagas: validas.length - abertas.length,
    total: validas.length,
    saldoDevedor: arredondar(abertas.reduce((t, p) => t + numeroSeguro(p.valor), 0)),
    vencidas: vencidas.length,
    valorVencido: arredondar(vencidas.reduce((t, p) => t + numeroSeguro(p.valor), 0)),
    maiorAtraso: vencidas.reduce((maior, p) => Math.max(maior, diasEntre(p.vencimento, hoje)), 0),
    proxima: abertas[0] || null,
    quitado: validas.length > 0 && abertas.length === 0,
  };
}

export interface ResumoCarteira {
  aReceber: number;
  vencido: number;
  clientesEmAtraso: number;
  vence7Dias: number;
  recebidoNoMes: number;
}

export function resumoCarteira(
  contratos: Array<Pick<ContratoCrediario, 'id' | 'status'>>,
  parcelas: ParcelaCrediario[],
  hoje: string = hojeNaLoja()
): ResumoCarteira {
  const ativos = new Set(contratos.filter((c) => c.status !== 'cancelado').map((c) => c.id));
  const mes = hoje.slice(0, 7);
  const limite = somarDias(hoje, 7);
  const emAtraso = new Set<string>();
  const r: ResumoCarteira = { aReceber: 0, vencido: 0, clientesEmAtraso: 0, vence7Dias: 0, recebidoNoMes: 0 };

  for (const p of parcelas) {
    if (p.ativo === false || !ativos.has(p.contrato_id)) continue;
    if (p.pago_em) {
      if (p.pago_em.startsWith(mes)) r.recebidoNoMes += numeroSeguro(p.valor_pago ?? p.valor);
      continue;
    }
    const valor = numeroSeguro(p.valor);
    r.aReceber += valor;
    if (p.vencimento < hoje) {
      r.vencido += valor;
      emAtraso.add(p.contrato_id);
    } else if (p.vencimento <= limite) {
      r.vence7Dias += valor;
    }
  }
  return {
    aReceber: arredondar(r.aReceber),
    vencido: arredondar(r.vencido),
    clientesEmAtraso: emAtraso.size,
    vence7Dias: arredondar(r.vence7Dias),
    recebidoNoMes: arredondar(r.recebidoNoMes),
  };
}

// ---------------------------------------------------------------------------
// Cobrança
// ---------------------------------------------------------------------------

export type TipoCobranca = 'lembrete' | 'hoje' | 'atraso';

/** Tipo da mensagem para a situação da parcela, ou null se está paga. */
export function tipoCobranca(p: Pick<ParcelaCrediario, 'pago_em' | 'vencimento' | 'ativo'>, hoje: string = hojeNaLoja()): TipoCobranca | null {
  if (!aberta(p)) return null;
  if (p.vencimento > hoje) return 'lembrete';
  return p.vencimento === hoje ? 'hoje' : 'atraso';
}

/** A rotina automática deve mandar mensagem desta parcela hoje? */
export function cobrarAutomaticamenteHoje(
  p: Pick<ParcelaCrediario, 'pago_em' | 'vencimento' | 'ativo' | 'ultima_cobranca_em'>,
  hoje: string = hojeNaLoja()
): TipoCobranca | null {
  if (!aberta(p)) return null;
  if (p.ultima_cobranca_em && p.ultima_cobranca_em >= hoje) return null;
  const dias = diasEntre(p.vencimento, hoje);
  if (dias === -DIAS_LEMBRETE) return 'lembrete';
  if (dias === 0) return 'hoje';
  if (dias === 1 || dias === 3 || (dias >= 7 && dias % 7 === 0)) return 'atraso';
  return null;
}

function dataBr(dia: string): string {
  const [a, m, d] = dia.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

function reais(valor: number): string {
  return `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface DadosMensagem {
  tipo: TipoCobranca;
  clienteNome: string;
  nomeLoja: string;
  numero: number;
  totalParcelas: number;
  valor: number;
  vencimento: string;
  encargos?: Encargos;
  chavePix?: string | null;
}

export function mensagemCobranca(d: DadosMensagem): string {
  const primeiroNome = d.clienteNome.trim().split(/\s+/)[0] || 'cliente';
  const parcela = `parcela ${d.numero}/${d.totalParcelas}`;
  const pix = d.chavePix?.trim() ? `\n\nChave Pix: ${d.chavePix.trim()}` : '';
  const fim = `${pix}\n\nSe já pagou, é só enviar o comprovante. Obrigado!`;

  if (d.tipo === 'lembrete') {
    return `Olá, ${primeiroNome}! Aqui é da ${d.nomeLoja}. Lembrete: a ${parcela} do seu crediário, de *${reais(d.valor)}*, vence em *${dataBr(d.vencimento)}*.${fim}`;
  }
  if (d.tipo === 'hoje') {
    return `Olá, ${primeiroNome}! Aqui é da ${d.nomeLoja}. A ${parcela} do seu crediário, de *${reais(d.valor)}*, vence *hoje* (${dataBr(d.vencimento)}).${fim}`;
  }
  const e = d.encargos;
  const atualizado =
    e && e.total > d.valor
      ? ` Valor atualizado com multa e juros: *${reais(e.total)}* (${e.diasAtraso} dia${e.diasAtraso === 1 ? '' : 's'} de atraso).`
      : '';
  return `Olá, ${primeiroNome}! Aqui é da ${d.nomeLoja}. A ${parcela} do seu crediário, de *${reais(d.valor)}*, venceu em *${dataBr(d.vencimento)}* e ainda está em aberto.${atualizado}${fim}`;
}

/** Só os dígitos, com 55 na frente quando é número brasileiro sem DDI. Vazio se não dá para usar. */
export function telefoneParaWhatsapp(telefone: string): string {
  const digitos = String(telefone || '').replace(/\D/g, '');
  if (digitos.length < 10) return '';
  return digitos.length <= 11 ? `55${digitos}` : digitos;
}

export function linkWhatsapp(telefone: string, texto: string): string | null {
  const numero = telefoneParaWhatsapp(telefone);
  return numero ? `https://wa.me/${numero}?text=${encodeURIComponent(texto)}` : null;
}

// ---------------------------------------------------------------------------
// Financeiro
// ---------------------------------------------------------------------------

/** Parcelas em aberto no formato de conta a receber, para o fluxo de caixa do Financeiro. */
export function parcelasComoRecebiveis(
  contratos: Array<Pick<ContratoCrediario, 'id' | 'status' | 'cliente_nome' | 'parcelas'>>,
  parcelas: ParcelaCrediario[]
) {
  const porId = new Map(contratos.filter((c) => c.status === 'ativo').map((c) => [c.id, c]));
  return parcelas
    .filter((p) => aberta(p) && porId.has(p.contrato_id))
    .map((p) => {
      const c = porId.get(p.contrato_id)!;
      return {
        id: `crediario-${p.id}`,
        loja_id: p.loja_id,
        tipo: 'receber' as const,
        descricao: `Crediário ${c.cliente_nome} (${p.numero}/${c.parcelas})`,
        categoria: 'Crediário',
        pessoa: c.cliente_nome,
        valor: numeroSeguro(p.valor),
        vencimento: p.vencimento,
        pago_em: null,
        recorrencia: 'nenhuma' as const,
        ativo: true,
      };
    });
}

// ---------------------------------------------------------------------------
// Carnê
// ---------------------------------------------------------------------------

function escapar(texto: unknown): string {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Página A4 para impressão: um canhoto por parcela (via da loja + via do cliente). */
export function carneHtml(
  contrato: ContratoCrediario,
  parcelas: ParcelaCrediario[],
  loja: { nome: string; telefone?: string | null; chavePix?: string | null },
  /** QR Code do Pix de cada parcela em aberto (número da parcela -> imagem em data URL). */
  qrPorParcela: Record<number, string> = {}
): string {
  const validas = parcelas.filter((p) => p.ativo !== false).sort((a, b) => a.numero - b.numero);
  const multa = numeroSeguro(contrato.multa_atraso);
  const juros = numeroSeguro(contrato.juros_atraso_mensal);
  const canhotos = validas
    .map((p) => {
      const linha = (via: string) => `
        <div class="via">
          ${via === 'Via do cliente' && !p.pago_em && /^data:image\//.test(qrPorParcela[p.numero] || '') ? `<img class="qr" alt="Pix" src="${qrPorParcela[p.numero]}">` : ''}
          <div class="topo"><strong>${escapar(loja.nome)}</strong><span>${via}</span></div>
          <div class="cliente">${escapar(contrato.cliente_nome)}${contrato.cliente_documento ? ` · ${escapar(contrato.cliente_documento)}` : ''}</div>
          <div class="grade">
            <div><small>Parcela</small><b>${p.numero}/${validas.length}</b></div>
            <div><small>Vencimento</small><b>${dataBr(p.vencimento)}</b></div>
            <div><small>Valor</small><b>${reais(numeroSeguro(p.valor))}</b></div>
          </div>
          <div class="rodape">${p.pago_em ? `PAGO em ${dataBr(p.pago_em)}` : 'Pago em ____/____/______ &nbsp; Visto: ____________'}</div>
        </div>`;
      return `<div class="canhoto">${linha('Via da loja')}${linha('Via do cliente')}</div>`;
    })
    .join('');

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Carnê - ${escapar(contrato.cliente_nome)}</title>
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 11px; margin: 0; }
  h1 { font-size: 15px; margin: 0 0 2px; }
  .cabecalho { border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 8px; }
  .cabecalho p { margin: 1px 0; }
  .qr { float: right; width: 21mm; height: 21mm; margin-left: 4px; }
  .canhoto { display: flex; border: 1px solid #000; margin-bottom: 5px; page-break-inside: avoid; }
  .via { flex: 1; padding: 6px 8px; }
  .via + .via { border-left: 1px dashed #000; flex: 1.4; }
  .topo { display: flex; justify-content: space-between; font-size: 10px; }
  .cliente { margin: 3px 0; }
  .grade { display: flex; gap: 14px; }
  .grade small { display: block; font-size: 8px; text-transform: uppercase; color: #444; }
  .grade b { font-size: 13px; }
  .rodape { margin-top: 5px; font-size: 9px; }
</style></head><body>
  <div class="cabecalho">
    <h1>${escapar(loja.nome)} — Carnê de pagamento</h1>
    <p><strong>Cliente:</strong> ${escapar(contrato.cliente_nome)}${contrato.cliente_documento ? ` · ${escapar(contrato.cliente_documento)}` : ''}${contrato.cliente_telefone ? ` · ${escapar(contrato.cliente_telefone)}` : ''}</p>
    <p><strong>Referente a:</strong> ${escapar(contrato.descricao || 'Compra na loja')}</p>
    <p><strong>Total parcelado:</strong> ${reais(numeroSeguro(contrato.valor_total))} em ${validas.length}x${numeroSeguro(contrato.entrada) > 0 ? ` · entrada de ${reais(numeroSeguro(contrato.entrada))}` : ''}</p>
    <p>Após o vencimento: multa de ${multa.toLocaleString('pt-BR')}% e juros de ${juros.toLocaleString('pt-BR')}% ao mês.${loja.chavePix ? ` Chave Pix: ${escapar(loja.chavePix)}.` : ''}${loja.telefone ? ` Contato: ${escapar(loja.telefone)}.` : ''}</p>
  </div>
  ${canhotos}
</body></html>`;
}

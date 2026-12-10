/**
 * Regras do Contador e do painel do vendedor, sem rede nem banco (testáveis).
 *
 * Três ideias:
 *   1. A ficha do colaborador (salário, vale, benefícios) gera sozinha as cobranças
 *      do mês — ninguém precisa lembrar de lançar o salário.
 *   2. Toda cobrança segue o mesmo caminho: pendente → aprovada → paga. O que o
 *      colaborador pede nasce pendente; o que vem da ficha já nasce aprovado.
 *   3. O vendedor enxerga só o que é dele: vendas, comissão, meta e posição.
 */

import { diaNoFusoDaLoja, numeroSeguro, vendaEntraNoResumo } from '../dashboard/resumo';
import {
  calcularComissoes,
  chaveVendedor,
  diasEntre,
  limitesDoMes,
  mesAnterior,
  somarDias,
  type BaseComissao,
  type RegraComissao,
  type VendaFinanceiro,
} from '../financeiro/regras';

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface Colaborador {
  id: string;
  loja_id: string;
  nome: string;
  cargo: string;
  email?: string | null;
  vendedor_nome?: string | null;
  telefone?: string | null;
  chave_pix?: string | null;
  salario: number | string;
  dia_pagamento: number;
  adiantamento_percentual?: number | string | null;
  adiantamento_dia?: number | null;
  meta_mensal?: number | string | null;
  data_admissao?: string | null;
  observacao?: string | null;
  ativo?: boolean | null;
  created_at?: string;
}

export type RecorrenciaBeneficio = 'unica' | 'semanal' | 'quinzenal' | 'mensal';

export interface Beneficio {
  id: string;
  loja_id?: string;
  colaborador_id: string;
  nome: string;
  valor: number | string;
  recorrencia: RecorrenciaBeneficio;
  dia_semana?: number | null;
  dia_mes?: number | null;
  data_inicio?: string | null;
  ativo?: boolean | null;
  created_at?: string;
}

export type TipoSolicitacao = 'salario' | 'adiantamento' | 'beneficio' | 'comissao' | 'reembolso' | 'bonus' | 'pedido' | 'outro';
export type StatusSolicitacao = 'pendente' | 'aprovado' | 'recusado' | 'pago' | 'cancelado';
export type OrigemSolicitacao = 'automatico' | 'colaborador' | 'gestor';

export interface Solicitacao {
  id: string;
  numero?: number | string;
  loja_id: string;
  colaborador_id: string;
  tipo: TipoSolicitacao;
  origem: OrigemSolicitacao;
  titulo: string;
  descricao?: string | null;
  valor: number | string;
  competencia?: string | null;
  vencimento: string;
  status: StatusSolicitacao;
  resposta?: string | null;
  decidido_por?: string | null;
  decidido_em?: string | null;
  pago_em?: string | null;
  forma_pagamento?: string | null;
  lancamento_id?: string | null;
  chave_auto?: string | null;
  criado_por?: string | null;
  created_at?: string;
}

export const ROTULO_TIPO: Record<TipoSolicitacao, string> = {
  salario: 'Salário',
  adiantamento: 'Vale / adiantamento',
  beneficio: 'Benefício',
  comissao: 'Comissão',
  reembolso: 'Reembolso',
  bonus: 'Bônus',
  pedido: 'Pedido',
  outro: 'Outro',
};

export const ROTULO_RECORRENCIA: Record<RecorrenciaBeneficio, string> = {
  unica: 'Uma vez',
  semanal: 'Toda semana',
  quinzenal: 'A cada 14 dias',
  mensal: 'Todo mês',
};

export const DIAS_DA_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'] as const;

/** O que o próprio colaborador pode pedir. Salário, benefício e comissão vêm da ficha e das vendas. */
export const TIPOS_DO_COLABORADOR: TipoSolicitacao[] = ['reembolso', 'adiantamento', 'pedido', 'outro'];
export const TIPOS_DO_GESTOR: TipoSolicitacao[] = ['bonus', 'reembolso', 'adiantamento', 'salario', 'beneficio', 'comissao', 'outro'];

const DIA = /^\d{4}-\d{2}-\d{2}$/;

function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function diaValido(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const dia = valor.slice(0, 10);
  return DIA.test(dia) ? dia : null;
}

function ativo(item: { ativo?: boolean | null }): boolean {
  return item.ativo !== false;
}

function nomeDoMesCurto(mes: string): string {
  const [ano, m] = mes.split('-').map(Number);
  const nome = new Date(Date.UTC(ano, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' });
  return `${nome}/${ano}`;
}

/** Dia do mês dentro de um AAAA-MM; dia 31 em mês curto vai para o último dia. */
export function diaNoMes(mes: string, dia: number): string {
  const { fim } = limitesDoMes(mes, `${mes}-01`);
  const ultimo = Number(fim.slice(8));
  const alvo = Math.min(Math.max(1, Math.trunc(dia) || 1), ultimo);
  return `${mes}-${String(alvo).padStart(2, '0')}`;
}

function diaDaSemana(dia: string): number {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
}

/** Nome com que o colaborador aparece nas vendas. */
export function nomeNasVendas(c: Pick<Colaborador, 'nome' | 'vendedor_nome'>): string {
  return (c.vendedor_nome || '').trim() || c.nome.trim();
}

function normalizarSemAcento(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Compara o nome do colaborador com o nome do vendedor na venda:
 * - Aceita match exato (ignorando acentos/maiúsculas)
 * - Aceita match pelo primeiro nome quando um dos lados é apenas o primeiro nome (ex: "Edgard" ↔ "Edgard Willardy")
 */
export function nomesVendedorCompativeis(a: unknown, b: unknown): boolean {
  const na = normalizarSemAcento(typeof a === 'string' ? a : '');
  const nb = normalizarSemAcento(typeof b === 'string' ? b : '');
  if (!na || !nb) return false;
  if (na === nb) return true;
  const pa = na.split(' ');
  const pb = nb.split(' ');
  if ((pa.length === 1 || pb.length === 1) && pa[0].length >= 3 && pa[0] === pb[0]) {
    return true;
  }
  return false;
}

/** Busca a linha de comissão correspondente a um colaborador (exato primeiro, depois por primeiro nome). */
export function buscarComissaoDoColaborador<T extends { vendedor: string }>(
  colaborador: Pick<Colaborador, 'nome' | 'vendedor_nome'>,
  lista: T[]
): T | undefined {
  const alvo = nomeNasVendas(colaborador);
  const chaveAlvo = chaveVendedor(alvo);
  const exato = lista.find((item) => chaveVendedor(item.vendedor) === chaveAlvo);
  if (exato) return exato;
  return lista.find((item) => nomesVendedorCompativeis(alvo, item.vendedor) || nomesVendedorCompativeis(colaborador.nome, item.vendedor));
}

// ---------------------------------------------------------------------------
// Equipe → fichas
// ---------------------------------------------------------------------------

/** Pessoa cadastrada na aba Equipe (tabela tecnicos). */
export interface PessoaEquipe {
  id: string;
  nome: string;
  cargo?: string | null;
  telefone?: string | null;
  email?: string | null;
}

export interface FichaNova {
  id?: string;
  nome: string;
  cargo: string;
  telefone: string;
  email: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A ficha é desta pessoa da Equipe? Mesmo id, mesmo e-mail ou mesmo nome. */
export function fichaEhDaPessoa(c: Pick<Colaborador, 'id' | 'nome' | 'vendedor_nome' | 'email'>, p: PessoaEquipe): boolean {
  if (c.id === p.id) return true;
  const email = (p.email || '').trim().toLowerCase();
  if (email && (c.email || '').trim().toLowerCase() === email) return true;
  const chave = chaveVendedor(p.nome);
  if (!chave) return false;
  return chaveVendedor(c.nome) === chave || (!!c.vendedor_nome && chaveVendedor(c.vendedor_nome) === chave);
}

/**
 * Fichas que faltam criar para a Equipe aparecer no Contador. A ficha nasce com o
 * mesmo id da pessoa na Equipe: abrir o painel em duas abas não cria duas fichas.
 * Salário fica zerado (nada é cobrado) até o gestor preencher.
 */
export function fichasFaltando(equipe: PessoaEquipe[], colaboradores: Colaborador[]): FichaNova[] {
  const emailsUsados = new Set(colaboradores.map((c) => (c.email || '').trim().toLowerCase()).filter(Boolean));
  const nomesNovos = new Set<string>();
  const novas: FichaNova[] = [];
  for (const p of equipe) {
    const nome = (p.nome || '').trim();
    const chave = chaveVendedor(nome);
    if (!nome || !chave || nomesNovos.has(chave)) continue;
    if (colaboradores.some((c) => fichaEhDaPessoa(c, p))) continue;
    const email = (p.email || '').trim().toLowerCase();
    const emailLivre = !!email && !emailsUsados.has(email);
    if (emailLivre) emailsUsados.add(email);
    nomesNovos.add(chave);
    novas.push({
      ...(UUID.test(p.id) ? { id: p.id } : {}),
      nome: nome.slice(0, 80),
      cargo: (p.cargo || '').trim().slice(0, 40) || 'vendedor',
      telefone: (p.telefone || '').trim().slice(0, 30),
      email: emailLivre ? email : null,
    });
  }
  return novas;
}

// ---------------------------------------------------------------------------
// Cobranças automáticas da ficha
// ---------------------------------------------------------------------------

export interface CobrancaAutomatica {
  chave: string;
  colaborador_id: string;
  tipo: TipoSolicitacao;
  titulo: string;
  descricao: string;
  valor: number;
  vencimento: string;
  competencia: string;
}

/** Valor do vale (adiantamento) de um salário. */
export function valorDoVale(c: Pick<Colaborador, 'salario' | 'adiantamento_percentual' | 'adiantamento_dia'>): number {
  const percentual = numeroSeguro(c.adiantamento_percentual);
  if (!c.adiantamento_dia || percentual <= 0 || percentual >= 100) return 0;
  return arredondar((numeroSeguro(c.salario) * percentual) / 100);
}

/** Datas em que um benefício vence dentro de [de, ate]. */
export function datasDoBeneficio(b: Beneficio, de: string, ate: string): string[] {
  if (!ativo(b) || numeroSeguro(b.valor) <= 0 || de > ate) return [];
  const inicio = diaValido(b.data_inicio);
  const desde = inicio && inicio > de ? inicio : de;
  const datas: string[] = [];

  if (b.recorrencia === 'unica') {
    return inicio && inicio >= de && inicio <= ate ? [inicio] : [];
  }

  if (b.recorrencia === 'mensal') {
    for (let mes = desde.slice(0, 7); mes <= ate.slice(0, 7); mes = mesAnterior(mes, -1)) {
      const dia = diaNoMes(mes, b.dia_mes || 1);
      if (dia >= desde && dia <= ate) datas.push(dia);
    }
    return datas;
  }

  if (b.recorrencia === 'semanal') {
    const alvo = typeof b.dia_semana === 'number' ? b.dia_semana : 5;
    let dia = somarDias(desde, (alvo - diaDaSemana(desde) + 7) % 7);
    for (; dia <= ate; dia = somarDias(dia, 7)) datas.push(dia);
    return datas;
  }

  // quinzenal: de 14 em 14 dias a partir da primeira data.
  if (!inicio) return [];
  const saltos = inicio >= de ? 0 : Math.ceil(diasEntre(inicio, de) / 14);
  for (let dia = somarDias(inicio, saltos * 14); dia <= ate; dia = somarDias(dia, 14)) datas.push(dia);
  return datas;
}

/**
 * Cobranças que a ficha de um colaborador gera no mês: salário (menos o vale),
 * vale e cada vencimento dos benefícios. Nada é gerado antes de `desde`
 * (admissão ou dia do cadastro), para não nascer cobrança já atrasada de algo
 * que a loja pagou por fora antes de usar o sistema.
 */
export function cobrancasDoMes(colaborador: Colaborador, beneficios: Beneficio[], mes: string, desde?: string | null): CobrancaAutomatica[] {
  if (!ativo(colaborador)) return [];
  const limites = limitesDoMes(mes, `${mes}-01`);
  const admissao = diaValido(colaborador.data_admissao);
  let de = limites.inicio;
  for (const piso of [admissao, diaValido(desde)]) if (piso && piso > de) de = piso;
  const ate = limites.fim;
  if (de > ate) return [];

  const lista: CobrancaAutomatica[] = [];
  const salario = numeroSeguro(colaborador.salario);
  const rotuloMes = nomeDoMesCurto(limites.mes);

  if (salario > 0) {
    const vale = valorDoVale(colaborador);
    const diaVale = vale > 0 ? diaNoMes(limites.mes, colaborador.adiantamento_dia as number) : null;
    if (vale > 0 && diaVale && diaVale >= de) {
      lista.push({
        chave: `adiantamento:${colaborador.id}:${limites.mes}`,
        colaborador_id: colaborador.id,
        tipo: 'adiantamento',
        titulo: `Vale — ${rotuloMes}`,
        descricao: `${numeroSeguro(colaborador.adiantamento_percentual)}% do salário, pago antes.`,
        valor: vale,
        vencimento: diaVale,
        competencia: limites.mes,
      });
    }
    const diaSalario = diaNoMes(limites.mes, colaborador.dia_pagamento);
    if (diaSalario >= de) {
      // O vale só é descontado se também foi gerado neste mês.
      const descontado = vale > 0 && diaVale && diaVale >= de ? vale : 0;
      lista.push({
        chave: `salario:${colaborador.id}:${limites.mes}`,
        colaborador_id: colaborador.id,
        tipo: 'salario',
        titulo: `Salário — ${rotuloMes}`,
        descricao: descontado > 0 ? 'Salário do mês, já descontado o vale.' : 'Salário do mês.',
        valor: arredondar(salario - descontado),
        vencimento: diaSalario,
        competencia: limites.mes,
      });
    }
  }

  for (const b of beneficios) {
    if (b.colaborador_id !== colaborador.id) continue;
    for (const dia of datasDoBeneficio(b, de, ate)) {
      lista.push({
        chave: `beneficio:${b.id}:${dia}`,
        colaborador_id: colaborador.id,
        tipo: 'beneficio',
        titulo: b.nome.trim() || 'Benefício',
        descricao: ROTULO_RECORRENCIA[b.recorrencia] || '',
        valor: arredondar(numeroSeguro(b.valor)),
        vencimento: dia,
        competencia: limites.mes,
      });
    }
  }

  return lista.sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.chave.localeCompare(b.chave));
}

/** Quanto um benefício pesa por mês, em média. Benefício único não entra no custo fixo. */
export function custoMensalBeneficio(b: Beneficio): number {
  if (!ativo(b)) return 0;
  const valor = numeroSeguro(b.valor);
  if (b.recorrencia === 'mensal') return arredondar(valor);
  if (b.recorrencia === 'semanal') return arredondar((valor * 52) / 12);
  if (b.recorrencia === 'quinzenal') return arredondar((valor * 26) / 12);
  return 0;
}

/** Custo fixo mensal de um colaborador: salário mais benefícios recorrentes. */
export function custoFixoMensal(colaborador: Colaborador, beneficios: Beneficio[]): number {
  if (!ativo(colaborador)) return 0;
  const dosBeneficios = beneficios
    .filter((b) => b.colaborador_id === colaborador.id)
    .reduce((soma, b) => soma + custoMensalBeneficio(b), 0);
  return arredondar(numeroSeguro(colaborador.salario) + dosBeneficios);
}

// ---------------------------------------------------------------------------
// Ciclo de vida da cobrança
// ---------------------------------------------------------------------------

const TRANSICOES: Record<StatusSolicitacao, StatusSolicitacao[]> = {
  pendente: ['aprovado', 'recusado', 'cancelado'],
  aprovado: ['pago', 'cancelado'],
  recusado: [],
  pago: [],
  cancelado: [],
};

export function podeMudarStatus(de: StatusSolicitacao, para: StatusSolicitacao): boolean {
  return (TRANSICOES[de] || []).includes(para);
}

/** Categoria da conta a pagar que a cobrança vira no Financeiro. */
export function categoriaFinanceira(tipo: TipoSolicitacao): string {
  if (tipo === 'salario' || tipo === 'adiantamento' || tipo === 'bonus') return 'Salários';
  if (tipo === 'comissao') return 'Comissões';
  if (tipo === 'beneficio') return 'Benefícios';
  return 'Outros';
}

export type SituacaoSolicitacao = 'aguardando' | 'vencida' | 'vence_hoje' | 'a_pagar' | 'paga' | 'recusada' | 'cancelada';

export function situacaoSolicitacao(s: Pick<Solicitacao, 'status' | 'vencimento'>, hoje: string): SituacaoSolicitacao {
  if (s.status === 'pendente') return 'aguardando';
  if (s.status === 'pago') return 'paga';
  if (s.status === 'recusado') return 'recusada';
  if (s.status === 'cancelado') return 'cancelada';
  const vencimento = diaValido(s.vencimento);
  if (!vencimento || vencimento > hoje) return 'a_pagar';
  return vencimento === hoje ? 'vence_hoje' : 'vencida';
}

export interface ResumoFolha {
  /** Pedidos esperando a decisão do gestor. */
  aguardando: { quantidade: number; total: number };
  /** Aprovadas e ainda não pagas, com vencimento até hoje. */
  vencidas: { quantidade: number; total: number };
  /** Aprovadas e ainda não pagas, a vencer nos próximos 7 dias. */
  proximos7: { quantidade: number; total: number };
  /** Aprovadas e ainda não pagas, de qualquer data. */
  aPagar: { quantidade: number; total: number };
  /** Pagas com data de pagamento no mês. */
  pagoNoMes: number;
  /** Tudo o que vence no mês e não foi recusado nem cancelado. */
  previstoNoMes: number;
}

export function resumoFolha(solicitacoes: Solicitacao[], mes: string, hoje: string): ResumoFolha {
  const { inicio, fim } = limitesDoMes(mes, hoje);
  const limite7 = somarDias(hoje, 7);
  const r: ResumoFolha = {
    aguardando: { quantidade: 0, total: 0 },
    vencidas: { quantidade: 0, total: 0 },
    proximos7: { quantidade: 0, total: 0 },
    aPagar: { quantidade: 0, total: 0 },
    pagoNoMes: 0,
    previstoNoMes: 0,
  };
  const somar = (alvo: { quantidade: number; total: number }, valor: number) => {
    alvo.quantidade += 1;
    alvo.total += valor;
  };

  for (const s of solicitacoes) {
    const valor = numeroSeguro(s.valor);
    const vencimento = diaValido(s.vencimento) || '';
    if (s.status === 'pendente') somar(r.aguardando, valor);
    if (s.status === 'aprovado') {
      somar(r.aPagar, valor);
      if (vencimento && vencimento <= hoje) somar(r.vencidas, valor);
      else if (vencimento && vencimento <= limite7) somar(r.proximos7, valor);
    }
    const pagoEm = diaValido(s.pago_em);
    if (s.status === 'pago' && pagoEm && pagoEm >= inicio && pagoEm <= fim) r.pagoNoMes += valor;
    if ((s.status === 'aprovado' || s.status === 'pago') && vencimento >= inicio && vencimento <= fim) r.previstoNoMes += valor;
  }

  for (const grupo of [r.aguardando, r.vencidas, r.proximos7, r.aPagar]) grupo.total = arredondar(grupo.total);
  r.pagoNoMes = arredondar(r.pagoNoMes);
  r.previstoNoMes = arredondar(r.previstoNoMes);
  return r;
}

// ---------------------------------------------------------------------------
// Pedido novo (validação)
// ---------------------------------------------------------------------------

export interface PedidoNovo {
  tipo: TipoSolicitacao;
  titulo: string;
  descricao: string;
  valor: number;
  vencimento: string;
}

/**
 * Confere um pedido antes de gravar. Devolve a mensagem de erro ou null.
 * Pedido de material pode não ter valor; pedido de dinheiro precisa de valor e motivo.
 */
export function validarPedido(pedido: PedidoNovo, quem: 'colaborador' | 'gestor'): string | null {
  const permitidos = quem === 'colaborador' ? TIPOS_DO_COLABORADOR : [...TIPOS_DO_GESTOR, 'pedido' as const];
  if (!permitidos.includes(pedido.tipo)) return 'Este tipo de pedido não pode ser aberto por você.';
  if (!pedido.titulo.trim()) return 'Dê um título ao pedido.';
  if (pedido.titulo.trim().length > 120) return 'Título muito longo (até 120 letras).';
  if (!Number.isFinite(pedido.valor) || pedido.valor < 0) return 'Valor inválido.';
  if (pedido.valor > 1_000_000) return 'Valor acima do limite.';
  if (pedido.tipo !== 'pedido' && pedido.valor <= 0) return 'Informe o valor.';
  if (quem === 'colaborador' && pedido.descricao.trim().length < 5) return 'Explique o motivo do pedido.';
  if (!diaValido(pedido.vencimento)) return 'Data inválida.';
  return null;
}

// ---------------------------------------------------------------------------
// Painel do vendedor
// ---------------------------------------------------------------------------

export interface Desempenho {
  quantidade: number;
  faturamento: number;
  ticketMedio: number;
  /** Ticket médio da loja inteira no mesmo período. */
  ticketMedioLoja: number;
  percentualComissao: number;
  baseComissao: BaseComissao;
  comissaoPrevista: number;
  meta: number;
  /** 0 a 100+; null quando não há meta. */
  percentualMeta: number | null;
  faltaParaMeta: number;
  /** Quanto precisa vender por dia até o fim do mês para bater a meta. */
  ritmoNecessario: number;
  diasRestantes: number;
  /** Posição no faturamento entre os vendedores da loja (1 = primeiro); null sem vendas. */
  posicao: number | null;
  totalVendedores: number;
  /** Faturamento no mesmo trecho do mês passado (dia 1 até o mesmo dia). */
  faturamentoMesPassado: number;
  /** Dias desde a última venda no mês; null se ainda não vendeu. */
  diasSemVender: number | null;
  porDia: Array<{ dia: string; faturamento: number; quantidade: number }>;
  /** Quanto vendeu hoje. */
  faturamentoHoje: number;
  /** Quanto precisava vender hoje para seguir no ritmo da meta (conta sem as vendas de hoje). */
  metaDeHoje: number;
  /** Vendedores do mês, do que mais vendeu para o que menos vendeu. */
  ranking: Array<{ vendedor: string; faturamento: number; quantidade: number; eu: boolean }>;
}

export interface EntradaDesempenho {
  nomeVendedor: string;
  vendasMes: VendaFinanceiro[];
  vendasMesPassado: VendaFinanceiro[];
  regras: RegraComissao[];
  meta: number;
  mes: string;
  hoje: string;
}

export function calcularDesempenho(e: EntradaDesempenho): Desempenho {
  const { inicio, fim } = limitesDoMes(e.mes, e.hoje);
  const ate = e.hoje < fim && e.hoje >= inicio ? e.hoje : fim;
  const chave = chaveVendedor(e.nomeVendedor);

  const ranking = calcularComissoes(e.vendasMes, e.regras, inicio, fim).filter((c) => chaveVendedor(c.vendedor) && c.vendedor !== 'Sem vendedor');
  const todos = calcularComissoes(e.vendasMes, e.regras, inicio, fim);
  let indice = ranking.findIndex((c) => chaveVendedor(c.vendedor) === chave);
  if (indice < 0) indice = ranking.findIndex((c) => nomesVendedorCompativeis(c.vendedor, e.nomeVendedor));
  const meu = indice >= 0 ? ranking[indice] : null;
  const regra =
    e.regras.find((r) => chaveVendedor(r.vendedor) === chave) ||
    e.regras.find((r) => nomesVendedorCompativeis(r.vendedor, e.nomeVendedor));

  const totalLoja = todos.reduce((s, c) => s + c.faturamento, 0);
  const quantidadeLoja = todos.reduce((s, c) => s + c.quantidade, 0);

  const porDiaMapa = new Map<string, { faturamento: number; quantidade: number }>();
  let ultimaVenda: string | null = null;
  for (const venda of e.vendasMes) {
    if (
      venda.ativo === false ||
      !(chaveVendedor(venda.vendedor) === chave || nomesVendedorCompativeis(venda.vendedor, e.nomeVendedor)) ||
      !vendaEntraNoResumo(venda, inicio, fim)
    ) {
      continue;
    }
    const dia = diaNoFusoDaLoja(venda.dataPagamento ?? null) as string;
    const atual = porDiaMapa.get(dia) || { faturamento: 0, quantidade: 0 };
    atual.faturamento += numeroSeguro(venda.valor);
    atual.quantidade += 1;
    porDiaMapa.set(dia, atual);
    if (!ultimaVenda || dia > ultimaVenda) ultimaVenda = dia;
  }

  // Mesmo trecho do mês passado: do dia 1 até o mesmo dia do mês.
  const mesPassado = mesAnterior(e.mes);
  const limitesPassado = limitesDoMes(mesPassado, `${mesPassado}-01`);
  const ateMesPassado = diaNoMes(mesPassado, Number(ate.slice(8)));
  const comissoesPassado = calcularComissoes(e.vendasMesPassado, [], limitesPassado.inicio, ateMesPassado);
  const passado =
    comissoesPassado.find((c) => chaveVendedor(c.vendedor) === chave) ||
    comissoesPassado.find((c) => nomesVendedorCompativeis(c.vendedor, e.nomeVendedor));

  const faturamento = meu?.faturamento || 0;
  const quantidade = meu?.quantidade || 0;
  const meta = Math.max(0, numeroSeguro(e.meta));
  const falta = Math.max(0, arredondar(meta - faturamento));
  const diasRestantes = e.hoje >= inicio && e.hoje <= fim ? diasEntre(e.hoje, fim) + 1 : 0;
  const faturamentoHoje = arredondar(porDiaMapa.get(e.hoje)?.faturamento || 0);
  const faltavaHoje = Math.max(0, arredondar(meta - (faturamento - faturamentoHoje)));

  return {
    quantidade,
    faturamento,
    ticketMedio: quantidade > 0 ? arredondar(faturamento / quantidade) : 0,
    ticketMedioLoja: quantidadeLoja > 0 ? arredondar(totalLoja / quantidadeLoja) : 0,
    percentualComissao: meu?.percentual ?? (regra ? numeroSeguro(regra.percentual) : 0),
    baseComissao: meu?.base ?? (regra?.base === 'lucro' ? 'lucro' : 'faturamento'),
    comissaoPrevista: meu?.comissao || 0,
    meta,
    percentualMeta: meta > 0 ? arredondar((faturamento / meta) * 100) : null,
    faltaParaMeta: meta > 0 ? falta : 0,
    ritmoNecessario: meta > 0 && diasRestantes > 0 ? arredondar(falta / diasRestantes) : 0,
    diasRestantes,
    posicao: meu ? indice + 1 : null,
    totalVendedores: ranking.length,
    faturamentoMesPassado: passado?.faturamento || 0,
    diasSemVender: ultimaVenda && e.hoje >= ultimaVenda ? diasEntre(ultimaVenda, e.hoje) : null,
    porDia: [...porDiaMapa.entries()]
      .map(([dia, v]) => ({ dia, faturamento: arredondar(v.faturamento), quantidade: v.quantidade }))
      .sort((a, b) => a.dia.localeCompare(b.dia)),
    faturamentoHoje,
    metaDeHoje: meta > 0 && diasRestantes > 0 ? arredondar(faltavaHoje / diasRestantes) : 0,
    ranking: ranking.map((c, i) => ({ vendedor: c.vendedor, faturamento: c.faturamento, quantidade: c.quantidade, eu: i === indice })),
  };
}

export interface Dica {
  tom: 'bom' | 'atencao' | 'ideia';
  texto: string;
}

function reais(valor: number): string {
  return `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Dicas curtas a partir dos números do próprio vendedor. No máximo 4, as mais úteis primeiro. */
export function gerarDicas(d: Desempenho): Dica[] {
  const dicas: Dica[] = [];

  if (d.quantidade === 0) {
    dicas.push({ tom: 'atencao', texto: 'Você ainda não tem venda registrada neste mês. Confira se seu nome está sendo escolhido no campo "vendedor" do PDV.' });
  } else if (d.diasSemVender !== null && d.diasSemVender >= 3) {
    dicas.push({ tom: 'atencao', texto: `Faz ${d.diasSemVender} dias desde a sua última venda. Vale chamar no WhatsApp os clientes que pediram orçamento e não fecharam.` });
  }

  if (d.meta > 0) {
    if (d.faltaParaMeta <= 0) {
      dicas.push({ tom: 'bom', texto: `Meta do mês batida (${Math.round(d.percentualMeta || 0)}%). O que vender daqui para frente é bônus.` });
    } else if (d.diasRestantes > 0) {
      dicas.push({
        tom: 'ideia',
        texto: `Faltam ${reais(d.faltaParaMeta)} para a meta: ${reais(d.ritmoNecessario)} por dia nos ${d.diasRestantes} dias que restam.`,
      });
    }
  }

  if (d.quantidade >= 3 && d.ticketMedioLoja > 0 && d.ticketMedio < d.ticketMedioLoja * 0.85) {
    dicas.push({
      tom: 'ideia',
      texto: `Seu ticket médio (${reais(d.ticketMedio)}) está abaixo do da loja (${reais(d.ticketMedioLoja)}). Ofereça capa, película e carregador junto do aparelho.`,
    });
  }

  if (d.faturamentoMesPassado > 0 && d.faturamento > 0) {
    const variacao = Math.round(((d.faturamento - d.faturamentoMesPassado) / d.faturamentoMesPassado) * 100);
    if (variacao >= 10) dicas.push({ tom: 'bom', texto: `Você está ${variacao}% acima do mesmo período do mês passado.` });
    if (variacao <= -10) dicas.push({ tom: 'atencao', texto: `Você está ${Math.abs(variacao)}% abaixo do mesmo período do mês passado (${reais(d.faturamentoMesPassado)}).` });
  }

  if (d.percentualComissao > 0 && d.baseComissao === 'lucro') {
    dicas.push({ tom: 'ideia', texto: 'Sua comissão é sobre o lucro: cada desconto que você dá sai também da sua comissão.' });
  }

  if (d.posicao === 1 && d.totalVendedores > 1) {
    dicas.push({ tom: 'bom', texto: 'Você é quem mais vendeu na loja neste mês.' });
  }

  return dicas.slice(0, 4);
}

// ---------------------------------------------------------------------------
// Fechamento de comissão
// ---------------------------------------------------------------------------

/** Comissão do mês de cada colaborador, pronta para virar cobrança. Só quem tem comissão a receber. */
export function comissoesParaFechar(
  colaboradores: Colaborador[],
  vendas: VendaFinanceiro[],
  regras: RegraComissao[],
  mes: string
): Array<{ colaborador: Colaborador; comissao: number; faturamento: number; quantidade: number; percentual: number; base: BaseComissao }> {
  const { inicio, fim } = limitesDoMes(mes, `${mes}-01`);
  const listaComissoes = calcularComissoes(vendas, regras, inicio, fim);
  return colaboradores
    .filter(ativo)
    .map((colaborador) => {
      const c = buscarComissaoDoColaborador(colaborador, listaComissoes);
      return { colaborador, comissao: c?.comissao || 0, faturamento: c?.faturamento || 0, quantidade: c?.quantidade || 0, percentual: c?.percentual || 0, base: c?.base || ('faturamento' as BaseComissao) };
    })
    .filter((linha) => linha.comissao > 0);
}

export function chaveComissao(colaboradorId: string, mes: string): string {
  return `comissao:${colaboradorId}:${mes}`;
}

export function tituloComissao(mes: string): string {
  return `Comissão — ${nomeDoMesCurto(mes)}`;
}

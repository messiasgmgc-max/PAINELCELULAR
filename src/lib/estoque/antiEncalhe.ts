import { estaNoEstoque, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';

export type NivelEncalhe = 'normal' | 'atencao' | 'critico';

export type AcaoAntiEncalhe = 'manter' | 'destacar_vitrine' | 'empurrar_atacado' | 'desconto_giro';

export interface AparelhoAntiEncalhe extends EstadoCicloAparelho {
  id?: string;
  marca?: string | null;
  modelo?: string | null;
  capacidade?: string | null;
  cor?: string | null;
  custo?: unknown;
  preco?: unknown;
  preco_venda?: unknown;
  precoAtacado?: unknown;
  preco_atacado?: unknown;
  dataCadastro?: string | null;
  data_entrada?: string | null;
  created_at?: string | null;
}

export interface ItemEncalhado {
  id: string;
  descricao: string;
  diasParado: number;
  custo: number;
  precoVenda: number;
  nivel: NivelEncalhe;
  acaoSugerida: AcaoAntiEncalhe;
  rotuloAcao: string;
}

export interface ResumoAntiEncalhe {
  totalNoEstoque: number;
  emAtencao: number;
  criticos: number;
  capitalParadoAtencao: number;
  capitalParadoCritico: number;
  topItens: ItemEncalhado[];
}

export const DIAS_ATENCAO_ENCALHE = 20;
export const DIAS_CRITICO_ENCALHE = 40;

const ROTULO_ACAO: Record<AcaoAntiEncalhe, string> = {
  manter: 'Giro normal',
  destacar_vitrine: 'Destacar na vitrine',
  empurrar_atacado: 'Ofertar no atacado',
  desconto_giro: 'Desconto de giro',
};

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function reais(v: number): number {
  return Math.round(v * 100) / 100;
}

function descricaoItem(a: AparelhoAntiEncalhe): string {
  const modelo = String(a.modelo || '').trim();
  const marca = String(a.marca || '').trim();
  const base = marca && !modelo.toLowerCase().includes(marca.toLowerCase()) ? `${marca} ${modelo}` : modelo;
  return [base, a.capacidade, a.cor].map((p) => String(p || '').trim()).filter(Boolean).join(' ') || 'Aparelho';
}

export function diasNoEstoque(
  a: Pick<AparelhoAntiEncalhe, 'dataCadastro' | 'data_entrada' | 'created_at'>,
  agora: Date = new Date()
): number {
  const ref = a.data_entrada || a.dataCadastro || a.created_at;
  if (!ref) return 0;
  const dt = new Date(ref);
  if (Number.isNaN(dt.getTime())) return 0;
  return Math.max(0, Math.floor((agora.getTime() - dt.getTime()) / 86400000));
}

export function classificarEncalhe(dias: number, custo: number, precoVenda: number): { nivel: NivelEncalhe; acao: AcaoAntiEncalhe } {
  if (dias >= DIAS_CRITICO_ENCALHE) {
    // Se ainda tem folga de margem acima do custo, sugerimos desconto de giro; senão, empurrar no atacado.
    const temFolga = precoVenda > 0 && custo > 0 && precoVenda > custo * 1.12;
    return { nivel: 'critico', acao: temFolga ? 'desconto_giro' : 'empurrar_atacado' };
  }
  if (dias >= DIAS_ATENCAO_ENCALHE) {
    return { nivel: 'atencao', acao: 'destacar_vitrine' };
  }
  return { nivel: 'normal', acao: 'manter' };
}

/**
 * Analisa o estoque ativo para apontar capital parado e sugerir ações comerciais rápidas.
 */
export function analisarAntiEncalhe(aparelhos: AparelhoAntiEncalhe[], agora: Date = new Date(), limiteTop = 8): ResumoAntiEncalhe {
  const ativos = aparelhos.filter((a) => estaNoEstoque(a));
  const encalhados: ItemEncalhado[] = [];
  let emAtencao = 0;
  let criticos = 0;
  let capitalParadoAtencao = 0;
  let capitalParadoCritico = 0;

  for (const a of ativos) {
    const dias = diasNoEstoque(a, agora);
    const custo = reais(num(a.custo));
    const precoVenda = reais(num(a.preco_venda ?? a.preco));
    const { nivel, acao } = classificarEncalhe(dias, custo, precoVenda);

    if (nivel === 'atencao') {
      emAtencao += 1;
      capitalParadoAtencao += custo;
    } else if (nivel === 'critico') {
      criticos += 1;
      capitalParadoCritico += custo;
    }

    if (nivel !== 'normal') {
      const descricao = descricaoItem(a);
      encalhados.push({
        id: a.id || `${descricao}-${encalhados.length}`,
        descricao,
        diasParado: dias,
        custo,
        precoVenda,
        nivel,
        acaoSugerida: acao,
        rotuloAcao: ROTULO_ACAO[acao],
      });
    }
  }

  encalhados.sort((x, y) => y.diasParado - x.diasParado || y.custo - x.custo);

  return {
    totalNoEstoque: ativos.length,
    emAtencao,
    criticos,
    capitalParadoAtencao: reais(capitalParadoAtencao),
    capitalParadoCritico: reais(capitalParadoCritico),
    topItens: encalhados.slice(0, limiteTop),
  };
}

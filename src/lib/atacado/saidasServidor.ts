import type { SupabaseClient } from '@supabase/supabase-js';
import { estaNoEstoque, patchRestauracao, patchSaida, type EstadoCicloAparelho } from '@/lib/estoque/ciclo';
import { aplicarMudancaEstoque } from '@/lib/estoque/movimentacoes';
import {
  itemDaSaida,
  nomeDoLojista,
  numeroDaSaida,
  validarNovaSaida,
  type AparelhoParaSaida,
  type EventoSaida,
  type FotoSaida,
  type ItemSaida,
  type SaidaAtacado,
} from './saidas';

/**
 * Saída de atacado no servidor: o que mexe no banco e é usado tanto pela rota do painel
 * (/api/atacado/saidas) quanto pelo bot do WhatsApp (foto no grupo de atacado).
 */

export const BUCKET_FOTOS_SAIDA = 'vendas-anexos';
export const MIGRATION_SAIDAS =
  'Falta rodar supabase/migrations/20261208_saidas_atacado.sql no Supabase para usar a saída de atacado.';

export function faltaMigrationSaidas(mensagem: unknown): boolean {
  return /saidas_atacado|does not exist|schema cache/i.test(String(mensagem || ''));
}

export function comoSaida(linha: Record<string, unknown>): SaidaAtacado {
  return {
    ...(linha as unknown as SaidaAtacado),
    itens: Array.isArray(linha.itens) ? (linha.itens as ItemSaida[]) : [],
    fotos: Array.isArray(linha.fotos) ? (linha.fotos as FotoSaida[]) : [],
    eventos: Array.isArray(linha.eventos) ? (linha.eventos as EventoSaida[]) : [],
  };
}

export function eventoSaida(tipo: EventoSaida['tipo'], por: string, detalhe: string): EventoSaida {
  return { tipo, por, em: new Date().toISOString(), detalhe };
}

export interface NovaSaidaServidor {
  lojaId: string;
  lojista: string;
  telefone?: string | null;
  /** Aparelhos já lidos do banco desta loja (o estado de estoque é conferido de novo na hora de tirar). */
  aparelhos: Array<AparelhoParaSaida & EstadoCicloAparelho>;
  precos?: Record<string, unknown>;
  /** Itens anotados sem mexer no estoque (ver itemAvulsoDaSaida). */
  avulsos?: ItemSaida[];
  observacao?: string | null;
  criadoPor: { id?: string | null; nome: string };
  /** Texto do primeiro evento do histórico, depois de "N item(ns) para Lojista". */
  complementoEvento?: string;
}

export type ResultadoNovaSaida =
  | { ok: true; saida: SaidaAtacado; pulados: string[] }
  | { ok: false; status: number; erro: string; migrationPendente?: boolean };

/**
 * Tira os aparelhos do estoque (status vendido, cliente = lojista) e grava a saída aberta.
 * Se a gravação falhar, os aparelhos voltam: não ficam fora do estoque sem dono.
 */
export async function criarSaidaAtacado(supabase: SupabaseClient, e: NovaSaidaServidor): Promise<ResultadoNovaSaida> {
  const lojista = nomeDoLojista(e.lojista);
  const avulsos = e.avulsos || [];
  const precos = e.precos || {};

  const fora = e.aparelhos.find((a) => !estaNoEstoque(a));
  if (fora) return { ok: false, status: 409, erro: `${itemDaSaida(fora).descricao} não está mais no estoque (já saiu ou foi vendido).` };
  const problema = validarNovaSaida({ lojista, aparelhos: e.aparelhos, avulsos: avulsos.length });
  if (problema) return { ok: false, status: 400, erro: problema };

  // Confere que a tabela existe antes de tirar qualquer aparelho do estoque.
  const sonda = await supabase.from('saidas_atacado').select('id').limit(1);
  if (sonda.error) {
    if (faltaMigrationSaidas(sonda.error.message)) return { ok: false, status: 503, erro: MIGRATION_SAIDAS, migrationPendente: true };
    throw sonda.error;
  }

  const id = crypto.randomUUID();
  const numero = numeroDaSaida(id);
  const contexto = { lojaId: e.lojaId, usuarioId: e.criadoPor.id || null, usuarioNome: e.criadoPor.nome };
  const itens: ItemSaida[] = [];
  const pulados: string[] = [];
  for (const a of e.aparelhos) {
    const r = await aplicarMudancaEstoque(supabase, {
      ...contexto,
      ids: [a.id],
      patch: { ...patchSaida('vendido', 'venda'), cliente: lojista },
      tipo: 'saida',
      origem: 'atacado',
      observacao: `Saída de atacado #${numero} para ${lojista}`,
      camposAuditados: ['cliente'],
      filtroElegivel: (estado) => estaNoEstoque(estado),
    });
    if (r.afetados > 0) itens.push(itemDaSaida(a, Number(precos[a.id])));
    else pulados.push(itemDaSaida(a).descricao);
  }
  if (itens.length === 0 && avulsos.length === 0) {
    return { ok: false, status: 409, erro: 'Esses aparelhos acabaram de sair do estoque por outra tela. Confira e tente de novo.' };
  }
  const todos = [...itens, ...avulsos];

  const linha = {
    id,
    loja_id: e.lojaId,
    lojista_nome: lojista,
    lojista_telefone: String(e.telefone || '').replace(/\D/g, '').slice(0, 15) || null,
    itens: todos,
    fotos: [],
    eventos: [
      eventoSaida(
        'saida',
        e.criadoPor.nome,
        `${todos.length} ${avulsos.length > 0 ? 'item(ns)' : 'aparelho(s)'} para ${lojista}${e.complementoEvento ? ` ${e.complementoEvento}` : ''}`
      ),
    ],
    situacao: 'aberta',
    observacao: e.observacao || null,
    criado_por_id: e.criadoPor.id || null,
    criado_por_nome: e.criadoPor.nome,
  };
  const { data: criada, error: erroInsert } = await supabase.from('saidas_atacado').insert(linha).select('*').single();
  if (erroInsert || !criada) {
    if (itens.length > 0) {
      await aplicarMudancaEstoque(supabase, {
        ...contexto,
        ids: itens.map((i) => i.aparelhoId),
        patch: { ...patchRestauracao(), cliente: null },
        tipo: 'restauracao',
        origem: 'devolucao',
        observacao: `Saída de atacado #${numero} não foi gravada: aparelhos devolvidos`,
        camposAuditados: ['cliente'],
      }).catch((err) => console.error('Falha ao devolver aparelhos de saída não gravada:', err));
    }
    throw erroInsert || new Error('Saída não gravada');
  }

  return { ok: true, saida: comoSaida(criada), pulados };
}

const EXTENSAO_POR_TIPO: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Guarda a foto no bucket privado e devolve o caminho (null se o envio falhar). */
export async function guardarFotoDeSaida(
  supabase: SupabaseClient,
  pasta: string,
  conteudo: Buffer,
  tipo: string
): Promise<string | null> {
  const extensao = EXTENSAO_POR_TIPO[String(tipo || '').toLowerCase()] || 'jpg';
  const caminho = `${pasta}/whatsapp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${extensao}`;
  const envio = await supabase.storage.from(BUCKET_FOTOS_SAIDA).upload(caminho, conteudo, {
    contentType: EXTENSAO_POR_TIPO[String(tipo || '').toLowerCase()] ? tipo : 'image/jpeg',
    upsert: false,
  });
  if (envio.error) {
    console.warn('[Saída atacado] Foto não guardada:', envio.error.message);
    return null;
  }
  return caminho;
}

/** Pasta das fotos de uma saída (a mesma que o painel usa). */
export function pastaDaSaida(lojaId: string, saidaId: string): string {
  return `${lojaId}/atacado/${saidaId}`;
}

/** Acrescenta uma foto já guardada no bucket à saída, com o evento no histórico. */
export async function anexarFotoNaSaida(
  supabase: SupabaseClient,
  e: { lojaId: string; saidaId: string; caminho: string; por: string; detalhe?: string }
): Promise<boolean> {
  const { data: saida, error } = await supabase
    .from('saidas_atacado')
    .select('id, fotos, eventos')
    .eq('id', e.saidaId)
    .eq('loja_id', e.lojaId)
    .maybeSingle();
  if (error || !saida) return false;

  const em = new Date().toISOString();
  const foto: FotoSaida = { caminho: e.caminho, enviado_por: e.por, em };
  const fotos = [...(Array.isArray(saida.fotos) ? (saida.fotos as FotoSaida[]) : []), foto];
  const eventos = [
    ...(Array.isArray(saida.eventos) ? (saida.eventos as EventoSaida[]) : []),
    { tipo: 'foto', por: e.por, em, detalhe: e.detalhe || 'Foto anexada' } satisfies EventoSaida,
  ];
  const { error: erroUpdate } = await supabase.from('saidas_atacado').update({ fotos, eventos }).eq('id', e.saidaId).eq('loja_id', e.lojaId);
  return !erroUpdate;
}

/** Saída aberta em que o aparelho ainda está com o lojista (para não registrar duas vezes). */
export async function acharSaidaAbertaComAparelho(
  supabase: SupabaseClient,
  lojaId: string,
  aparelhoId: string
): Promise<SaidaAtacado | null> {
  const { data, error } = await supabase
    .from('saidas_atacado')
    .select('*')
    .eq('loja_id', lojaId)
    .eq('situacao', 'aberta')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error || !data) return null;
  const linha = data.find((l) =>
    (Array.isArray(l.itens) ? (l.itens as ItemSaida[]) : []).some((i) => i.aparelhoId === aparelhoId && i.situacao === 'fora')
  );
  return linha ? comoSaida(linha) : null;
}

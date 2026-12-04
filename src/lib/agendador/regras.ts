/**
 * Agendador interno.
 *
 * O painel roda num servidor Node que fica de pé (Coolify), não na Vercel: o "Vercel Cron"
 * citado nas rotas /api/cron nunca disparou ali. Este agendador chama essas rotas de dentro
 * do próprio servidor, uma vez por dia.
 *
 * Só entram tarefas que podem repetir sem estrago (um reinício do servidor refaz a do dia):
 *  - backup diário: regrava o arquivo do dia;
 *  - cobrança do crediário: cada parcela guarda o dia da última cobrança.
 * A verificação de planos fica de fora: repetida, mandaria o mesmo aviso duas vezes.
 */

import { diaNoFusoDaLoja, FUSO_LOJA } from '../dashboard/resumo';

export interface TarefaAgendada {
  id: string;
  rota: string;
  /** Roda a partir desta hora (horário de Brasília)... */
  horaInicio: number;
  /** ...e só até antes desta. Mensagem para cliente não sai de madrugada. */
  horaFim: number;
}

export const TAREFAS_AGENDADAS: TarefaAgendada[] = [
  { id: 'backup-diario', rota: '/api/cron/backup-diario', horaInicio: 3, horaFim: 24 },
  { id: 'crediario-cobrancas', rota: '/api/cron/crediario-cobrancas', horaInicio: 9, horaFim: 19 },
];

export function horaNaLoja(agora: Date): number {
  const hora = new Intl.DateTimeFormat('en-GB', { timeZone: FUSO_LOJA, hour: '2-digit', hourCycle: 'h23' }).format(agora);
  return Number(hora);
}

/** Tarefas que ainda não rodaram hoje e estão dentro do horário. */
export function tarefasDevidas(
  agora: Date,
  ultimaExecucao: Record<string, string | undefined>,
  tarefas: TarefaAgendada[] = TAREFAS_AGENDADAS
): TarefaAgendada[] {
  const hoje = diaNoFusoDaLoja(agora);
  const hora = horaNaLoja(agora);
  return tarefas.filter((t) => ultimaExecucao[t.id] !== hoje && hora >= t.horaInicio && hora < t.horaFim);
}

export type MotivoParado = 'desligado' | 'sem_segredo' | 'desenvolvimento';

/** Por que o agendador não deve rodar neste ambiente (null = pode rodar). */
export function motivoParaNaoRodar(env: Record<string, string | undefined>): MotivoParado | null {
  if ((env.AGENDADOR_INTERNO || '').toLowerCase() === 'off') return 'desligado';
  if (env.NODE_ENV !== 'production') return 'desenvolvimento';
  if (!env.CRON_SECRET) return 'sem_segredo';
  return null;
}

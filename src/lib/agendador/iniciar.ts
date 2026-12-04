import { diaNoFusoDaLoja } from '../dashboard/resumo';
import { motivoParaNaoRodar, tarefasDevidas, type TarefaAgendada } from './regras';

const INTERVALO_MS = 5 * 60 * 1000;
const LIMITE_CHAMADA_MS = 10 * 60 * 1000;

const estado = globalThis as unknown as { __agendadorPhoneCenter?: boolean };
const ultimaExecucao: Record<string, string | undefined> = {};

async function rodar(tarefa: TarefaAgendada): Promise<void> {
  const porta = process.env.PORT || '3000';
  // Marca antes de chamar: uma tarefa lenta não é disparada de novo pelo próximo tique.
  ultimaExecucao[tarefa.id] = diaNoFusoDaLoja(new Date()) || undefined;
  try {
    const resposta = await fetch(`http://127.0.0.1:${porta}${tarefa.rota}`, {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      signal: AbortSignal.timeout(LIMITE_CHAMADA_MS),
    });
    console.log(`[agendador] ${tarefa.id}: HTTP ${resposta.status}`);
    // Falhou: libera para o próximo tique tentar outra vez.
    if (!resposta.ok) ultimaExecucao[tarefa.id] = undefined;
  } catch (erro) {
    ultimaExecucao[tarefa.id] = undefined;
    console.error(`[agendador] ${tarefa.id} falhou:`, erro instanceof Error ? erro.message : erro);
  }
}

async function tique(): Promise<void> {
  for (const tarefa of tarefasDevidas(new Date(), ultimaExecucao)) await rodar(tarefa);
}

/** Liga o agendador uma única vez por processo. Chamado pelo src/instrumentation.ts. */
export function iniciarAgendador(): void {
  if (estado.__agendadorPhoneCenter) return;
  estado.__agendadorPhoneCenter = true;

  const motivo = motivoParaNaoRodar(process.env);
  if (motivo) {
    if (motivo === 'sem_segredo') console.warn('[agendador] CRON_SECRET não configurado: backup diário e cobrança automática não vão rodar.');
    return;
  }

  console.log('[agendador] ligado: backup diário e cobrança do crediário.');
  const timer = setInterval(() => void tique(), INTERVALO_MS);
  timer.unref?.();
  // Primeira checagem logo depois de o servidor subir.
  setTimeout(() => void tique(), 60_000).unref?.();
}

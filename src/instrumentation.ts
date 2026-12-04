/** Roda uma vez quando o servidor Next sobe. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { iniciarAgendador } = await import('./lib/agendador/iniciar');
  iniciarAgendador();
}

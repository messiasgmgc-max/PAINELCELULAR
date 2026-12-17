export function credencialTransporteEvolution() {
  if (process.env.N8N_EVOLUTION_URL?.trim()) return process.env.N8N_EVOLUTION_TOKEN?.trim() || '';
  return process.env.EVOLUTION_API_KEY?.trim() || '';
}

export function fetchEvolution(destino: string, init: RequestInit = {}) {
  const ponte = process.env.N8N_EVOLUTION_URL?.trim();
  if (!ponte) return fetch(destino, init);

  const token = process.env.N8N_EVOLUTION_TOKEN?.trim();
  if (!token) throw new Error('Credencial da ponte n8n não configurada.');
  const { pathname, search } = new URL(destino);
  return fetch(ponte, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-phonecenter-token': token },
    body: JSON.stringify({
      caminho: pathname + search,
      metodo: init.method || 'GET',
      dados: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    }),
    signal: init.signal ?? AbortSignal.timeout(30_000),
    cache: 'no-store',
    redirect: 'error',
  });
}

/**
 * Endereço do Contador. Com NEXT_PUBLIC_CONTADOR_URL definido (ex.:
 * https://contador.phonecenter.tech) o painel abre no subdomínio; sem ela, abre
 * em /contador no mesmo endereço, sem precisar configurar nada.
 */
export function urlDoContador(): string {
  return (process.env.NEXT_PUBLIC_CONTADOR_URL || '').trim().replace(/\/+$/, '') || '/contador';
}

/** Host é o subdomínio do Contador (contador.qualquer-coisa)? */
export function ehHostDoContador(host: string | null | undefined): boolean {
  return /^contador\./i.test(String(host || ''));
}

/** Endereço do painel principal, visto de dentro do Contador. */
export function urlDoPainel(host: string | null | undefined): string {
  const configurado = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (!ehHostDoContador(host)) return '/';
  return configurado || `https://${String(host).replace(/^contador\./i, 'app.')}`;
}

export function rotuloCondicao(valor: unknown): string {
  const condicao = String(valor ?? '').toLowerCase().replace(/[\s_/-]/g, '');
  if (['novo','lacrado','novolacrado','lacradonovo','new','sealed'].includes(condicao)) return ' · Novo lacrado';
  if (['seminovo','usado'].includes(condicao)) return ' · Seminovo';
  if (condicao === 'danificado') return ' · Danificado';
  return '';
}

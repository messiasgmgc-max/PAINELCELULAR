export const ajudaGrupo = 'Neste grupo use !config entradas, !config vendas, !config estoque, !config atacado ou !config off.';

export function lerConfig(texto: string) {
  const m = /^!config[ \t]+(entradas|vendas|estoque|atacado|off)(?:[ \t]+([^\r\n]{1,150}))?$/i.exec(texto.trim());
  return m ? { canal: m[1].toLowerCase(), loja: m[2]?.trim() || '' } : null;
}

export function numeroParticipante(jid: string) {
  return /^([1-9]\d{9,14})(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/.exec(jid)?.[1];
}

export function respostaConfig(status: string, canal: string) {
  switch (status) {
    case 'ok': return canal === 'off' ? 'Grupo desvinculado. Avisos desativados.' : 'Grupo configurado para ' + canal + '.';
    case 'livre': return 'Este grupo já está desativado.';
    case 'ocupado': return 'Canal ocupado. Use !config off no grupo anterior ou desvincule pelo painel.';
    case 'ambiguo': return 'Seu número gerencia várias lojas. Use !config ' + canal + ' Nome exato da loja.';
    case 'repetido': return '';
    default: return 'Não foi possível confirmar o vínculo. Confira o número do responsável, o plano e os grupos no painel.';
  }
}

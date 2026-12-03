/**
 * Conexão do WhatsApp PRÓPRIO de cada loja na Evolution API (QR Code).
 *
 * Cada loja ganha a instância `loja-<lojaId>`. O webhook dessa instância aponta
 * para /api/webhook/evolution, que já resolve a loja pelo nome da instância
 * (resolverLojaId) e responde pela mesma instância. O envio de mensagens do
 * painel (whatsappService.getEvolutionConfig) passa a usar o número da loja
 * assim que a sessão fica `connected`.
 *
 * Funções puras aqui; a rota /api/whatsapp/conexao faz as chamadas HTTP.
 */

export const EVENTOS_WEBHOOK_LOJA = ['QRCODE_UPDATED', 'CONNECTION_UPDATE', 'MESSAGES_UPSERT'] as const;

export type StatusConexaoLoja = 'connected' | 'qr_code' | 'connecting' | 'disconnected';

export function nomeInstanciaLoja(lojaId: string): string {
  const id = String(lojaId || '').trim();
  if (!/^[0-9a-f-]{30,}$/i.test(id)) throw new Error('ID de loja inválido para a instância do WhatsApp.');
  return `loja-${id}`;
}

/** URL do webhook com o segredo em `?token=` (aceito por security.ts nas duas versões da Evolution). */
export function urlWebhookLoja(baseApp: string, segredo?: string | null): string {
  const base = String(baseApp || '').trim().replace(/\/+$/, '');
  const url = `${base}/api/webhook/evolution`;
  const s = String(segredo || '').trim();
  return s ? `${url}?token=${encodeURIComponent(s)}` : url;
}

/** Corpo de criação no formato da Evolution v2. */
export function corpoCriacaoV2(instanceName: string, webhookUrl: string) {
  return {
    instanceName,
    integration: 'WHATSAPP-BAILEYS',
    qrcode: true,
    groupsIgnore: false,
    rejectCall: false,
    webhook: {
      url: webhookUrl,
      byEvents: false,
      base64: true,
      events: [...EVENTOS_WEBHOOK_LOJA],
    },
  };
}

/** Corpo de criação no formato da Evolution v1 (reserva, se a v2 for recusada). */
export function corpoCriacaoV1(instanceName: string, webhookUrl: string) {
  return {
    instanceName,
    qrcode: true,
    webhook: webhookUrl,
    webhook_by_events: false,
    webhook_base64: true,
    events: [...EVENTOS_WEBHOOK_LOJA],
  };
}

/** Normaliza o QR para data URL de imagem (a Evolution às vezes manda só o base64). */
export function normalizarQr(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const v = valor.trim();
  if (!v) return null;
  if (v.startsWith('data:image')) return v;
  if (/^[A-Za-z0-9+/=]+$/.test(v) && v.length > 200) return `data:image/png;base64,${v}`;
  return null;
}

/** Acha o QR em qualquer formato de resposta (create / connect, v1 / v2). */
export function extrairQr(resposta: unknown): string | null {
  const r = (resposta || {}) as Record<string, any>;
  return (
    normalizarQr(r.base64) ||
    normalizarQr(r.qrcode?.base64) ||
    normalizarQr(r.qrcode) ||
    normalizarQr(r.instance?.qrcode?.base64) ||
    null
  );
}

/** Estado da instância (connectionState) → status gravado em whatsapp_sessions. */
export function mapearEstado(resposta: unknown): StatusConexaoLoja {
  const r = (resposta || {}) as Record<string, any>;
  const estado = String(r.instance?.state ?? r.state ?? r.status ?? '').toLowerCase();
  if (estado === 'open' || estado === 'connected') return 'connected';
  if (estado === 'connecting') return 'connecting';
  return 'disconnected';
}

/** Número conectado, quando a Evolution informa (fetchInstances: ownerJid / owner). */
export function extrairNumeroConectado(resposta: unknown): string | null {
  const lista = Array.isArray(resposta) ? resposta : [resposta];
  for (const item of lista) {
    const i = (item || {}) as Record<string, any>;
    const jid = String(i.ownerJid ?? i.owner ?? i.instance?.owner ?? i.instance?.ownerJid ?? '');
    const num = jid.replace(/@.*$/, '').replace(/\D/g, '');
    if (num.length >= 10) return num;
  }
  return null;
}

/** A criação falhou só porque a instância já existe? Então basta conectar. */
export function ehInstanciaJaExistente(status: number, corpo: unknown): boolean {
  if (status !== 403 && status !== 409 && status !== 400) return false;
  const texto = JSON.stringify(corpo || '').toLowerCase();
  return texto.includes('already in use') || texto.includes('already exists') || texto.includes('já existe');
}

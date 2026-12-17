import { credencialTransporteEvolution, fetchEvolution } from '@/lib/whatsapp/transporteEvolution';
import { vinculoGrupo } from './whatsapp/gruposLoja';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { sanitizarTextoWhatsApp } from './whatsappFormatting';

export interface EvolutionConfig {
  evolutionUrl: string;
  apiKey: string;
  instanceName: string;
}

/**
 * Normaliza a URL da Evolution API garantindo protocolo e porta correta
 */
export function getCleanEvolutionUrl(): string {
  let url = (process.env.EVOLUTION_API_URL || 'http://13.140.36.50:8080').trim().replace(/\/+$/, '');
  if (!url) return 'http://13.140.36.50:8080';

  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    url = `http://${url}`;
  }

  if (url === 'http://13.140.36.50' || url === 'https://13.140.36.50') {
    url = 'http://13.140.36.50:8080';
  }

  return url;
}

/**
 * Formata um número para o padrão internacional do WhatsApp.
 * Suporta números do Brasil (adiciona 55 se vier com DDD de 10 ou 11 dígitos)
 * e números internacionais de qualquer país (EUA +1, Paraguai +595, Portugal +351, etc.).
 */
export function formatarTelefoneWhatsApp(numeroRaw: string): string {
  if (!numeroRaw) return '';
  const rawTrimmed = String(numeroRaw).trim();
  const comMais = rawTrimmed.startsWith('+');
  let limpo = rawTrimmed.replace(/\D/g, '');
  if (!limpo) return '';

  // 1. Se o usuário explicitamente colocou '+' no início, respeita o DDI internacional digitado
  if (comMais) {
    return limpo;
  }

  // 2. Se já começa com 55 e tem comprimento típico brasileiro (12 ou 13 dígitos)
  if (limpo.startsWith('55') && (limpo.length === 12 || limpo.length === 13)) {
    return limpo;
  }

  // 3. Se for número com 10 ou 11 dígitos típico do Brasil (DDD 11 a 99)
  const primeiroDigito = limpo.charAt(0);
  const segundoDigito = limpo.charAt(1);
  const pareceDDDBrasil = primeiroDigito >= '1' && primeiroDigito <= '9' && segundoDigito >= '1' && segundoDigito <= '9';

  // Se tem 11 dígitos (DDD + 9 dígitos começando com 9) e parece DDD BR
  if (limpo.length === 11 && pareceDDDBrasil && limpo.charAt(2) === '9') {
    return '55' + limpo;
  }
  // Se tem 10 dígitos (DDD + fixo) e parece DDD BR
  if (limpo.length === 10 && pareceDDDBrasil) {
    return '55' + limpo;
  }

  // 4. Se tem mais de 10 dígitos e não parece DDD local brasileiro, já é número internacional com DDI (ex: 1305..., 595981..., 351912...)
  if (limpo.length >= 10) {
    return limpo;
  }

  // Fallback padrão
  return limpo.length >= 8 ? '55' + limpo : limpo;
}

/**
 * Obtém as configurações e a instância ativa da Evolution API para a loja
 */
export async function getEvolutionConfig(lojaId?: string | null): Promise<EvolutionConfig> {
  const evolutionUrl = getCleanEvolutionUrl();
  const apiKey = credencialTransporteEvolution();
  let instanceName = (process.env.EVOLUTION_SHARED_INSTANCE || '').trim();

  if (lojaId) {
    try {
      const { data: session } = await supabaseAdmin
        .from('whatsapp_sessions')
        .select('session_name, status')
        .eq('loja_id', lojaId)
        .maybeSingle();

      if (session?.session_name) {
        if (session.status === 'connected') {
          instanceName = session.session_name;
        }
      }
    } catch (e) {
      console.warn('[Evolution API] Aviso ao buscar sessão de WhatsApp da loja:', e);
    }
  }

  return { evolutionUrl, apiKey, instanceName };
}

/**
 * Envia mensagem de texto via Evolution API com retry automático para variações de 12 e 13 dígitos
 */
export async function enviarTextoWhatsApp({
  lojaId,
  telefone,
  texto,
}: {
  lojaId?: string | null;
  telefone: string;
  texto: string;
}): Promise<{ success: boolean; error?: string }> {
  const rawDestino = String(telefone || '').trim();
  const isGroup = rawDestino.endsWith('@g.us');
  const cleanPhone = isGroup ? rawDestino : formatarTelefoneWhatsApp(rawDestino);
  if (!cleanPhone || (!isGroup && cleanPhone.length < 10)) {
    return { success: false, error: 'Telefone inválido ou não informado' };
  }

  const cleanTexto = sanitizarTextoWhatsApp(texto);
  const grupo = isGroup ? await vinculoGrupo(rawDestino, { loja: lojaId || '' }) : null;
  if (isGroup && !grupo) return { success: false, error: 'Grupo sem vínculo com a loja.' };
  const { evolutionUrl, apiKey, instanceName: instanciaLoja } = await getEvolutionConfig(lojaId);
  const instanceName = grupo?.instancia || instanciaLoja;
  if (!instanceName) return { success: false, error: 'WhatsApp não conectado para esta loja.' };
  const endpoint = `${evolutionUrl}/message/sendText/${instanceName}`;

  try {
    const res = await fetchEvolution(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
      },
      body: JSON.stringify({
        number: cleanPhone,
        text: cleanTexto,
        options: { delay: 800, presence: 'composing' },
      }),
    });

    if (res.ok) {
      return { success: true };
    }

    const errText = await res.text();
    console.warn(`[Evolution API] Primeira tentativa falhou para ${cleanPhone} (${res.status}): ${errText}`);

    // Fallback 1: se for 13 dígitos (55 + DDD + 9 + 8 dígitos), tenta sem o 9 (12 dígitos)
    if (!isGroup && cleanPhone.startsWith('55') && cleanPhone.length === 13) {
      const altPhone = cleanPhone.slice(0, 4) + cleanPhone.slice(5);
      try {
        const resAlt = await fetchEvolution(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: apiKey,
          },
          body: JSON.stringify({
            number: altPhone,
            text: texto,
            options: { delay: 800, presence: 'composing' },
          }),
        });
        if (resAlt.ok) {
          return { success: true };
        }
      } catch (eAlt) {
        console.warn('[Evolution API] Falha no fallback de 12 dígitos:', eAlt);
      }
    }

    // Fallback 2: se for 12 dígitos (55 + DDD + 8 dígitos), tenta com o 9 inserido (13 dígitos)
    if (!isGroup && cleanPhone.startsWith('55') && cleanPhone.length === 12) {
      const altPhone = cleanPhone.slice(0, 4) + '9' + cleanPhone.slice(4);
      try {
        const resAlt = await fetchEvolution(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: apiKey,
          },
          body: JSON.stringify({
            number: altPhone,
            text: texto,
            options: { delay: 800, presence: 'composing' },
          }),
        });
        if (resAlt.ok) {
          return { success: true };
        }
      } catch (eAlt) {
        console.warn('[Evolution API] Falha no fallback de 13 dígitos:', eAlt);
      }
    }

    return { success: false, error: `Evolution API (${res.status}): ${errText.slice(0, 150)}` };
  } catch (err: any) {
    console.error('[Evolution API] Erro ao enviar mensagem WhatsApp:', err);
    return { success: false, error: err.message || 'Erro de conexão com Evolution API' };
  }
}

/**
 * Envia uma imagem ou documento (PDF) pela Evolution API (sendMedia), suportando tanto
 * números individuais (com retry de 12/13 dígitos) quanto grupos (@g.us).
 */
export async function enviarMidiaWhatsApp({
  lojaId,
  telefone,
  base64,
  mimetype,
  mediatype,
  nomeArquivo,
  legenda,
}: {
  lojaId?: string | null;
  telefone: string;
  /** Conteúdo do arquivo em base64 (com ou sem prefixo data:). */
  base64: string;
  mimetype: string;
  mediatype?: 'image' | 'document';
  nomeArquivo: string;
  legenda?: string;
}): Promise<{ success: boolean; error?: string }> {
  const rawDestino = String(telefone || '').trim();
  const isGroup = rawDestino.endsWith('@g.us');
  const cleanPhone = isGroup ? rawDestino : formatarTelefoneWhatsApp(rawDestino);
  if (!cleanPhone || (!isGroup && cleanPhone.length < 10)) {
    return { success: false, error: 'Telefone inválido ou não informado' };
  }

  const mediaLimpa = String(base64 || '')
    .trim()
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (!mediaLimpa) {
    return { success: false, error: 'Arquivo de mídia vazio' };
  }

  const tipoMidia: 'image' | 'document' =
    mediatype || (mimetype.toLowerCase().startsWith('image/') ? 'image' : 'document');

  const grupo = isGroup ? await vinculoGrupo(rawDestino, { loja: lojaId || '' }) : null;
  if (isGroup && !grupo) return { success: false, error: 'Grupo sem vínculo com a loja.' };
  const { evolutionUrl, apiKey, instanceName: instanciaLoja } = await getEvolutionConfig(lojaId);
  const instanceName = grupo?.instancia || instanciaLoja;
  if (!instanceName) return { success: false, error: 'WhatsApp não conectado para esta loja.' };
  const endpoint = `${evolutionUrl}/message/sendMedia/${instanceName}`;

  const numeros = [cleanPhone];
  if (!isGroup && cleanPhone.startsWith('55') && cleanPhone.length === 13) {
    numeros.push(cleanPhone.slice(0, 4) + cleanPhone.slice(5));
  }
  if (!isGroup && cleanPhone.startsWith('55') && cleanPhone.length === 12) {
    numeros.push(cleanPhone.slice(0, 4) + '9' + cleanPhone.slice(4));
  }

  let ultimoErro = '';
  for (const numero of numeros) {
    try {
      const res = await fetchEvolution(endpoint, {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(25000)
          : undefined,
        headers: { 'Content-Type': 'application/json', apikey: apiKey },
        body: JSON.stringify({
          number: numero,
          mediatype: tipoMidia,
          mimetype,
          fileName: nomeArquivo,
          caption: legenda ? sanitizarTextoWhatsApp(legenda) : '',
          media: mediaLimpa,
        }),
      });
      if (res.ok) return { success: true };
      ultimoErro = `Evolution API (${res.status}): ${(await res.text()).slice(0, 150)}`;
      console.warn(`[Evolution API] Envio de mídia (${tipoMidia}) falhou para ${numero}: ${ultimoErro}`);
    } catch (err: any) {
      ultimoErro = err?.message || 'Erro de conexão com Evolution API';
    }
  }
  return { success: false, error: ultimoErro };
}

/**
 * Envia um PDF como documento pela Evolution API (sendMedia), com as mesmas tentativas
 * de número com e sem o 9 do envio de texto.
 */
export async function enviarDocumentoWhatsApp({
  lojaId,
  telefone,
  base64,
  nomeArquivo,
  legenda,
}: {
  lojaId?: string | null;
  telefone: string;
  /** Conteúdo do PDF em base64, sem o prefixo data:. */
  base64: string;
  nomeArquivo: string;
  legenda?: string;
}): Promise<{ success: boolean; error?: string }> {
  return enviarMidiaWhatsApp({
    lojaId,
    telefone,
    base64,
    mimetype: 'application/pdf',
    mediatype: 'document',
    nomeArquivo,
    legenda,
  });
}

function normalizarNomeGrupo(nome: string): string {
  return String(nome || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizarNomeGrupoSemDecoracao(nome: string): string {
  return normalizarNomeGrupo(nome)
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CACHE_GRUPOS_TTL_MS = 5 * 60 * 1000;
const cacheGruposPorNome = new Map<string, { jid: string; exp: number }>();
const cacheListaGrupos = new Map<string, { grupos: Array<{ id?: string; subject?: string; name?: string }>; exp: number }>();

export async function listarGruposWhatsAppInstancia(
  lojaId: string | null | undefined, instanciaAutorizada?: string
): Promise<{ instanceName: string; grupos: Array<{ id?: string; subject?: string; name?: string }> }> {
  const { evolutionUrl, apiKey, instanceName: padrao } = await getEvolutionConfig(lojaId);
  const instanceName = instanciaAutorizada || padrao;
  const cached = cacheListaGrupos.get(instanceName);
  if (cached && Date.now() < cached.exp) {
    return { instanceName, grupos: cached.grupos };
  }

  const endpoint = `${evolutionUrl}/group/fetchAllGroups/${instanceName}?getParticipants=false`;

  try {
    const res = await fetchEvolution(endpoint, {
      method: 'GET',
      headers: { apikey: apiKey },
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(4000)
        : undefined,
    });
    if (!res.ok) {
      console.warn(`[Evolution API] Falha ao listar grupos (${res.status}) na instância ${instanceName}`);
      return { instanceName, grupos: [] };
    }

    const payload = await res.json();
    const grupos: Array<{ id?: string; subject?: string; name?: string }> = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.groups)
        ? payload.groups
        : [];
    cacheListaGrupos.set(instanceName, {
      grupos,
      exp: Date.now() + CACHE_GRUPOS_TTL_MS,
    });
    return { instanceName, grupos };
  } catch (err: any) {
    console.warn('[Evolution API] Erro ao listar grupos:', err?.message || err);
    return { instanceName, grupos: [] };
  }
}

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Busca o JID (`...@g.us`) de um grupo do WhatsApp testando uma lista prioritária de nomes
 * (case-insensitive, sem acento, tolerando emojis/pontuação e, opcionalmente, match por palavra).
 */
export async function buscarGrupoWhatsAppPorNomes(
  lojaId: string | null | undefined,
  nomesPrioritarios: string[],
  opcoes?: { permitirMatchParcial?: boolean }
): Promise<string | null> {
  const alvos = nomesPrioritarios
    .map((n) => ({
      exato: normalizarNomeGrupo(n),
      limpo: normalizarNomeGrupoSemDecoracao(n),
    }))
    .filter((a) => Boolean(a.exato));

  if (alvos.length === 0) return null;

  const { instanceName, grupos } = await listarGruposWhatsAppInstancia(lojaId);
  const cacheKey = `${instanceName}:${alvos.map((a) => a.exato).join('|')}:${opcoes?.permitirMatchParcial ? 'p' : 'e'}`;
  const cached = cacheGruposPorNome.get(cacheKey);
  if (cached && Date.now() < cached.exp) {
    return cached.jid;
  }

  const gruposValidos = grupos.filter(
    (g): g is { id: string; subject?: string; name?: string } =>
      typeof g?.id === 'string' && g.id.endsWith('@g.us')
  );

  // 1. Match exato (com acento/caixa normalizados)
  for (const alvo of alvos) {
    const found = gruposValidos.find((g) => normalizarNomeGrupo(g.subject || g.name || '') === alvo.exato);
    if (found?.id) {
      cacheGruposPorNome.set(cacheKey, { jid: found.id, exp: Date.now() + CACHE_GRUPOS_TTL_MS });
      return found.id;
    }
  }

  // 2. Match exato ignorando emojis/pontuação ao redor do nome
  for (const alvo of alvos) {
    if (!alvo.limpo) continue;
    const found = gruposValidos.find(
      (g) => normalizarNomeGrupoSemDecoracao(g.subject || g.name || '') === alvo.limpo
    );
    if (found?.id) {
      cacheGruposPorNome.set(cacheKey, { jid: found.id, exp: Date.now() + CACHE_GRUPOS_TTL_MS });
      return found.id;
    }
  }

  // 3. Match por palavra inteira no nome do grupo (ex: "📦 Entradas Lucas Imports")
  if (opcoes?.permitirMatchParcial) {
    for (const alvo of alvos) {
      if (!alvo.limpo) continue;
      const rx = new RegExp(`(?:^|\\s)${escaparRegex(alvo.limpo)}(?:\\s|$)`, 'i');
      const found = gruposValidos.find((g) =>
        rx.test(normalizarNomeGrupoSemDecoracao(g.subject || g.name || ''))
      );
      if (found?.id) {
        cacheGruposPorNome.set(cacheKey, { jid: found.id, exp: Date.now() + CACHE_GRUPOS_TTL_MS });
        return found.id;
      }
    }
  }

  return null;
}

/**
 * Nome (assunto) de um grupo pelo JID, usando a lista de grupos da instância (guardada por 5 min).
 * null quando o grupo não aparece ou a Evolution não respondeu.
 */
export async function buscarNomeDoGrupoWhatsApp(
  lojaId: string | null | undefined,
  grupoJid: string
): Promise<string | null> {
  if (!grupoJid || !grupoJid.endsWith('@g.us')) return null;
  const { grupos } = await listarGruposWhatsAppInstancia(lojaId);
  const grupo = grupos.find((g) => g?.id === grupoJid);
  const nome = String(grupo?.subject || grupo?.name || '').trim();
  return nome || null;
}

/**
 * Busca o JID (`...@g.us`) de um grupo do WhatsApp pelo nome (case-insensitive, sem acento,
 * tolerando emojis/pontuação ao redor do nome) usando `/group/fetchAllGroups/{instance}`.
 */
export async function buscarGrupoWhatsAppPorNome(
  lojaId: string | null | undefined,
  nomeGrupo: string
): Promise<string | null> {
  return buscarGrupoWhatsAppPorNomes(lojaId, [nomeGrupo], { permitirMatchParcial: false });
}

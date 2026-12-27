export const TIPO_EVENTO_CONFIRMACAO_ENDERECO = 'cliente_confirmou_endereco' as const;
export const TIPO_EVENTO_CONFIRMACAO_ENTREGA = 'cliente_confirmou_entrega' as const;

export interface CoordenadasConfirmacao {
  lat: number;
  lng: number;
  precisao_metros: number | null;
}

export interface ConfirmacaoEnderecoDados {
  endereco: string;
  referencia: string | null;
  lat: number | null;
  lng: number | null;
  precisao_metros: number | null;
  maps_url: string;
  endereco_confirmado_em: string;
}

export interface ConfirmacaoEntregaDados {
  recebido_por: string;
  observacao: string | null;
  entrega_confirmada_cliente_em: string;
}

export interface ResumoConfirmacaoCliente {
  endereco_confirmado: boolean;
  endereco_confirmado_em: string | null;
  endereco: ConfirmacaoEnderecoDados | null;
  entrega_confirmada: boolean;
  entrega_confirmada_cliente_em: string | null;
  entrega: ConfirmacaoEntregaDados | null;
}

export interface EventoEntregaBase {
  acao: string;
  autor: string;
  em: string;
  tipo?: string;
  dados?: Record<string, unknown>;
  [extra: string]: unknown;
}

export interface EntregaPublicaCliente {
  token: string;
  numero_venda: string;
  loja_nome: string;
  cliente_nome: string;
  cliente_primeiro_nome: string;
  aparelho_descricao: string;
  endereco_entrega: string;
  referencia_entrega: string | null;
  maps_url: string;
  status: string;
  motoboy_nome: string | null;
  em_rota_em: string | null;
  entregue_em: string | null;
  endereco_confirmado_em: string | null;
  entrega_confirmada_cliente_em: string | null;
  confirmacao: ResumoConfirmacaoCliente;
}

export interface ParamsMensagemConfirmacaoCliente {
  clienteNome?: string | null;
  lojaNome?: string | null;
  numeroVenda?: string | null;
  aparelhoDescricao?: string | null;
  motoboyNome?: string | null;
  token: string;
  baseUrl?: string | null;
}

export interface InputConfirmacaoEndereco {
  endereco?: unknown;
  referencia?: unknown;
  lat?: unknown;
  lng?: unknown;
  precisao_metros?: unknown;
  autor?: string | null;
  em?: string;
}

export interface InputConfirmacaoEntrega {
  recebido_por?: unknown;
  observacao?: unknown;
  em?: string;
}

export type ResultadoValidacaoPatch<T> =
  | { ok: true; patch: T; evento: EventoEntregaBase }
  | { ok: false; error: string };

export interface PatchConfirmacaoEndereco {
  endereco_entrega: string;
  referencia_entrega: string | null;
  maps_url: string;
  eventos: EventoEntregaBase[];
  updated_at: string;
}

export interface PatchConfirmacaoEntrega {
  eventos: EventoEntregaBase[];
  updated_at: string;
}

function limparTexto(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function extrairPrimeiroNome(nome?: string | null): string {
  const limpo = limparTexto(nome, 120);
  if (!limpo) return 'Cliente';
  return limpo.split(' ')[0] || 'Cliente';
}

export function urlConfirmacaoEntrega(token: string, baseUrl?: string | null): string {
  const tokenLimpo = String(token || '').trim();
  const caminho = `/confirmar-entrega/${encodeURIComponent(tokenLimpo)}`;
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  return base ? `${base}${caminho}` : caminho;
}

export function validarCoordenadas(
  latRaw: unknown,
  lngRaw: unknown,
  precisaoRaw?: unknown,
): CoordenadasConfirmacao | null {
  if (
    latRaw === null ||
    latRaw === undefined ||
    latRaw === '' ||
    typeof latRaw === 'boolean' ||
    lngRaw === null ||
    lngRaw === undefined ||
    lngRaw === '' ||
    typeof lngRaw === 'boolean'
  ) {
    return null;
  }

  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  let precisao: number | null = null;
  if (
    precisaoRaw !== null &&
    precisaoRaw !== undefined &&
    precisaoRaw !== '' &&
    typeof precisaoRaw !== 'boolean'
  ) {
    const p = Number(precisaoRaw);
    if (Number.isFinite(p) && p >= 0 && p <= 100000) {
      precisao = Math.round(p);
    }
  }

  return {
    lat: Math.round(lat * 1_000_000) / 1_000_000,
    lng: Math.round(lng * 1_000_000) / 1_000_000,
    precisao_metros: precisao,
  };
}

export function gerarLinkMapsCoordenadas(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function gerarLinkMapsConfirmacao(
  endereco: string,
  coords?: { lat?: unknown; lng?: unknown } | null,
): string {
  const validas = coords ? validarCoordenadas(coords.lat, coords.lng) : null;
  if (validas) {
    return gerarLinkMapsCoordenadas(validas.lat, validas.lng);
  }
  const limpo = limparTexto(endereco, 300);
  if (!limpo) return '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(limpo)}`;
}

export function mensagemPedirConfirmacaoCliente(params: ParamsMensagemConfirmacaoCliente): string {
  const primeiroNome = extrairPrimeiroNome(params.clienteNome);
  const loja = limparTexto(params.lojaNome, 80);
  const pedido = limparTexto(params.numeroVenda, 20);
  const aparelho = limparTexto(params.aparelhoDescricao, 120);
  const motoboy = limparTexto(params.motoboyNome, 80);
  const link = urlConfirmacaoEntrega(params.token, params.baseUrl);

  const cabecalhoPartes = [
    `Olá ${primeiroNome}!`,
    loja ? `Aqui é da *${loja}*.` : null,
  ].filter(Boolean);

  const detalhesPedido = [
    pedido ? `pedido *#${pedido}*` : 'seu pedido',
    aparelho ? `(${aparelho})` : null,
    motoboy ? `com o entregador *${motoboy}*` : null,
  ]
    .filter(Boolean)
    .join(' ');

  return [
    cabecalhoPartes.join(' '),
    `Para agilizar a entrega do ${detalhesPedido}, confirme seu *endereço e localização* pelo link abaixo:`,
    link,
    '',
    'Quando o aparelho chegar em suas mãos, você também pode confirmar o recebimento no mesmo link. 🛵✅',
  ].join('\n');
}

export function normalizarEventosEntrega(eventos: unknown): EventoEntregaBase[] {
  if (!Array.isArray(eventos)) return [];
  const saida: EventoEntregaBase[] = [];
  for (const item of eventos) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const acao = limparTexto(obj.acao, 240);
    const autor = limparTexto(obj.autor, 120) || 'Sistema';
    const em = typeof obj.em === 'string' && obj.em.trim() ? obj.em.trim() : '';
    if (!acao) continue;
    // Preserva propriedades extras de outros módulos (ex.: whatsapp_enviado / whatsapp_erro de chegada_cliente)
    const base: EventoEntregaBase = { ...obj, acao, autor, em };
    if (typeof obj.tipo === 'string' && obj.tipo.trim()) {
      base.tipo = obj.tipo.trim();
    } else {
      delete base.tipo;
    }
    if (obj.dados && typeof obj.dados === 'object' && !Array.isArray(obj.dados)) {
      base.dados = obj.dados as Record<string, unknown>;
    } else {
      delete base.dados;
    }
    saida.push(base);
  }
  return saida;
}

export function extrairConfirmacaoDeEventos(eventos: unknown): ResumoConfirmacaoCliente {
  const lista = normalizarEventosEntrega(eventos);
  let ultimoEndereco: ConfirmacaoEnderecoDados | null = null;
  let ultimaEntrega: ConfirmacaoEntregaDados | null = null;

  for (const ev of lista) {
    if (ev.tipo === TIPO_EVENTO_CONFIRMACAO_ENDERECO && ev.dados) {
      const endereco = limparTexto(ev.dados.endereco, 300);
      const referencia = limparTexto(ev.dados.referencia, 200) || null;
      const coords = validarCoordenadas(ev.dados.lat, ev.dados.lng, ev.dados.precisao_metros);
      const mapsSalvo = limparTexto(ev.dados.maps_url, 500);
      const maps_url = mapsSalvo || gerarLinkMapsConfirmacao(endereco, coords);
      const confirmadoEm = ev.em || limparTexto(ev.dados.endereco_confirmado_em, 60);
      if (endereco && confirmadoEm) {
        ultimoEndereco = {
          endereco,
          referencia,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          precisao_metros: coords?.precisao_metros ?? null,
          maps_url,
          endereco_confirmado_em: confirmadoEm,
        };
      }
    }

    if (ev.tipo === TIPO_EVENTO_CONFIRMACAO_ENTREGA && ev.dados) {
      const recebidoPor = limparTexto(ev.dados.recebido_por ?? ev.autor, 120);
      const observacao = limparTexto(ev.dados.observacao, 500) || null;
      const confirmadoEm = ev.em || limparTexto(ev.dados.entrega_confirmada_cliente_em, 60);
      if (recebidoPor && confirmadoEm) {
        ultimaEntrega = {
          recebido_por: recebidoPor,
          observacao,
          entrega_confirmada_cliente_em: confirmadoEm,
        };
      }
    }
  }

  return {
    endereco_confirmado: Boolean(ultimoEndereco),
    endereco_confirmado_em: ultimoEndereco?.endereco_confirmado_em ?? null,
    endereco: ultimoEndereco,
    entrega_confirmada: Boolean(ultimaEntrega),
    entrega_confirmada_cliente_em: ultimaEntrega?.entrega_confirmada_cliente_em ?? null,
    entrega: ultimaEntrega,
  };
}

export function montarPayloadAtualizacaoEndereco(
  eventosAtuais: unknown,
  input: InputConfirmacaoEndereco,
): ResultadoValidacaoPatch<PatchConfirmacaoEndereco> {
  const endereco = limparTexto(input.endereco, 300);
  if (endereco.length < 5) {
    return { ok: false, error: 'Informe um endereço completo para entrega.' };
  }

  const temLat = input.lat !== undefined && input.lat !== null && input.lat !== '';
  const temLng = input.lng !== undefined && input.lng !== null && input.lng !== '';
  let coords: CoordenadasConfirmacao | null = null;
  if (temLat || temLng) {
    coords = validarCoordenadas(input.lat, input.lng, input.precisao_metros);
    if (!coords) {
      return { ok: false, error: 'Coordenadas de localização inválidas.' };
    }
  }

  const referencia = limparTexto(input.referencia, 200) || null;
  const mapsUrl = gerarLinkMapsConfirmacao(endereco, coords);
  const agoraIso = input.em || new Date().toISOString();
  const autor = extrairPrimeiroNome(input.autor);

  const evento: EventoEntregaBase = {
    tipo: TIPO_EVENTO_CONFIRMACAO_ENDERECO,
    acao: coords
      ? 'Cliente confirmou endereço e localização GPS'
      : 'Cliente confirmou endereço de entrega',
    autor,
    em: agoraIso,
    dados: {
      endereco,
      referencia,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      precisao_metros: coords?.precisao_metros ?? null,
      maps_url: mapsUrl,
      endereco_confirmado_em: agoraIso,
    },
  };

  const eventos = [...normalizarEventosEntrega(eventosAtuais), evento];

  return {
    ok: true,
    evento,
    patch: {
      endereco_entrega: endereco,
      referencia_entrega: referencia,
      maps_url: mapsUrl,
      eventos,
      updated_at: agoraIso,
    },
  };
}

export function montarPayloadAtualizacaoEntrega(
  eventosAtuais: unknown,
  input: InputConfirmacaoEntrega,
): ResultadoValidacaoPatch<PatchConfirmacaoEntrega> {
  const recebidoPor = limparTexto(input.recebido_por, 120);
  if (recebidoPor.length < 2) {
    return { ok: false, error: 'Informe o nome de quem recebeu o aparelho.' };
  }

  const observacao = limparTexto(input.observacao, 500) || null;
  const agoraIso = input.em || new Date().toISOString();

  const evento: EventoEntregaBase = {
    tipo: TIPO_EVENTO_CONFIRMACAO_ENTREGA,
    acao: `Cliente confirmou recebimento do aparelho (${recebidoPor})`,
    autor: recebidoPor,
    em: agoraIso,
    dados: {
      recebido_por: recebidoPor,
      observacao,
      entrega_confirmada_cliente_em: agoraIso,
    },
  };

  const eventos = [...normalizarEventosEntrega(eventosAtuais), evento];

  return {
    ok: true,
    evento,
    patch: {
      eventos,
      updated_at: agoraIso,
    },
  };
}

export function montarEntregaPublicaCliente(
  row: Record<string, unknown>,
  extras: { lojaNome?: string | null; motoboyNome?: string | null } = {},
): EntregaPublicaCliente {
  const clienteNome = limparTexto(row.cliente_nome, 120) || 'Cliente';
  const enderecoEntrega = limparTexto(row.endereco_entrega, 300);
  const referenciaEntrega = limparTexto(row.referencia_entrega, 200) || null;
  const confirmacao = extrairConfirmacaoDeEventos(row.eventos);
  const mapsUrlBanco = limparTexto(row.maps_url, 500);
  const mapsUrl =
    mapsUrlBanco ||
    confirmacao.endereco?.maps_url ||
    gerarLinkMapsConfirmacao(enderecoEntrega);

  const vendaId = String(row.venda_id || '');
  const numeroVenda = vendaId ? vendaId.slice(-4) : '';

  return {
    token: String(row.token || ''),
    numero_venda: numeroVenda,
    loja_nome: limparTexto(extras.lojaNome, 100) || 'Phone Center',
    cliente_nome: clienteNome,
    cliente_primeiro_nome: extrairPrimeiroNome(clienteNome),
    aparelho_descricao: limparTexto(row.aparelho_descricao, 200) || 'Produto',
    endereco_entrega: enderecoEntrega,
    referencia_entrega: referenciaEntrega,
    maps_url: mapsUrl,
    status: limparTexto(row.status, 40) || 'aguardando_retirada',
    motoboy_nome: limparTexto(extras.motoboyNome, 100) || null,
    em_rota_em: typeof row.em_rota_em === 'string' ? row.em_rota_em : null,
    entregue_em: typeof row.entregue_em === 'string' ? row.entregue_em : null,
    endereco_confirmado_em: confirmacao.endereco_confirmado_em,
    entrega_confirmada_cliente_em: confirmacao.entrega_confirmada_cliente_em,
    confirmacao,
  };
}

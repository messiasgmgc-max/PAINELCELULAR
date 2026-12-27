import { NextRequest, NextResponse } from 'next/server';
import {
  LIMITE_PADRAO_SUGESTOES,
  deduplicarELimitarSugestoes,
  extrairCep,
  formatarSugestaoViaCep,
  formatarSugestoesNominatim,
  formatarSugestoesPhoton,
  sanitizarConsultaEndereco,
  type NominatimItem,
  type PhotonResposta,
  type SugestaoEndereco,
  type ViaCepResposta,
} from '@/lib/endereco/sugestoes';

export const dynamic = 'force-dynamic';

const TIMEOUT_MS = 4000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRADAS = 500;
const RATE_JANELA_MS = 60 * 1000;
const RATE_MAX_REQUISICOES = 120;
const USER_AGENT = 'PhoneCenter/1.0 (https://app.phonecenter.tech; suporte@phonecenter.tech)';

// Bounding box cobrindo o território brasileiro (minLon, minLat, maxLon, maxLat)
const BBOX_BRASIL = '-73.99,-33.75,-28.84,5.27';

interface EntradaCache {
  sugestoes: SugestaoEndereco[];
  expiraEm: number;
}

interface EntradaRate {
  contagem: number;
  resetaEm: number;
}

const cacheMemoria = new Map<string, EntradaCache>();
const rateMemoria = new Map<string, EntradaRate>();

function obterIpCliente(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const primeiro = fwd.split(',')[0]?.trim();
    if (primeiro) return primeiro;
  }
  return req.headers.get('x-real-ip')?.trim() || 'anon';
}

function excedeuRateLimit(ip: string, agora: number): boolean {
  if (rateMemoria.size > 1000) {
    for (const [k, v] of rateMemoria) {
      if (v.resetaEm <= agora) rateMemoria.delete(k);
    }
  }
  const atual = rateMemoria.get(ip);
  if (!atual || atual.resetaEm <= agora) {
    rateMemoria.set(ip, { contagem: 1, resetaEm: agora + RATE_JANELA_MS });
    return false;
  }
  if (atual.contagem >= RATE_MAX_REQUISICOES) {
    return true;
  }
  atual.contagem += 1;
  return false;
}

function lerCache(chave: string, agora: number): SugestaoEndereco[] | null {
  const entrada = cacheMemoria.get(chave);
  if (!entrada) return null;
  if (entrada.expiraEm <= agora) {
    cacheMemoria.delete(chave);
    return null;
  }
  return entrada.sugestoes;
}

function gravarCache(chave: string, sugestoes: SugestaoEndereco[], agora: number): void {
  if (cacheMemoria.size >= CACHE_MAX_ENTRADAS) {
    const primeiraChave = cacheMemoria.keys().next().value;
    if (primeiraChave !== undefined) cacheMemoria.delete(primeiraChave);
  }
  cacheMemoria.set(chave, {
    sugestoes,
    expiraEm: agora + CACHE_TTL_MS,
  });
}

async function fetchJsonComTimeout<T>(url: string, headersExtras?: Record<string, string>): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'pt-BR,pt;q=0.9',
        'User-Agent': USER_AGENT,
        ...headersExtras,
      },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function consultarViaCep(cep: string): Promise<SugestaoEndereco[]> {
  const dados = await fetchJsonComTimeout<ViaCepResposta>(`https://viacep.com.br/ws/${cep}/json/`);
  const sugestao = formatarSugestaoViaCep(dados);
  return sugestao ? [sugestao] : [];
}

async function consultarPhoton(consulta: string): Promise<SugestaoEndereco[]> {
  const params = new URLSearchParams({
    q: consulta,
    limit: '8',
    lang: 'default',
    bbox: BBOX_BRASIL,
  });
  const dados = await fetchJsonComTimeout<PhotonResposta>(
    `https://photon.komoot.io/api/?${params.toString()}`
  );
  return formatarSugestoesPhoton(dados);
}

async function consultarNominatim(consulta: string): Promise<SugestaoEndereco[]> {
  const params = new URLSearchParams({
    q: consulta,
    format: 'jsonv2',
    addressdetails: '1',
    countrycodes: 'br',
    limit: String(LIMITE_PADRAO_SUGESTOES),
  });
  const dados = await fetchJsonComTimeout<NominatimItem[]>(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`
  );
  return formatarSugestoesNominatim(dados);
}

export async function GET(req: NextRequest) {
  try {
    const agora = Date.now();
    const ip = obterIpCliente(req);
    if (excedeuRateLimit(ip, agora)) {
      return NextResponse.json({ sugestoes: [] }, { status: 200 });
    }

    const qBruto = req.nextUrl.searchParams.get('q') || '';
    const cidadeBruta = req.nextUrl.searchParams.get('cidade') || '';

    const q = sanitizarConsultaEndereco(qBruto);
    const cidade = sanitizarConsultaEndereco(cidadeBruta).slice(0, 60);

    if (q.length < 3) {
      return NextResponse.json({ sugestoes: [] }, { status: 200 });
    }

    const chaveCache = `${q.toLowerCase()}|${cidade.toLowerCase()}`;
    const emCache = lerCache(chaveCache, agora);
    if (emCache) {
      return NextResponse.json({ sugestoes: emCache }, { status: 200 });
    }

    const cep = extrairCep(q);
    let sugestoes: SugestaoEndereco[] = [];

    if (cep) {
      sugestoes = await consultarViaCep(cep);
      if (sugestoes.length === 0) {
        sugestoes = await consultarNominatim(`${cep}, Brasil`);
      }
    } else {
      const jaTemCidade =
        Boolean(cidade) &&
        q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(
          cidade.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        );
      const consultaCompleta = cidade && !jaTemCidade ? `${q}, ${cidade}` : q;

      sugestoes = await consultarPhoton(consultaCompleta);
      if (sugestoes.length === 0) {
        sugestoes = await consultarNominatim(consultaCompleta);
      }
    }

    const finais = deduplicarELimitarSugestoes(sugestoes, LIMITE_PADRAO_SUGESTOES);
    if (finais.length > 0) {
      gravarCache(chaveCache, finais, agora);
    }

    return NextResponse.json({ sugestoes: finais }, { status: 200 });
  } catch {
    return NextResponse.json({ sugestoes: [] }, { status: 200 });
  }
}

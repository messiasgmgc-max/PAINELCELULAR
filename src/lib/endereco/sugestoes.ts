export type FonteSugestaoEndereco = 'viacep' | 'photon' | 'nominatim';

export interface SugestaoEndereco {
  id: string;
  label: string;
  textoPrincipal: string;
  textoSecundario?: string;
  logradouro?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  cep?: string;
  lat?: number;
  lng?: number;
  fonte: FonteSugestaoEndereco;
}

export interface ViaCepResposta {
  cep?: string;
  logradouro?: string;
  complemento?: string;
  unidade?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
  erro?: boolean | string;
}

export interface PhotonFeature {
  geometry?: {
    coordinates?: [number, number];
  };
  properties?: {
    osm_id?: number | string;
    osm_type?: string;
    osm_key?: string;
    osm_value?: string;
    type?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    suburb?: string;
    locality?: string;
    city?: string;
    town?: string;
    village?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
    countrycode?: string;
  };
}

export interface PhotonResposta {
  features?: PhotonFeature[];
}

export interface NominatimItem {
  place_id?: number | string;
  osm_id?: number | string;
  lat?: string | number;
  lon?: string | number;
  display_name?: string;
  name?: string;
  address?: {
    road?: string;
    pedestrian?: string;
    footway?: string;
    residential?: string;
    path?: string;
    house_number?: string;
    suburb?: string;
    neighbourhood?: string;
    quarter?: string;
    city_district?: string;
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    state?: string;
    'ISO3166-2-lvl4'?: string;
    postcode?: string;
    country?: string;
    country_code?: string;
  };
}

const MAX_CONSULTA_CHARS = 140;
export const LIMITE_PADRAO_SUGESTOES = 6;

const ESTADOS_BR_PARA_UF: Record<string, string> = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

const UFS_VALIDAS = new Set(Object.values(ESTADOS_BR_PARA_UF));

function removerAcentos(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function limparTexto(valor?: string | null): string | undefined {
  if (typeof valor !== 'string') return undefined;
  const limpo = valor.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return limpo || undefined;
}

function numeroFinito(valor: unknown): number | undefined {
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor;
  if (typeof valor === 'string' && valor.trim()) {
    const n = Number(valor);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/** Sanitiza a query de busca digitada pelo usuário (remove controles, colapsa espaços e limita tamanho). */
export function sanitizarConsultaEndereco(q: string): string {
  return String(q || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CONSULTA_CHARS);
}

/** Formata 8 dígitos em CEP brasileiro `XXXXX-XXX`. */
export function formatarCep(cep?: string | null): string | undefined {
  const digitos = String(cep || '').replace(/\D/g, '');
  if (digitos.length !== 8) return undefined;
  return `${digitos.slice(0, 5)}-${digitos.slice(5)}`;
}

/**
 * Detecta se a consulta informada representa um CEP brasileiro (exatos 8 dígitos,
 * aceitando máscara `00000-000`, `00.000-000` ou prefixo opcional `CEP`).
 * Retorna os 8 dígitos limpos ou `null`.
 */
export function extrairCep(consulta: string): string | null {
  const limpo = sanitizarConsultaEndereco(consulta).replace(/^cep\s*:?\s*/i, '');
  if (!limpo) return null;
  // Não pode conter letras ou caracteres além de dígitos, hífen, ponto e espaço.
  if (!/^[\d.\-\s]+$/.test(limpo)) return null;
  const digitos = limpo.replace(/\D/g, '');
  return digitos.length === 8 ? digitos : null;
}

/** Converte nome completo de estado brasileiro, código ISO (`BR-MG`) ou sigla em UF maiúscula. */
export function normalizarUf(estado?: string | null): string | undefined {
  const limpo = limparTexto(estado);
  if (!limpo) return undefined;

  const isoMatch = /^BR-([A-Za-z]{2})$/i.exec(limpo);
  if (isoMatch) {
    const ufIso = isoMatch[1].toUpperCase();
    return UFS_VALIDAS.has(ufIso) ? ufIso : undefined;
  }

  const maiuscula = limpo.toUpperCase();
  if (maiuscula.length === 2 && UFS_VALIDAS.has(maiuscula)) {
    return maiuscula;
  }

  const chave = removerAcentos(limpo).toLowerCase();
  return ESTADOS_BR_PARA_UF[chave];
}

function montarTextoSecundario(partes: {
  bairro?: string;
  cidade?: string;
  uf?: string;
  cep?: string;
  ignorarBairro?: boolean;
  ignorarCidade?: boolean;
}): string | undefined {
  const cidadeUf =
    !partes.ignorarCidade && partes.cidade
      ? partes.uf
        ? `${partes.cidade} - ${partes.uf}`
        : partes.cidade
      : !partes.ignorarCidade
        ? partes.uf
        : undefined;

  const segmentos = [
    !partes.ignorarBairro ? partes.bairro : undefined,
    cidadeUf,
    partes.cep,
  ].filter((v): v is string => Boolean(v));

  return segmentos.length > 0 ? segmentos.join(' · ') : undefined;
}

function montarLabelCompleto(partes: {
  principal: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  cep?: string;
  principalEhBairro?: boolean;
  principalEhCidade?: boolean;
}): string {
  const cidadeUf =
    !partes.principalEhCidade && partes.cidade
      ? partes.uf
        ? `${partes.cidade} - ${partes.uf}`
        : partes.cidade
      : !partes.principalEhCidade
        ? partes.uf
        : undefined;

  const sufixos: string[] = [];
  if (!partes.principalEhBairro && partes.bairro) {
    sufixos.push(partes.bairro);
  }
  if (cidadeUf) {
    sufixos.push(cidadeUf);
  }

  if (sufixos.length === 0) {
    return partes.cep ? `${partes.principal}, ${partes.cep}` : partes.principal;
  }

  const [primeiro, ...resto] = sufixos;
  const base = `${partes.principal} - ${primeiro}${resto.length > 0 ? `, ${resto.join(', ')}` : ''}`;
  return partes.cep && !partes.principalEhBairro && !partes.principalEhCidade && !partes.bairro
    ? `${base} (${partes.cep})`
    : base;
}

function ehPaisBrasil(countryCode?: string, country?: string): boolean {
  const cc = limparTexto(countryCode)?.toUpperCase();
  const c = limparTexto(country);
  if (cc) return cc === 'BR';
  if (c) return /brasil|brazil/i.test(c);
  return true;
}

/** Formata resposta do ViaCEP em uma `SugestaoEndereco` (retorna `null` se inválida ou `erro`). */
export function formatarSugestaoViaCep(dados: ViaCepResposta | null | undefined): SugestaoEndereco | null {
  if (!dados || dados.erro === true || dados.erro === 'true') return null;

  const logradouro = limparTexto(dados.logradouro);
  const bairro = limparTexto(dados.bairro);
  const cidade = limparTexto(dados.localidade);
  const uf = normalizarUf(dados.uf);
  const cep = formatarCep(dados.cep);

  if (!logradouro && !bairro && !cidade) return null;

  const principalEhBairro = !logradouro && Boolean(bairro);
  const principalEhCidade = !logradouro && !bairro && Boolean(cidade);
  const textoPrincipal = logradouro || bairro || (cidade && uf ? `${cidade} - ${uf}` : cidade) || cep || '';
  if (!textoPrincipal) return null;

  const textoSecundario = montarTextoSecundario({
    bairro,
    cidade,
    uf,
    cep,
    ignorarBairro: principalEhBairro,
    ignorarCidade: principalEhCidade,
  });

  const label = montarLabelCompleto({
    principal: textoPrincipal,
    bairro,
    cidade,
    uf,
    cep,
    principalEhBairro,
    principalEhCidade,
  });

  return {
    id: `viacep:${(cep || textoPrincipal).replace(/\D/g, '') || 'cep'}`,
    label,
    textoPrincipal,
    ...(textoSecundario ? { textoSecundario } : {}),
    ...(logradouro ? { logradouro } : {}),
    ...(bairro ? { bairro } : {}),
    ...(cidade ? { cidade } : {}),
    ...(uf ? { uf } : {}),
    ...(cep ? { cep } : {}),
    fonte: 'viacep',
  };
}

/** Formata o payload GeoJSON da API Photon (Komoot) em sugestões brasileiras. */
export function formatarSugestoesPhoton(payload: PhotonResposta | null | undefined): SugestaoEndereco[] {
  const features = Array.isArray(payload?.features) ? payload.features : [];
  const sugestoes: SugestaoEndereco[] = [];

  for (let i = 0; i < features.length; i++) {
    const feat = features[i];
    const props = feat?.properties;
    if (!props) continue;
    if (!ehPaisBrasil(props.countrycode, props.country)) continue;

    const rua = limparTexto(props.street);
    const nome = limparTexto(props.name);
    const numero = limparTexto(props.housenumber);
    const bairro = limparTexto(props.district || props.suburb || props.locality);
    const cidade = limparTexto(props.city || props.town || props.village || props.county);
    const uf = normalizarUf(props.state);
    const cep = formatarCep(props.postcode);

    const ehRuaNoNome =
      !rua &&
      Boolean(nome) &&
      nome !== cidade &&
      nome !== bairro &&
      (props.type === 'street' || props.osm_key === 'highway' || Boolean(numero));

    const logradouro = rua || (ehRuaNoNome ? nome : undefined);
    const nomeLocalDistinto =
      nome &&
      nome.toLowerCase() !== logradouro?.toLowerCase() &&
      nome.toLowerCase() !== cidade?.toLowerCase() &&
      nome.toLowerCase() !== bairro?.toLowerCase()
        ? nome
        : undefined;

    let textoPrincipal: string | undefined;
    let principalEhBairro = false;
    let principalEhCidade = false;

    if (logradouro) {
      const ruaComNumero = numero ? `${logradouro}, ${numero}` : logradouro;
      textoPrincipal = nomeLocalDistinto ? `${nomeLocalDistinto} (${ruaComNumero})` : ruaComNumero;
    } else if (nomeLocalDistinto) {
      textoPrincipal = nomeLocalDistinto;
    } else if (bairro) {
      textoPrincipal = bairro;
      principalEhBairro = true;
    } else if (cidade) {
      textoPrincipal = uf ? `${cidade} - ${uf}` : cidade;
      principalEhCidade = true;
    }

    if (!textoPrincipal) continue;

    const textoSecundario = montarTextoSecundario({
      bairro,
      cidade,
      uf,
      cep,
      ignorarBairro: principalEhBairro,
      ignorarCidade: principalEhCidade,
    });

    const label = montarLabelCompleto({
      principal: textoPrincipal,
      bairro,
      cidade,
      uf,
      cep,
      principalEhBairro,
      principalEhCidade,
    });

    const coords = feat.geometry?.coordinates;
    const lng = Array.isArray(coords) ? numeroFinito(coords[0]) : undefined;
    const lat = Array.isArray(coords) ? numeroFinito(coords[1]) : undefined;

    const idBase = props.osm_id != null ? `${props.osm_type || 'p'}${props.osm_id}` : `${i}`;

    sugestoes.push({
      id: `photon:${idBase}`,
      label,
      textoPrincipal,
      ...(textoSecundario ? { textoSecundario } : {}),
      ...(logradouro ? { logradouro } : {}),
      ...(bairro ? { bairro } : {}),
      ...(cidade ? { cidade } : {}),
      ...(uf ? { uf } : {}),
      ...(cep ? { cep } : {}),
      ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
      fonte: 'photon',
    });
  }

  return sugestoes;
}

/** Formata a lista retornada pelo Nominatim (OpenStreetMap) em sugestões brasileiras. */
export function formatarSugestoesNominatim(payload: NominatimItem[] | null | undefined): SugestaoEndereco[] {
  const itens = Array.isArray(payload) ? payload : [];
  const sugestoes: SugestaoEndereco[] = [];

  for (let i = 0; i < itens.length; i++) {
    const item = itens[i];
    if (!item || typeof item !== 'object') continue;
    const addr = item.address;

    if (addr && !ehPaisBrasil(addr.country_code, addr.country)) continue;

    const logradouro = limparTexto(
      addr?.road || addr?.pedestrian || addr?.footway || addr?.residential || addr?.path
    );
    const numero = limparTexto(addr?.house_number);
    const bairro = limparTexto(
      addr?.suburb || addr?.neighbourhood || addr?.quarter || addr?.city_district
    );
    const cidade = limparTexto(
      addr?.city || addr?.town || addr?.village || addr?.municipality
    );
    const uf = normalizarUf(addr?.['ISO3166-2-lvl4']) || normalizarUf(addr?.state);
    const cep = formatarCep(addr?.postcode);
    const nome = limparTexto(item.name);

    const nomeLocalDistinto =
      nome &&
      nome.toLowerCase() !== logradouro?.toLowerCase() &&
      nome.toLowerCase() !== cidade?.toLowerCase() &&
      nome.toLowerCase() !== bairro?.toLowerCase()
        ? nome
        : undefined;

    let textoPrincipal: string | undefined;
    let principalEhBairro = false;
    let principalEhCidade = false;

    if (logradouro) {
      const ruaComNumero = numero ? `${logradouro}, ${numero}` : logradouro;
      textoPrincipal = nomeLocalDistinto ? `${nomeLocalDistinto} (${ruaComNumero})` : ruaComNumero;
    } else if (nomeLocalDistinto) {
      textoPrincipal = nomeLocalDistinto;
    } else if (bairro) {
      textoPrincipal = bairro;
      principalEhBairro = true;
    } else if (cidade) {
      textoPrincipal = uf ? `${cidade} - ${uf}` : cidade;
      principalEhCidade = true;
    } else if (item.display_name) {
      textoPrincipal = limparTexto(item.display_name.split(',')[0]);
    }

    if (!textoPrincipal) continue;

    const textoSecundario = montarTextoSecundario({
      bairro,
      cidade,
      uf,
      cep,
      ignorarBairro: principalEhBairro,
      ignorarCidade: principalEhCidade,
    });

    const label = montarLabelCompleto({
      principal: textoPrincipal,
      bairro,
      cidade,
      uf,
      cep,
      principalEhBairro,
      principalEhCidade,
    });

    const lat = numeroFinito(item.lat);
    const lng = numeroFinito(item.lon);
    const idBase = item.place_id != null ? String(item.place_id) : item.osm_id != null ? String(item.osm_id) : String(i);

    sugestoes.push({
      id: `nominatim:${idBase}`,
      label,
      textoPrincipal,
      ...(textoSecundario ? { textoSecundario } : {}),
      ...(logradouro ? { logradouro } : {}),
      ...(bairro ? { bairro } : {}),
      ...(cidade ? { cidade } : {}),
      ...(uf ? { uf } : {}),
      ...(cep ? { cep } : {}),
      ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
      fonte: 'nominatim',
    });
  }

  return sugestoes;
}

function chaveDeduplicacao(s: SugestaoEndereco): string {
  const base = s.label || `${s.textoPrincipal} ${s.textoSecundario || ''}`;
  return removerAcentos(base)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Remove sugestões equivalentes (ignorando acentos, caixa e pontuação) e limita a quantidade. */
export function deduplicarELimitarSugestoes(
  sugestoes: SugestaoEndereco[],
  limite: number = LIMITE_PADRAO_SUGESTOES
): SugestaoEndereco[] {
  const limiteSeguro = Math.max(0, Math.floor(limite));
  if (limiteSeguro === 0) return [];

  const vistos = new Set<string>();
  const resultado: SugestaoEndereco[] = [];

  for (const s of sugestoes) {
    const chave = chaveDeduplicacao(s);
    if (!chave || vistos.has(chave)) continue;
    vistos.add(chave);
    resultado.push(s);
    if (resultado.length >= limiteSeguro) break;
  }

  return resultado;
}

/**
 * Indica se a sugestão representa um logradouro (rua/avenida) ainda sem número predial,
 * para manter o foco no campo após seleção e facilitar que o usuário complete o número.
 */
export function sugestaoEhRuaSemNumero(s: SugestaoEndereco): boolean {
  const logradouro = limparTexto(s.logradouro);
  if (!logradouro) return false;

  const principal = limparTexto(s.textoPrincipal) || '';
  if (!principal) return true;

  // Se o texto principal é exatamente o nome do logradouro, não há número predial anexado.
  if (removerAcentos(principal).toLowerCase() === removerAcentos(logradouro).toLowerCase()) {
    return true;
  }

  // Verifica se há ", <número>" anexado depois do nome do logradouro (ex.: "Av. Amazonas, 1450" ou "(Av. Amazonas, 1450)").
  return !/,\s*(?:n[º°.]?\s*)?\d+[a-z]?\b/i.test(principal);
}

import QRCode from 'qrcode';
import { estaNoEstoque } from '@/lib/estoque/ciclo';
import { cofreDaUnidade, type Cofre } from '@/lib/estoque/cofres';
import { semEtiqueta } from '@/lib/etiquetas/pendentes';
import { formatarSaudeBateria, getAparelhoCodigo } from '@/lib/utils';

export type TipoMidiaEtiqueta = 'termica' | 'a4';
export type TipoCodigoEtiqueta = 'nenhum' | 'barras' | 'qr';
export type DensidadeEtiqueta = 'compacta' | 'media' | 'ampla';

export type CampoEtiqueta =
  | 'nomeLoja'
  | 'marcaModelo'
  | 'capacidade'
  | 'cor'
  | 'saudeBateria'
  | 'condicao'
  | 'codigo'
  | 'imei'
  | 'preco'
  | 'parcela';

export const TODOS_CAMPOS_ETIQUETA: readonly CampoEtiqueta[] = [
  'nomeLoja',
  'marcaModelo',
  'capacidade',
  'cor',
  'saudeBateria',
  'condicao',
  'codigo',
  'imei',
  'preco',
  'parcela',
] as const;

export const PRESETS_CAMPOS: Record<'estoque' | 'vitrine' | 'completa', CampoEtiqueta[]> = {
  estoque: ['marcaModelo', 'capacidade', 'cor', 'saudeBateria', 'codigo', 'imei'],
  vitrine: ['nomeLoja', 'marcaModelo', 'capacidade', 'cor', 'condicao', 'saudeBateria', 'preco', 'parcela'],
  completa: [...TODOS_CAMPOS_ETIQUETA],
};

export interface ModeloEtiqueta {
  id: string;
  nome: string;
  descricao?: string;
  tipo: TipoMidiaEtiqueta;
  origem?: 'preset' | 'global' | 'local';
  colunas: 1 | 2 | 3;
  larguraPaginaMm: number;
  alturaPaginaMm: number;
  margemMm: number;
  espacamentoMm: number;
  alturaMinimaEtiquetaMm: number;
  fonteTituloPx: number;
  fonteTextoPx: number;
  fontePrecoPx: number;
  mostrarCapacidade: boolean;
  mostrarCondicao: boolean;
  mostrarImei: boolean;
  ativo: boolean;
}

export interface AjusteFinoEtiqueta {
  deltaMargemMm: number;
  escalaFonte: number;
  offsetHorizontalMm: number;
  offsetVerticalMm: number;
  mostrarBorda: boolean;
  bordaArredondada: boolean;
}

export const AJUSTE_FINO_PADRAO: AjusteFinoEtiqueta = {
  deltaMargemMm: 0,
  escalaFonte: 1,
  offsetHorizontalMm: 0,
  offsetVerticalMm: 0,
  mostrarBorda: true,
  bordaArredondada: true,
};

export interface OpcoesParcelamento {
  parcelas: number;
  taxaPercentual: number;
  modoTaxa: 'repassar' | 'acrescimo';
}

export const OPCOES_PARCELAMENTO_PADRAO: OpcoesParcelamento = {
  parcelas: 12,
  taxaPercentual: 0,
  modoTaxa: 'repassar',
};

export const PRESETS_ETIQUETA: ModeloEtiqueta[] = [
  {
    id: 'preset-termica-40x25',
    nome: 'Térmica 40×25 mm',
    descricao: 'Rolo compacto — traseira e caixa',
    tipo: 'termica',
    origem: 'preset',
    colunas: 1,
    larguraPaginaMm: 40,
    alturaPaginaMm: 25,
    margemMm: 1,
    espacamentoMm: 0,
    alturaMinimaEtiquetaMm: 23,
    fonteTituloPx: 8.5,
    fonteTextoPx: 7.2,
    fontePrecoPx: 9.5,
    mostrarCapacidade: true,
    mostrarCondicao: true,
    mostrarImei: true,
    ativo: true,
  },
  {
    id: 'preset-termica-50x30',
    nome: 'Térmica 50×30 mm',
    descricao: 'Padrão loja (Elgin / Argox / Zebra)',
    tipo: 'termica',
    origem: 'preset',
    colunas: 1,
    larguraPaginaMm: 50,
    alturaPaginaMm: 30,
    margemMm: 1.5,
    espacamentoMm: 0,
    alturaMinimaEtiquetaMm: 27,
    fonteTituloPx: 10,
    fonteTextoPx: 8.2,
    fontePrecoPx: 11.5,
    mostrarCapacidade: true,
    mostrarCondicao: true,
    mostrarImei: true,
    ativo: true,
  },
  {
    id: 'preset-termica-60x40',
    nome: 'Térmica 60×40 mm',
    descricao: 'Completa — preço, parcela e código',
    tipo: 'termica',
    origem: 'preset',
    colunas: 1,
    larguraPaginaMm: 60,
    alturaPaginaMm: 40,
    margemMm: 2,
    espacamentoMm: 0,
    alturaMinimaEtiquetaMm: 36,
    fonteTituloPx: 11.5,
    fonteTextoPx: 9.2,
    fontePrecoPx: 13.5,
    mostrarCapacidade: true,
    mostrarCondicao: true,
    mostrarImei: true,
    ativo: true,
  },
  {
    id: 'preset-termica-80x40',
    nome: 'Térmica 80×40 mm',
    descricao: 'Larga — vitrine e gôndola',
    tipo: 'termica',
    origem: 'preset',
    colunas: 1,
    larguraPaginaMm: 80,
    alturaPaginaMm: 40,
    margemMm: 2,
    espacamentoMm: 0,
    alturaMinimaEtiquetaMm: 36,
    fonteTituloPx: 13,
    fonteTextoPx: 10.2,
    fontePrecoPx: 15.5,
    mostrarCapacidade: true,
    mostrarCondicao: true,
    mostrarImei: true,
    ativo: true,
  },
  {
    id: 'preset-termica-100x50',
    nome: 'Térmica 100×50 mm',
    descricao: 'Destaque vitrine / caixa grande',
    tipo: 'termica',
    origem: 'preset',
    colunas: 1,
    larguraPaginaMm: 100,
    alturaPaginaMm: 50,
    margemMm: 2.5,
    espacamentoMm: 0,
    alturaMinimaEtiquetaMm: 45,
    fonteTituloPx: 15,
    fonteTextoPx: 11.5,
    fontePrecoPx: 18,
    mostrarCapacidade: true,
    mostrarCondicao: true,
    mostrarImei: true,
    ativo: true,
  },
  {
    id: 'preset-termica-104x22-3col',
    nome: 'Rolo 3 Colunas 104×22 mm',
    descricao: '3× 33×20 mm por carreira (Lista Simples)',
    tipo: 'termica',
    origem: 'preset',
    colunas: 3,
    larguraPaginaMm: 104,
    alturaPaginaMm: 22,
    margemMm: 0,
    espacamentoMm: 2,
    alturaMinimaEtiquetaMm: 20,
    fonteTituloPx: 8.5,
    fonteTextoPx: 7.2,
    fontePrecoPx: 9,
    mostrarCapacidade: true,
    mostrarCondicao: true,
    mostrarImei: true,
    ativo: true,
  },
  {
    id: 'preset-a4-3col',
    nome: 'Folha A4 — 3 Colunas',
    descricao: '21 etiquetas por folha (3×7)',
    tipo: 'a4',
    origem: 'preset',
    colunas: 3,
    larguraPaginaMm: 210,
    alturaPaginaMm: 297,
    margemMm: 8,
    espacamentoMm: 3,
    alturaMinimaEtiquetaMm: 36,
    fonteTituloPx: 11.5,
    fonteTextoPx: 9.2,
    fontePrecoPx: 13,
    mostrarCapacidade: true,
    mostrarCondicao: true,
    mostrarImei: true,
    ativo: true,
  },
  {
    id: 'preset-a4-2col',
    nome: 'Folha A4 — 2 Colunas',
    descricao: '12 etiquetas por folha (2×6)',
    tipo: 'a4',
    origem: 'preset',
    colunas: 2,
    larguraPaginaMm: 210,
    alturaPaginaMm: 297,
    margemMm: 8,
    espacamentoMm: 4,
    alturaMinimaEtiquetaMm: 44,
    fonteTituloPx: 13.5,
    fonteTextoPx: 10.8,
    fontePrecoPx: 15.5,
    mostrarCapacidade: true,
    mostrarCondicao: true,
    mostrarImei: true,
    ativo: true,
  },
  {
    id: 'preset-a4-1col',
    nome: 'Folha A4 — 1 Coluna',
    descricao: '4 etiquetas grandes por folha',
    tipo: 'a4',
    origem: 'preset',
    colunas: 1,
    larguraPaginaMm: 210,
    alturaPaginaMm: 297,
    margemMm: 10,
    espacamentoMm: 5,
    alturaMinimaEtiquetaMm: 64,
    fonteTituloPx: 16,
    fonteTextoPx: 12.5,
    fontePrecoPx: 20,
    mostrarCapacidade: true,
    mostrarCondicao: true,
    mostrarImei: true,
    ativo: true,
  },
];

export interface LayoutEtiquetaCalculado {
  tipo: TipoMidiaEtiqueta;
  colunas: 1 | 2 | 3;
  linhasPorPagina: number;
  etiquetasPorPagina: number;
  larguraPaginaMm: number;
  alturaPaginaMm: number;
  margemMm: number;
  espacamentoMm: number;
  larguraEtiquetaMm: number;
  alturaEtiquetaMm: number;
  densidade: DensidadeEtiqueta;
  fonteLojaPx: number;
  fonteTituloPx: number;
  fonteTextoPx: number;
  fontePrecoPx: number;
  fonteParcelaPx: number;
  alturaBarcodeMm: number;
  tamanhoQrMm: number;
  paddingEtiquetaMm: number;
}

export interface AparelhoEtiquetaInput {
  id: string;
  ativo?: boolean | null;
  status?: string | null;
  condicao?: string | null;
  categoria?: string | null;
  marca?: string | null;
  modelo?: string | null;
  imei?: string | null;
  numeroSerie?: string | null;
  numero_serie?: string | null;
  serialNumber?: string | null;
  serial_number?: string | null;
  codigo?: string | null;
  codigoUnico?: string | null;
  cor?: string | null;
  capacidade?: string | null;
  tamanho_ml?: string | null;
  tipo_perfume?: string | null;
  tipo_acessorio?: string | null;
  cofre_id?: string | null;
  preco?: number | string | null;
  saudeBateria?: string | number | null;
  saude_bateria?: string | number | null;
  batteryHealth?: string | number | null;
  battery_health?: string | number | null;
  bateriaSaude?: string | number | null;
  healthBattery?: string | number | null;
  etiquetas_impressas?: number | null;
  etiquetasImpressas?: number | null;
  observacoes?: string | null;
  dataCadastro?: string | null;
}

export function aparelhoEstaDisponivelParaEtiqueta(aparelho: AparelhoEtiquetaInput | null | undefined): boolean {
  if (!aparelho) return false;
  return estaNoEstoque({
    id: aparelho.id,
    ativo: aparelho.ativo,
    status: aparelho.status,
    condicao: aparelho.condicao,
  });
}

export interface FiltrosAparelhoEtiqueta {
  busca: string;
  apenasSemEtiqueta: boolean;
  condicao: 'todas' | 'novo' | 'seminovo' | 'usado' | 'danificado';
  cofreId: string; // 'todos' | SEM_COFRE | id do cofre
  categoria: 'todas' | 'aparelho' | 'perfume' | 'acessorio' | 'outro';
}

export interface DadosEtiquetaRender {
  nomeLoja: string;
  titulo: string;
  badges: string[];
  detalhes: string[];
  precoTexto: string;
  parcelaTexto: string;
  tipoCodigo: TipoCodigoEtiqueta;
  valorCodigo: string;
}

export interface ResultadoParcelamento {
  parcelas: number;
  totalParcelado: number;
  valorParcela: number;
  semJuros: boolean;
  textoCurto: string;
  textoCompleto: string;
}

function clamp(valor: number, min: number, max: number): number {
  if (!Number.isFinite(valor)) return min;
  return Math.min(max, Math.max(min, valor));
}

function round2(valor: number): number {
  return Math.round(valor * 100) / 100;
}

export function normalizarTextoBusca(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function inferirTipoMidia(larguraPaginaMm: number, alturaPaginaMm: number): TipoMidiaEtiqueta {
  return larguraPaginaMm >= 180 && alturaPaginaMm >= 240 ? 'a4' : 'termica';
}

export function mapearModeloGlobalDb(row: Record<string, unknown>): ModeloEtiqueta {
  const largura = Math.max(20, Number(row.largura_pagina_mm || 210));
  const altura = Math.max(15, Number(row.altura_pagina_mm || 297));
  const tipo = inferirTipoMidia(largura, altura);
  const colunas = clamp(Math.round(Number(row.colunas || 1)), 1, 3) as 1 | 2 | 3;

  return {
    id: String(row.id),
    nome: String(row.nome || 'Modelo sem nome'),
    descricao:
      tipo === 'a4'
        ? `A4 ${largura}×${altura} mm • ${colunas} col.`
        : `Térmica ${largura}×${altura} mm • ${colunas} col.`,
    tipo,
    origem: 'global',
    colunas,
    larguraPaginaMm: largura,
    alturaPaginaMm: altura,
    margemMm: Math.max(0, Number(row.margem_mm ?? (tipo === 'a4' ? 8 : 1.5))),
    espacamentoMm: Math.max(0, Number(row.espacamento_mm ?? (colunas > 1 ? 2 : 0))),
    alturaMinimaEtiquetaMm: Math.max(12, Number(row.altura_minima_etiqueta_mm || (tipo === 'a4' ? 36 : altura - 2))),
    fonteTituloPx: Math.max(7, Number(row.fonte_titulo_px || 11)),
    fonteTextoPx: Math.max(6, Number(row.fonte_texto_px || 9)),
    fontePrecoPx: Math.max(8, Number(row.fonte_preco_px || 13)),
    mostrarCapacidade: Boolean(row.mostrar_capacidade ?? true),
    mostrarCondicao: Boolean(row.mostrar_condicao ?? true),
    mostrarImei: Boolean(row.mostrar_imei ?? true),
    ativo: Boolean(row.ativo ?? true),
  };
}

export function validarModeloEtiqueta(modelo: Partial<ModeloEtiqueta>): { valido: boolean; erros: string[] } {
  const erros: string[] = [];
  if (!String(modelo.nome || '').trim()) {
    erros.push('Informe um nome para o modelo.');
  }
  const largura = Number(modelo.larguraPaginaMm);
  const altura = Number(modelo.alturaPaginaMm);
  const margem = Number(modelo.margemMm ?? 0);
  const espacamento = Number(modelo.espacamentoMm ?? 0);
  const alturaEtiqueta = Number(modelo.alturaMinimaEtiquetaMm);
  const colunas = Number(modelo.colunas);

  if (!Number.isFinite(colunas) || colunas < 1 || colunas > 3) {
    erros.push('Número de colunas deve ficar entre 1 e 3.');
  }
  if (!Number.isFinite(largura) || largura < 20 || largura > 320) {
    erros.push('Largura da página deve ficar entre 20 mm e 320 mm.');
  }
  if (!Number.isFinite(altura) || altura < 15 || altura > 450) {
    erros.push('Altura da página deve ficar entre 15 mm e 450 mm.');
  }
  if (!Number.isFinite(margem) || margem < 0) {
    erros.push('Margem não pode ser negativa.');
  }
  if (!Number.isFinite(espacamento) || espacamento < 0) {
    erros.push('Espaçamento não pode ser negativo.');
  }
  if (!Number.isFinite(alturaEtiqueta) || alturaEtiqueta < 12) {
    erros.push('Altura da etiqueta deve ser de pelo menos 12 mm.');
  }
  if (Number.isFinite(largura) && Number.isFinite(margem) && largura - margem * 2 < 15) {
    erros.push('Margem muito grande para a largura da página.');
  }
  if (Number.isFinite(altura) && Number.isFinite(margem) && altura - margem * 2 < 12) {
    erros.push('Margem muito grande para a altura da página.');
  }

  return { valido: erros.length === 0, erros };
}

export function calcularLayoutEtiqueta(
  modelo: ModeloEtiqueta,
  ajusteParcial?: Partial<AjusteFinoEtiqueta>
): LayoutEtiquetaCalculado {
  const ajuste: AjusteFinoEtiqueta = { ...AJUSTE_FINO_PADRAO, ...ajusteParcial };
  const larguraPaginaMm = clamp(Number(modelo.larguraPaginaMm) || 50, 20, 320);
  const alturaPaginaMm = clamp(Number(modelo.alturaPaginaMm) || 30, 15, 450);
  const tipo = modelo.tipo || inferirTipoMidia(larguraPaginaMm, alturaPaginaMm);
  const colunas = clamp(Math.round(Number(modelo.colunas) || 1), 1, 3) as 1 | 2 | 3;

  const maxMargemX = Math.max(0, (larguraPaginaMm - 16) / 2);
  const maxMargemY = Math.max(0, (alturaPaginaMm - 12) / 2);
  const margemMm = round2(clamp((Number(modelo.margemMm) || 0) + (Number(ajuste.deltaMargemMm) || 0), 0, Math.min(maxMargemX, maxMargemY)));

  const larguraUtilMm = Math.max(16, larguraPaginaMm - margemMm * 2);
  const alturaUtilMm = Math.max(12, alturaPaginaMm - margemMm * 2);

  const maxEspacamento = colunas > 1 ? Math.max(0, (larguraUtilMm - colunas * 14) / (colunas - 1)) : 0;
  const espacamentoMm = round2(clamp(Number(modelo.espacamentoMm) || 0, 0, tipo === 'a4' ? Math.max(maxEspacamento, 20) : maxEspacamento));

  const larguraEtiquetaMm = round2(
    Math.max(14, (larguraUtilMm - espacamentoMm * (colunas - 1)) / colunas)
  );

  const alturaSolicitadaMm = Math.max(12, Number(modelo.alturaMinimaEtiquetaMm) || alturaUtilMm);

  let linhasPorPagina = 1;
  let alturaEtiquetaMm = round2(Math.min(alturaUtilMm, alturaSolicitadaMm));

  if (tipo === 'a4') {
    const passoVertical = alturaEtiquetaMm + espacamentoMm;
    linhasPorPagina = Math.max(1, Math.floor((alturaUtilMm + espacamentoMm + 0.01) / Math.max(12, passoVertical)));
  } else {
    // Térmica: 1 carreira por página evita desperdício de rolo e páginas em branco
    linhasPorPagina = 1;
    alturaEtiquetaMm = round2(Math.min(alturaUtilMm, alturaSolicitadaMm));
  }

  const etiquetasPorPagina = colunas * linhasPorPagina;

  let densidade: DensidadeEtiqueta = 'media';
  if (alturaEtiquetaMm <= 25 || larguraEtiquetaMm <= 42) {
    densidade = 'compacta';
  } else if (alturaEtiquetaMm >= 42 || larguraEtiquetaMm >= 75) {
    densidade = 'ampla';
  }

  const escala = clamp(Number(ajuste.escalaFonte) || 1, 0.75, 1.35);
  const fonteTituloPx = round2(clamp((Number(modelo.fonteTituloPx) || 10) * escala, 6.5, 24));
  const fonteTextoPx = round2(clamp((Number(modelo.fonteTextoPx) || 8.5) * escala, 6, 18));
  const fontePrecoPx = round2(clamp((Number(modelo.fontePrecoPx) || 12) * escala, 7.5, 28));
  const fonteLojaPx = round2(clamp(fonteTextoPx * 0.86, 5.8, 13));
  const fonteParcelaPx = round2(clamp(fontePrecoPx * 0.74, 6.5, 16));

  const paddingEtiquetaMm = densidade === 'compacta' ? 1.1 : densidade === 'media' ? 1.8 : 2.6;
  const alturaBarcodeMm = round2(
    clamp(alturaEtiquetaMm * (densidade === 'compacta' ? 0.24 : densidade === 'media' ? 0.25 : 0.24), 4.5, 11.5)
  );
  const tamanhoQrMm = round2(
    clamp(Math.min(alturaEtiquetaMm - paddingEtiquetaMm * 2 - 2, larguraEtiquetaMm * 0.34), 10, 22)
  );

  return {
    tipo,
    colunas,
    linhasPorPagina,
    etiquetasPorPagina,
    larguraPaginaMm: round2(larguraPaginaMm),
    alturaPaginaMm: round2(alturaPaginaMm),
    margemMm,
    espacamentoMm,
    larguraEtiquetaMm,
    alturaEtiquetaMm,
    densidade,
    fonteLojaPx,
    fonteTituloPx,
    fonteTextoPx,
    fontePrecoPx,
    fonteParcelaPx,
    alturaBarcodeMm,
    tamanhoQrMm,
    paddingEtiquetaMm,
  };
}

export function extrairIdentificadorAparelho(aparelho: AparelhoEtiquetaInput): string {
  const candidatos = [
    aparelho.imei,
    aparelho.numeroSerie,
    aparelho.numero_serie,
    aparelho.serialNumber,
    aparelho.serial_number,
    aparelho.codigo,
    aparelho.codigoUnico,
  ];
  const encontrado = candidatos.find((valor) => typeof valor === 'string' && valor.trim().length > 0);
  return String(encontrado || '').trim();
}

export function extrairSaudeBateria(aparelho: AparelhoEtiquetaInput): string {
  const padrao = formatarSaudeBateria(aparelho);
  if (padrao) return padrao;

  const candidatos = [
    aparelho.batteryHealth,
    aparelho.battery_health,
    aparelho.bateriaSaude,
    aparelho.healthBattery,
  ];
  const encontrado = candidatos.find((valor) => valor !== undefined && valor !== null && String(valor).trim() !== '');
  if (encontrado === undefined || encontrado === null) return '';

  const match = String(encontrado).match(/\d{1,3}/);
  if (!match) return '';
  const numero = Number(match[0]);
  if (!Number.isFinite(numero) || numero <= 0 || numero > 100) return '';
  return `${numero}%`;
}

export function formatarCondicaoEtiqueta(condicao: unknown): string {
  const texto = normalizarTextoBusca(condicao);
  if (!texto) return '';
  if (texto === 'lacrado') return 'Lacrado';
  if (texto === 'novo') return 'Novo';
  if (texto === 'seminovo') return 'Seminovo';
  if (texto === 'usado') return 'Usado';
  if (texto === 'danificado') return 'Danificado';
  const original = String(condicao).trim();
  return original.charAt(0).toUpperCase() + original.slice(1);
}

export function formatarMoedaBRL(valor: number): string {
  const numero = Number.isFinite(valor) ? valor : 0;
  return `R$ ${numero.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function calcularParcelaDestacada(
  preco: number,
  opcoesParciais?: Partial<OpcoesParcelamento>
): ResultadoParcelamento | null {
  const valorBase = Number(preco);
  if (!Number.isFinite(valorBase) || valorBase <= 0) return null;

  const opcoes: OpcoesParcelamento = { ...OPCOES_PARCELAMENTO_PADRAO, ...opcoesParciais };
  const parcelas = Math.round(clamp(Number(opcoes.parcelas) || 12, 1, 24));
  const taxa = clamp(Number(opcoes.taxaPercentual) || 0, 0, 95);

  let totalParcelado = valorBase;
  if (taxa > 0) {
    totalParcelado =
      opcoes.modoTaxa === 'acrescimo'
        ? valorBase * (1 + taxa / 100)
        : valorBase / (1 - taxa / 100);
  }
  totalParcelado = round2(totalParcelado);
  const valorParcela = round2(totalParcelado / parcelas);
  const semJuros = taxa === 0;
  const parcelaFmt = formatarMoedaBRL(valorParcela);

  return {
    parcelas,
    totalParcelado,
    valorParcela,
    semJuros,
    textoCurto: `${parcelas}x ${parcelaFmt}`,
    textoCompleto: semJuros ? `${parcelas}x de ${parcelaFmt} s/ juros` : `${parcelas}x de ${parcelaFmt}`,
  };
}

export function formatarTituloAparelho(aparelho: AparelhoEtiquetaInput): string {
  const marca = String(aparelho.marca || '').trim();
  const modelo = String(aparelho.modelo || '').trim();
  if (!modelo) return marca || 'Produto';
  if (!marca) return modelo;

  const marcaNorm = normalizarTextoBusca(marca);
  const modeloNorm = normalizarTextoBusca(modelo);
  // Evita duplicidade ("Apple iPhone 15" -> "iPhone 15"; "Samsung Galaxy S24" -> mantém marca se ausente)
  if (modeloNorm.includes(marcaNorm) || (marcaNorm === 'apple' && /\b(iphone|ipad|macbook|airpods|apple watch)\b/.test(modeloNorm))) {
    return modelo;
  }
  return `${marca} ${modelo}`;
}

export function montarDadosEtiqueta(
  aparelho: AparelhoEtiquetaInput,
  opcoes: {
    campos: readonly CampoEtiqueta[];
    tipoCodigo: TipoCodigoEtiqueta;
    nomeLoja?: string;
    parcelamento?: Partial<OpcoesParcelamento>;
    densidade?: DensidadeEtiqueta;
  }
): DadosEtiquetaRender {
  const { campos, tipoCodigo, nomeLoja = '', parcelamento, densidade = 'media' } = opcoes;
  const tem = (campo: CampoEtiqueta) => campos.includes(campo);

  const imei = extrairIdentificadorAparelho(aparelho);
  const codigo = getAparelhoCodigo(aparelho);
  const bateria = extrairSaudeBateria(aparelho);
  const condicao = formatarCondicaoEtiqueta(aparelho.condicao);
  const capacidade = String(aparelho.capacidade || aparelho.tamanho_ml || '').trim();
  const cor = String(aparelho.cor || '').trim();
  const precoNum = Number(aparelho.preco || 0);

  const badges: string[] = [];
  if (tem('capacidade') && capacidade) badges.push(capacidade);
  if (tem('cor') && cor) badges.push(cor);
  if (tem('condicao') && condicao) badges.push(condicao);
  if (tem('saudeBateria') && bateria) badges.push(`Bat. ${bateria}`);

  const detalhes: string[] = [];
  if (tem('codigo') && codigo) detalhes.push(`Cód: ${codigo}`);
  if (tem('imei')) {
    detalhes.push(`IMEI: ${imei || 'Não informado'}`);
  }

  const precoTexto = tem('preco') && Number.isFinite(precoNum) && precoNum > 0 ? formatarMoedaBRL(precoNum) : '';
  const parcelaCalc = tem('parcela') && Number.isFinite(precoNum) && precoNum > 0
    ? calcularParcelaDestacada(precoNum, parcelamento)
    : null;
  const parcelaTexto = parcelaCalc
    ? densidade === 'compacta'
      ? parcelaCalc.textoCurto
      : parcelaCalc.textoCompleto
    : '';

  const valorCodigo =
    tipoCodigo === 'qr'
      ? imei || codigo || aparelho.id
      : codigo || imei || aparelho.id;

  return {
    nomeLoja: tem('nomeLoja') ? nomeLoja.trim() : '',
    titulo: tem('marcaModelo') ? formatarTituloAparelho(aparelho) : '',
    badges,
    detalhes,
    precoTexto,
    parcelaTexto,
    tipoCodigo,
    valorCodigo: String(valorCodigo || '').trim(),
  };
}

export function filtrarAparelhosEtiqueta<T extends AparelhoEtiquetaInput>(
  aparelhos: T[],
  filtros: FiltrosAparelhoEtiqueta,
  cofres: Cofre[] = []
): T[] {
  const termo = normalizarTextoBusca(filtros.busca);

  return aparelhos.filter((aparelho) => {
    if (!aparelhoEstaDisponivelParaEtiqueta(aparelho)) return false;

    if (filtros.apenasSemEtiqueta && !semEtiqueta(aparelho)) {
      return false;
    }

    if (filtros.categoria !== 'todas') {
      const cat = String(aparelho.categoria || 'aparelho').toLowerCase();
      if (cat !== filtros.categoria) return false;
    }

    if (filtros.condicao !== 'todas') {
      const cond = normalizarTextoBusca(aparelho.condicao);
      if (filtros.condicao === 'novo') {
        if (cond !== 'novo' && cond !== 'lacrado') return false;
      } else if (cond !== filtros.condicao) {
        return false;
      }
    }

    if (filtros.cofreId && filtros.cofreId !== 'todos') {
      if (cofreDaUnidade(aparelho, cofres) !== filtros.cofreId) return false;
    }

    if (termo) {
      const partes = [
        aparelho.marca,
        aparelho.modelo,
        aparelho.cor,
        aparelho.capacidade,
        aparelho.tamanho_ml,
        aparelho.tipo_perfume,
        aparelho.tipo_acessorio,
        extrairIdentificadorAparelho(aparelho),
        getAparelhoCodigo(aparelho),
      ]
        .map(normalizarTextoBusca)
        .filter(Boolean)
        .join(' ');

      if (!partes.includes(termo)) return false;
    }

    return true;
  });
}

export function obterCopiasDoAparelho(
  id: string,
  copiasPorId: Record<string, number>,
  copiasPadrao = 1
): number {
  const valor = copiasPorId[id];
  if (typeof valor === 'number' && Number.isFinite(valor) && valor >= 1) {
    return Math.min(99, Math.floor(valor));
  }
  return clamp(Math.floor(Number(copiasPadrao) || 1), 1, 99);
}

export function contarTotalEtiquetas(
  selecionadosIds: readonly string[],
  copiasPorId: Record<string, number>,
  copiasPadrao = 1
): number {
  let total = 0;
  for (const id of selecionadosIds) {
    total += obterCopiasDoAparelho(id, copiasPorId, copiasPadrao);
  }
  return total;
}

export function calcularTotalPaginas(totalEtiquetas: number, etiquetasPorPagina: number): number {
  if (totalEtiquetas <= 0 || etiquetasPorPagina <= 0) return 0;
  return Math.ceil(totalEtiquetas / etiquetasPorPagina);
}

export function paginarEtiquetas<T>(
  itens: readonly T[],
  etiquetasPorPagina: number,
  preencherLinhaVazia = false
): Array<Array<T | null>> {
  const tamanho = Math.max(1, Math.floor(etiquetasPorPagina));
  const paginas: Array<Array<T | null>> = [];
  for (let i = 0; i < itens.length; i += tamanho) {
    const grupo: Array<T | null> = itens.slice(i, i + tamanho);
    if (preencherLinhaVazia) {
      while (grupo.length < tamanho) {
        grupo.push(null);
      }
    }
    paginas.push(grupo);
  }
  return paginas;
}

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function gerarQrCodeSvgString(texto: string): string {
  const conteudo = String(texto || '').trim();
  if (!conteudo) return '';

  try {
    const qr = QRCode.create(conteudo, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    const margin = 1;
    const viewSize = size + margin * 2;
    const comandos: string[] = [];

    for (let row = 0; row < size; row += 1) {
      for (let col = 0; col < size; col += 1) {
        if (qr.modules.get(row, col)) {
          comandos.push(`M${col + margin},${row + margin}h1v1h-1z`);
        }
      }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${viewSize}" height="${viewSize}" fill="#ffffff"/><path d="${comandos.join('')}" fill="#000000"/></svg>`;
  } catch {
    return '';
  }
}

export function renderizarConteudoEtiquetaHtml(
  dados: DadosEtiquetaRender,
  layout: LayoutEtiquetaCalculado,
  opcoes?: {
    gerarBarcodeSvg?: (valor: string) => string;
    gerarQrSvg?: (valor: string) => string;
  }
): string {
  const gerarQr = opcoes?.gerarQrSvg ?? gerarQrCodeSvgString;
  const gerarBarcode = opcoes?.gerarBarcodeSvg;

  const qrSvg =
    dados.tipoCodigo === 'qr' && dados.valorCodigo
      ? gerarQr(dados.valorCodigo)
      : '';
  const barcodeSvg =
    dados.tipoCodigo === 'barras' && dados.valorCodigo && gerarBarcode
      ? gerarBarcode(dados.valorCodigo)
      : '';

  const lojaHtml = dados.nomeLoja
    ? `<div class="etq-loja">${escapeHtml(dados.nomeLoja)}</div>`
    : '';
  const tituloHtml = dados.titulo
    ? `<div class="etq-titulo">${escapeHtml(dados.titulo)}</div>`
    : '';
  const badgesHtml = dados.badges.length > 0
    ? `<div class="etq-badges">${dados.badges.map((b) => `<span class="etq-badge">${escapeHtml(b)}</span>`).join('')}</div>`
    : '';
  const detalhesHtml = dados.detalhes.length > 0
    ? `<div class="etq-detalhes">${dados.detalhes.map((d) => `<div class="etq-linha">${escapeHtml(d)}</div>`).join('')}</div>`
    : '';

  const temPrecoOuParcela = Boolean(dados.precoTexto || dados.parcelaTexto);
  const precoHtml = temPrecoOuParcela
    ? `<div class="etq-preco-box">
        ${dados.precoTexto ? `<div class="etq-preco">${escapeHtml(dados.precoTexto)}</div>` : ''}
        ${dados.parcelaTexto ? `<div class="etq-parcela">${escapeHtml(dados.parcelaTexto)}</div>` : ''}
      </div>`
    : '';

  const corpoEsquerda = `
    <div class="etq-info">
      ${lojaHtml}
      ${tituloHtml}
      ${badgesHtml}
      ${detalhesHtml}
      ${precoHtml}
    </div>
  `;

  if (qrSvg) {
    return `
      <div class="etq-layout-qr">
        ${corpoEsquerda}
        <div class="etq-qr-wrap">
          <div class="etq-qr">${qrSvg}</div>
        </div>
      </div>
    `;
  }

  const barcodeHtml = barcodeSvg
    ? `<div class="etq-barcode">${barcodeSvg}</div>`
    : '';

  return `
    <div class="etq-layout-stack">
      ${corpoEsquerda}
      ${barcodeHtml}
    </div>
  `;
}

export function gerarDocumentoImpressaoHtml(params: {
  itens: readonly DadosEtiquetaRender[];
  layout: LayoutEtiquetaCalculado;
  ajuste?: Partial<AjusteFinoEtiqueta>;
  tituloDocumento?: string;
  gerarBarcodeSvg?: (valor: string) => string;
  gerarQrSvg?: (valor: string) => string;
}): string {
  const {
    itens,
    layout,
    tituloDocumento = 'Etiquetas de Estoque — Phone Center',
    gerarBarcodeSvg,
    gerarQrSvg,
  } = params;
  const ajuste: AjusteFinoEtiqueta = { ...AJUSTE_FINO_PADRAO, ...params.ajuste };

  const preencherVazias = layout.tipo === 'termica' && layout.colunas > 1;
  const paginas = paginarEtiquetas(itens, layout.etiquetasPorPagina, preencherVazias);

  const paginasHtml = paginas
    .map((grupo) => {
      const celulas = grupo
        .map((item) => {
          if (!item) return '<div class="etiqueta etiqueta-vazia"></div>';
          return `<div class="etiqueta">${renderizarConteudoEtiquetaHtml(item, layout, {
            gerarBarcodeSvg,
            gerarQrSvg,
          })}</div>`;
        })
        .join('');
      return `<section class="pagina-etiquetas"><div class="grade-etiquetas">${celulas}</div></section>`;
    })
    .join('');

  const alturaSeguraPaginaMm = round2(Math.max(10, layout.alturaPaginaMm - 0.1));
  const temOffset = ajuste.offsetHorizontalMm !== 0 || ajuste.offsetVerticalMm !== 0;
  const bordaCss = ajuste.mostrarBorda ? '0.35mm solid #111' : 'none';
  const raioCss = ajuste.bordaArredondada
    ? layout.densidade === 'compacta'
      ? '1.4mm'
      : '2.2mm'
    : '0';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(tituloDocumento)}</title>
  <style>
    @page {
      size: ${layout.larguraPaginaMm}mm ${layout.alturaPaginaMm}mm;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      width: ${layout.larguraPaginaMm}mm;
      margin: 0;
      padding: 0;
      background: #ffffff !important;
      color: #000000;
      color-scheme: light;
      font-family: Arial, Helvetica, sans-serif;
    }
    .pagina-etiquetas {
      width: ${layout.larguraPaginaMm}mm;
      height: ${alturaSeguraPaginaMm}mm;
      padding: ${layout.margemMm}mm;
      overflow: hidden;
      position: relative;
      background: #ffffff;
    }
    .pagina-etiquetas:not(:last-child) {
      break-after: page;
      page-break-after: always;
    }
    .grade-etiquetas {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(${layout.colunas}, ${layout.larguraEtiquetaMm}mm);
      grid-auto-rows: ${layout.alturaEtiquetaMm}mm;
      gap: ${layout.espacamentoMm}mm;
      align-content: start;
      justify-content: start;
      ${temOffset ? `transform: translate(${ajuste.offsetHorizontalMm}mm, ${ajuste.offsetVerticalMm}mm);` : ''}
    }
    .etiqueta {
      width: ${layout.larguraEtiquetaMm}mm;
      height: ${layout.alturaEtiquetaMm}mm;
      border: ${bordaCss};
      border-radius: ${raioCss};
      padding: ${layout.paddingEtiquetaMm}mm;
      overflow: hidden;
      background: #ffffff;
      color: #000000;
      break-inside: avoid;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .etiqueta-vazia {
      border: none !important;
      background: transparent !important;
    }
    .etq-layout-stack {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      height: 100%;
      min-height: 0;
      gap: 0.4mm;
    }
    .etq-layout-qr {
      display: flex;
      flex-direction: row;
      align-items: stretch;
      justify-content: space-between;
      height: 100%;
      min-height: 0;
      gap: 1.4mm;
    }
    .etq-info {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: flex-start;
      gap: ${layout.densidade === 'compacta' ? '0.3mm' : '0.6mm'};
    }
    .etq-loja {
      font-size: ${layout.fonteLojaPx}px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #333333;
      line-height: 1.05;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .etq-titulo {
      font-size: ${layout.fonteTituloPx}px;
      font-weight: 800;
      text-transform: uppercase;
      line-height: 1.08;
      color: #000000;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .etq-badges {
      display: flex;
      flex-wrap: wrap;
      gap: ${layout.densidade === 'compacta' ? '0.4mm' : '0.8mm'};
      align-items: center;
    }
    .etq-badge {
      font-size: ${round2(Math.max(5.8, layout.fonteTextoPx - 0.6))}px;
      font-weight: 700;
      line-height: 1.1;
      padding: ${layout.densidade === 'compacta' ? '0.15mm 0.7mm' : '0.3mm 1.1mm'};
      border: 0.2mm solid #222222;
      border-radius: 0.7mm;
      white-space: nowrap;
    }
    .etq-detalhes {
      display: flex;
      flex-direction: column;
      gap: 0.25mm;
    }
    .etq-linha {
      font-size: ${layout.fonteTextoPx}px;
      font-family: 'Courier New', Courier, monospace;
      font-weight: 600;
      line-height: 1.1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .etq-preco-box {
      margin-top: auto;
      padding-top: 0.4mm;
      display: flex;
      flex-direction: column;
      gap: 0.2mm;
    }
    .etq-preco {
      font-size: ${layout.fontePrecoPx}px;
      font-weight: 900;
      line-height: 1.02;
      letter-spacing: -0.02em;
      color: #000000;
    }
    .etq-parcela {
      font-size: ${layout.fonteParcelaPx}px;
      font-weight: 700;
      line-height: 1.1;
      color: #111111;
    }
    .etq-barcode {
      width: 100%;
      flex: 0 0 auto;
      display: flex;
      justify-content: center;
      align-items: center;
      overflow: hidden;
      padding-top: 0.2mm;
    }
    .etq-barcode svg {
      max-width: 96%;
      max-height: ${layout.alturaBarcodeMm}mm;
      width: auto;
      height: auto;
      display: block;
    }
    .etq-qr-wrap {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .etq-qr {
      width: ${layout.tamanhoQrMm}mm;
      height: ${layout.tamanhoQrMm}mm;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .etq-qr svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    @media screen {
      body {
        background: #e2e8f0 !important;
        padding: 12px;
        width: auto;
      }
      .pagina-etiquetas {
        margin: 0 auto 12px auto;
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.16);
      }
    }
  </style>
</head>
<body>
  ${paginasHtml}
  <script>
    window.addEventListener('load', function() {
      setTimeout(function() {
        window.focus();
        window.print();
      }, 150);
    });
  </script>
</body>
</html>`;
}

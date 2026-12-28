export interface PngGerado {
  blob: Blob;
  file: File;
  dataUrl: string;
  blobUrl: string;
  fileName: string;
}

export type ResultadoExportacaoPng =
  | { metodo: 'share'; preview?: undefined }
  | { metodo: 'download'; preview?: undefined }
  | { metodo: 'cancelado'; preview?: undefined }
  | { metodo: 'preview'; preview: PngGerado };

/**
 * Detecta iPhone, iPad e iPod (inclusive iPadOS 13+, que reporta MacIntel com touch).
 */
export function ehDispositivoIOS(
  userAgent?: string,
  platform?: string,
  maxTouchPoints?: number,
): boolean {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const plat = platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '');
  const touchPoints =
    maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);

  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  if (plat === 'MacIntel' && touchPoints > 1) return true;
  return false;
}

/**
 * Detecta se o app web está rodando instalado na Tela de Início (PWA standalone no iOS).
 */
export function estaEmModoStandaloneIOS(
  nav?: { standalone?: boolean },
  matchMediaFn?: (query: string) => { matches: boolean },
): boolean {
  const n = nav ?? (typeof navigator !== 'undefined' ? (navigator as Navigator & { standalone?: boolean }) : undefined);
  if (n?.standalone === true) return true;

  const mm = matchMediaFn ?? (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : undefined);
  try {
    if (mm?.('(display-mode: standalone)')?.matches) return true;
  } catch {
    // ignora ambientes sem matchMedia completo
  }
  return false;
}

/**
 * Gera um nome de arquivo .png seguro para iOS/macOS/Windows (sem acentos, espaços ou símbolos inválidos).
 */
export function normalizarNomeArquivoPng(nomeBase: string): string {
  const limpo = String(nomeBase || 'imagem')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\.png$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

  return `${limpo || 'imagem'}.png`;
}

/**
 * Desenha retângulo arredondado compatível com iOS < 15.4 / WebKit sem ctx.roundRect.
 */
export function desenharRetanguloArredondado(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, width, height, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Converte data URL PNG para Blob sem depender de fetch() (evita bloqueios CSP/WebKit).
 */
export function dataUrlParaBlob(dataUrl: string): Blob {
  const [cabecalho, base64] = dataUrl.split(',');
  const mimeMatch = cabecalho?.match(/data:([^;]+);base64/i);
  const mime = mimeMatch?.[1] || 'image/png';
  const binario = atob(base64 || '');
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) {
    bytes[i] = binario.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function canvasParaPng(
  canvas: HTMLCanvasElement,
  nomeBase: string,
): Promise<PngGerado> {
  const fileName = normalizarNomeArquivoPng(nomeBase);
  const dataUrl = canvas.toDataURL('image/png');

  const blob = await new Promise<Blob>((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((b) => {
        if (b && b.size > 0) {
          resolve(b);
        } else {
          resolve(dataUrlParaBlob(dataUrl));
        }
      }, 'image/png');
    } else {
      resolve(dataUrlParaBlob(dataUrl));
    }
  });

  const file =
    typeof File !== 'undefined'
      ? new File([blob], fileName, { type: 'image/png', lastModified: Date.now() })
      : (blob as unknown as File);

  const blobUrl = URL.createObjectURL(blob);

  return { blob, file, dataUrl, blobUrl, fileName };
}

export function podeCompartilharArquivoPng(file: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export async function compartilharPngNativo(
  png: PngGerado,
  title?: string,
  text?: string,
): Promise<'shared' | 'aborted' | 'unavailable'> {
  if (!podeCompartilharArquivoPng(png.file)) {
    return 'unavailable';
  }
  try {
    await navigator.share({
      files: [png.file],
      ...(title ? { title } : {}),
      ...(text ? { text } : {}),
    });
    return 'shared';
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return 'aborted';
    }
    return 'unavailable';
  }
}

export function dispararDownloadAnchor(blobUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Exporta um canvas como PNG com suporte completo ao iPhone (Safari + App Web / PWA standalone):
 * - No iOS: tenta Web Share API com arquivo (permite "Salvar Imagem" direto em Fotos ou enviar no WhatsApp).
 *   Se o iOS bloquear ou não suportar Share (ex.: HTTP local, WebView, perda de gesto no PWA), retorna
 *   `metodo: 'preview'` para exibir a imagem em modal (segurar o dedo → Salvar em Fotos sempre funciona).
 * - No Desktop / Android: faz download direto via Blob anexado ao DOM com revogação segura após 60s.
 */
export async function exportarPngComSuporteIOS(
  canvas: HTMLCanvasElement,
  options: { fileName: string; title?: string; text?: string },
): Promise<ResultadoExportacaoPng> {
  const png = await canvasParaPng(canvas, options.fileName);
  const isIOS = ehDispositivoIOS();

  if (isIOS) {
    const shareResult = await compartilharPngNativo(png, options.title, options.text);
    if (shareResult === 'shared') {
      URL.revokeObjectURL(png.blobUrl);
      return { metodo: 'share' };
    }
    if (shareResult === 'aborted') {
      URL.revokeObjectURL(png.blobUrl);
      return { metodo: 'cancelado' };
    }
    // No iOS (especialmente PWA standalone), <a download> costuma falhar silenciosamente.
    // Devolve o preview para abrir o modal com imagem salvável (long-press + botão compartilhar/baixar).
    return { metodo: 'preview', preview: png };
  }

  dispararDownloadAnchor(png.blobUrl, png.fileName);
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(png.blobUrl);
    } catch {
      // ignora
    }
  }, 60_000);

  return { metodo: 'download' };
}

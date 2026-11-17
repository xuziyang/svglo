import type { RasterEncodeRequest, RasterEncodeResponse } from './raster.worker';

export const MAX_SVG_BYTES = 10 * 1024 * 1024;
export const MAX_OUTPUT_EDGE = 8192;
export const MAX_PREVIEW_EDGE = 1600;
export const LARGE_EXPORT_PIXELS = 16_000_000;

export interface SvgDocument {
  name: string;
  markup: string;
  width: number;
  height: number;
}

function dimension(value: string | null): number | null {
  if (!value) return null;
  const match = value.trim().match(/^(\d+(?:\.\d+)?)(?:px)?$/i);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function parseSvg(markup: string, name: string): SvgDocument {
  const parser = new DOMParser();
  const document = parser.parseFromString(markup, 'image/svg+xml');
  if (document.querySelector('parsererror') || document.documentElement.localName !== 'svg') {
    throw new Error('This file is not valid SVG. Check the markup and try again.');
  }

  const root = document.documentElement;
  root.querySelectorAll('script, foreignObject').forEach((element) => element.remove());
  root.querySelectorAll('*').forEach((element) => {
    for (const attribute of [...element.attributes]) {
      const value = attribute.value.trim();
      if (attribute.name.toLowerCase().startsWith('on')) element.removeAttribute(attribute.name);
      if (
        (attribute.localName === 'href' || attribute.name === 'src')
        && /^(?:https?:)?\/\//i.test(value)
      ) {
        element.removeAttribute(attribute.name);
      }
    }
  });

  const viewBox = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const viewBoxWidth = viewBox?.length === 4 && viewBox.every(Number.isFinite) ? Math.abs(viewBox[2]) : null;
  const viewBoxHeight = viewBox?.length === 4 && viewBox.every(Number.isFinite) ? Math.abs(viewBox[3]) : null;
  const width = dimension(root.getAttribute('width')) ?? viewBoxWidth ?? 1200;
  const height = dimension(root.getAttribute('height')) ?? viewBoxHeight ?? 800;

  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return {
    name: name.replace(/\.svg$/i, '') || 'svglo-export',
    markup: new XMLSerializer().serializeToString(root),
    width,
    height,
  };
}

export async function readSvg(file: File): Promise<SvgDocument> {
  if (file.size > MAX_SVG_BYTES) throw new Error('SVG files must be 10 MB or smaller.');
  if (!/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') {
    throw new Error('Choose an SVG file to continue.');
  }
  return parseSvg(await file.text(), file.name);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Cap live preview canvas dimensions while preserving aspect ratio. */
export function computePreviewDimensions(
  width: number,
  height: number,
  maxEdge = MAX_PREVIEW_EDGE,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest < 1) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface PendingSvgRender {
  promise: Promise<void>;
  cancel: () => void;
}

/**
 * Load serialized SVG markup, decode it, and paint it onto `canvas` with
 * deterministic cleanup and cancellation support.
 */
export function startSvgCanvasRender(
  svgMarkup: string,
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  background: string | null,
): PendingSvgRender {
  const url = URL.createObjectURL(new Blob([svgMarkup], { type: 'image/svg+xml' }));
  const image = new Image();
  let cancelled = false;
  let revoked = false;

  const release = () => {
    if (!revoked) {
      revoked = true;
      URL.revokeObjectURL(url);
    }
  };

  const promise = new Promise<void>((resolve, reject) => {
    const paint = () => {
      if (cancelled) {
        release();
        reject(new Error('SVG render cancelled'));
        return;
      }
      try {
        drawSvgToCanvas(image, canvas, width, height, background);
        resolve();
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      } finally {
        release();
      }
    };

    image.onload = () => {
      if (cancelled) {
        release();
        reject(new Error('SVG render cancelled'));
        return;
      }
      if (typeof image.decode === 'function') {
        void image.decode().then(paint, paint);
      } else {
        paint();
      }
    };

    image.onerror = () => {
      release();
      reject(new Error('SVG could not be rendered'));
    };

    image.src = url;
  });

  return {
    promise,
    cancel: () => {
      if (!cancelled) {
        cancelled = true;
        image.onload = null;
        image.onerror = null;
        image.src = '';
        release();
      }
    },
  };
}

export function drawSvgToCanvas(
  image: HTMLImageElement,
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  background: string | null,
): void {
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas 2D context is unavailable');
  }
  context.clearRect(0, 0, width, height);
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(image, 0, 0, width, height);
}

let rasterWorker: Worker | null = null;
let rasterWorkerSupported =
  typeof Worker !== 'undefined' &&
  typeof OffscreenCanvas !== 'undefined' &&
  typeof createImageBitmap === 'function';
let nextEncodeId = 1;
const pendingEncodes = new Map<
  number,
  { resolve: (blob: Blob) => void; reject: (err: Error) => void }
>();

function getRasterWorker(): Worker | null {
  if (!rasterWorkerSupported) return null;
  if (!rasterWorker) {
    const w = new Worker(new URL('./raster.worker.ts', import.meta.url), { type: 'module' });
    w.addEventListener('message', (event: MessageEvent<RasterEncodeResponse>) => {
      const msg = event.data;
      const entry = pendingEncodes.get(msg.id);
      if (!entry) return;
      pendingEncodes.delete(msg.id);
      if ('blob' in msg) {
        entry.resolve(msg.blob);
      } else {
        entry.reject(new Error(msg.error));
      }
    });
    w.addEventListener('error', () => {
      rasterWorkerSupported = false;
      w.terminate();
      rasterWorker = null;
      for (const [, entry] of pendingEncodes) {
        entry.reject(new Error('Raster worker failed'));
      }
      pendingEncodes.clear();
    });
    rasterWorker = w;
  }
  return rasterWorker;
}

function canvasToBlobMainThread(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg',
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error(`Could not encode ${mimeType}`))),
      mimeType,
      quality,
    );
  });
}

/**
 * Encode a rendered canvas to PNG or JPEG off the main thread via `raster.worker.ts`
 * when `OffscreenCanvas` + `createImageBitmap` are available, falling back cleanly
 * to `canvas.toBlob` otherwise.
 */
export async function encodeCanvasBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg',
  quality?: number,
): Promise<Blob> {
  const worker = getRasterWorker();
  if (worker) {
    try {
      const bitmap = await createImageBitmap(canvas);
      const id = nextEncodeId++;
      return await new Promise<Blob>((resolve, reject) => {
        pendingEncodes.set(id, { resolve, reject });
        const req: RasterEncodeRequest = { id, bitmap, mimeType, quality };
        worker.postMessage(req, [bitmap]);
      });
    } catch {
      // Fall back to main-thread canvas.toBlob if worker/bitmap transfer fails.
    }
  }
  return canvasToBlobMainThread(canvas, mimeType, quality);
}

/**
 * Render an SVG onto an off-DOM canvas at exact target dimensions and encode
 * it. Passing `signal` aborts a superseded render instead of letting it run
 * to completion.
 */
export async function renderSvgExportBlob(
  svgMarkup: string,
  width: number,
  height: number,
  background: string | null,
  mimeType: 'image/png' | 'image/jpeg',
  quality?: number,
  signal?: AbortSignal,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const pending = startSvgCanvasRender(svgMarkup, canvas, width, height, background);
  const abort = () => pending.cancel();
  signal?.addEventListener('abort', abort);
  try {
    await pending.promise;
    return await encodeCanvasBlob(canvas, mimeType, quality);
  } finally {
    signal?.removeEventListener('abort', abort);
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

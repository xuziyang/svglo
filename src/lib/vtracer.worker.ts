import init, { VTracerSession } from 'vtracer-wasm';
import wasmUrl from 'vtracer-wasm/vtracer_wasm_bg.wasm?url';
import {
  analyzePixelsForPreset,
  SMART_SAMPLE_MAX_EDGE,
  type SmartRecommendation,
} from './imageAnalysis';
import { computeTraceDimensions } from './imageInput';

/** CamelCase options object passed straight through to `session.render`. */
export interface WorkerRenderOptions {
  clustering: 'bw' | 'watershed' | 'color-cluster';
  hierarchical: 'stacked' | 'cutout';
  mode: 'pixel' | 'spline' | 'polygon';
  filterSpeckle: number;
  colorPrecision: number;
  layerDifference: number;
  watershedDetail: number;
  binaryThreshold: number;
  adaptive: boolean;
  adaptiveWindow: number;
  adaptiveT: number;
  maxColors?: number;
  cornerThreshold: number;
  lengthThreshold: number;
  maxIterations: number;
  spliceThreshold: number;
  simplify?: number;
  optimize: 0 | 1 | 2;
  pathPrecision: number;
}

export type WorkerRequest =
  | { type: 'warmup'; id: number }
  | {
      type: 'init-image';
      id: number;
      imageKey: number;
      file: Blob;
      options: WorkerRenderOptions;
    }
  | {
      type: 'init-image-rgba';
      id: number;
      imageKey: number;
      buffer: ArrayBuffer;
      width: number;
      height: number;
      sourceWidth: number;
      sourceHeight: number;
      options: WorkerRenderOptions;
    }
  | {
      type: 'render';
      id: number;
      imageKey: number;
      options: WorkerRenderOptions;
    };

export interface ImageSessionDims {
  sourceWidth: number;
  sourceHeight: number;
  tracedWidth: number;
  tracedHeight: number;
}

export type WorkerResponse =
  | { type: 'ready'; id: number }
  | ({
      type: 'analyzed';
      id: number;
      imageKey: number;
      recommendation: SmartRecommendation | null;
    } & ImageSessionDims)
  | { type: 'progress'; id: number; progress: number }
  | ({
      type: 'done';
      id: number;
      svg: string;
      pathCount: number;
    } & ImageSessionDims)
  | { type: 'need-image'; id: number }
  | { type: 'need-rgba'; id: number }
  | { type: 'error'; id: number; message: string };

interface WorkerSelf {
  postMessage(message: WorkerResponse): void;
}

const workerScope = globalThis as unknown as WorkerSelf;

let initPromise: Promise<void> | null = null;
let offscreenSupport: boolean | null = null;
let session: VTracerSession | null = null;
let sessionImageKey = -1;
let sessionDims: ImageSessionDims = {
  sourceWidth: 0,
  sourceHeight: 0,
  tracedWidth: 0,
  tracedHeight: 0,
};

function ensureWasm(): Promise<void> {
  if (!initPromise) {
    initPromise = init({ module_or_path: wasmUrl }).then(
      () => undefined,
      (err) => {
        initPromise = null;
        throw err;
      },
    );
  }
  return initPromise;
}

function supportsOffscreenDecode(): boolean {
  if (offscreenSupport !== null) return offscreenSupport;
  try {
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
      offscreenSupport = false;
      return false;
    }
    const probe = new OffscreenCanvas(1, 1);
    offscreenSupport = probe.getContext('2d') !== null;
  } catch {
    offscreenSupport = false;
  }
  return offscreenSupport;
}

function disposeSession(): void {
  if (session) {
    session.free();
    session = null;
  }
  sessionImageKey = -1;
}

/** Zero-allocation count of `<path` elements emitted by vtracer. */
function countSvgPaths(svg: string): number {
  let count = 0;
  let idx = 0;
  while ((idx = svg.indexOf('<path', idx)) !== -1) {
    const next = svg.charCodeAt(idx + 5);
    if (
      next === 32 ||
      next === 62 ||
      next === 47 ||
      next === 9 ||
      next === 10 ||
      next === 13
    ) {
      count += 1;
    }
    idx += 5;
  }
  return count;
}

/**
 * When tracing ran at a capped resolution, preserve the original image's
 * width/height on the root `<svg>` while keeping `viewBox` aligned to traced coords.
 */
function normalizeSvgDimensions(svg: string, dims: ImageSessionDims): string {
  if (dims.tracedWidth === dims.sourceWidth && dims.tracedHeight === dims.sourceHeight) {
    return svg;
  }
  const tracedAttrs = `viewBox="0 0 ${dims.tracedWidth} ${dims.tracedHeight}" width="${dims.tracedWidth}" height="${dims.tracedHeight}"`;
  const idx = svg.indexOf(tracedAttrs);
  if (idx === -1 || idx > 256) return svg;
  const normalizedAttrs = `viewBox="0 0 ${dims.tracedWidth} ${dims.tracedHeight}" width="${dims.sourceWidth}" height="${dims.sourceHeight}"`;
  return svg.slice(0, idx) + normalizedAttrs + svg.slice(idx + tracedAttrs.length);
}

function analyzeOffscreenCanvas(
  canvas: OffscreenCanvas,
  sourceWidth: number,
  sourceHeight: number,
  tracedData?: Uint8ClampedArray,
): SmartRecommendation | null {
  if (sourceWidth < 2 || sourceHeight < 2) return null;

  const { width: cw, height: ch } = canvas;
  if (tracedData && cw <= SMART_SAMPLE_MAX_EDGE && ch <= SMART_SAMPLE_MAX_EDGE) {
    return analyzePixelsForPreset(tracedData, cw, ch, sourceWidth, sourceHeight);
  }

  const scale = Math.min(1, SMART_SAMPLE_MAX_EDGE / Math.max(cw, ch));
  const sw = Math.max(2, Math.round(cw * scale));
  const sh = Math.max(2, Math.round(ch * scale));
  const sample = new OffscreenCanvas(sw, sh);
  const sctx = sample.getContext('2d');
  if (!sctx) return null;
  sctx.imageSmoothingEnabled = false;
  sctx.drawImage(canvas, 0, 0, sw, sh);
  const data = sctx.getImageData(0, 0, sw, sh).data;
  sample.width = 0;
  sample.height = 0;
  return analyzePixelsForPreset(data, sw, sh, sourceWidth, sourceHeight);
}

async function decodeFileInWorker(
  file: Blob,
  requestId: number,
  imageKey: number,
): Promise<{ rgba: Uint8Array; dims: ImageSessionDims }> {
  const bitmap = await createImageBitmap(file);
  let sourceWidth = bitmap.width;
  let sourceHeight = bitmap.height;
  const { width: tracedWidth, height: tracedHeight } = computeTraceDimensions(
    sourceWidth,
    sourceHeight,
  );

  const canvas = new OffscreenCanvas(tracedWidth, tracedHeight);
  const ctx = canvas.getContext('2d');
  try {
    if (!ctx) {
      throw new Error('Could not initialize offscreen 2D context');
    }
    ctx.drawImage(bitmap, 0, 0, tracedWidth, tracedHeight);
  } finally {
    bitmap.close();
  }

  const imageData = ctx.getImageData(0, 0, tracedWidth, tracedHeight);
  const recommendation = analyzeOffscreenCanvas(
    canvas,
    sourceWidth,
    sourceHeight,
    imageData.data,
  );
  canvas.width = 0;
  canvas.height = 0;

  const dims: ImageSessionDims = {
    sourceWidth,
    sourceHeight,
    tracedWidth,
    tracedHeight,
  };

  workerScope.postMessage({
    type: 'analyzed',
    id: requestId,
    imageKey,
    recommendation,
    ...dims,
  });

  return {
    rgba: new Uint8Array(imageData.data.buffer),
    dims,
  };
}

globalThis.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  void handleMessage(event.data);
});

async function handleMessage(msg: WorkerRequest): Promise<void> {
  try {
    await ensureWasm();

    if (msg.type === 'warmup') {
      workerScope.postMessage({ type: 'ready', id: msg.id });
      return;
    }

    let active = session;
    if (msg.type === 'init-image') {
      if (!supportsOffscreenDecode()) {
        workerScope.postMessage({ type: 'need-rgba', id: msg.id });
        return;
      }
      disposeSession();
      const { rgba, dims } = await decodeFileInWorker(msg.file, msg.id, msg.imageKey);
      active = new VTracerSession(rgba, dims.tracedWidth, dims.tracedHeight);
      session = active;
      sessionImageKey = msg.imageKey;
      sessionDims = dims;
    } else if (msg.type === 'init-image-rgba') {
      disposeSession();
      const rgba = new Uint8Array(msg.buffer);
      active = new VTracerSession(rgba, msg.width, msg.height);
      session = active;
      sessionImageKey = msg.imageKey;
      sessionDims = {
        sourceWidth: msg.sourceWidth,
        sourceHeight: msg.sourceHeight,
        tracedWidth: msg.width,
        tracedHeight: msg.height,
      };
    } else if (!active || sessionImageKey !== msg.imageKey) {
      workerScope.postMessage({ type: 'need-image', id: msg.id });
      return;
    }

    const rawSvg = active.render(msg.options, (progress: number) => {
      workerScope.postMessage({ type: 'progress', id: msg.id, progress });
    });

    const svg = normalizeSvgDimensions(rawSvg, sessionDims);
    const pathCount = countSvgPaths(svg);

    workerScope.postMessage({
      type: 'done',
      id: msg.id,
      svg,
      pathCount,
      ...sessionDims,
    });
  } catch (err) {
    workerScope.postMessage({
      type: 'error',
      id: msg.id,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

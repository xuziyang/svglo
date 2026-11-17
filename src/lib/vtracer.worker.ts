import init, { VTracerSession } from 'vtracer-wasm';
import wasmUrl from 'vtracer-wasm/vtracer_wasm_bg.wasm?url';
import {
  analyzePixelsForPreset,
  downsampleRgba,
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
  /** Original image size; the serializer uses it for the root `<svg>` size. */
  sourceWidth?: number;
  sourceHeight?: number;
}

export type WorkerRequest =
  | { type: 'warmup'; id: number }
  | { type: 'dispose'; id: number }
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
  | { type: 'disposed'; id: number }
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
 * Analyze the decoded pixels for a preset recommendation. The buffer is the
 * traced RGBA image; it is downsampled to a small sample first.
 */
function analyzeDecodedImage(
  rgba: Uint8ClampedArray,
  tracedWidth: number,
  tracedHeight: number,
  sourceWidth: number,
  sourceHeight: number,
): SmartRecommendation | null {
  if (sourceWidth < 2 || sourceHeight < 2) return null;

  const sample = downsampleRgba(rgba, tracedWidth, tracedHeight);
  return analyzePixelsForPreset(
    sample.data,
    sample.width,
    sample.height,
    sourceWidth,
    sourceHeight,
  );
}

async function decodeFileInWorker(
  file: Blob,
  requestId: number,
  imageKey: number,
): Promise<{ rgba: Uint8Array; dims: ImageSessionDims }> {
  const bitmap = await createImageBitmap(file);
  const sourceWidth = bitmap.width;
  const sourceHeight = bitmap.height;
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
  const recommendation = analyzeDecodedImage(
    imageData.data,
    tracedWidth,
    tracedHeight,
    sourceWidth,
    sourceHeight,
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

    if (msg.type === 'dispose') {
      // Release the decoded pixels while keeping the wasm module warm.
      disposeSession();
      workerScope.postMessage({ type: 'disposed', id: msg.id });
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

    // The serializer writes the original image size onto the root `<svg>` so
    // the output matches the source even when tracing ran at a capped size.
    const rawSvg = active.render(
      {
        ...msg.options,
        sourceWidth: sessionDims.sourceWidth,
        sourceHeight: sessionDims.sourceHeight,
      },
      (progress: number) => {
        workerScope.postMessage({ type: 'progress', id: msg.id, progress });
      },
    );

    const pathCount = countSvgPaths(rawSvg);

    workerScope.postMessage({
      type: 'done',
      id: msg.id,
      svg: rawSvg,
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

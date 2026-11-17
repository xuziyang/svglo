// Bridges the visioncortex vtracer 1.0 WebAssembly engine via a Web Worker.
//
// Image segmentation and watershed hierarchy construction are cached inside the
// worker's `Session`, so adjusting curve-fitting, mosaic cutout, quantization,
// or SVG optimization parameters re-renders without re-clustering.

import type { WorkerRenderOptions, WorkerRequest, WorkerResponse } from './vtracer.worker';

export type ClusteringMode = 'color' | 'watershed' | 'binary';
export type Hierarchical = 'stacked' | 'cutout';
export type PathMode = 'spline' | 'polygon' | 'none';
export type OptimizeLevel = 0 | 1 | 2;

export interface VTracerConfig {
  colormode: ClusteringMode;
  hierarchical: Hierarchical;
  mode: PathMode;
  /** Discard patches smaller than X*X px (0..16, side length). */
  filter_speckle: number;
  /** Significant bits per RGB channel (1..8). Higher = more colors. */
  color_precision: number;
  /** Color difference between gradient layers (0..255). 0 = diagonal mode. */
  layer_difference: number;
  /** Watershed hierarchy cut detail (0..300, default 128). */
  watershed_detail: number;
  /** Fixed binary grayscale cutoff (0..255, default 128). */
  binary_threshold: number;
  /** Binary mode: use Bradley-Roth adaptive thresholding. */
  binary_adaptive: boolean;
  /** Adaptive sensitivity: percent below local mean (1..50, default 15). */
  binary_adaptive_t: number;
  /** Adaptive window side length in px (0 = auto). */
  binary_adaptive_window: number;
  /** Auto-quantize max colors (0 = off, 2..64). */
  max_colors: number;
  /** Min momentary angle (deg, 0..180) to be kept as a corner. */
  corner_threshold: number;
  /** Iterative subdivide-smooth until segments are shorter than this (3.5..10). */
  length_threshold: number;
  /** Min angle displacement (deg, 0..180) to splice a spline. */
  splice_threshold: number;
  /** Schneider curve simplification tolerance in px (0 = off). */
  simplify: number;
  /** SVG output optimization level: 0 = off, 1 = standard, 2 = compact. */
  optimize: OptimizeLevel;
  /** Decimal places in the SVG path string (0..16). */
  path_precision: number;
}

interface PendingJob {
  id: number;
  onProgress?: (p: number) => void;
  resolve: (value: string) => void;
  reject: (err: Error) => void;
  resendImage?: () => void;
}

class ConversionCancelledError extends Error {
  constructor() {
    super('Conversion cancelled');
    this.name = 'ConversionCancelledError';
  }
}

export function isCancelledError(err: unknown): boolean {
  return err instanceof ConversionCancelledError;
}

let worker: Worker | null = null;
let nextRequestId = 1;
let currentImageKey = 0;
let workerImageKey = -1;
let warmupPromise: Promise<void> | null = null;
let pendingWarmup: { id: number; resolve: () => void; reject: (err: Error) => void } | null = null;
let activeJob: PendingJob | null = null;

function createWorker(): Worker {
  const instance = new Worker(new URL('./vtracer.worker.ts', import.meta.url), {
    type: 'module',
  });
  instance.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
    const msg = event.data;

    if (pendingWarmup && msg.id === pendingWarmup.id) {
      const warmup = pendingWarmup;
      pendingWarmup = null;
      if (msg.type === 'ready') {
        warmup.resolve();
      } else if (msg.type === 'error') {
        warmupPromise = null;
        warmup.reject(new Error(msg.message));
      }
      return;
    }

    if (!activeJob || msg.id !== activeJob.id) return;

    if (msg.type === 'progress') {
      activeJob.onProgress?.(msg.progress);
      return;
    }

    if (msg.type === 'need-image') {
      workerImageKey = -1;
      activeJob.resendImage?.();
      return;
    }

    const job = activeJob;
    activeJob = null;
    if (msg.type === 'done') {
      job.resolve(msg.svg);
    } else if (msg.type === 'error') {
      job.reject(new Error(msg.message));
    }
  });

  instance.addEventListener('error', (event) => {
    const err = new Error(event.message || 'WebAssembly worker error');
    if (pendingWarmup) {
      const warmup = pendingWarmup;
      pendingWarmup = null;
      warmupPromise = null;
      warmup.reject(err);
    }
    if (activeJob) {
      const job = activeJob;
      activeJob = null;
      job.reject(err);
    }
    terminateWorker();
  });

  return instance;
}

function getWorker(): Worker {
  if (!worker) {
    worker = createWorker();
    workerImageKey = -1;
  }
  return worker;
}

function terminateWorker(): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  workerImageKey = -1;
  if (pendingWarmup) {
    pendingWarmup.reject(new ConversionCancelledError());
    pendingWarmup = null;
    warmupPromise = null;
  }
  if (activeJob) {
    activeJob.reject(new ConversionCancelledError());
    activeJob = null;
  }
}

/** Abort any in-flight conversion immediately by terminating the worker. */
export function abortConversion(): void {
  if (activeJob) {
    terminateWorker();
  }
}

/** Initialise the wasm module inside the worker; allow retry on failure. */
export function ensureWasm(): Promise<void> {
  if (!warmupPromise) {
    warmupPromise = new Promise<void>((resolve, reject) => {
      const id = nextRequestId++;
      pendingWarmup = { id, resolve, reject };
      getWorker().postMessage({ type: 'warmup', id } satisfies WorkerRequest);
    }).catch((err) => {
      warmupPromise = null;
      throw err;
    });
  }
  return warmupPromise;
}

function toWorkerOptions(c: VTracerConfig): WorkerRenderOptions {
  return {
    clustering:
      c.colormode === 'binary'
        ? 'bw'
        : c.colormode === 'watershed'
          ? 'watershed'
          : 'color-cluster',
    hierarchical: c.hierarchical,
    mode: c.mode === 'none' ? 'pixel' : c.mode,
    filterSpeckle: c.filter_speckle,
    colorPrecision: c.color_precision,
    layerDifference: c.layer_difference,
    watershedDetail: c.watershed_detail,
    binaryThreshold: c.binary_threshold,
    adaptive: c.binary_adaptive,
    adaptiveWindow: c.binary_adaptive_window,
    adaptiveT: c.binary_adaptive_t,
    maxColors: c.max_colors > 0 ? c.max_colors : undefined,
    cornerThreshold: c.corner_threshold,
    lengthThreshold: c.length_threshold,
    maxIterations: 10,
    spliceThreshold: c.splice_threshold,
    simplify: c.simplify > 0 ? c.simplify : undefined,
    optimize: c.optimize,
    pathPrecision: c.path_precision,
  };
}

function syncWorkingSvg(svg: SVGSVGElement, svgString: string): void {
  const doc = new DOMParser().parseFromString(svgString, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.localName !== 'svg') return;
  const viewBox = root.getAttribute('viewBox');
  if (viewBox) svg.setAttribute('viewBox', viewBox);
  svg.replaceChildren(
    ...Array.from(root.childNodes, (node) => document.importNode(node, true)),
  );
}

export interface ConvertOptions {
  canvas: HTMLCanvasElement;
  svg: SVGSVGElement;
  config: VTracerConfig;
  isNewImage?: boolean;
  onProgress?: (p: number) => void;
  shouldStop?: () => boolean;
}

/**
 * Convert the image currently drawn on `canvas` into an SVG document string
 * and mirror the resulting paths into `svg` (`#vt-svg`).
 */
export async function convertImage(opts: ConvertOptions): Promise<string> {
  const { canvas, svg, config, isNewImage, onProgress, shouldStop } = opts;

  // If a previous conversion is still running in the single-threaded worker,
  // terminate it so the new run starts immediately without waiting.
  if (activeJob) {
    terminateWorker();
  }

  if (isNewImage || currentImageKey === 0) {
    currentImageKey += 1;
  }

  const imageKey = currentImageKey;
  const options = toWorkerOptions(config);

  const sendInitImage = (id: number) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not read 2D canvas context');
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const buffer = imageData.data.buffer;
    workerImageKey = imageKey;
    const msg: WorkerRequest = {
      type: 'init-image',
      id,
      imageKey,
      buffer,
      width: canvas.width,
      height: canvas.height,
      options,
    };
    getWorker().postMessage(msg, [buffer]);
  };

  const svgString = await new Promise<string>((resolve, reject) => {
    if (shouldStop?.()) {
      reject(new ConversionCancelledError());
      return;
    }

    const id = nextRequestId++;
    let resent = false;

    const fail = (err: unknown) => {
      activeJob = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    activeJob = {
      id,
      onProgress,
      resolve,
      reject,
      resendImage: () => {
        if (resent) {
          fail(new Error('Failed to initialize image in worker'));
          return;
        }
        resent = true;
        try {
          sendInitImage(id);
        } catch (err) {
          fail(err);
        }
      },
    };

    try {
      const w = getWorker();
      // A new image bumps `imageKey`, so a match means the worker still holds
      // this image and can re-render from its cached segmentation.
      if (workerImageKey === imageKey) {
        w.postMessage({
          type: 'render',
          id,
          imageKey,
          options,
        } satisfies WorkerRequest);
      } else {
        sendInitImage(id);
      }
    } catch (err) {
      fail(err);
    }
  });

  if (shouldStop?.()) {
    throw new ConversionCancelledError();
  }

  syncWorkingSvg(svg, svgString);
  return svgString;
}

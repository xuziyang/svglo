// Bridges the visioncortex vtracer 1.0 WebAssembly engine via a Web Worker.
//
// Image decoding, downscaling guard, preset heuristic analysis, and SVG
// vectorization all run inside the worker so the UI thread stays responsive.
// `VTracerSession` is cached inside the worker across parameter adjustments.

import { analyzePixelsForPreset, downsampleRgba, type SmartRecommendation } from './imageAnalysis';
import { computeTraceDimensions } from './imageInput';
import type {
  ImageSessionDims,
  WorkerRenderOptions,
  WorkerRequest,
  WorkerResponse,
} from './vtracer.worker';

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

export interface AnalyzedImageInfo extends ImageSessionDims {
  recommendation: SmartRecommendation | null;
}

export interface ConvertResultData extends ImageSessionDims {
  svg: string;
  pathCount: number;
}

interface QueuedJob {
  imageKey: number;
  file: Blob;
  options: WorkerRenderOptions;
  isSegmentation: boolean;
  onProgress?: (p: number) => void;
  onAnalyzed?: (info: AnalyzedImageInfo) => void;
  shouldStop?: () => boolean;
  resolve: (value: ConvertResultData) => void;
  reject: (err: Error) => void;
}

interface ActiveJob extends QueuedJob {
  id: number;
  superseded: boolean;
  resentImage: boolean;
  resentRgba: boolean;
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
let currentFile: Blob | null = null;
let workerImageKey = -1;
let useWorkerDecode =
  typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined';
let warmupPromise: Promise<void> | null = null;
let pendingWarmup: { id: number; resolve: () => void; reject: (err: Error) => void } | null = null;
let activeJob: ActiveJob | null = null;
let queuedJob: QueuedJob | null = null;

function flushQueue(): void {
  if (!activeJob && queuedJob) {
    const next = queuedJob;
    queuedJob = null;
    dispatchJob(next);
  }
}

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

    if (msg.type === 'analyzed') {
      if (activeJob.imageKey === msg.imageKey) {
        activeJob.onAnalyzed?.({
          recommendation: msg.recommendation,
          sourceWidth: msg.sourceWidth,
          sourceHeight: msg.sourceHeight,
          tracedWidth: msg.tracedWidth,
          tracedHeight: msg.tracedHeight,
        });
      }
      return;
    }

    if (msg.type === 'progress') {
      if (!activeJob.superseded) {
        activeJob.onProgress?.(msg.progress);
      }
      return;
    }

    if (msg.type === 'need-image') {
      workerImageKey = -1;
      const job = activeJob;
      if (job.superseded) {
        activeJob = null;
        flushQueue();
        return;
      }
      if (job.resentImage) {
        activeJob = null;
        job.reject(new Error('Failed to initialize image in worker'));
        flushQueue();
        return;
      }
      job.resentImage = true;
      void sendInitImage(job);
      return;
    }

    if (msg.type === 'need-rgba') {
      useWorkerDecode = false;
      workerImageKey = -1;
      const job = activeJob;
      if (job.superseded) {
        activeJob = null;
        flushQueue();
        return;
      }
      if (job.resentRgba) {
        activeJob = null;
        job.reject(new Error('Failed to decode image for worker'));
        flushQueue();
        return;
      }
      job.resentRgba = true;
      void sendInitImage(job);
      return;
    }

    const job = activeJob;
    activeJob = null;
    if (!job.superseded) {
      if (msg.type === 'done') {
        job.resolve({
          svg: msg.svg,
          pathCount: msg.pathCount,
          sourceWidth: msg.sourceWidth,
          sourceHeight: msg.sourceHeight,
          tracedWidth: msg.tracedWidth,
          tracedHeight: msg.tracedHeight,
        });
      } else if (msg.type === 'error') {
        job.reject(new Error(msg.message));
      }
    }
    flushQueue();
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
      if (!job.superseded) job.reject(err);
    }
    if (queuedJob) {
      const next = queuedJob;
      queuedJob = null;
      next.reject(err);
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
    const job = activeJob;
    activeJob = null;
    if (!job.superseded) job.reject(new ConversionCancelledError());
  }
  if (queuedJob) {
    const next = queuedJob;
    queuedJob = null;
    next.reject(new ConversionCancelledError());
  }
}

/** Abort any in-flight conversion immediately by terminating the worker. */
export function abortConversion(): void {
  if (activeJob || queuedJob) {
    terminateWorker();
  }
}

/**
 * Release the decoded image (worker session and the source blob) while keeping
 * the wasm module warm, so leaving the workspace does not pin tens of
 * megabytes of pixels.
 */
export function releaseImage(): void {
  currentFile = null;
  currentImageKey = 0;
  workerImageKey = -1;
  if (worker) {
    worker.postMessage({ type: 'dispose', id: nextRequestId++ } satisfies WorkerRequest);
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

/** Main-thread fallback only when worker OffscreenCanvas/createImageBitmap is unavailable. */
async function decodeFileOnFallbackCanvas(file: Blob): Promise<{
  buffer: ArrayBuffer;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  recommendation: SmartRecommendation | null;
}> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = url;
    });
    const sourceWidth = img.naturalWidth;
    const sourceHeight = img.naturalHeight;
    const { width, height } = computeTraceDimensions(sourceWidth, sourceHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not read 2D canvas context');
    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const sample = downsampleRgba(imageData.data, width, height);
    const recommendation = analyzePixelsForPreset(
      sample.data,
      sample.width,
      sample.height,
      sourceWidth,
      sourceHeight,
    );
    canvas.width = 0;
    canvas.height = 0;
    return {
      buffer: imageData.data.buffer,
      width,
      height,
      sourceWidth,
      sourceHeight,
      recommendation,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function sendInitImage(job: ActiveJob): Promise<void> {
  try {
    if (useWorkerDecode) {
      workerImageKey = job.imageKey;
      const msg: WorkerRequest = {
        type: 'init-image',
        id: job.id,
        imageKey: job.imageKey,
        file: job.file,
        options: job.options,
      };
      getWorker().postMessage(msg);
      return;
    }

    const decoded = await decodeFileOnFallbackCanvas(job.file);
    if (activeJob !== job || job.superseded || job.shouldStop?.()) {
      if (activeJob === job) {
        activeJob = null;
        if (!job.superseded) job.reject(new ConversionCancelledError());
        flushQueue();
      }
      return;
    }

    job.onAnalyzed?.({
      recommendation: decoded.recommendation,
      sourceWidth: decoded.sourceWidth,
      sourceHeight: decoded.sourceHeight,
      tracedWidth: decoded.width,
      tracedHeight: decoded.height,
    });

    workerImageKey = job.imageKey;
    const msg: WorkerRequest = {
      type: 'init-image-rgba',
      id: job.id,
      imageKey: job.imageKey,
      buffer: decoded.buffer,
      width: decoded.width,
      height: decoded.height,
      sourceWidth: decoded.sourceWidth,
      sourceHeight: decoded.sourceHeight,
      options: job.options,
    };
    getWorker().postMessage(msg, [decoded.buffer]);
  } catch (err) {
    if (activeJob === job) {
      activeJob = null;
      if (!job.superseded) {
        job.reject(err instanceof Error ? err : new Error(String(err)));
      }
      flushQueue();
    }
  }
}

function dispatchJob(queued: QueuedJob): void {
  if (queued.shouldStop?.()) {
    queued.reject(new ConversionCancelledError());
    flushQueue();
    return;
  }

  const job: ActiveJob = {
    ...queued,
    id: nextRequestId++,
    superseded: false,
    resentImage: false,
    resentRgba: false,
  };
  activeJob = job;

  try {
    const w = getWorker();
    if (workerImageKey === job.imageKey) {
      w.postMessage({
        type: 'render',
        id: job.id,
        imageKey: job.imageKey,
        options: job.options,
      } satisfies WorkerRequest);
    } else {
      void sendInitImage(job);
    }
  } catch (err) {
    if (activeJob === job) {
      activeJob = null;
      job.reject(err instanceof Error ? err : new Error(String(err)));
      flushQueue();
    }
  }
}

export interface ConvertOptions {
  file: Blob;
  config: VTracerConfig;
  isNewImage?: boolean;
  isSegmentation?: boolean;
  onProgress?: (p: number) => void;
  onAnalyzed?: (info: AnalyzedImageInfo) => void;
  shouldStop?: () => boolean;
}

/**
 * Decode (if new) and vectorize `file` inside the Web Worker, returning the
 * serialized SVG string, path count, and traced dimensions.
 */
export function convertImage(opts: ConvertOptions): Promise<ConvertResultData> {
  const {
    file,
    config,
    isNewImage = false,
    isSegmentation = true,
    onProgress,
    onAnalyzed,
    shouldStop,
  } = opts;

  if (isNewImage || currentImageKey === 0 || currentFile !== file) {
    currentImageKey += 1;
    currentFile = file;
  }

  const imageKey = currentImageKey;
  const options = toWorkerOptions(config);

  return new Promise<ConvertResultData>((resolve, reject) => {
    if (shouldStop?.()) {
      reject(new ConversionCancelledError());
      return;
    }

    const nextJob: QueuedJob = {
      imageKey,
      file,
      options,
      isSegmentation,
      onProgress,
      onAnalyzed,
      shouldStop,
      resolve,
      reject,
    };

    if (activeJob) {
      // Abort immediately when switching images or when a slow segmentation run
      // is replaced by another segmentation change. Otherwise keep the worker
      // alive so the cached `VTracerSession` survives rapid parameter tweaks.
      const shouldTerminate =
        isNewImage || (activeJob.isSegmentation && isSegmentation);

      if (shouldTerminate) {
        terminateWorker();
        dispatchJob(nextJob);
        return;
      }

      if (!activeJob.superseded) {
        activeJob.superseded = true;
        activeJob.reject(new ConversionCancelledError());
      }
      if (queuedJob) {
        queuedJob.reject(new ConversionCancelledError());
      }
      queuedJob = nextJob;
      return;
    }

    dispatchJob(nextJob);
  });
}

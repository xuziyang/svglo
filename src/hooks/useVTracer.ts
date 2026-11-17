import { useCallback, useEffect, useRef, useState } from 'react';
import {
  abortConversion,
  convertImage,
  ensureWasm,
  isCancelledError,
  type AnalyzedImageInfo,
  type VTracerConfig,
} from '../lib/vtracer';

export type ConvertStatus = 'idle' | 'loading' | 'running' | 'done' | 'error';

/** What kicked off a conversion; used to tell first runs from parameter tweaks. */
export type ConvertTrigger = 'image' | 'config' | 'retry';

/** Summary handed to the optional `onDone` callback after a successful run. */
export interface ConvertResult {
  pathCount: number;
  durationMs: number;
  trigger: ConvertTrigger;
  sourceWidth: number;
  sourceHeight: number;
  tracedWidth: number;
  tracedHeight: number;
}

export interface ConvertOptions {
  trigger: ConvertTrigger;
  isSegmentation?: boolean;
  onAnalyzed?: (info: AnalyzedImageInfo) => void;
  onDone?: (info: ConvertResult) => void;
}

export interface VTracerState {
  status: ConvertStatus;
  progress: number;
  svgString: string | null;
  pathCount: number;
  tracedDims: { w: number; h: number } | null;
  error: string | null;
  /** True once the wasm module has finished loading at least once. */
  engineReady: boolean;
  convert: (file: Blob, config: VTracerConfig, options: ConvertOptions) => void;
  /** Abort an in-flight run but keep the last good result. */
  cancel: () => void;
  /** Abort and clear result state (used when leaving the workspace). */
  reset: () => void;
  /** Clear the displayed result without tearing down the engine (e.g. new image). */
  clearResult: () => void;
  preload: () => void;
}

/**
 * Drives the wasm converter. Each call to `convert` supersedes any in-flight
 * run (via a monotonic sequence id) so rapid parameter changes don't race.
 *
 * Previous `svgString` is kept while a re-conversion runs so the UI can keep
 * showing the last good result instead of flashing empty.
 */
export function useVTracer(): VTracerState {
  const [status, setStatus] = useState<ConvertStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [svgString, setSvgString] = useState<string | null>(null);
  const [pathCount, setPathCount] = useState(0);
  const [tracedDims, setTracedDims] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [engineReady, setEngineReady] = useState(false);

  // seqRef: only the latest convert call is allowed to commit result state.
  // imageSeqRef: identifies the active image so analysis callbacks survive config tweaks.
  const seqRef = useRef(0);
  const imageSeqRef = useRef(0);
  const preloadStarted = useRef(false);
  const hasResultRef = useRef(false);

  const preload = useCallback(() => {
    if (preloadStarted.current) return;
    preloadStarted.current = true;
    setStatus((prev) => (prev === 'idle' ? 'loading' : prev));
    void ensureWasm()
      .then(() => {
        setEngineReady(true);
        setStatus((prev) => (prev === 'loading' ? 'idle' : prev));
      })
      .catch(() => {
        // Leave engineReady false; the next convert will surface the error.
        preloadStarted.current = false;
        setStatus((prev) => (prev === 'loading' ? 'idle' : prev));
      });
  }, []);

  // Warm the wasm module as soon as the hook mounts so the first convert
  // does not pay the full download+compile cost on the critical path.
  useEffect(() => {
    preload();
  }, [preload]);

  const convert = useCallback(
    (file: Blob, config: VTracerConfig, options: ConvertOptions) => {
      const seq = ++seqRef.current;
      if (options.trigger === 'image') {
        imageSeqRef.current += 1;
      }
      const imageSeq = imageSeqRef.current;
      const startedAt = Date.now();

      setStatus('running');
      setProgress(0);
      setError(null);

      convertImage({
        file,
        config,
        isNewImage: options.trigger === 'image',
        isSegmentation: options.isSegmentation ?? options.trigger === 'image',
        onProgress: (p) => {
          if (seq === seqRef.current) setProgress(p);
        },
        onAnalyzed: (info) => {
          if (imageSeq !== imageSeqRef.current) return;
          setTracedDims({ w: info.tracedWidth, h: info.tracedHeight });
          options.onAnalyzed?.(info);
        },
        shouldStop: () => seq !== seqRef.current,
      })
        .then((result) => {
          if (seq !== seqRef.current) return;
          hasResultRef.current = true;
          setSvgString(result.svg);
          setPathCount(result.pathCount);
          setTracedDims({ w: result.tracedWidth, h: result.tracedHeight });
          setProgress(100);
          setStatus('done');
          setEngineReady(true);
          options.onDone?.({
            pathCount: result.pathCount,
            durationMs: Date.now() - startedAt,
            trigger: options.trigger,
            sourceWidth: result.sourceWidth,
            sourceHeight: result.sourceHeight,
            tracedWidth: result.tracedWidth,
            tracedHeight: result.tracedHeight,
          });
        })
        .catch((e: unknown) => {
          if (seq !== seqRef.current || isCancelledError(e)) return;
          setError(e instanceof Error ? e.message : String(e));
          setStatus('error');
        });
    },
    [],
  );

  const cancel = useCallback(() => {
    seqRef.current++;
    abortConversion();
    setStatus(hasResultRef.current ? 'done' : 'idle');
    setProgress(0);
    setError(null);
  }, []);

  const clearResult = useCallback(() => {
    seqRef.current++;
    imageSeqRef.current++;
    abortConversion();
    hasResultRef.current = false;
    setSvgString(null);
    setPathCount(0);
    setTracedDims(null);
    setProgress(0);
    setError(null);
    setStatus(engineReady ? 'idle' : 'loading');
  }, [engineReady]);

  const reset = useCallback(() => {
    clearResult();
  }, [clearResult]);

  return {
    status,
    progress,
    svgString,
    pathCount,
    tracedDims,
    error,
    engineReady,
    convert,
    cancel,
    reset,
    clearResult,
    preload,
  };
}

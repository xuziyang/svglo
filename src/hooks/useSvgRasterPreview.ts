import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDebouncedValue } from './useDebouncedValue';
import {
  computePreviewDimensions,
  encodeCanvasBlob,
  formatFileSize,
  MAX_OUTPUT_EDGE,
  renderSvgExportBlob,
  startSvgCanvasRender,
  triggerBlobDownload,
  type SvgDocument,
} from '../lib/svgRaster';

const RENDER_DEBOUNCE_MS = 160;
const ESTIMATE_DEBOUNCE_MS = 180;

/** One encodable output variant (a JPEG quality, or a single PNG). */
export interface SvgRasterTarget {
  id: string;
  quality?: number;
}

export interface SvgRasterPreviewOptions {
  /** Background painted behind the artwork; `null` keeps transparency. */
  background: string | null;
  mimeType: 'image/png' | 'image/jpeg';
  /** File extension of the downloaded file. */
  extension: string;
  /** Variants whose encoded size is estimated for the UI. */
  targets: readonly SvgRasterTarget[];
  /** Target used for the actual download. */
  selectedTargetId: string;
  /** Above this pixel count only the selected target is estimated. */
  allTargetsMaxPixels?: number;
  /** Localized message shown when the preview cannot be rendered. */
  renderError: string;
  /** Localized message shown when the export cannot be produced. */
  createError: string;
  /** Localized label shown while an estimate is pending. */
  calculatingLabel: string;
  /** Called after a file was handed to the browser for download. */
  onExported?: () => void;
}

export interface SvgRasterPreview {
  svg: SvgDocument | null;
  setSvg: (svg: SvgDocument | null) => void;
  outputWidth: number;
  setOutputWidth: (width: number) => void;
  outputHeight: number;
  /** Encoded size per target id; missing while the estimate is pending. */
  estimatedSizes: Record<string, number | undefined>;
  /** Localized size label for a target, or for an arbitrary byte count. */
  formatSize: (bytes?: number) => string;
  invalidSize: boolean;
  inputsPending: boolean;
  busy: boolean;
  rendering: boolean;
  exporting: boolean;
  ready: boolean;
  canvasRef: React.RefObject<HTMLCanvasElement>;
  error: string | null;
  setError: (error: string | null) => void;
  download: () => Promise<void>;
  reset: () => void;
}

/**
 * Shared raster-export pipeline for the SVG → PNG and SVG → JPG tools: it owns
 * the document, the debounced preview render, the encoded-size estimates and
 * the export, so both tools stay in sync instead of drifting apart.
 */
export function useSvgRasterPreview(options: SvgRasterPreviewOptions): SvgRasterPreview {
  const {
    background,
    mimeType,
    extension,
    targets,
    selectedTargetId,
    allTargetsMaxPixels,
    renderError,
    createError,
    calculatingLabel,
    onExported,
  } = options;

  const [svg, setSvg] = useState<SvgDocument | null>(null);
  const [outputWidth, setOutputWidth] = useState(1600);
  const [error, setError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [ready, setReady] = useState(false);
  const [estimatedSizes, setEstimatedSizes] = useState<Record<string, number | undefined>>({});
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderIdRef = useRef(0);
  const estimateIdRef = useRef(0);

  const outputHeight = useMemo(
    () => (svg ? Math.max(1, Math.round(outputWidth * (svg.height / svg.width))) : 0),
    [outputWidth, svg],
  );

  const renderWidth = useDebouncedValue(outputWidth, RENDER_DEBOUNCE_MS, svg);
  const renderBackground = useDebouncedValue(background, RENDER_DEBOUNCE_MS, svg);
  const renderHeight = useMemo(
    () => (svg ? Math.max(1, Math.round(renderWidth * (svg.height / svg.width))) : 0),
    [renderWidth, svg],
  );
  const previewSize = useMemo(
    () => computePreviewDimensions(renderWidth, renderHeight),
    [renderWidth, renderHeight],
  );

  const invalidSize =
    outputWidth < 1 || outputWidth > MAX_OUTPUT_EDGE || outputHeight > MAX_OUTPUT_EDGE;
  const invalidRenderSize =
    renderWidth < 1 || renderWidth > MAX_OUTPUT_EDGE || renderHeight > MAX_OUTPUT_EDGE;
  const inputsPending = outputWidth !== renderWidth || background !== renderBackground;

  // Paint the capped preview canvas.
  useEffect(() => {
    if (!svg || !canvasRef.current || invalidRenderSize) {
      setReady(false);
      setRendering(false);
      return;
    }

    const id = ++renderIdRef.current;
    const canvas = canvasRef.current;
    setError(null);
    setRendering(true);
    setReady(false);
    setEstimatedSizes({});

    const pending = startSvgCanvasRender(
      svg.markup,
      canvas,
      previewSize.width,
      previewSize.height,
      renderBackground,
    );

    void pending.promise
      .then(() => {
        if (id !== renderIdRef.current) return;
        setRendering(false);
        setReady(true);
      })
      .catch(() => {
        if (id !== renderIdRef.current) return;
        setRendering(false);
        setReady(false);
        setError(renderError);
      });

    return () => {
      pending.cancel();
    };
  }, [invalidRenderSize, previewSize.height, previewSize.width, renderBackground, renderError, svg]);

  // Estimate the encoded size of every target that is still missing one.
  // `targetsKey` keeps the effect stable even when the caller rebuilds the
  // target array on every render.
  const targetsKey = targets.map((target) => `${target.id}:${target.quality ?? ''}`).join('|');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!ready || !canvas || !svg || invalidRenderSize || inputsPending) return;

    const missing = targets.filter((target) => estimatedSizes[target.id] === undefined);
    const onlySelected =
      allTargetsMaxPixels !== undefined && renderWidth * renderHeight > allTargetsMaxPixels;
    const pending = onlySelected
      ? missing.filter((target) => target.id === selectedTargetId)
      : missing;
    if (pending.length === 0) return;

    const id = ++estimateIdRef.current;
    const timer = setTimeout(() => {
      const sameResolution =
        previewSize.width === renderWidth && previewSize.height === renderHeight;
      const sourceCanvas = sameResolution ? canvas : document.createElement('canvas');

      void (async () => {
        try {
          if (!sameResolution) {
            await startSvgCanvasRender(
              svg.markup,
              sourceCanvas,
              renderWidth,
              renderHeight,
              renderBackground,
            ).promise;
          }
          if (id !== estimateIdRef.current) return;

          const measured: Record<string, number | undefined> = {};
          for (const target of pending) {
            try {
              const blob = await encodeCanvasBlob(sourceCanvas, mimeType, target.quality);
              if (id !== estimateIdRef.current) return;
              measured[target.id] = blob.size;
            } catch {
              // A missing estimate must not block conversion or download.
            }
          }
          if (Object.keys(measured).length > 0) {
            setEstimatedSizes((prev) => ({ ...prev, ...measured }));
          }
        } catch {
          // A missing estimate must not block conversion or download.
        } finally {
          if (!sameResolution) {
            sourceCanvas.width = 0;
            sourceCanvas.height = 0;
          }
        }
      })();
    }, ESTIMATE_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      estimateIdRef.current++;
    };
  }, [
    estimatedSizes,
    inputsPending,
    invalidRenderSize,
    mimeType,
    previewSize.height,
    previewSize.width,
    renderBackground,
    renderHeight,
    renderWidth,
    selectedTargetId,
    svg,
    targetsKey,
  ]);

  const download = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!svg || invalidSize || exporting) return;
    setExporting(true);
    try {
      const target = targets.find((entry) => entry.id === selectedTargetId);
      const canReusePreview =
        ready &&
        !inputsPending &&
        canvas &&
        previewSize.width === outputWidth &&
        previewSize.height === outputHeight;

      const blob = canReusePreview
        ? await encodeCanvasBlob(canvas, mimeType, target?.quality)
        : await renderSvgExportBlob(
            svg.markup,
            outputWidth,
            outputHeight,
            background,
            mimeType,
            target?.quality,
          );

      triggerBlobDownload(blob, `${svg.name}.${extension}`);
      onExported?.();
    } catch {
      setError(createError);
    } finally {
      setExporting(false);
    }
  }, [
    background,
    createError,
    extension,
    exporting,
    inputsPending,
    invalidSize,
    mimeType,
    outputHeight,
    outputWidth,
    previewSize.height,
    previewSize.width,
    ready,
    selectedTargetId,
    svg,
    targets,
    onExported,
  ]);

  const reset = useCallback(() => {
    renderIdRef.current++;
    estimateIdRef.current++;
    setSvg(null);
    setReady(false);
    setRendering(false);
    setExporting(false);
    setEstimatedSizes({});
    setError(null);
  }, []);

  const formatSize = useCallback(
    (bytes?: number) => (bytes === undefined ? calculatingLabel : formatFileSize(bytes)),
    [calculatingLabel],
  );

  return {
    svg,
    setSvg,
    outputWidth,
    setOutputWidth,
    outputHeight,
    estimatedSizes,
    formatSize,
    invalidSize,
    inputsPending,
    busy: rendering || inputsPending,
    rendering,
    exporting,
    ready,
    canvasRef,
    error,
    setError,
    download,
    reset,
  };
}

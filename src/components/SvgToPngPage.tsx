import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import {
  computePreviewDimensions,
  encodeCanvasBlob,
  formatFileSize,
  MAX_OUTPUT_EDGE,
  parseSvg,
  readSvg,
  renderSvgExportBlob,
  startSvgCanvasRender,
  triggerBlobDownload,
  type SvgDocument,
} from '../lib/svgRaster';
import { SiteFooter } from './SiteFooter';
import { Header } from './Header';
import { RelatedTools } from './RelatedTools';
import { SvgToPngArticle } from './SvgToPngArticle';
import { activeToolPageCopy, localizedPath, locale } from '../i18n';
import { trackEvent } from '../lib/analytics';

type BackgroundMode = 'transparent' | 'white' | 'dark' | 'custom';
const RENDER_DEBOUNCE_MS = 160;
const ESTIMATE_DEBOUNCE_MS = 180;

function PngIcon() {
  return (
    <svg viewBox="0 0 54 54" width="54" height="54" fill="none" aria-hidden>
      <path d="M5 5h12v12H5zM17 17h12v12H17z" fill="currentColor" opacity=".12" />
      <path d="M17 5h12v12H17zM5 17h12v12H5z" fill="currentColor" opacity=".24" />
      <path d="M13 34h24l-8-10-5 6-4-4-7 8Z" fill="currentColor" />
      <circle cx="18" cy="22" r="3" fill="currentColor" />
      <path d="M35 43h14M44 38l5 5-5 5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SvgToPngPage() {
  const copy = activeToolPageCopy().png;
  const [svg, setSvg] = useState<SvgDocument | null>(null);
  const [outputWidth, setOutputWidth] = useState(1600);
  const [backgroundMode, setBackgroundMode] = useState<BackgroundMode>('transparent');
  const [customColor, setCustomColor] = useState('#ffffff');
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [ready, setReady] = useState(false);
  const [estimatedSize, setEstimatedSize] = useState<number>();
  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderIdRef = useRef(0);
  const estimateIdRef = useRef(0);

  const outputHeight = useMemo(
    () => (svg ? Math.max(1, Math.round(outputWidth * (svg.height / svg.width))) : 0),
    [outputWidth, svg],
  );
  const background =
    backgroundMode === 'transparent'
      ? null
      : backgroundMode === 'white'
        ? '#ffffff'
        : backgroundMode === 'dark'
          ? '#171b26'
          : customColor;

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

  const formatSize = (bytes: number | undefined) =>
    bytes === undefined ? copy.calculating : formatFileSize(bytes);

  const loadFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    try {
      const next = await readSvg(file);
      setSvg(next);
      setOutputWidth(Math.min(MAX_OUTPUT_EDGE, Math.max(1, Math.round(next.width))));
      setError(null);
    } catch (reason) {
      setError(
        locale === 'zh-CN'
          ? copy.openError
          : reason instanceof Error
            ? reason.message
            : copy.openError,
      );
    }
  }, [copy.openError]);

  const loadExample = useCallback(() => {
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#6366f1"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs>
      <path d="M190 116h820a70 70 0 0 1 70 70v428a70 70 0 0 1-70 70H190a70 70 0 0 1-70-70V186a70 70 0 0 1 70-70Z" fill="url(#g)"/>
      <circle cx="355" cy="350" r="125" fill="#fff" opacity=".96"/>
      <path d="m228 518 128-177 94 105 72-74 124 146H228Z" fill="#312e81"/>
      <circle cx="422" cy="287" r="38" fill="#fbbf24"/>
      <text x="780" y="368" fill="#fff" font-family="Arial,sans-serif" font-size="90" font-weight="700" text-anchor="middle">PNG</text>
      <text x="780" y="430" fill="#e0e7ff" font-family="Arial,sans-serif" font-size="25" letter-spacing="7" text-anchor="middle">LOSSLESS + CLEAR</text>
    </svg>`;
    setSvg(parseSvg(markup, 'svglo-png-example.svg'));
    setOutputWidth(1200);
    setError(null);
  }, []);

  useEffect(() => {
    document.title = copy.metaTitle;
    document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute(
      'content',
      copy.metaDescription,
    );
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const canonicalOrigin = canonical ? new URL(canonical.href).origin : window.location.origin;
    const pageUrl = `${canonicalOrigin}${localizedPath('/svg-to-png/')}`;
    canonical?.setAttribute('href', pageUrl);
    document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.setAttribute('content', pageUrl);
  }, [copy.metaDescription, copy.metaTitle]);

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
    setEstimatedSize(undefined);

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
        setError(copy.renderError);
      });

    return () => {
      pending.cancel();
    };
  }, [
    copy.renderError,
    invalidRenderSize,
    previewSize.height,
    previewSize.width,
    renderBackground,
    svg,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!ready || !canvas || !svg || invalidRenderSize || inputsPending) return;

    const id = ++estimateIdRef.current;
    const timer = setTimeout(() => {
      const sameResolution =
        previewSize.width === renderWidth && previewSize.height === renderHeight;
      const job = sameResolution
        ? encodeCanvasBlob(canvas, 'image/png')
        : renderSvgExportBlob(svg.markup, renderWidth, renderHeight, renderBackground, 'image/png');

      void job
        .then((blob) => {
          if (id === estimateIdRef.current) setEstimatedSize(blob.size);
        })
        .catch(() => {
          if (id === estimateIdRef.current) setEstimatedSize(undefined);
        });
    }, ESTIMATE_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      estimateIdRef.current++;
    };
  }, [
    inputsPending,
    invalidRenderSize,
    previewSize.height,
    previewSize.width,
    ready,
    renderBackground,
    renderHeight,
    renderWidth,
    svg,
  ]);

  const download = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!svg || invalidSize || exporting) return;
    setExporting(true);
    try {
      const canReusePreview =
        ready &&
        !inputsPending &&
        canvas &&
        previewSize.width === outputWidth &&
        previewSize.height === outputHeight;

      const blob = canReusePreview
        ? await encodeCanvasBlob(canvas, 'image/png')
        : await renderSvgExportBlob(svg.markup, outputWidth, outputHeight, background, 'image/png');

      triggerBlobDownload(blob, `${svg.name}.png`);
      trackEvent('raster_tool_downloaded', { format: 'png' });
    } catch {
      setError(copy.createError);
    } finally {
      setExporting(false);
    }
  }, [
    background,
    copy.createError,
    exporting,
    inputsPending,
    invalidSize,
    outputHeight,
    outputWidth,
    previewSize.height,
    previewSize.width,
    ready,
    svg,
  ]);

  const reset = useCallback(() => {
    renderIdRef.current++;
    estimateIdRef.current++;
    setSvg(null);
    setReady(false);
    setRendering(false);
    setExporting(false);
    setEstimatedSize(undefined);
    setError(null);
  }, []);

  const busy = rendering || inputsPending;

  return (
    <div className="app svg-jpg-app svg-png-app">
      <Header hasImage={!!svg} onReset={reset} currentTool="svg-to-png" />
      <main className="main svg-jpg-main">
        <section className="svg-jpg-hero">
          <div className="svg-jpg-heading">
            <span className="tool-kicker">SVG → PNG</span>
            <h1>
              {copy.heading} <span>{copy.headingAccent}</span>
            </h1>
            <p>{copy.lead}</p>
          </div>

          {!svg ? (
            <div
              className={`svg-jpg-drop ${dragging ? 'is-dragging' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
              }}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void loadFile(event.dataTransfer.files[0]);
              }}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".svg,image/svg+xml"
                hidden
                onChange={(event) => {
                  void loadFile(event.target.files?.[0]);
                  event.currentTarget.value = '';
                }}
              />
              <div className="svg-jpg-drop-icon">
                <PngIcon />
              </div>
              <h2>{copy.dropTitle}</h2>
              <p>{copy.dropHint}</p>
              <button
                className="example-link"
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  loadExample();
                }}
              >
                {copy.sample}
              </button>
              {error && (
                <p className="svg-jpg-error" role="alert">
                  {error}
                </p>
              )}
            </div>
          ) : (
            <div className="svg-jpg-workspace">
              <aside className="export-settings">
                <div className="file-chip">
                  <div className="file-type">SVG</div>
                  <div>
                    <strong>{svg.name}.svg</strong>
                    <span>
                      {Math.round(svg.width)} × {Math.round(svg.height)}
                    </span>
                  </div>
                  <button type="button" onClick={() => inputRef.current?.click()} aria-label={copy.replace}>
                    {copy.replace}
                  </button>
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".svg,image/svg+xml"
                    hidden
                    onChange={(event) => {
                      void loadFile(event.target.files?.[0]);
                      event.currentTarget.value = '';
                    }}
                  />
                </div>

                <div className="export-field">
                  <label htmlFor="png-width">{copy.outputSize}</label>
                  <div className="dimension-row">
                    <div>
                      <input
                        id="png-width"
                        type="number"
                        min="1"
                        max={MAX_OUTPUT_EDGE}
                        value={outputWidth}
                        onChange={(event) => setOutputWidth(Number(event.target.value))}
                      />
                      <span>W</span>
                    </div>
                    <span className="dimension-link" aria-label={copy.aspectLocked}>
                      ⌁
                    </span>
                    <div>
                      <input type="number" value={outputHeight || ''} readOnly aria-label={copy.outputHeight} />
                      <span>H</span>
                    </div>
                  </div>
                  <p>{copy.sizeHint(MAX_OUTPUT_EDGE)}</p>
                </div>

                <div className="export-field">
                  <label id="png-background-label">{copy.background}</label>
                  <div className="png-background-options" role="group" aria-labelledby="png-background-label">
                    {([
                      ['transparent', copy.backgrounds.transparent],
                      ['white', copy.backgrounds.white],
                      ['dark', copy.backgrounds.dark],
                      ['custom', copy.backgrounds.custom],
                    ] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className={backgroundMode === id ? 'is-active' : ''}
                        aria-pressed={backgroundMode === id}
                        onClick={() => setBackgroundMode(id)}
                      >
                        <i
                          className={`background-swatch is-${id}`}
                          style={id === 'custom' ? { background: customColor } : undefined}
                        />
                        {label}
                      </button>
                    ))}
                  </div>
                  {backgroundMode === 'custom' && (
                    <div className="png-custom-color">
                      <input
                        type="color"
                        value={customColor}
                        onChange={(event) => setCustomColor(event.target.value)}
                        aria-label={copy.customBackground}
                      />
                      <span>{customColor.toUpperCase()}</span>
                    </div>
                  )}
                </div>

                <div className="png-lossless-note">
                  <strong>{copy.losslessPng}</strong>
                  <span>{copy.noQualitySetting}</span>
                </div>
                {invalidSize && (
                  <p className="svg-jpg-error" role="alert">
                    {copy.invalidSize(MAX_OUTPUT_EDGE)}
                  </p>
                )}
                {error && (
                  <p className="svg-jpg-error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  className="download-jpg"
                  type="button"
                  disabled={!ready || busy || exporting || invalidSize}
                  onClick={() => void download()}
                >
                  {exporting
                    ? copy.exporting
                    : busy
                      ? copy.renderingPreview
                      : `${copy.download}${estimatedSize ? ` · ${formatSize(estimatedSize)}` : ''}`}
                  {!busy && !exporting && <span aria-hidden>↓</span>}
                </button>
              </aside>

              <section className="jpg-preview" aria-label={copy.preview}>
                <div className="jpg-preview-bar">
                  <div>
                    <span className="live-dot" /> {copy.preview}
                  </div>
                  <span>
                    {outputWidth} × {outputHeight}px
                  </span>
                </div>
                <div className="jpg-preview-stage">
                  <canvas ref={canvasRef} aria-label={copy.renderedPreview} />
                  {busy && <div className="jpg-rendering">{copy.rendering}</div>}
                </div>
                <div className="jpg-preview-caption">
                  <span>
                    {background ? (
                      <>
                        {copy.backgroundCaption} <i style={{ background }} /> {background.toUpperCase()}
                      </>
                    ) : (
                      copy.transparencyPreserved
                    )}
                  </span>
                  <span>
                    {copy.lossless} · {formatSize(estimatedSize)}
                  </span>
                </div>
              </section>
            </div>
          )}
        </section>

        <section className="svg-jpg-explainer">
          {copy.steps.map((step, index) => (
            <div key={step.title}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <h2>{step.title}</h2>
              <p>{step.body}</p>
            </div>
          ))}
        </section>
        <SvgToPngArticle />
        <RelatedTools current="svg-to-png" />
      </main>
      <SiteFooter />
    </div>
  );
}

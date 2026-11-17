import { useCallback, useEffect, useRef, useState } from 'react';
import { useSvgRasterPreview, type SvgRasterTarget } from '../hooks/useSvgRasterPreview';
import { SiteFooter } from './SiteFooter';
import { Header } from './Header';
import { SvgToJpgArticle } from './SvgToJpgArticle';
import { RelatedTools } from './RelatedTools';
import {
  LARGE_EXPORT_PIXELS,
  MAX_OUTPUT_EDGE,
  parseSvg,
  readSvg,
} from '../lib/svgRaster';
import { activeToolPageCopy, localizedPath, locale } from '../i18n';
import { trackEvent } from '../lib/analytics';

const QUALITY_OPTIONS = [
  { id: 'compact', value: 0.78 },
  { id: 'balanced', value: 0.9 },
  { id: 'best', value: 0.96 },
] as const;

const JPG_TARGETS: readonly SvgRasterTarget[] = QUALITY_OPTIONS.map((option) => ({
  id: option.id,
  quality: option.value,
}));

type QualityMode = (typeof QUALITY_OPTIONS)[number]['id'];

function OutputIcon() {
  return (
    <svg viewBox="0 0 54 54" width="54" height="54" fill="none" aria-hidden>
      <rect x="4" y="4" width="35" height="35" rx="8" fill="currentColor" opacity=".1" />
      <path d="M13 30 21 20l6 7 4-4 8 10" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="30" cy="15" r="3" fill="currentColor" />
      <path d="M35 43h14M44 38l5 5-5 5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SvgToJpgPage() {
  const copy = activeToolPageCopy().jpg;
  const [qualityMode, setQualityMode] = useState<QualityMode>('balanced');
  const [background, setBackground] = useState('#ffffff');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleExported = useCallback(() => {
    trackEvent('raster_tool_downloaded', { format: 'jpg' });
  }, []);

  const raster = useSvgRasterPreview({
    background,
    mimeType: 'image/jpeg',
    extension: 'jpg',
    targets: JPG_TARGETS,
    selectedTargetId: qualityMode,
    allTargetsMaxPixels: LARGE_EXPORT_PIXELS,
    renderError: copy.renderError,
    createError: copy.createError,
    calculatingLabel: copy.calculating,
    onExported: handleExported,
  });

  const {
    svg,
    setSvg,
    outputWidth,
    setOutputWidth,
    outputHeight,
    estimatedSizes,
    formatSize,
    invalidSize,
    inputsPending,
    busy,
    ready,
    exporting,
    canvasRef,
    error,
    setError,
    download,
    reset,
  } = raster;

  const quality = QUALITY_OPTIONS.find((option) => option.id === qualityMode) ?? QUALITY_OPTIONS[1];

  const loadFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    try {
      const next = await readSvg(file);
      const naturalWidth = Math.round(next.width);
      setSvg(next);
      setOutputWidth(Math.min(MAX_OUTPUT_EDGE, Math.max(1, naturalWidth)));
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
  }, [copy.openError, setError, setOutputWidth, setSvg]);

  const loadExample = useCallback(() => {
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#6366f1"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs>
      <rect x="90" y="90" width="1020" height="620" rx="76" fill="url(#g)"/>
      <circle cx="340" cy="340" r="128" fill="#fff" opacity=".95"/>
      <path d="m220 505 122-171 94 104 68-70 124 137Z" fill="#312e81"/>
      <circle cx="406" cy="278" r="38" fill="#fbbf24"/>
      <text x="690" y="355" fill="#fff" font-family="Arial,sans-serif" font-size="92" font-weight="700" text-anchor="middle">SVGLO</text>
      <text x="690" y="420" fill="#e0e7ff" font-family="Arial,sans-serif" font-size="28" letter-spacing="8" text-anchor="middle">VECTOR → PIXEL</text>
    </svg>`;
    const next = parseSvg(markup, 'svglo-example.svg');
    setSvg(next);
    setOutputWidth(1200);
    setError(null);
  }, [setError, setOutputWidth, setSvg]);

  useEffect(() => {
    document.title = copy.metaTitle;
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    description?.setAttribute('content', copy.metaDescription);
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const canonicalOrigin = canonical ? new URL(canonical.href).origin : window.location.origin;
    const pageUrl = `${canonicalOrigin}${localizedPath('/svg-to-jpg/')}`;
    canonical?.setAttribute('href', pageUrl);
    document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.setAttribute('content', pageUrl);
  }, [copy.metaDescription, copy.metaTitle]);

  return (
    <div className="app svg-jpg-app">
      <Header hasImage={!!svg} onReset={reset} currentTool="svg-to-jpg" />
      <main className="main svg-jpg-main">
        <section className="svg-jpg-hero">
          <div className="svg-jpg-heading">
            <span className="tool-kicker">SVG → JPG</span>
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
                <OutputIcon />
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
                  <label htmlFor="jpg-width">{copy.outputSize}</label>
                  <div className="dimension-row">
                    <div>
                      <input
                        id="jpg-width"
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
                  <label id="jpg-quality-label">{copy.imageQuality}</label>
                  <div className="quality-options" role="group" aria-labelledby="jpg-quality-label">
                    {QUALITY_OPTIONS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className={qualityMode === option.id ? 'is-active' : ''}
                        aria-pressed={qualityMode === option.id}
                        onClick={() => setQualityMode(option.id)}
                      >
                        <span>{copy.quality[option.id]}</span>
                        <small>{formatSize(estimatedSizes[option.id])}</small>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="export-field">
                  <label htmlFor="jpg-background">{copy.backgroundColor}</label>
                  <div className="color-field">
                    <input
                      id="jpg-background"
                      type="color"
                      value={background}
                      onChange={(event) => setBackground(event.target.value)}
                    />
                    <input
                      type="text"
                      value={background.toUpperCase()}
                      onChange={(event) =>
                        /^#[0-9a-f]{6}$/i.test(event.target.value) && setBackground(event.target.value)
                      }
                      aria-label={copy.backgroundHex}
                    />
                    {['#ffffff', '#f4f6fb', '#171b26'].map((color) => (
                      <button
                        key={color}
                        type="button"
                        style={{ background: color }}
                        onClick={() => setBackground(color)}
                        aria-label={copy.useBackground(color)}
                      />
                    ))}
                  </div>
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
                      : `${copy.download}${estimatedSizes[qualityMode] ? ` · ${formatSize(estimatedSizes[qualityMode])}` : ''}`}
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
                    {copy.transparentAreas} <i style={{ background }} /> {background.toUpperCase()}
                  </span>
                  <span>
                    {copy.quality[quality.id]} · {formatSize(estimatedSizes[qualityMode])}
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
        <SvgToJpgArticle />
        <RelatedTools current="svg-to-jpg" />
      </main>
      <SiteFooter />
    </div>
  );
}

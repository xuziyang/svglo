import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { SiteFooter } from './components/SiteFooter';
import { Dropzone, type ImageSource } from './components/Dropzone';
import { Article } from './components/Article';
import { ControlPanel } from './components/ControlPanel';
import { PreviewPane, type PreviewView } from './components/PreviewPane';
import { useVTracer, type ConvertResult } from './hooks/useVTracer';
import { t } from './i18n';
import { trackEvent } from './lib/analytics';
import type { SmartRecommendation } from './lib/imageAnalysis';
import {
  buildShrinkPatch,
  CONFIG_KEYS,
  DEFAULT_CONFIG,
  PRESETS,
  SEGMENTATION_CONFIG_KEYS,
  type Preset,
  type PresetId,
} from './lib/presets';
import { triggerBlobDownload } from './lib/svgRaster';
import type { AnalyzedImageInfo, VTracerConfig } from './lib/vtracer';

/** Every way a file can reach the workspace; reported with `image_uploaded`. */
type UploadSource = ImageSource | 'example' | 'replace';

export default function App() {
  const {
    status,
    progress,
    svgString,
    pathCount,
    tracedDims,
    error,
    convert,
    cancel,
    reset,
    clearResult,
  } = useVTracer();

  // These refs mirror state so conversion and retry callbacks read the latest
  // values without re-subscribing on every change.
  const configRef = useRef<VTracerConfig>(DEFAULT_CONFIG);
  const prevDispatchedConfigRef = useRef<VTracerConfig>(DEFAULT_CONFIG);
  const presetRef = useRef<PresetId>('default');
  const imageFileRef = useRef<File | null>(null);
  const hasImageRef = useRef(false);
  const urlRef = useRef<string | null>(null);
  const configTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Whether the current image has already produced a successful conversion.
  // Parameter tweaks re-convert many times per image, so only the first success
  // is a `conversion_completed`; later runs are reported as adjustments.
  const conversionReportedRef = useRef(false);

  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [imageDims, setImageDims] = useState<{ w: number; h: number } | null>(null);
  const [config, setConfig] = useState<VTracerConfig>(DEFAULT_CONFIG);
  const [selectedPresetId, setSelectedPresetId] = useState<PresetId>('default');
  const [view, setView] = useState<PreviewView>('after');
  const [copied, setCopied] = useState(false);
  const [smartRecommendation, setSmartRecommendation] = useState<SmartRecommendation | null>(null);
  const [shrinkSession, setShrinkSession] = useState<{
    originalConfig: VTracerConfig;
    baselineBytes: number;
  } | null>(null);

  useEffect(() => {
    configRef.current = config;
    presetRef.current = selectedPresetId;
  }, [config, selectedPresetId]);

  useEffect(() => {
    return () => {
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
      }
      if (configTimerRef.current) {
        clearTimeout(configTimerRef.current);
      }
    };
  }, []);

  // Report a finished conversion. A new image counts once: its first success is
  // `conversion_completed` and the re-runs caused by parameter tweaks are
  // `conversion_adjusted`. Both are sent separately so the key event stays
  // one-per-image; `trigger` still distinguishes retries from first runs.
  const reportConversion = useCallback((info: ConvertResult) => {
    const eventName = conversionReportedRef.current ? 'conversion_adjusted' : 'conversion_completed';
    conversionReportedRef.current = true;
    trackEvent(eventName, {
      path_count: info.pathCount,
      duration_ms: info.durationMs,
      preset: presetRef.current,
      trigger: info.trigger,
    });
  }, []);

  const applyAnalyzedInfo = useCallback((info: AnalyzedImageInfo) => {
    setImageDims({ w: info.sourceWidth, h: info.sourceHeight });
    setSmartRecommendation(info.recommendation);
  }, []);

  // Config change: debounce, then re-convert inside the worker using the cached
  // VTracerSession when segmentation parameters are unchanged.
  useEffect(() => {
    const file = imageFileRef.current;
    if (!hasImageRef.current || !file) return;
    const prev = prevDispatchedConfigRef.current;
    const needsSegmentation = CONFIG_KEYS.some(
      (key) => prev[key] !== config[key] && SEGMENTATION_CONFIG_KEYS.has(key),
    );
    const delay = needsSegmentation ? 280 : 120;
    const timer = setTimeout(() => {
      configTimerRef.current = null;
      const activeFile = imageFileRef.current;
      if (!activeFile || !hasImageRef.current) return;
      prevDispatchedConfigRef.current = config;
      convert(activeFile, config, {
        trigger: 'config',
        isSegmentation: needsSegmentation,
        onDone: reportConversion,
      });
    }, delay);
    configTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (configTimerRef.current === timer) configTimerRef.current = null;
    };
  }, [config, convert, reportConversion]);

  const handleImage = useCallback(
    (file: File, source: UploadSource, dims?: { w: number; h: number }) => {
      trackEvent('image_uploaded', {
        source,
        file_type: file.type || 'unknown',
        file_kb: Math.round(file.size / 1024),
      });
      if (configTimerRef.current) {
        clearTimeout(configTimerRef.current);
        configTimerRef.current = null;
      }
      // Drop the previous vector so we never show a stale result for a new image.
      clearResult();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(file);
      urlRef.current = url;
      imageFileRef.current = file;
      hasImageRef.current = true;
      conversionReportedRef.current = false;
      prevDispatchedConfigRef.current = configRef.current;
      setImageDims(dims ?? null);
      setImageSrc(url);
      setView('after');
      setCopied(false);
      setSmartRecommendation(null);
      setShrinkSession(null);

      convert(file, configRef.current, {
        trigger: 'image',
        isSegmentation: true,
        onAnalyzed: applyAnalyzedInfo,
        onDone: reportConversion,
      });
    },
    [applyAnalyzedInfo, clearResult, convert, reportConversion],
  );

  const handleReplaceImage = useCallback(
    (file: File, dims?: { w: number; h: number }) => handleImage(file, 'replace', dims),
    [handleImage],
  );

  const handleReset = useCallback(() => {
    if (configTimerRef.current) {
      clearTimeout(configTimerRef.current);
      configTimerRef.current = null;
    }
    reset();
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    imageFileRef.current = null;
    hasImageRef.current = false;
    setImageSrc(null);
    setImageDims(null);
    setCopied(false);
    setSmartRecommendation(null);
    setShrinkSession(null);
  }, [reset]);

  const handleExample = useCallback(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#eef2ff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(60, 52, 600, 376, 32);
    ctx.fill();

    ctx.fillStyle = '#6366f1';
    ctx.beginPath();
    ctx.arc(360, 224, 112, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(388, 188, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#312e81';
    ctx.beginPath();
    ctx.moveTo(260, 304);
    ctx.lineTo(336, 202);
    ctx.lineTo(390, 260);
    ctx.lineTo(432, 218);
    ctx.lineTo(476, 304);
    ctx.closePath();
    ctx.fill();

    canvas.toBlob((blob) => {
      canvas.width = 0;
      canvas.height = 0;
      if (!blob) return;
      handleImage(
        new File([blob], 'svglo-example.png', { type: 'image/png' }),
        'example',
        { w: 720, h: 480 },
      );
    }, 'image/png');
  }, [handleImage]);

  const handleRetry = useCallback(() => {
    const file = imageFileRef.current;
    if (!file || !hasImageRef.current) return;
    prevDispatchedConfigRef.current = config;
    convert(file, config, {
      trigger: 'retry',
      isSegmentation: true,
      onAnalyzed: applyAnalyzedInfo,
      onDone: reportConversion,
    });
  }, [applyAnalyzedInfo, config, convert, reportConversion]);

  const handleDownload = useCallback(() => {
    if (!svgString) return;
    const blob = new Blob([svgString], { type: 'image/svg+xml' });
    const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerBlobDownload(blob, `svglo-${ts}.svg`);
    trackEvent('svg_downloaded', {
      file_kb: Math.round(blob.size / 1024),
      preset: selectedPresetId,
    });
  }, [svgString, selectedPresetId]);

  const handleCopy = useCallback(async () => {
    if (!svgString) return;
    try {
      await navigator.clipboard.writeText(svgString);
      trackEvent('svg_copied', { preset: selectedPresetId });
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable — ignore
    }
  }, [svgString, selectedPresetId]);

  const selectPreset = useCallback((preset: Preset, patch?: Partial<VTracerConfig>) => {
    trackEvent('preset_selected', { preset: preset.id });
    setSelectedPresetId(preset.id);
    setConfig(patch ? { ...preset.config, ...patch } : preset.config);
    setSmartRecommendation(null);
    setShrinkSession(null);
  }, []);

  const handlePreset = useCallback((preset: Preset) => {
    selectPreset(preset);
  }, [selectPreset]);

  const updateConfig = useCallback((partial: Partial<VTracerConfig>) => {
    setConfig((prev) => ({ ...prev, ...partial }));
    setShrinkSession(null);
  }, []);

  const selectedPreset = useMemo(
    () => PRESETS.find((preset) => preset.id === selectedPresetId) ?? PRESETS[0],
    [selectedPresetId],
  );

  const isCustomized = useMemo(
    () => CONFIG_KEYS.some((key) => selectedPreset.config[key] !== config[key]),
    [config, selectedPreset],
  );

  const handleResetPreset = useCallback(() => {
    setConfig(selectedPreset.config);
    setShrinkSession(null);
  }, [selectedPreset]);

  const handleApplyRecommendation = useCallback(() => {
    if (!smartRecommendation) return;
    const preset = PRESETS.find((p) => p.id === smartRecommendation.presetId);
    if (!preset) return;
    selectPreset(preset, smartRecommendation.patch);
  }, [smartRecommendation, selectPreset]);

  const handleDismissRecommendation = useCallback(() => {
    setSmartRecommendation(null);
  }, []);

  const shrinkPatch = useMemo(() => buildShrinkPatch(config), [config]);

  const handleShrink = useCallback(() => {
    if (!shrinkPatch || !svgString) return;
    const currentBytes = new Blob([svgString]).size;
    setShrinkSession((prev) => prev ?? { originalConfig: config, baselineBytes: currentBytes });
    setConfig((prev) => ({ ...prev, ...shrinkPatch }));
  }, [shrinkPatch, svgString, config]);

  const handleUndoShrink = useCallback(() => {
    if (!shrinkSession) return;
    setConfig(shrinkSession.originalConfig);
    setShrinkSession(null);
  }, [shrinkSession]);

  return (
    <div className="app">
      <Header hasImage={!!imageSrc} onReset={handleReset} />

      <main className="main">
        {!imageSrc ? (
          <>
            <div className="hero">
              <div className="hero-text">
                <h1>
                  {t('hero.titleBefore')}{' '}
                  <span className="accent">{t('hero.titleAccent')}</span>
                </h1>
                <p className="hero-lead">{t('hero.lead')}</p>
                <ul className="hero-feats">
                  <li>
                    <FeatIcon d="M12 3l7 3v5c0 4.4-3 8.1-7 9.5C8 19.1 5 15.4 5 11V6l7-3z" />
                    <span>{t('hero.featLocal')}</span>
                  </li>
                  <li>
                    <FeatIcon d="M12 3a9 9 0 1 0 9 9h-4a5 5 0 1 1-5-5V3z" />
                    <span>{t('hero.featModes')}</span>
                  </li>
                  <li>
                    <FeatIcon d="M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M7 14v4" />
                    <span>{t('hero.featParams')}</span>
                  </li>
                  <li>
                    <FeatIcon d="M12 4v9M12 13l-4-4M12 13l4-4M5 19h14" />
                    <span>{t('hero.featExport')}</span>
                  </li>
                </ul>
              </div>
              <Dropzone onImage={handleImage} onExample={handleExample} />
            </div>
            <Article />
          </>
        ) : (
          <div className="workspace">
            <ControlPanel
              config={config}
              onChange={updateConfig}
              onPreset={handlePreset}
              selectedPresetId={selectedPresetId}
              isCustomized={isCustomized}
              onResetPreset={handleResetPreset}
              smartRecommendation={smartRecommendation}
              onApplyRecommendation={handleApplyRecommendation}
              onDismissRecommendation={handleDismissRecommendation}
            />
            <PreviewPane
              imageSrc={imageSrc}
              imageDims={imageDims}
              tracedDims={tracedDims}
              view={view}
              onViewChange={setView}
              status={status}
              progress={progress}
              svgString={svgString}
              pathCount={pathCount}
              error={error}
              onRetry={handleRetry}
              onReset={handleReset}
              onCancel={cancel}
              onReplaceImage={handleReplaceImage}
              onDownload={handleDownload}
              onCopy={handleCopy}
              copied={copied}
              canShrink={shrinkPatch !== null}
              shrinkBaselineBytes={shrinkSession?.baselineBytes ?? null}
              onShrink={handleShrink}
              onUndoShrink={handleUndoShrink}
            />
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function FeatIcon({ d }: { d: string }) {
  return (
    <svg
      className="feat-icon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

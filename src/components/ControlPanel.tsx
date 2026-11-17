import { memo, useId, useState, type ReactNode } from 'react';
import { t, type MessageKey } from '../i18n';
import type {
  ClusteringMode,
  Hierarchical,
  OptimizeLevel,
  PathMode,
  VTracerConfig,
} from '../lib/vtracer';
import {
  EDGE_STYLES,
  getEdgeStyle,
  PRESETS,
  type EdgeStyleId,
  type Preset,
  type PresetId,
} from '../lib/presets';
import type { SmartRecommendation } from '../lib/imageAnalysis';
import { Segmented } from './Segmented';

interface ControlPanelProps {
  config: VTracerConfig;
  onChange: (partial: Partial<VTracerConfig>) => void;
  onPreset: (preset: Preset) => void;
  selectedPresetId: PresetId;
  isCustomized: boolean;
  onResetPreset: () => void;
  smartRecommendation: SmartRecommendation | null;
  onApplyRecommendation: () => void;
  onDismissRecommendation: () => void;
}

const EDGE_LABEL_KEYS: Record<EdgeStyleId, MessageKey> = {
  sharp: 'controls.edgeSharp',
  balanced: 'controls.edgeBalanced',
  smooth: 'controls.edgeSmooth',
  soft: 'controls.edgeSoft',
};

/**
 * Memoized so conversion progress ticks do not re-render the whole control
 * panel; none of its props change while a trace is running.
 */
export const ControlPanel = memo(function ControlPanel({
  config,
  onChange,
  onPreset,
  selectedPresetId,
  isCustomized,
  onResetPreset,
  smartRecommendation,
  onApplyRecommendation,
  onDismissRecommendation,
}: ControlPanelProps) {
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const advancedId = useId();
  const isColor = config.colormode === 'color';
  const isWatershed = config.colormode === 'watershed';
  const isBinary = config.colormode === 'binary';
  const isSpline = config.mode === 'spline';
  const isPixel = config.mode === 'none';

  const presetName = (id: PresetId) => t(`presets.${id}.name` as MessageKey);
  const presetDesc = (id: PresetId) => t(`presets.${id}.description` as MessageKey);

  const clusteringHint = isColor
    ? t('controls.colorHint')
    : isWatershed
      ? t('controls.watershedHint')
      : t('controls.binaryHint');

  const activeEdgeStyle = getEdgeStyle(config);

  const showSmartBanner =
    smartRecommendation !== null &&
    (smartRecommendation.presetId !== selectedPresetId ||
      (smartRecommendation.patch?.binary_adaptive === true && !config.binary_adaptive));

  return (
    <aside className="panel">
      {/* Tier 1: Scenario Presets + Smart Recommendation */}
      <section className="panel-section preset-section">
        <div className="preset-heading">
          <div>
            <h3>{t('controls.presets')}</h3>
            <p className="preset-guide">{t('controls.presetGuide')}</p>
          </div>
          {isCustomized && <span className="preset-adjusted">{t('controls.adjusted')}</span>}
        </div>

        {showSmartBanner && smartRecommendation && (
          <div className="smart-banner" role="status">
            <div className="smart-banner-head">
              <span className="smart-badge">{t('smart.badge')}</span>
              <strong className="smart-target">{presetName(smartRecommendation.presetId)}</strong>
            </div>
            <p className="smart-reason">{t(smartRecommendation.reasonKey)}</p>
            <div className="smart-actions">
              <button
                type="button"
                className="smart-apply"
                onClick={onApplyRecommendation}
              >
                {t('smart.apply')}
              </button>
              <button
                type="button"
                className="smart-dismiss"
                onClick={onDismissRecommendation}
              >
                {t('smart.dismiss')}
              </button>
            </div>
          </div>
        )}

        <div className="preset-grid">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`preset-btn ${selectedPresetId === p.id ? 'is-active' : ''}`}
              onClick={() => onPreset(p)}
              title={presetDesc(p.id)}
              aria-pressed={selectedPresetId === p.id}
            >
              {presetName(p.id)}
            </button>
          ))}
        </div>

        <p className="preset-description">
          <strong>{presetName(selectedPresetId)}</strong>
          <span>{presetDesc(selectedPresetId)}</span>
        </p>

        {isCustomized && (
          <button className="preset-reset" type="button" onClick={onResetPreset}>
            {t('controls.resetPreset')}
          </button>
        )}
      </section>

      {/* Tier 2: Quick Tune — 3~4 outcome-focused controls */}
      <section className="panel-section quick-section">
        <div className="section-heading">
          <h3>{t('controls.quickTune')}</h3>
          <p className="section-sub">{t('controls.quickTuneHint')}</p>
        </div>

        {!isBinary ? (
          <Field
            label={t('controls.quickColors')}
            valueBadge={
              config.max_colors === 0
                ? t('controls.quickColorsAuto')
                : String(config.max_colors)
            }
            hint={t('controls.quickColorsHint')}
          >
            <Segmented
              compact
              value={String(config.max_colors)}
              options={[
                { value: '0', label: t('controls.quickColorsAuto') },
                { value: '8', label: '8' },
                { value: '16', label: '16' },
                { value: '32', label: '32' },
                { value: '64', label: '64' },
              ]}
              onChange={(v) => onChange({ max_colors: Number(v) })}
            />
          </Field>
        ) : (
          <>
            <Field
              label={t('controls.quickBinarize')}
              hint={
                config.binary_adaptive
                  ? t('controls.thresholdAdaptiveHint')
                  : t('controls.thresholdFixedHint')
              }
            >
              <Segmented
                compact
                value={config.binary_adaptive ? 'adaptive' : 'fixed'}
                options={[
                  { value: 'fixed', label: t('controls.thresholdFixed') },
                  { value: 'adaptive', label: t('controls.thresholdAdaptive') },
                ]}
                onChange={(v) => onChange({ binary_adaptive: v === 'adaptive' })}
              />
            </Field>

            {!config.binary_adaptive ? (
              <Slider
                label={t('controls.quickBlackLevel')}
                hint={t('controls.quickBlackLevelHint')}
                value={config.binary_threshold}
                min={0}
                max={255}
                step={1}
                onChange={(v) => onChange({ binary_threshold: v })}
              />
            ) : (
              <Slider
                label={t('controls.quickLineSensitivity')}
                hint={t('controls.quickLineSensitivityHint')}
                value={config.binary_adaptive_t}
                min={1}
                max={50}
                step={1}
                unit="%"
                onChange={(v) => onChange({ binary_adaptive_t: v })}
              />
            )}
          </>
        )}

        <Slider
          label={t('controls.quickCleanup')}
          hint={t('controls.quickCleanupHint')}
          value={config.filter_speckle}
          min={0}
          max={16}
          step={1}
          unit="px"
          zeroLabel={t('controls.quickCleanupOff')}
          onChange={(v) => onChange({ filter_speckle: v })}
        />

        {!isPixel && (
          <Field
            label={t('controls.quickEdgeStyle')}
            hint={
              activeEdgeStyle === null
                ? t('controls.quickEdgeCustom')
                : t('controls.quickEdgeHint')
            }
          >
            <Segmented
              compact
              value={activeEdgeStyle ?? ''}
              options={EDGE_STYLES.map((stop) => ({
                value: stop.id,
                label: t(EDGE_LABEL_KEYS[stop.id]),
              }))}
              onChange={(v) => {
                const stop = EDGE_STYLES.find((s) => s.id === v);
                if (stop) onChange(stop.patch);
              }}
            />
          </Field>
        )}

        {!isBinary && (
          <Field
            label={t('controls.quickLayers')}
            hint={
              config.hierarchical === 'stacked'
                ? t('controls.stackedHint')
                : t('controls.cutoutHint')
            }
          >
            <Segmented
              compact
              value={config.hierarchical}
              options={[
                { value: 'stacked', label: t('controls.hierarchyStacked') },
                { value: 'cutout', label: t('controls.hierarchyCutout') },
              ]}
              onChange={(v) => onChange({ hierarchical: v as Hierarchical })}
            />
          </Field>
        )}
      </section>

      {/* Tier 3: Expert Parameters — Collapsed by default */}
      <button
        className="advanced-toggle"
        type="button"
        aria-expanded={isAdvancedOpen}
        aria-controls={advancedId}
        onClick={() => setIsAdvancedOpen((open) => !open)}
      >
        <span>
          <strong>{t('controls.advancedSettings')}</strong>
          <small>{t('controls.optional')}</small>
        </span>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="m5 7.5 5 5 5-5" />
        </svg>
      </button>

      {isAdvancedOpen && (
        <div id={advancedId} className="advanced-content">
          <section className="panel-section">
            <h3>{t('controls.clustering')}</h3>

            <Field label={t('controls.colorMode')} hint={clusteringHint}>
              <Segmented
                compact
                value={config.colormode}
                options={[
                  { value: 'color', label: t('controls.colorModeColor') },
                  { value: 'watershed', label: t('controls.colorModeWatershed') },
                  { value: 'binary', label: t('controls.colorModeBinary') },
                ]}
                onChange={(v) => onChange({ colormode: v as ClusteringMode })}
              />
            </Field>

            {isColor && (
              <>
                <Slider
                  label={t('controls.colorPrecision')}
                  hint={t('controls.colorPrecisionHint')}
                  value={config.color_precision}
                  min={1}
                  max={8}
                  step={1}
                  onChange={(v) => onChange({ color_precision: v })}
                />
                <Slider
                  label={t('controls.gradientStep')}
                  hint={t('controls.gradientStepHint')}
                  value={config.layer_difference}
                  min={0}
                  max={255}
                  step={1}
                  onChange={(v) => onChange({ layer_difference: v })}
                />
              </>
            )}

            {isWatershed && (
              <Slider
                label={t('controls.watershedDetail')}
                hint={t('controls.watershedDetailHint')}
                value={config.watershed_detail}
                min={0}
                max={300}
                step={1}
                onChange={(v) => onChange({ watershed_detail: v })}
              />
            )}

            {!isBinary && (
              <Slider
                label={t('controls.maxColors')}
                hint={t('controls.maxColorsHint')}
                value={config.max_colors}
                min={0}
                max={64}
                step={1}
                zeroLabel={t('controls.optimizeOff')}
                onChange={(v) => onChange({ max_colors: v })}
              />
            )}

            {isBinary && config.binary_adaptive && (
              <Slider
                label={t('controls.adaptiveWindow')}
                hint={t('controls.adaptiveWindowHint')}
                value={config.binary_adaptive_window}
                min={0}
                max={128}
                step={4}
                unit="px"
                onChange={(v) => onChange({ binary_adaptive_window: v })}
              />
            )}
          </section>

          <section className="panel-section">
            <h3>{t('controls.curveFitting')}</h3>

            <Field label={t('controls.mode')}>
              <Segmented
                compact
                value={config.mode}
                options={[
                  { value: 'spline', label: t('controls.modeSpline') },
                  { value: 'polygon', label: t('controls.modePolygon') },
                  { value: 'none', label: t('controls.modePixel') },
                ]}
                onChange={(v) => onChange({ mode: v as PathMode })}
              />
            </Field>

            {isSpline && (
              <>
                <Slider
                  label={t('controls.curveSimplify')}
                  hint={t('controls.curveSimplifyHint')}
                  value={config.simplify}
                  min={0}
                  max={5}
                  step={0.1}
                  unit="px"
                  zeroLabel={t('controls.optimizeOff')}
                  onChange={(v) => onChange({ simplify: v })}
                />
                <Slider
                  label={t('controls.cornerThreshold')}
                  hint={t('controls.cornerThresholdHint')}
                  value={config.corner_threshold}
                  min={0}
                  max={180}
                  step={1}
                  unit="°"
                  onChange={(v) => onChange({ corner_threshold: v })}
                />
                <Slider
                  label={t('controls.segmentLength')}
                  hint={t('controls.segmentLengthHint')}
                  value={config.length_threshold}
                  min={3.5}
                  max={10}
                  step={0.5}
                  onChange={(v) => onChange({ length_threshold: v })}
                />
                <Slider
                  label={t('controls.spliceThreshold')}
                  hint={t('controls.spliceThresholdHint')}
                  value={config.splice_threshold}
                  min={0}
                  max={180}
                  step={1}
                  unit="°"
                  onChange={(v) => onChange({ splice_threshold: v })}
                />
              </>
            )}
          </section>

          <section className="panel-section">
            <h3>{t('controls.output')}</h3>

            <Field label={t('controls.svgOptimize')} hint={t('controls.svgOptimizeHint')}>
              <Segmented
                compact
                value={String(config.optimize)}
                options={[
                  { value: '0', label: t('controls.optimizeOff') },
                  { value: '1', label: t('controls.optimizeStandard') },
                  { value: '2', label: t('controls.optimizeCompact') },
                ]}
                onChange={(v) => onChange({ optimize: Number(v) as OptimizeLevel })}
              />
            </Field>

            <Slider
              label={t('controls.pathPrecision')}
              hint={t('controls.pathPrecisionHint')}
              value={config.path_precision}
              min={0}
              max={16}
              step={1}
              onChange={(v) => onChange({ path_precision: v })}
            />
          </section>
        </div>
      )}
    </aside>
  );
});

function Field({
  label,
  valueBadge,
  hint,
  children,
}: {
  label: string;
  valueBadge?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <div className="field-head">
        <span className="field-label">{label}</span>
        {valueBadge && <span className="field-value">{valueBadge}</span>}
      </div>
      {children}
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
}

interface SliderProps {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  zeroLabel?: string;
  onChange: (value: number) => void;
}

function Slider({ label, hint, value, min, max, step, unit, zeroLabel, onChange }: SliderProps) {
  const inputId = useId();
  const fill = ((value - min) / (max - min)) * 100;
  const formatted = value === 0 && zeroLabel ? zeroLabel : `${value}${unit ?? ''}`;
  return (
    <div className="field">
      <div className="field-head">
        <label className="field-label" htmlFor={inputId}>
          {label}
        </label>
        <span className="field-value">{formatted}</span>
      </div>
      <input
        id={inputId}
        className="slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--fill' as string]: `${fill}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
}

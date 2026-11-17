import type { OptimizeLevel, VTracerConfig } from './vtracer';

// Defaults mirror the visioncortex.org/vtracer demo so both tools trace the
// same image to the same result with no parameter changes.
export const DEFAULT_CONFIG: VTracerConfig = {
  colormode: 'color',
  hierarchical: 'stacked',
  mode: 'spline',
  filter_speckle: 4,
  color_precision: 6,
  layer_difference: 16,
  watershed_detail: 128,
  binary_threshold: 128,
  binary_adaptive: false,
  binary_adaptive_t: 15,
  binary_adaptive_window: 64,
  max_colors: 0,
  corner_threshold: 60,
  length_threshold: 4,
  splice_threshold: 45,
  simplify: 0.5,
  optimize: 1,
  path_precision: 2,
};

export type PresetId = 'default' | 'bw' | 'poster' | 'photo' | 'pixel';

export interface Preset {
  id: PresetId;
  config: VTracerConfig;
}

export const PRESETS: Preset[] = [
  {
    id: 'default',
    config: { ...DEFAULT_CONFIG },
  },
  {
    id: 'bw',
    config: {
      ...DEFAULT_CONFIG,
      colormode: 'binary',
      filter_speckle: 4,
      simplify: 0.5,
    },
  },
  {
    id: 'poster',
    config: {
      ...DEFAULT_CONFIG,
      colormode: 'color',
      color_precision: 8,
      layer_difference: 24,
      max_colors: 16,
      filter_speckle: 6,
      simplify: 0.5,
    },
  },
  {
    id: 'photo',
    config: {
      ...DEFAULT_CONFIG,
      colormode: 'color',
      color_precision: 8,
      layer_difference: 32,
      max_colors: 32,
      filter_speckle: 8,
      corner_threshold: 120,
      length_threshold: 5.5,
      splice_threshold: 55,
      simplify: 1.0,
    },
  },
  {
    id: 'pixel',
    config: {
      ...DEFAULT_CONFIG,
      colormode: 'color',
      mode: 'none',
      color_precision: 8,
      filter_speckle: 0,
      layer_difference: 0,
      corner_threshold: 180,
      simplify: 0,
      max_colors: 0,
    },
  },
];

export type EdgeStyleId = 'sharp' | 'balanced' | 'smooth' | 'soft';

export interface EdgeStyleStop {
  id: EdgeStyleId;
  patch: Pick<
    VTracerConfig,
    'mode' | 'simplify' | 'corner_threshold' | 'length_threshold' | 'splice_threshold'
  >;
}

export const EDGE_STYLES: EdgeStyleStop[] = [
  {
    id: 'sharp',
    patch: {
      mode: 'spline',
      simplify: 0.2,
      corner_threshold: 45,
      length_threshold: 3.5,
      splice_threshold: 35,
    },
  },
  {
    id: 'balanced',
    patch: {
      mode: 'spline',
      simplify: 0.5,
      corner_threshold: 60,
      length_threshold: 4,
      splice_threshold: 45,
    },
  },
  {
    id: 'smooth',
    patch: {
      mode: 'spline',
      simplify: 1.0,
      corner_threshold: 120,
      length_threshold: 5.5,
      splice_threshold: 55,
    },
  },
  {
    id: 'soft',
    patch: {
      mode: 'spline',
      simplify: 2.0,
      corner_threshold: 165,
      length_threshold: 7,
      splice_threshold: 75,
    },
  },
];

/** Match current config to one of the 4 Quick Tune edge styles, or null if custom. */
export function getEdgeStyle(config: VTracerConfig): EdgeStyleId | null {
  if (config.mode !== 'spline') return null;
  const match = EDGE_STYLES.find(
    (stop) =>
      Math.abs(stop.patch.simplify - config.simplify) < 0.01 &&
      stop.patch.corner_threshold === config.corner_threshold &&
      stop.patch.length_threshold === config.length_threshold,
  );
  return match?.id ?? null;
}

/**
 * Compute a progressive, mode-aware parameter patch that reduces path count
 * and SVG byte size while preserving the user's chosen visual direction.
 */
export function buildShrinkPatch(config: VTracerConfig): Partial<VTracerConfig> | null {
  const nextPrecision = config.optimize === 2 ? Math.min(config.path_precision, 1) : Math.min(config.path_precision, 2);
  let patch: Partial<VTracerConfig>;

  if (config.mode === 'none') {
    patch = {
      filter_speckle: Math.min(16, Math.max(2, config.filter_speckle + 2)),
      max_colors:
        config.max_colors === 0 || config.max_colors > 16
          ? 16
          : Math.max(4, Math.floor(config.max_colors / 2)),
      optimize: 2 as OptimizeLevel,
      path_precision: 0,
    };
  } else if (config.colormode === 'binary') {
    patch = {
      filter_speckle: Math.min(16, Math.max(6, config.filter_speckle + 3)),
      simplify: Math.min(3, Math.max(1.0, Number((config.simplify + 0.5).toFixed(1)))),
      corner_threshold: Math.max(config.corner_threshold, 90),
      length_threshold: Math.max(config.length_threshold, 5),
      optimize: 2 as OptimizeLevel,
      path_precision: nextPrecision,
    };
  } else if (config.colormode === 'watershed') {
    patch = {
      watershed_detail: Math.max(32, config.watershed_detail - 32),
      max_colors:
        config.max_colors === 0 || config.max_colors > 16
          ? 16
          : Math.max(6, Math.floor(config.max_colors / 2)),
      filter_speckle: Math.min(16, Math.max(8, config.filter_speckle + 3)),
      simplify: Math.min(3, Math.max(1.2, Number((config.simplify + 0.4).toFixed(1)))),
      corner_threshold: Math.max(config.corner_threshold, 110),
      length_threshold: Math.max(config.length_threshold, 5.5),
      optimize: 2 as OptimizeLevel,
      path_precision: nextPrecision,
    };
  } else {
    patch = {
      max_colors:
        config.max_colors === 0 || config.max_colors > 16
          ? 16
          : Math.max(6, Math.floor(config.max_colors / 2)),
      layer_difference: Math.min(128, Math.max(32, config.layer_difference + 16)),
      filter_speckle: Math.min(16, Math.max(8, config.filter_speckle + 3)),
      simplify: Math.min(3, Math.max(1.0, Number((config.simplify + 0.4).toFixed(1)))),
      corner_threshold: Math.max(config.corner_threshold, 90),
      length_threshold: Math.max(config.length_threshold, 5),
      optimize: 2 as OptimizeLevel,
      path_precision: nextPrecision,
    };
  }

  const changed = (Object.keys(patch) as (keyof VTracerConfig)[]).some(
    (key) => patch[key] !== config[key],
  );
  return changed ? patch : null;
}

/**
 * Keys whose changes require re-segmenting the image in VTracer rather than
 * reusing the cached watershed/segmentation hierarchy.
 */
export const SEGMENTATION_CONFIG_KEYS = new Set<keyof VTracerConfig>([
  'colormode',
  'filter_speckle',
  'color_precision',
  'layer_difference',
  'watershed_detail',
  'binary_threshold',
  'binary_adaptive',
  'binary_adaptive_t',
  'binary_adaptive_window',
]);

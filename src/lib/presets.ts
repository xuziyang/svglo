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

export const CONFIG_KEYS = Object.keys(DEFAULT_CONFIG) as (keyof VTracerConfig)[];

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

function shrinkMaxColors(current: number, floor: number): number {
  return current === 0 || current > 16 ? 16 : Math.max(floor, Math.floor(current / 2));
}

/** Raise speckle cleanup without exceeding the slider max of 16. */
function raiseSpeckle(current: number, floor: number, add: number): number {
  return Math.min(16, Math.max(floor, current + add));
}

/** Raise curve simplification without exceeding the shrink cap of 3px. */
function raiseSimplify(current: number, floor: number, add: number): number {
  return Math.min(3, Math.max(floor, Number((current + add).toFixed(1))));
}

/**
 * Compute a progressive, mode-aware parameter patch that reduces path count
 * and SVG byte size while preserving the user's chosen visual direction.
 */
export function buildShrinkPatch(config: VTracerConfig): Partial<VTracerConfig> | null {
  const nextPrecision = config.optimize === 2 ? Math.min(config.path_precision, 1) : Math.min(config.path_precision, 2);
  const compactOutput = { optimize: 2 as OptimizeLevel, path_precision: nextPrecision };
  let patch: Partial<VTracerConfig>;

  if (config.mode === 'none') {
    patch = {
      filter_speckle: raiseSpeckle(config.filter_speckle, 2, 2),
      max_colors: shrinkMaxColors(config.max_colors, 4),
      optimize: 2,
      path_precision: 0,
    };
  } else if (config.colormode === 'binary') {
    patch = {
      filter_speckle: raiseSpeckle(config.filter_speckle, 6, 3),
      simplify: raiseSimplify(config.simplify, 1, 0.5),
      corner_threshold: Math.max(config.corner_threshold, 90),
      length_threshold: Math.max(config.length_threshold, 5),
      ...compactOutput,
    };
  } else if (config.colormode === 'watershed') {
    patch = {
      watershed_detail: Math.max(32, config.watershed_detail - 32),
      max_colors: shrinkMaxColors(config.max_colors, 6),
      filter_speckle: raiseSpeckle(config.filter_speckle, 8, 3),
      simplify: raiseSimplify(config.simplify, 1.2, 0.4),
      corner_threshold: Math.max(config.corner_threshold, 110),
      length_threshold: Math.max(config.length_threshold, 5.5),
      ...compactOutput,
    };
  } else {
    patch = {
      max_colors: shrinkMaxColors(config.max_colors, 6),
      layer_difference: Math.min(128, Math.max(32, config.layer_difference + 16)),
      filter_speckle: raiseSpeckle(config.filter_speckle, 8, 3),
      simplify: raiseSimplify(config.simplify, 1, 0.4),
      corner_threshold: Math.max(config.corner_threshold, 90),
      length_threshold: Math.max(config.length_threshold, 5),
      ...compactOutput,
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

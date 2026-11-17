import type { PresetId } from './presets';
import type { VTracerConfig } from './vtracer';

export type SmartReasonKey =
  | 'smart.reasonBw'
  | 'smart.reasonBwShadow'
  | 'smart.reasonPhoto'
  | 'smart.reasonPoster'
  | 'smart.reasonPixel';

export interface SmartRecommendation {
  presetId: PresetId;
  reasonKey: SmartReasonKey;
  /** Optional preset override, e.g. enabling adaptive thresholding on shadowed scans. */
  patch?: Partial<VTracerConfig>;
}

export const SMART_SAMPLE_MAX_EDGE = 128;

/**
 * Nearest-neighbour downsample of an RGBA buffer so the longest edge is at
 * most `maxEdge` pixels. Both the worker and the main-thread fallback sample
 * the decoded pixels through this one function, so the sampling rules can
 * never drift apart.
 */
export function downsampleRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  maxEdge = SMART_SAMPLE_MAX_EDGE,
): { data: Uint8ClampedArray; width: number; height: number } {
  if (width < 1 || height < 1) return { data, width, height };
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const sw = Math.max(1, Math.round(width * scale));
  const sh = Math.max(1, Math.round(height * scale));
  if (sw === width && sh === height) return { data, width, height };

  const out = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(height - 1, Math.floor((y * height) / sh));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(width - 1, Math.floor((x * width) / sw));
      const src = (sy * width + sx) * 4;
      const dst = (y * sw + x) * 4;
      out[dst] = data[src];
      out[dst + 1] = data[src + 1];
      out[dst + 2] = data[src + 2];
      out[dst + 3] = data[src + 3];
    }
  }
  return { data: out, width: sw, height: sh };
}

/**
 * Pure pixel-buffer preset heuristic shared between the Web Worker and the
 * main-thread fallback. `data` holds RGBA bytes for a `sw x sh` sample of a
 * `width x height` image.
 */
export function analyzePixelsForPreset(
  data: Uint8ClampedArray,
  sw: number,
  sh: number,
  width: number,
  height: number,
): SmartRecommendation | null {
  if (sw < 2 || sh < 2 || width < 2 || height < 2) return null;

  let visibleCount = 0;
  let semiTransparentCount = 0;
  let opaqueCount = 0;
  let grayscaleCount = 0;
  let darkCount = 0;
  let brightCount = 0;
  let midGrayCount = 0;

  let neighborPairs = 0;
  let flatPairs = 0;

  const q5 = new Set<number>();
  const q4 = new Set<number>();

  // 4x4 grid to measure paper/background brightness consistency for uneven shadows.
  const gridLumas: number[][] = Array.from({ length: 16 }, () => []);

  const countFlatNeighbor = (r: number, g: number, b: number, other: number) => {
    if (data[other + 3] < 32) return;
    neighborPairs++;
    if (
      Math.abs(r - data[other]) <= 4 &&
      Math.abs(g - data[other + 1]) <= 4 &&
      Math.abs(b - data[other + 2]) <= 4
    ) {
      flatPairs++;
    }
  };

  for (let y = 0; y < sh; y++) {
    const gy = Math.floor((y * 4) / sh);
    for (let x = 0; x < sw; x++) {
      const idx = (y * sw + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      if (a >= 16) {
        visibleCount++;
        if (a < 240) semiTransparentCount++;
      }

      if (a < 32) continue;

      opaqueCount++;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      if (maxC - minC <= 22) grayscaleCount++;

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma < 110) darkCount++;
      else if (luma > 180) brightCount++;
      else midGrayCount++;

      const gx = Math.floor((x * 4) / sw);
      gridLumas[gy * 4 + gx].push(luma);

      q5.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
      q4.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));

      if (x + 1 < sw) countFlatNeighbor(r, g, b, idx + 4);
      if (y + 1 < sh) countFlatNeighbor(r, g, b, idx + sw * 4);
    }
  }

  if (opaqueCount < 16) return null;

  const semiTransparentRatio = visibleCount > 0 ? semiTransparentCount / visibleCount : 0;
  const grayscaleRatio = grayscaleCount / opaqueCount;
  const darkRatio = darkCount / opaqueCount;
  const brightRatio = brightCount / opaqueCount;
  const midGrayRatio = midGrayCount / opaqueCount;
  const flatRatio = neighborPairs > 0 ? flatPairs / neighborPairs : 0;

  // 1. Pixel art: small canvas with hard alpha edges and bounded color count.
  if (
    Math.max(width, height) <= 128 &&
    semiTransparentRatio < 0.04 &&
    q5.size >= 2 &&
    q5.size <= 256
  ) {
    return { presetId: 'pixel', reasonKey: 'smart.reasonPixel' };
  }

  // 2. Monochrome line art vs shadowed scan vs grayscale photo.
  if (grayscaleRatio >= 0.92 && darkRatio >= 0.015 && (brightRatio >= 0.12 || midGrayRatio >= 0.35)) {
    let minCellBg = 255;
    let maxCellBg = 0;
    let validCells = 0;

    for (const cell of gridLumas) {
      if (cell.length < 8) continue;
      cell.sort((a, b) => a - b);
      // Use top-90th percentile brightness to estimate local paper/background level.
      const bg = cell[Math.min(cell.length - 1, Math.floor(cell.length * 0.9))];
      if (bg < minCellBg) minCellBg = bg;
      if (bg > maxCellBg) maxCellBg = bg;
      validCells++;
    }

    const unevenLighting = validCells >= 6 && maxCellBg - minCellBg > 38;
    if (unevenLighting && maxCellBg >= 145 && (midGrayRatio >= 0.08 || flatRatio >= 0.25)) {
      return {
        presetId: 'bw',
        reasonKey: 'smart.reasonBwShadow',
        patch: { binary_adaptive: true },
      };
    }
    if (brightRatio >= 0.12 && midGrayRatio < 0.22) {
      return { presetId: 'bw', reasonKey: 'smart.reasonBw' };
    }
  }

  // 3. Continuous-tone photograph (or rich grayscale portrait).
  if (
    Math.min(width, height) >= 160 &&
    q5.size >= 260 &&
    q4.size >= 65 &&
    flatRatio < 0.55
  ) {
    return { presetId: 'photo', reasonKey: 'smart.reasonPhoto' };
  }

  // 4. Flat multi-color illustration or poster (keep simple logos/icons on 'default').
  if (
    grayscaleRatio < 0.92 &&
    flatRatio >= 0.55 &&
    q4.size >= 18 &&
    q5.size >= 28
  ) {
    return { presetId: 'poster', reasonKey: 'smart.reasonPoster' };
  }

  return null;
}

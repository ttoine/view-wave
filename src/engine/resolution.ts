import type { ResolutionPreset } from '../types/viewwave';

export interface RenderDimensions {
  width: number;
  height: number;
}

/**
 * Computes internal GPU render buffer dimensions from container CSS size and user preset.
 * Preserves container aspect ratio for fixed presets like 720p and 1080p.
 */
export function computeRenderDimensions(
  containerWidth: number,
  containerHeight: number,
  preset: ResolutionPreset,
  devicePixelRatio = 1
): RenderDimensions {
  const safeW = Math.max(160, Math.round(containerWidth));
  const safeH = Math.max(90, Math.round(containerHeight));
  const aspect = safeW / safeH;

  switch (preset) {
    case '0.5x':
      return {
        width: Math.max(160, Math.round(safeW * 0.5)),
        height: Math.max(90, Math.round(safeH * 0.5)),
      };
    case '0.75x':
      return {
        width: Math.max(240, Math.round(safeW * 0.75)),
        height: Math.max(135, Math.round(safeH * 0.75)),
      };
    case '720p': {
      const h = 720;
      const w = Math.max(320, Math.round(h * aspect));
      return { width: w, height: h };
    }
    case '1080p': {
      const h = 1080;
      const w = Math.max(320, Math.round(h * aspect));
      return { width: w, height: h };
    }
    case '1x':
    default: {
      const dpr = Math.min(2, Math.max(1, devicePixelRatio));
      return {
        width: Math.round(safeW * dpr),
        height: Math.round(safeH * dpr),
      };
    }
  }
}

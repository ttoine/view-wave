import type { ColorPalette, ColorSettings } from '../types/viewwave';

export const BUILTIN_PALETTES: ColorPalette[] = [
  {
    id: 'classic',
    name: 'Classic',
    primary: '#00ff88',
    secondary: '#00d4ff',
    accent: '#ffaa00',
    background: '#050810',
    builtIn: true,
  },
  {
    id: 'neon-cyber',
    name: 'Neon Cyber',
    primary: '#a855f7',
    secondary: '#06b6d4',
    accent: '#f43f5e',
    background: '#070512',
    builtIn: true,
  },
  {
    id: 'sunset-acid',
    name: 'Sunset Acid',
    primary: '#ff5e36',
    secondary: '#ffbe0b',
    accent: '#ff006e',
    background: '#12040b',
    builtIn: true,
  },
  {
    id: 'deep-ocean',
    name: 'Deep Ocean',
    primary: '#38bdf8',
    secondary: '#34d399',
    accent: '#818cf8',
    background: '#020b14',
    builtIn: true,
  },
  {
    id: 'monochrome-ice',
    name: 'Monochrome Ice',
    primary: '#f8fafc',
    secondary: '#94a3b8',
    accent: '#38bdf8',
    background: '#05070a',
    builtIn: true,
  },
];

const PALETTE_STORAGE_KEY = 'view-wave:custom-palettes:v1';

export function isValidPaletteShape(value: unknown): value is ColorPalette {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.name === 'string' &&
    typeof obj.primary === 'string' &&
    typeof obj.secondary === 'string' &&
    typeof obj.accent === 'string' &&
    typeof obj.background === 'string'
  );
}

export function loadCustomPalettes(): ColorPalette[] {
  try {
    const raw = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ColorPalette => isValidPaletteShape(item))
      .map((item) => ({ ...item, builtIn: false }));
  } catch {
    return [];
  }
}

export function saveCustomPalettes(palettes: ColorPalette[]): void {
  try {
    const customOnly = palettes.filter((p) => !p.builtIn);
    localStorage.setItem(PALETTE_STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAllPalettes(): ColorPalette[] {
  return [...BUILTIN_PALETTES, ...loadCustomPalettes()];
}

export const DEFAULT_COLOR_SETTINGS: ColorSettings = {
  paletteId: BUILTIN_PALETTES[1].id,
  primary: BUILTIN_PALETTES[1].primary,
  secondary: BUILTIN_PALETTES[1].secondary,
  accent: BUILTIN_PALETTES[1].accent,
  background: BUILTIN_PALETTES[1].background,
  hueShift: 0,
  saturation: 1,
  brightness: 1,
};

export function hexToRgbNormalized(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [1, 1, 1];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)];
}

/**
 * Applies hue shift (degrees), saturation multiplier, and brightness multiplier to a hex color.
 */
export function transformColorRgb(
  hex: string,
  hueShiftDeg: number,
  saturationMul: number,
  brightnessMul: number
): [number, number, number] {
  const [r, g, b] = hexToRgbNormalized(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const nextH = (((h + hueShiftDeg / 360) % 1) + 1) % 1;
  const nextS = Math.max(0, Math.min(1, s * saturationMul));
  const nextL = Math.max(0, Math.min(1, l * brightnessMul));
  return hslToRgb(nextH, nextS, nextL);
}

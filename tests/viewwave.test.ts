import { describe, expect, it } from 'vitest';
import {
  BeatDetector,
  computeRms,
  downsampleSpectrum,
  downsampleWaveform,
  extractFrequencyBands,
} from '../src/audio/dsp';
import { computeRenderDimensions } from '../src/engine/resolution';
import { BUILTIN_PACKS } from '../src/packs/builtinPacks';
import { exportPackJson, isValidPackShape, parseImportedPackJson } from '../src/packs/packStorage';
import {
  BUILTIN_PALETTES,
  hexToRgbNormalized,
  isValidPaletteShape,
  transformColorRgb,
} from '../src/packs/palettes';

describe('Audio DSP utilities', () => {
  it('computes bounded RMS for silence and full-scale sine', () => {
    expect(computeRms(new Float32Array(64))).toBe(0);
    const fullScale = new Float32Array(64).fill(1);
    expect(computeRms(fullScale)).toBe(1);
  });

  it('downsamples waveforms to target length clamped in [-1, 1]', () => {
    const input = new Float32Array([0.5, -0.5, 2.0, -2.0]);
    const out = downsampleWaveform(input, 4, 1);
    expect(out).toEqual([0.5, -0.5, 1, -1]);
  });

  it('downsamples FFT spectrum into normalized [0, 1] bins and extracts bands', () => {
    const bins = new Uint8Array(512);
    for (let i = 0; i < 64; i++) bins[i] = 255;
    const spec = downsampleSpectrum(bins, 128, 1);
    expect(spec).toHaveLength(128);
    expect(spec[0]).toBeGreaterThan(0.8);

    const bands = extractFrequencyBands(spec);
    expect(bands.subBass).toBeGreaterThan(bands.high);
    expect(bands.overall).toBeGreaterThan(0);
    expect(bands.overall).toBeLessThanOrEqual(1);
  });

  it('detects beats on energy spikes and decays intensity smoothly', () => {
    const detector = new BeatDetector();
    // Feed quiet baseline history
    for (let i = 0; i < 15; i++) {
      detector.update(0.1, i * 30, 0.03);
    }
    const spike = detector.update(0.85, 600, 0.03);
    expect(spike.beat).toBe(true);
    expect(spike.beatIntensity).toBe(1);

    const after = detector.update(0.1, 650, 0.05);
    expect(after.beat).toBe(false);
    expect(after.beatIntensity).toBeLessThan(1);
    expect(after.beatIntensity).toBeGreaterThan(0);
  });
});

describe('Render resolution scaling', () => {
  it('scales dimensions cleanly while preserving aspect ratio for 720p/1080p', () => {
    expect(computeRenderDimensions(1280, 720, '0.5x', 1)).toEqual({ width: 640, height: 360 });
    expect(computeRenderDimensions(1280, 720, '0.75x', 1)).toEqual({ width: 960, height: 540 });
    expect(computeRenderDimensions(1600, 900, '720p', 1)).toEqual({ width: 1280, height: 720 });
    expect(computeRenderDimensions(1600, 900, '1080p', 1)).toEqual({ width: 1920, height: 1080 });
  });
});

describe('Color transformations', () => {
  it('converts hex to normalized RGB and applies hue/saturation/brightness', () => {
    expect(hexToRgbNormalized('#ff0000')).toEqual([1, 0, 0]);
    const desaturated = transformColorRgb('#ff0000', 0, 0, 1);
    expect(desaturated[0]).toBeCloseTo(desaturated[1], 5);
    expect(desaturated[1]).toBeCloseTo(desaturated[2], 5);
  });

  it('validates built-in and custom color palette shapes without Winamp trademark', () => {
    expect(BUILTIN_PALETTES[0].name).toBe('Classic');
    for (const pal of BUILTIN_PALETTES) {
      expect(isValidPaletteShape(pal)).toBe(true);
    }
    expect(isValidPaletteShape({ id: 'bad', name: 'Missing Colors' })).toBe(false);
  });
});

describe('Built-in packs and JSON pack import/export', () => {
  it('provides 4 distinct built-in packs covering both 2D and 3D modes', () => {
    expect(BUILTIN_PACKS).toHaveLength(4);
    const modes = new Set(BUILTIN_PACKS.map((p) => p.mode));
    expect(modes.has('2d')).toBe(true);
    expect(modes.has('3d')).toBe(true);
    for (const pack of BUILTIN_PACKS) {
      expect(isValidPackShape(pack)).toBe(true);
    }
  });

  it('round-trips exported pack JSON and rejects invalid payloads', () => {
    const json = exportPackJson(BUILTIN_PACKS[0]);
    const imported = parseImportedPackJson(json);
    expect(imported.name).toBe(BUILTIN_PACKS[0].name);
    expect(imported.builtIn).toBe(false);
    expect(imported.id).not.toBe(BUILTIN_PACKS[0].id);

    expect(() => parseImportedPackJson('{"bad": true}')).toThrow();
  });
});

export interface FrequencyBands {
  subBass: number;
  bass: number;
  mid: number;
  high: number;
  overall: number;
}

/**
 * Computes root-mean-square amplitude in [0, 1] for a time-domain buffer.
 */
export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 1.4);
}

/**
 * Downsamples a Float32Array time-domain buffer into a fixed number of samples in [-1, 1].
 */
export function downsampleWaveform(
  samples: Float32Array,
  targetLength = 128,
  gain = 1
): number[] {
  const out = new Array<number>(targetLength).fill(0);
  if (samples.length === 0 || targetLength <= 0) return out;

  const step = samples.length / targetLength;
  for (let i = 0; i < targetLength; i++) {
    const idx = Math.min(samples.length - 1, Math.floor(i * step));
    const val = samples[idx] * gain;
    out[i] = Math.max(-1, Math.min(1, val));
  }
  return out;
}

/**
 * Converts byte FFT magnitude bins [0..255] into log-spaced normalized bins [0..1].
 * Log spacing gives bass & low-mid frequencies the visual resolution they deserve.
 */
export function downsampleSpectrum(
  bins: Uint8Array,
  targetLength = 128,
  sensitivity = 1
): number[] {
  const out = new Array<number>(targetLength).fill(0);
  if (bins.length === 0 || targetLength <= 0) return out;

  const maxIndex = bins.length - 1;
  for (let i = 0; i < targetLength; i++) {
    const t0 = i / targetLength;
    const t1 = (i + 1) / targetLength;
    // Exponential frequency mapping from bin 1..maxIndex
    const startIdx = Math.floor(Math.pow(maxIndex, t0)) - 1;
    const endIdx = Math.max(startIdx + 1, Math.floor(Math.pow(maxIndex, t1)));

    let peak = 0;
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, startIdx); j <= Math.min(maxIndex, endIdx); j++) {
      const v = bins[j] / 255;
      if (v > peak) peak = v;
      sum += v;
      count++;
    }
    const avg = count > 0 ? sum / count : 0;
    const blended = avg * 0.65 + peak * 0.35;
    out[i] = Math.min(1, Math.max(0, blended * sensitivity));
  }
  return out;
}

/**
 * Extracts perceptual energy bands from a 128-bin log-spaced spectrum.
 */
export function extractFrequencyBands(spectrum: number[]): FrequencyBands {
  if (spectrum.length === 0) {
    return { subBass: 0, bass: 0, mid: 0, high: 0, overall: 0 };
  }

  const avgSlice = (startRatio: number, endRatio: number): number => {
    const start = Math.floor(spectrum.length * startRatio);
    const end = Math.max(start + 1, Math.floor(spectrum.length * endRatio));
    let sum = 0;
    for (let i = start; i < end && i < spectrum.length; i++) {
      sum += spectrum[i];
    }
    return Math.min(1, sum / (end - start));
  };

  const subBass = avgSlice(0, 0.12);
  const bass = avgSlice(0.12, 0.28);
  const mid = avgSlice(0.28, 0.62);
  const high = avgSlice(0.62, 1.0);
  const overall = Math.min(1, subBass * 0.3 + bass * 0.3 + mid * 0.25 + high * 0.15);

  return { subBass, bass, mid, high, overall };
}

/**
 * Lightweight adaptive beat detector using bass/sub-bass energy history.
 */
export class BeatDetector {
  private history: number[] = [];
  private readonly historySize = 43;
  private lastBeatTime = 0;
  private beatIntervals: number[] = [];
  private intensity = 0;
  private bpm = 120;

  update(
    energy: number,
    nowMs: number,
    deltaSec: number
  ): { beat: boolean; beatIntensity: number; bpmEstimate: number } {
    const avg =
      this.history.length > 0
        ? this.history.reduce((acc, v) => acc + v, 0) / this.history.length
        : 0;

    this.history.push(energy);
    if (this.history.length > this.historySize) {
      this.history.shift();
    }

    const cooldownMs = 210;
    const minEnergyThreshold = 0.16;
    const ratioThreshold = 1.32;

    const isBeat =
      this.history.length >= 10 &&
      energy > minEnergyThreshold &&
      energy > avg * ratioThreshold &&
      nowMs - this.lastBeatTime > cooldownMs;

    if (isBeat) {
      if (this.lastBeatTime > 0) {
        const interval = nowMs - this.lastBeatTime;
        if (interval >= 280 && interval <= 1500) {
          this.beatIntervals.push(interval);
          if (this.beatIntervals.length > 12) {
            this.beatIntervals.shift();
          }
          const avgInterval =
            this.beatIntervals.reduce((a, b) => a + b, 0) / this.beatIntervals.length;
          const rawBpm = 60000 / avgInterval;
          // Fold half/double-time into typical 75..165 DJ range
          let folded = rawBpm;
          while (folded < 75) folded *= 2;
          while (folded > 165) folded /= 2;
          this.bpm = Math.round(folded);
        }
      }
      this.lastBeatTime = nowMs;
      this.intensity = 1;
    } else {
      const decay = Math.exp(-deltaSec * 6.5);
      this.intensity = Math.max(0, this.intensity * decay);
    }

    return {
      beat: isBeat,
      beatIntensity: this.intensity,
      bpmEstimate: this.bpm,
    };
  }

  reset(): void {
    this.history = [];
    this.lastBeatTime = 0;
    this.beatIntervals = [];
    this.intensity = 0;
    this.bpm = 120;
  }
}

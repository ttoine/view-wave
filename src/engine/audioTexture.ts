import * as THREE from 'three';
import type { AudioFrame } from '../types/viewwave';

const WIDTH = 128;
const HEIGHT = 3;

/**
 * Packs stereo waveform (rows 0 & 1) and FFT spectrum (row 2) into a reusable 128x3 RGBA DataTexture.
 */
export class AudioDataTexture {
  readonly data = new Uint8Array(WIDTH * HEIGHT * 4);
  readonly texture: THREE.DataTexture;

  constructor() {
    this.texture = new THREE.DataTexture(
      this.data,
      WIDTH,
      HEIGHT,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.needsUpdate = true;
  }

  update(frame: AudioFrame): void {
    const d = this.data;

    // Row 0: Left wave [-1..1] -> [0..255]
    for (let x = 0; x < WIDTH; x++) {
      const sample = frame.leftWave[x] ?? 0;
      const byte = Math.max(0, Math.min(255, Math.round((sample * 0.5 + 0.5) * 255)));
      const idx = x * 4;
      d[idx] = byte;
      d[idx + 1] = byte;
      d[idx + 2] = byte;
      d[idx + 3] = 255;
    }

    // Row 1: Right wave [-1..1] -> [0..255]
    const row1Offset = WIDTH * 4;
    for (let x = 0; x < WIDTH; x++) {
      const sample = frame.rightWave[x] ?? 0;
      const byte = Math.max(0, Math.min(255, Math.round((sample * 0.5 + 0.5) * 255)));
      const idx = row1Offset + x * 4;
      d[idx] = byte;
      d[idx + 1] = byte;
      d[idx + 2] = byte;
      d[idx + 3] = 255;
    }

    // Row 2: Spectrum [0..1] -> [0..255]
    const row2Offset = WIDTH * 2 * 4;
    for (let x = 0; x < WIDTH; x++) {
      const mag = frame.spectrum[x] ?? 0;
      const byte = Math.max(0, Math.min(255, Math.round(mag * 255)));
      const idx = row2Offset + x * 4;
      d[idx] = byte;
      d[idx + 1] = byte;
      d[idx + 2] = byte;
      d[idx + 3] = 255;
    }

    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

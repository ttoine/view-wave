import * as THREE from 'three';
import { transformColorRgb } from '../packs/palettes';
import type { AudioFrame, ColorSettings, VisualPack } from '../types/viewwave';
import { AudioDataTexture } from './audioTexture';

const FULLSCREEN_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const CROSSFADE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uFromTex;
uniform sampler2D uToTex;
uniform float uMix;

void main() {
  vec4 a = texture2D(uFromTex, vUv);
  vec4 b = texture2D(uToTex, vUv);
  float t = smoothstep(0.0, 1.0, clamp(uMix, 0.0, 1.0));
  gl_FragColor = mix(a, b, t);
}
`;

export interface ShaderCompileResult {
  valid: boolean;
  error: string | null;
}

interface ShaderSlot {
  pack: VisualPack;
  material: THREE.ShaderMaterial;
  uniforms: Record<string, THREE.IUniform>;
  rtA: THREE.WebGLRenderTarget;
  rtB: THREE.WebGLRenderTarget;
  ping: boolean;
}

function createRenderTarget(w: number, h: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    stencilBuffer: false,
  });
}

export class Shader2DRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private quad: THREE.Mesh;
  private audioTex = new AudioDataTexture();

  private width = 640;
  private height = 360;

  private activeSlot: ShaderSlot | null = null;
  private outgoingSlot: ShaderSlot | null = null;
  private transitionStart = 0;
  private transitionDuration = 0;

  private blendScene: THREE.Scene;
  private blendQuad: THREE.Mesh;
  private blendMaterial: THREE.ShaderMaterial;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(1);
    this.renderer.autoClear = false;

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geom = new THREE.PlaneGeometry(2, 2);

    this.scene = new THREE.Scene();
    this.quad = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ color: 0x000000 }));
    this.scene.add(this.quad);

    this.blendScene = new THREE.Scene();
    this.blendMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX_SHADER,
      fragmentShader: CROSSFADE_FRAGMENT_SHADER,
      uniforms: {
        uFromTex: { value: null },
        uToTex: { value: null },
        uMix: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.blendQuad = new THREE.Mesh(geom, this.blendMaterial);
    this.blendScene.add(this.blendQuad);
  }

  getBackendLabel(): string {
    return this.renderer.capabilities.isWebGL2 ? 'WebGL2' : 'WebGL1';
  }

  /**
   * Compiles a fragment shader directly on the WebGL context to surface exact syntax errors
   * before touching the live rendering pipeline.
   */
  validateFragmentShader(fragmentSource: string): ShaderCompileResult {
    const gl = this.renderer.getContext();
    const shader = gl.createShader(gl.FRAGMENT_SHADER);
    if (!shader) {
      return { valid: false, error: 'Unable to allocate WebGL fragment shader.' };
    }
    gl.shaderSource(shader, fragmentSource);
    gl.compileShader(shader);
    const ok = gl.getShaderParameter(shader, gl.COMPILE_STATUS) as boolean;
    const log = ok ? null : gl.getShaderInfoLog(shader) || 'Shader compilation failed.';
    gl.deleteShader(shader);
    return { valid: ok, error: log };
  }

  setSize(width: number, height: number): void {
    const w = Math.max(16, Math.round(width));
    const h = Math.max(16, Math.round(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);

    if (this.activeSlot) {
      this.activeSlot.rtA.setSize(w, h);
      this.activeSlot.rtB.setSize(w, h);
    }
    if (this.outgoingSlot) {
      this.outgoingSlot.rtA.setSize(w, h);
      this.outgoingSlot.rtB.setSize(w, h);
    }
  }

  setPack(pack: VisualPack, transitionMs = 0): ShaderCompileResult {
    const frag = pack.fragmentShader ?? '';
    const check = this.validateFragmentShader(frag);
    if (!check.valid) {
      return check;
    }

    // If updating the exact same pack with zero transition and same shader source, just sync params
    if (
      this.activeSlot &&
      transitionMs <= 0 &&
      this.activeSlot.pack.id === pack.id &&
      this.activeSlot.pack.fragmentShader === frag
    ) {
      this.activeSlot.pack = pack;
      this.syncSlotParams(this.activeSlot, pack);
      return { valid: true, error: null };
    }

    const newSlot = this.createSlot(pack);

    if (transitionMs > 0 && this.activeSlot) {
      this.disposeSlot(this.outgoingSlot);
      this.outgoingSlot = this.activeSlot;
      this.activeSlot = newSlot;
      this.transitionStart = performance.now();
      this.transitionDuration = transitionMs;
    } else {
      this.disposeSlot(this.outgoingSlot);
      this.outgoingSlot = null;
      this.disposeSlot(this.activeSlot);
      this.activeSlot = newSlot;
      this.transitionDuration = 0;
    }

    return { valid: true, error: null };
  }

  updatePackParams(pack: VisualPack): void {
    if (!this.activeSlot) return;
    this.activeSlot.pack = pack;
    this.syncSlotParams(this.activeSlot, pack);
  }

  private createSlot(pack: VisualPack): ShaderSlot {
    const uniforms: Record<string, THREE.IUniform> = {
      uTime: { value: 0 },
      uDelta: { value: 0.016 },
      uResolution: { value: new THREE.Vector2(this.width, this.height) },
      uPrevFrame: { value: null },
      uAudioTex: { value: this.audioTex.texture },
      uSubBass: { value: 0 },
      uBass: { value: 0 },
      uMid: { value: 0 },
      uHigh: { value: 0 },
      uOverall: { value: 0 },
      uBeat: { value: 0 },
      uStereoBalance: { value: 0 },
      uColorPrimary: { value: new THREE.Vector3(0.6, 0.3, 1.0) },
      uColorSecondary: { value: new THREE.Vector3(0.0, 0.8, 0.9) },
      uColorAccent: { value: new THREE.Vector3(1.0, 0.2, 0.5) },
      uColorBg: { value: new THREE.Vector3(0.02, 0.02, 0.05) },
    };

    for (const [key, val] of Object.entries(pack.paramValues)) {
      uniforms[key] = { value: this.toUniformNumber(val) };
    }

    const material = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX_SHADER,
      fragmentShader: pack.fragmentShader ?? '',
      uniforms,
      depthTest: false,
      depthWrite: false,
    });

    return {
      pack,
      material,
      uniforms,
      rtA: createRenderTarget(this.width, this.height),
      rtB: createRenderTarget(this.width, this.height),
      ping: true,
    };
  }

  private toUniformNumber(val: number | boolean | string): number {
    if (typeof val === 'boolean') return val ? 1 : 0;
    if (typeof val === 'number') return val;
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private syncSlotParams(slot: ShaderSlot, pack: VisualPack): void {
    for (const [key, val] of Object.entries(pack.paramValues)) {
      const numeric = this.toUniformNumber(val);
      if (slot.uniforms[key]) {
        slot.uniforms[key].value = numeric;
      } else {
        slot.uniforms[key] = { value: numeric };
      }
    }
  }

  private renderSlotToTarget(
    slot: ShaderSlot,
    timeSec: number,
    deltaSec: number,
    audio: AudioFrame,
    colors: ColorSettings
  ): THREE.WebGLRenderTarget {
    const readTarget = slot.ping ? slot.rtA : slot.rtB;
    const writeTarget = slot.ping ? slot.rtB : slot.rtA;
    slot.ping = !slot.ping;

    const u = slot.uniforms;
    u.uTime.value = timeSec;
    u.uDelta.value = deltaSec;
    (u.uResolution.value as THREE.Vector2).set(this.width, this.height);
    u.uPrevFrame.value = readTarget.texture;
    u.uSubBass.value = audio.subBass;
    u.uBass.value = audio.bass;
    u.uMid.value = audio.mid;
    u.uHigh.value = audio.high;
    u.uOverall.value = audio.overall;
    u.uBeat.value = audio.beatIntensity;
    u.uStereoBalance.value = audio.stereoBalance;

    const c1 = transformColorRgb(colors.primary, colors.hueShift, colors.saturation, colors.brightness);
    const c2 = transformColorRgb(colors.secondary, colors.hueShift, colors.saturation, colors.brightness);
    const c3 = transformColorRgb(colors.accent, colors.hueShift, colors.saturation, colors.brightness);
    const bg = transformColorRgb(colors.background, colors.hueShift, colors.saturation, colors.brightness);

    (u.uColorPrimary.value as THREE.Vector3).set(c1[0], c1[1], c1[2]);
    (u.uColorSecondary.value as THREE.Vector3).set(c2[0], c2[1], c2[2]);
    (u.uColorAccent.value as THREE.Vector3).set(c3[0], c3[1], c3[2]);
    (u.uColorBg.value as THREE.Vector3).set(bg[0], bg[1], bg[2]);

    this.quad.material = slot.material;
    this.renderer.setRenderTarget(writeTarget);
    this.renderer.render(this.scene, this.camera);
    return writeTarget;
  }

  render(timeSec: number, deltaSec: number, audio: AudioFrame, colors: ColorSettings): void {
    if (!this.activeSlot) return;

    this.audioTex.update(audio);
    const activeTarget = this.renderSlotToTarget(this.activeSlot, timeSec, deltaSec, audio, colors);

    if (this.outgoingSlot && this.transitionDuration > 0) {
      const elapsed = performance.now() - this.transitionStart;
      const mix = Math.min(1, elapsed / this.transitionDuration);
      const prevTarget = this.renderSlotToTarget(this.outgoingSlot, timeSec, deltaSec, audio, colors);

      this.blendMaterial.uniforms.uFromTex.value = prevTarget.texture;
      this.blendMaterial.uniforms.uToTex.value = activeTarget.texture;
      this.blendMaterial.uniforms.uMix.value = mix;

      this.renderer.setRenderTarget(null);
      this.renderer.render(this.blendScene, this.camera);

      if (mix >= 1) {
        this.disposeSlot(this.outgoingSlot);
        this.outgoingSlot = null;
        this.transitionDuration = 0;
      }
      return;
    }

    // Blit active render target directly to screen
    this.blendMaterial.uniforms.uFromTex.value = activeTarget.texture;
    this.blendMaterial.uniforms.uToTex.value = activeTarget.texture;
    this.blendMaterial.uniforms.uMix.value = 1;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.blendScene, this.camera);
  }

  private disposeSlot(slot: ShaderSlot | null): void {
    if (!slot) return;
    slot.material.dispose();
    slot.rtA.dispose();
    slot.rtB.dispose();
  }

  dispose(): void {
    this.disposeSlot(this.activeSlot);
    this.disposeSlot(this.outgoingSlot);
    this.activeSlot = null;
    this.outgoingSlot = null;
    this.quad.geometry.dispose();
    this.blendMaterial.dispose();
    this.audioTex.dispose();
    this.renderer.dispose();
  }
}

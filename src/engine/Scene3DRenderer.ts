import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { transformColorRgb } from '../packs/palettes';
import type { AudioFrame, ColorSettings, VisualPack } from '../types/viewwave';

const TERRAIN_COLS = 64;
const TERRAIN_ROWS = 48;

export class Scene3DRenderer {
  private renderer: WebGPURenderer;
  private initialized = false;
  private disposed = false;
  private backendLabel = 'WebGPU (Initializing)';

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private currentSceneId: 'nebula-swarm' | 'cyber-terrain' | null = null;
  private activePack: VisualPack | null = null;

  // Nebula Swarm state
  private swarmPoints: THREE.Points | null = null;
  private swarmBasePositions: Float32Array = new Float32Array(0);
  private swarmBandIndices: Uint16Array = new Uint16Array(0);
  private swarmMaterial: THREE.PointsMaterial | null = null;

  // Cyber Terrain state
  private terrainMesh: THREE.Mesh | null = null;
  private terrainMaterial: THREE.MeshStandardMaterial | null = null;
  private terrainHistory: Float32Array[] = [];
  private monolithMesh: THREE.Mesh | null = null;
  private monolithWire: THREE.LineSegments | null = null;
  private monolithMaterial: THREE.MeshStandardMaterial | null = null;
  private monolithWireMat: THREE.LineBasicMaterial | null = null;
  private ambientLight: THREE.AmbientLight;
  private keyLight: THREE.PointLight;
  private rimLight: THREE.PointLight;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGPURenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x050510, 0.032);
    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 200);

    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    this.keyLight = new THREE.PointLight(0xa855f7, 35, 80);
    this.keyLight.position.set(6, 10, 8);
    this.rimLight = new THREE.PointLight(0x06b6d4, 30, 80);
    this.rimLight.position.set(-8, 6, -6);

    this.scene.add(this.ambientLight, this.keyLight, this.rimLight);
  }

  async init(): Promise<string> {
    if (this.initialized || this.disposed) return this.backendLabel;
    await this.renderer.init();
    if (this.disposed) return this.backendLabel;
    this.initialized = true;
    const isWebGpu = Boolean(
      (this.renderer.backend as unknown as { isWebGPUBackend?: boolean })?.isWebGPUBackend
    );
    this.backendLabel = isWebGpu ? 'WebGPU' : 'WebGL2 (Fallback)';
    return this.backendLabel;
  }

  getBackendLabel(): string {
    return this.backendLabel;
  }

  setSize(width: number, height: number): void {
    const w = Math.max(16, Math.round(width));
    const h = Math.max(16, Math.round(height));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  setPack(pack: VisualPack): void {
    this.activePack = pack;
    const targetId = pack.sceneId ?? 'nebula-swarm';
    const desiredCount = Number(pack.paramValues.particleCount ?? 4000);

    if (
      targetId === 'nebula-swarm' &&
      this.currentSceneId === 'nebula-swarm' &&
      this.swarmBasePositions.length / 3 !== desiredCount
    ) {
      this.clearSceneObjects();
      this.buildNebulaSwarm(desiredCount);
      return;
    }

    if (this.currentSceneId === targetId) return;

    this.clearSceneObjects();
    this.currentSceneId = targetId;
    if (targetId === 'nebula-swarm') {
      this.buildNebulaSwarm(desiredCount);
    } else {
      this.buildCyberTerrain(Boolean(pack.paramValues.wireframe ?? true));
    }
  }

  private clearSceneObjects(): void {
    if (this.swarmPoints) {
      this.scene.remove(this.swarmPoints);
      this.swarmPoints.geometry.dispose();
      this.swarmMaterial?.dispose();
      this.swarmPoints = null;
      this.swarmMaterial = null;
    }
    if (this.terrainMesh) {
      this.scene.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      this.terrainMaterial?.dispose();
      this.terrainMesh = null;
      this.terrainMaterial = null;
    }
    if (this.monolithMesh) {
      this.scene.remove(this.monolithMesh);
      this.monolithMesh.geometry.dispose();
      this.monolithMaterial?.dispose();
      this.monolithMesh = null;
      this.monolithMaterial = null;
    }
    if (this.monolithWire) {
      this.scene.remove(this.monolithWire);
      this.monolithWire.geometry.dispose();
      this.monolithWireMat?.dispose();
      this.monolithWire = null;
      this.monolithWireMat = null;
    }
  }

  private buildNebulaSwarm(count: number): void {
    const safeCount = Math.max(500, Math.min(12000, Math.round(count)));
    const positions = new Float32Array(safeCount * 3);
    const colors = new Float32Array(safeCount * 3);
    this.swarmBasePositions = new Float32Array(safeCount * 3);
    this.swarmBandIndices = new Uint16Array(safeCount);

    for (let i = 0; i < safeCount; i++) {
      const t = i / safeCount;
      const arm = i % 3;
      const angle = t * Math.PI * 16 + (arm * Math.PI * 2) / 3;
      const radius = 0.6 + Math.pow(t, 0.72) * 8.5;
      const y = (Math.sin(t * Math.PI * 6 + arm) * 1.4) + (Math.random() - 0.5) * 0.9;

      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      this.swarmBasePositions[i * 3] = x;
      this.swarmBasePositions[i * 3 + 1] = y;
      this.swarmBasePositions[i * 3 + 2] = z;

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      colors[i * 3] = 1;
      colors[i * 3 + 1] = 1;
      colors[i * 3 + 2] = 1;

      this.swarmBandIndices[i] = Math.floor(t * 127);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.swarmMaterial = new THREE.PointsMaterial({
      size: 0.14,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.swarmPoints = new THREE.Points(geometry, this.swarmMaterial);
    this.scene.add(this.swarmPoints);
  }

  private buildCyberTerrain(wireframe: boolean): void {
    const geom = new THREE.PlaneGeometry(28, 28, TERRAIN_COLS - 1, TERRAIN_ROWS - 1);
    geom.rotateX(-Math.PI / 2);

    this.terrainHistory = Array.from(
      { length: TERRAIN_ROWS },
      () => new Float32Array(TERRAIN_COLS)
    );

    this.terrainMaterial = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x220a3a,
      roughness: 0.35,
      metalness: 0.65,
      wireframe,
    });

    this.terrainMesh = new THREE.Mesh(geom, this.terrainMaterial);
    this.terrainMesh.position.set(0, -2.5, -2);
    this.scene.add(this.terrainMesh);

    const monoGeom = new THREE.IcosahedronGeometry(1.6, 1);
    this.monolithMaterial = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x083344,
      roughness: 0.2,
      metalness: 0.85,
      flatShading: true,
    });
    this.monolithMesh = new THREE.Mesh(monoGeom, this.monolithMaterial);
    this.monolithMesh.position.set(0, 2.4, -3);
    this.scene.add(this.monolithMesh);

    const edgesGeom = new THREE.EdgesGeometry(monoGeom);
    this.monolithWireMat = new THREE.LineBasicMaterial({ color: 0xf43f5e });
    this.monolithWire = new THREE.LineSegments(edgesGeom, this.monolithWireMat);
    this.monolithWire.position.copy(this.monolithMesh.position);
    this.scene.add(this.monolithWire);
  }

  render(timeSec: number, deltaSec: number, audio: AudioFrame, colors: ColorSettings): void {
    if (!this.initialized || this.disposed || !this.activePack) return;

    const c1 = transformColorRgb(colors.primary, colors.hueShift, colors.saturation, colors.brightness);
    const c2 = transformColorRgb(colors.secondary, colors.hueShift, colors.saturation, colors.brightness);
    const c3 = transformColorRgb(colors.accent, colors.hueShift, colors.saturation, colors.brightness);
    const bg = transformColorRgb(colors.background, colors.hueShift, colors.saturation, colors.brightness);

    const bgColor = new THREE.Color(bg[0], bg[1], bg[2]);
    this.scene.background = bgColor;
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(bgColor);
    }

    if (this.currentSceneId === 'nebula-swarm') {
      this.updateNebulaSwarm(timeSec, deltaSec, audio, c1, c2, c3);
    } else if (this.currentSceneId === 'cyber-terrain') {
      this.updateCyberTerrain(timeSec, deltaSec, audio, c1, c2, c3);
    }

    this.renderer.render(this.scene, this.camera);
  }

  private updateNebulaSwarm(
    timeSec: number,
    _deltaSec: number,
    audio: AudioFrame,
    c1: [number, number, number],
    c2: [number, number, number],
    c3: [number, number, number]
  ): void {
    if (!this.swarmPoints || !this.swarmMaterial || !this.activePack) return;

    const p = this.activePack.paramValues;
    const orbitSpeed = Number(p.orbitSpeed ?? 0.7);
    const spread = Number(p.spreadRadius ?? 7.5) / 7.5;
    const beatImpulse = Number(p.beatImpulse ?? 1.2);
    const pointSize = Number(p.pointSize ?? 0.14);

    this.swarmMaterial.size = pointSize * (1 + audio.beatIntensity * 0.45);

    const posAttr = this.swarmPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = this.swarmPoints.geometry.getAttribute('color') as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const colArr = colAttr.array as Float32Array;
    const count = this.swarmBandIndices.length;

    const pulse = 1 + audio.beatIntensity * 0.35 * beatImpulse + audio.subBass * 0.25;
    const spin = timeSec * orbitSpeed * 0.45;

    for (let i = 0; i < count; i++) {
      const bx = this.swarmBasePositions[i * 3] * spread;
      const by = this.swarmBasePositions[i * 3 + 1];
      const bz = this.swarmBasePositions[i * 3 + 2] * spread;

      const bandIdx = this.swarmBandIndices[i];
      const spec = audio.spectrum[bandIdx] ?? 0;
      const wave = audio.leftWave[bandIdx] ?? 0;

      const radial = pulse + spec * 0.55;
      const angleOffset = spin + (i / count) * (audio.mid * 0.8);
      const ca = Math.cos(angleOffset);
      const sa = Math.sin(angleOffset);

      const rx = (bx * ca - bz * sa) * radial + audio.stereoBalance * 1.4;
      const rz = (bx * sa + bz * ca) * radial;
      const ry = by + Math.sin(timeSec * 2 + i * 0.02) * (0.25 + audio.high * 0.9) + wave * 1.1;

      posArr[i * 3] = rx;
      posArr[i * 3 + 1] = ry;
      posArr[i * 3 + 2] = rz;

      const t = i / count;
      const mixBeat = Math.min(1, spec * 0.8 + audio.beatIntensity * 0.4);
      colArr[i * 3] = c1[0] * (1 - t) + c2[0] * t + c3[0] * mixBeat * 0.45;
      colArr[i * 3 + 1] = c1[1] * (1 - t) + c2[1] * t + c3[1] * mixBeat * 0.45;
      colArr[i * 3 + 2] = c1[2] * (1 - t) + c2[2] * t + c3[2] * mixBeat * 0.45;
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;

    const camAngle = timeSec * 0.22 * orbitSpeed;
    this.camera.position.set(
      Math.cos(camAngle) * 14,
      4.5 + Math.sin(timeSec * 0.35) * 2.5,
      Math.sin(camAngle) * 14
    );
    this.camera.lookAt(0, 0, 0);
  }

  private updateCyberTerrain(
    timeSec: number,
    deltaSec: number,
    audio: AudioFrame,
    c1: [number, number, number],
    c2: [number, number, number],
    c3: [number, number, number]
  ): void {
    if (!this.terrainMesh || !this.terrainMaterial || !this.monolithMesh || !this.monolithWire || !this.activePack) {
      return;
    }

    const p = this.activePack.paramValues;
    const scrollSpeed = Number(p.scrollSpeed ?? 1.2);
    const heightScale = Number(p.terrainHeight ?? 3.4);
    const coreScale = Number(p.coreScale ?? 1.3);
    const cameraTilt = Number(p.cameraTilt ?? 0.65);
    const wireframe = Boolean(p.wireframe ?? true);

    this.terrainMaterial.wireframe = wireframe;
    this.terrainMaterial.color.setRGB(c1[0], c1[1], c1[2]);
    this.terrainMaterial.emissive.setRGB(c1[0] * 0.35, c1[1] * 0.35, c1[2] * 0.35);

    this.keyLight.color.setRGB(c1[0], c1[1], c1[2]);
    this.rimLight.color.setRGB(c2[0], c2[1], c2[2]);

    // Shift terrain history rows forward & inject current spectrum at front/back
    for (let r = TERRAIN_ROWS - 1; r > 0; r--) {
      this.terrainHistory[r].set(this.terrainHistory[r - 1]);
    }
    const frontRow = this.terrainHistory[0];
    for (let c = 0; c < TERRAIN_COLS; c++) {
      // Mirror spectrum cleanly across terrain width
      const norm = Math.abs((c / (TERRAIN_COLS - 1)) * 2 - 1);
      const specIdx = Math.min(127, Math.floor(norm * 110));
      frontRow[c] = (audio.spectrum[specIdx] ?? 0) * heightScale;
    }

    const posAttr = this.terrainMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let r = 0; r < TERRAIN_ROWS; r++) {
      const rowData = this.terrainHistory[r];
      for (let c = 0; c < TERRAIN_COLS; c++) {
        const vertIdx = r * TERRAIN_COLS + c;
        const valley = Math.pow(Math.abs((c / (TERRAIN_COLS - 1)) * 2 - 1), 1.4) * 1.2;
        arr[vertIdx * 3 + 1] = rowData[c] * (0.4 + valley);
      }
    }
    posAttr.needsUpdate = true;
    this.terrainMesh.geometry.computeVertexNormals();

    // Update levitating monolith
    const monoScale = coreScale * (1 + audio.beatIntensity * 0.42 + audio.subBass * 0.2);
    this.monolithMesh.scale.setScalar(monoScale);
    this.monolithMesh.rotation.y += deltaSec * (0.6 + scrollSpeed * 0.6 + audio.mid * 1.5);
    this.monolithMesh.rotation.x += deltaSec * (0.25 + audio.high * 0.9);
    this.monolithMesh.position.y = 2.6 + Math.sin(timeSec * 1.8) * 0.35 + audio.bass * 0.6;

    this.monolithWire.scale.setScalar(monoScale * 1.12);
    this.monolithWire.rotation.copy(this.monolithMesh.rotation);
    this.monolithWire.position.copy(this.monolithMesh.position);

    if (this.monolithMaterial && this.monolithWireMat) {
      this.monolithMaterial.color.setRGB(c2[0], c2[1], c2[2]);
      this.monolithMaterial.emissive.setRGB(
        c2[0] * (0.2 + audio.overall * 0.5),
        c2[1] * (0.2 + audio.overall * 0.5),
        c2[2] * (0.2 + audio.overall * 0.5)
      );
      this.monolithWireMat.color.setRGB(c3[0], c3[1], c3[2]);
    }

    const camX = Math.sin(timeSec * 0.35 * cameraTilt) * 4.5 + audio.stereoBalance * 1.8;
    this.camera.position.set(camX, 3.8 + audio.beatIntensity * 0.4, 11.5);
    this.camera.lookAt(0, 1.5, -3);
  }

  dispose(): void {
    this.disposed = true;
    this.clearSceneObjects();
    if (this.initialized) {
      this.renderer.dispose();
    }
  }
}

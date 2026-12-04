export type AudioSourceMode = 'demo' | 'device' | 'system' | 'file';

export type PackMode = '2d' | '3d';

export type PackKind = 'shader-2d' | 'scene-3d';

export interface AudioFrame {
  timestamp: number;
  active: boolean;
  sampleRate: number;
  leftLevel: number;
  rightLevel: number;
  stereoBalance: number;
  subBass: number;
  bass: number;
  mid: number;
  high: number;
  overall: number;
  beat: boolean;
  beatIntensity: number;
  bpmEstimate: number;
  /** 128 normalized samples in [-1, 1] */
  leftWave: number[];
  /** 128 normalized samples in [-1, 1] */
  rightWave: number[];
  /** 128 normalized FFT bins in [0, 1] */
  spectrum: number[];
}

export interface ColorPalette {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  builtIn?: boolean;
}

export interface ColorSettings {
  paletteId: string;
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  hueShift: number;
  saturation: number;
  brightness: number;
}

export type ResolutionPreset = '0.5x' | '0.75x' | '1x' | '720p' | '1080p';

export type FpsCap = 24 | 30 | 60 | 0;

export interface RenderSettings {
  resolution: ResolutionPreset;
  fpsCap: FpsCap;
  transitionMs: number;
  sensitivity: number;
  smoothing: number;
}

export type ParamValue = number | boolean | string;

export interface PackParamDef {
  key: string;
  label: string;
  type: 'range' | 'boolean' | 'select';
  defaultValue: ParamValue;
  min?: number;
  max?: number;
  step?: number;
  options?: { label: string; value: string }[];
  description?: string;
}

export interface VisualPack {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  mode: PackMode;
  kind: PackKind;
  builtIn?: boolean;
  /** Built-in 3D scene identifier when kind === 'scene-3d' */
  sceneId?: 'nebula-swarm' | 'cyber-terrain';
  /** GLSL fragment shader source when kind === 'shader-2d' */
  fragmentShader?: string;
  /** Enables ping-pong previous frame feedback texture (uPrevFrame) for MilkDrop-style trails */
  useFeedback?: boolean;
  paramsSchema: PackParamDef[];
  paramValues: Record<string, ParamValue>;
  createdAt: string;
  updatedAt: string;
}

export interface SyncStatePayload {
  activePack: VisualPack;
  colors: ColorSettings;
  renderSettings: RenderSettings;
}

export type BroadcastMessage =
  | { type: 'AUDIO_FRAME'; payload: AudioFrame }
  | { type: 'STATE_SYNC'; payload: SyncStatePayload }
  | { type: 'APPLY_LIVE_PACK'; payload: { pack: VisualPack; transitionMs: number } }
  | { type: 'REQUEST_SYNC' }
  | { type: 'DISPLAY_PING'; payload: { connected: boolean; backend: string; fps: number } };

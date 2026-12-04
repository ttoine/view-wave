import type { VisualPack } from '../types/viewwave';

export const MILKDROP_WARP_SHADER = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform float uTime;
uniform float uDelta;
uniform vec2 uResolution;
uniform sampler2D uPrevFrame;
uniform sampler2D uAudioTex; // Row 0: Left wave, Row 1: Right wave, Row 2: Spectrum

uniform float uSubBass;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uOverall;
uniform float uBeat;
uniform float uStereoBalance;

uniform vec3 uColorPrimary;
uniform vec3 uColorSecondary;
uniform vec3 uColorAccent;
uniform vec3 uColorBg;

// Pack-specific parameter uniforms
uniform float uWarpSpeed;
uniform float uZoomRate;
uniform float uRotSpeed;
uniform float uTrailDecay;
uniform float uWaveThickness;
uniform float uMirrorMode;

void main() {
  vec2 uv = vUv;
  vec2 p = uv - 0.5;
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 pa = vec2(p.x * aspect, p.y);

  // Optional symmetry mirroring
  if (uMirrorMode > 1.5) {
    uv = abs(uv - 0.5) + 0.5;
  } else if (uMirrorMode > 0.5) {
    uv.x = abs(uv.x - 0.5) + 0.5;
  }

  // MilkDrop-style radial zoom + rotational warp on previous frame
  float r = length(pa);
  float angle = atan(pa.y, pa.x);

  float zoom = 1.0 - (uZoomRate * 0.015 + uBeat * 0.022 + uBass * 0.012);
  float rot = (uRotSpeed * 0.012 + uStereoBalance * 0.015) * (0.5 + r);
  float warp = sin(r * 10.0 - uTime * (1.5 + uWarpSpeed * 2.0)) * 0.004 * (0.3 + uMid);

  float c = cos(rot);
  float s = sin(rot);
  vec2 rotated = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  vec2 prevUv = rotated * zoom + 0.5 + warp * vec2(cos(angle), sin(angle));

  vec3 prev = vec3(0.0);
  if (prevUv.x >= 0.0 && prevUv.x <= 1.0 && prevUv.y >= 0.0 && prevUv.y <= 1.0) {
    // Subtle chromatic dispersion on trails
    vec2 off = normalize(p + 0.0001) * (0.0018 + uHigh * 0.004);
    prev.r = texture2D(uPrevFrame, clamp(prevUv + off, 0.0, 1.0)).r;
    prev.g = texture2D(uPrevFrame, clamp(prevUv, 0.0, 1.0)).g;
    prev.b = texture2D(uPrevFrame, clamp(prevUv - off, 0.0, 1.0)).b;
  }

  vec3 col = mix(uColorBg, prev, clamp(uTrailDecay, 0.5, 0.985));

  // Sample stereo waveform (Left = row 0.16, Right = row 0.5, Spectrum = row 0.83)
  float waveL = texture2D(uAudioTex, vec2(vUv.x, 0.16)).r * 2.0 - 1.0;
  float waveR = texture2D(uAudioTex, vec2(vUv.x, 0.50)).r * 2.0 - 1.0;
  float spec = texture2D(uAudioTex, vec2(abs(vUv.x - 0.5) * 2.0, 0.83)).r;

  float yL = 0.54 + waveL * (0.16 + uBass * 0.12);
  float yR = 0.46 + waveR * (0.16 + uMid * 0.12);

  float thickness = max(0.002, uWaveThickness * 0.008);
  float glowL = thickness / (abs(vUv.y - yL) + thickness * 0.45);
  float glowR = thickness / (abs(vUv.y - yR) + thickness * 0.45);

  col += uColorPrimary * pow(clamp(glowL, 0.0, 2.2), 1.6) * (0.55 + uOverall * 0.8);
  col += uColorSecondary * pow(clamp(glowR, 0.0, 2.2), 1.6) * (0.55 + uOverall * 0.8);

  // Beat-reactive center energy halo + spectrum ring
  float ringRadius = 0.18 + spec * 0.28 + uBeat * 0.08;
  float ringDist = abs(r - ringRadius);
  float ringGlow = (0.005 + uBeat * 0.008) / (ringDist + 0.006);
  col += uColorAccent * ringGlow * (0.25 + uHigh * 0.75);

  gl_FragColor = vec4(clamp(col, 0.0, 1.4), 1.0);
}
`;

export const KALEIDO_TUNNEL_SHADER = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform float uTime;
uniform vec2 uResolution;
uniform sampler2D uAudioTex;

uniform float uSubBass;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uOverall;
uniform float uBeat;

uniform vec3 uColorPrimary;
uniform vec3 uColorSecondary;
uniform vec3 uColorAccent;
uniform vec3 uColorBg;

uniform float uSegments;
uniform float uTunnelSpeed;
uniform float uRingDensity;
uniform float uTwistAmount;
uniform float uGlowIntensity;

void main() {
  vec2 uv = vUv - 0.5;
  uv.x *= uResolution.x / max(1.0, uResolution.y);

  float r = length(uv);
  float angle = atan(uv.y, uv.x);

  // Kaleidoscope angular folding
  float seg = max(3.0, floor(uSegments + 0.5));
  float sector = 6.28318530718 / seg;
  float foldedAngle = mod(angle + uTime * 0.25 * uTwistAmount, sector);
  foldedAngle = abs(foldedAngle - sector * 0.5);

  // Sample spectrum radially
  float spec = texture2D(uAudioTex, vec2(clamp(r * 1.15, 0.0, 1.0), 0.83)).r;
  float wave = texture2D(uAudioTex, vec2(foldedAngle / sector, 0.16)).r * 2.0 - 1.0;

  // Tunnel depth coordinate
  float invR = 0.35 / (r + 0.06);
  float z = invR + uTime * uTunnelSpeed * (1.2 + uBass * 1.6);
  float twist = foldedAngle * seg + z * uTwistAmount * 0.45;

  float rings = sin(z * uRingDensity + spec * 5.0);
  float spokes = cos(twist + wave * 3.0);
  float lattice = abs(rings * spokes);

  float gridLine = smoothstep(0.22, 0.015, lattice);
  float coreGlow = exp(-r * (3.2 - uBeat * 1.1)) * (0.6 + uSubBass * 1.2);

  vec3 col = uColorBg;
  vec3 prism = mix(uColorPrimary, uColorSecondary, 0.5 + 0.5 * sin(z * 0.5 + uTime));
  col += prism * gridLine * (0.45 + uOverall * 1.1) * uGlowIntensity;
  col += uColorAccent * coreGlow * uGlowIntensity;
  col += uColorSecondary * pow(spec, 1.5) * 0.45 / (r + 0.25);

  // Subtle vignette
  col *= smoothstep(1.35, 0.2, r);

  gl_FragColor = vec4(col, 1.0);
}
`;

export const STARTER_CUSTOM_SHADER = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform float uTime;
uniform vec2 uResolution;
uniform sampler2D uAudioTex; // Row 0: Left wave, Row 1: Right wave, Row 2: Spectrum
uniform float uSubBass;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uOverall;
uniform float uBeat;
uniform vec3 uColorPrimary;
uniform vec3 uColorSecondary;
uniform vec3 uColorAccent;
uniform vec3 uColorBg;

void main() {
  vec2 uv = vUv - 0.5;
  uv.x *= uResolution.x / max(1.0, uResolution.y);

  float d = length(uv);
  float a = atan(uv.y, uv.x);

  float spec = texture2D(uAudioTex, vec2(clamp(d * 1.4, 0.0, 1.0), 0.83)).r;
  float wave = texture2D(uAudioTex, vec2(vUv.x, 0.16)).r * 2.0 - 1.0;

  float petals = sin(a * 6.0 + uTime * 1.5) * (0.08 + uMid * 0.12);
  float ring = smoothstep(0.03, 0.0, abs(d - (0.28 + petals + uBeat * 0.08)));

  float waveGlow = 0.012 / (abs(uv.y - wave * (0.22 + uBass * 0.15)) + 0.01);

  vec3 col = uColorBg;
  col += mix(uColorPrimary, uColorSecondary, spec) * ring * 1.4;
  col += uColorAccent * waveGlow * (0.4 + uHigh);
  gl_FragColor = vec4(col, 1.0);
}
`;

const NOW_ISO = '2026-12-03T15:00:00.000Z';

export const BUILTIN_PACKS: VisualPack[] = [
  {
    id: 'milkdrop-warp',
    name: 'MilkDrop Feedback Warp',
    author: 'View Wave',
    version: '1.0.0',
    description:
      'Winamp 5 inspired ping-pong framebuffer advection warp with dual stereo oscilloscope waves and beat pulse rings.',
    mode: '2d',
    kind: 'shader-2d',
    builtIn: true,
    useFeedback: true,
    fragmentShader: MILKDROP_WARP_SHADER,
    paramsSchema: [
      { key: 'uWarpSpeed', label: 'Warp Speed', type: 'range', defaultValue: 0.8, min: 0, max: 2.5, step: 0.05 },
      { key: 'uZoomRate', label: 'Zoom Rate', type: 'range', defaultValue: 0.9, min: -1.5, max: 2.5, step: 0.05 },
      { key: 'uRotSpeed', label: 'Rotation Spin', type: 'range', defaultValue: 0.5, min: -2, max: 2, step: 0.05 },
      { key: 'uTrailDecay', label: 'Trail Persistence', type: 'range', defaultValue: 0.92, min: 0.65, max: 0.98, step: 0.01 },
      { key: 'uWaveThickness', label: 'Wave Thickness', type: 'range', defaultValue: 1.0, min: 0.3, max: 2.5, step: 0.05 },
      {
        key: 'uMirrorMode',
        label: 'Symmetry',
        type: 'select',
        defaultValue: '0',
        options: [
          { label: 'Classic (Off)', value: '0' },
          { label: 'Stereo Mirror', value: '1' },
          { label: 'Quad Kaleido', value: '2' },
        ],
      },
    ],
    paramValues: {
      uWarpSpeed: 0.8,
      uZoomRate: 0.9,
      uRotSpeed: 0.5,
      uTrailDecay: 0.92,
      uWaveThickness: 1.0,
      uMirrorMode: '0',
    },
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
  {
    id: 'kaleido-tunnel',
    name: 'Kaleido Prism Tunnel',
    author: 'View Wave',
    version: '1.0.0',
    description:
      'Hypnotic radial symmetry prism tunnel driven by bass propulsion, spectrum rings, and beat core flashes.',
    mode: '2d',
    kind: 'shader-2d',
    builtIn: true,
    useFeedback: false,
    fragmentShader: KALEIDO_TUNNEL_SHADER,
    paramsSchema: [
      { key: 'uSegments', label: 'Symmetry Folds', type: 'range', defaultValue: 8, min: 3, max: 16, step: 1 },
      { key: 'uTunnelSpeed', label: 'Tunnel Speed', type: 'range', defaultValue: 1.1, min: 0.1, max: 3.5, step: 0.05 },
      { key: 'uRingDensity', label: 'Ring Density', type: 'range', defaultValue: 5.5, min: 1.5, max: 14, step: 0.25 },
      { key: 'uTwistAmount', label: 'Twist', type: 'range', defaultValue: 1.0, min: -2.5, max: 2.5, step: 0.05 },
      { key: 'uGlowIntensity', label: 'Glow', type: 'range', defaultValue: 1.15, min: 0.3, max: 2.2, step: 0.05 },
    ],
    paramValues: {
      uSegments: 8,
      uTunnelSpeed: 1.1,
      uRingDensity: 5.5,
      uTwistAmount: 1.0,
      uGlowIntensity: 1.15,
    },
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
  {
    id: 'nebula-swarm',
    name: 'Nebula Particle Swarm',
    author: 'View Wave',
    version: '1.0.0',
    description:
      '3D GPU particle constellation orbiting in harmonic ribbons, expanding on beat drops and leaning with stereo balance.',
    mode: '3d',
    kind: 'scene-3d',
    sceneId: 'nebula-swarm',
    builtIn: true,
    paramsSchema: [
      { key: 'particleCount', label: 'Particle Count', type: 'range', defaultValue: 4000, min: 1000, max: 9000, step: 500 },
      { key: 'orbitSpeed', label: 'Orbit Speed', type: 'range', defaultValue: 0.7, min: 0, max: 2.5, step: 0.05 },
      { key: 'spreadRadius', label: 'Swarm Radius', type: 'range', defaultValue: 7.5, min: 3, max: 14, step: 0.5 },
      { key: 'beatImpulse', label: 'Beat Expansion', type: 'range', defaultValue: 1.2, min: 0, max: 3, step: 0.1 },
      { key: 'pointSize', label: 'Particle Size', type: 'range', defaultValue: 0.14, min: 0.05, max: 0.35, step: 0.01 },
    ],
    paramValues: {
      particleCount: 4000,
      orbitSpeed: 0.7,
      spreadRadius: 7.5,
      beatImpulse: 1.2,
      pointSize: 0.14,
    },
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
  {
    id: 'cyber-terrain',
    name: 'Cyber Monolith Terrain',
    author: 'View Wave',
    version: '1.0.0',
    description:
      'Real-time 3D scrolling FFT wireframe landscape beneath a levitating beat-reactive geometric monolith.',
    mode: '3d',
    kind: 'scene-3d',
    sceneId: 'cyber-terrain',
    builtIn: true,
    paramsSchema: [
      { key: 'scrollSpeed', label: 'Flight Speed', type: 'range', defaultValue: 1.2, min: 0.1, max: 3.5, step: 0.1 },
      { key: 'terrainHeight', label: 'Peak Height', type: 'range', defaultValue: 3.4, min: 0.5, max: 7.5, step: 0.1 },
      { key: 'coreScale', label: 'Monolith Size', type: 'range', defaultValue: 1.3, min: 0.4, max: 2.8, step: 0.05 },
      { key: 'cameraTilt', label: 'Camera Orbit', type: 'range', defaultValue: 0.65, min: 0, max: 2, step: 0.05 },
      { key: 'wireframe', label: 'Wireframe Grid', type: 'boolean', defaultValue: true },
    ],
    paramValues: {
      scrollSpeed: 1.2,
      terrainHeight: 3.4,
      coreScale: 1.3,
      cameraTilt: 0.65,
      wireframe: true,
    },
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
];

# View Wave — Pack Authoring Guide

A **Pack** in View Wave is a self-contained visual generator (either a **2D GLSL shader** or a **3D Three.js scene**) paired with declarative UI parameters (`paramsSchema`) and default values (`paramValues`).

You can create packs in two ways:
1. **In-Browser (Zero setup):** Use the **Live Shader Studio** tab to write 2D GLSL shaders, save them to your browser library, or export `.viewwave.json` files.
2. **In-Repo (2D or 3D):** Add new built-in packs or custom 3D Three.js scenes directly in TypeScript.

---

## 1. Creating 2D GLSL Shader Packs (Live Shader Studio or JSON)

All 2D shader packs use a fullscreen quad vertex shader (`varying vec2 vUv;` in `[0, 1]`) and run on hardware-accelerated WebGL2.

### Standard Uniforms Injected Automatically

| Uniform | Type | Description |
| :--- | :--- | :--- |
| `uTime` | `float` | Elapsed time in seconds |
| `uDelta` | `float` | Frame delta time in seconds |
| `uResolution` | `vec2` | Internal render buffer width and height in pixels |
| `uAudioTex` | `sampler2D` | `128×3` live audio texture (see layout below) |
| `uPrevFrame` | `sampler2D` | Previous frame texture (active when `useFeedback: true`) |
| `uSubBass` | `float` | Normalized sub-bass energy (`0.0` – `1.0`) |
| `uBass` | `float` | Normalized bass energy (`0.0` – `1.0`) |
| `uMid` | `float` | Normalized midrange energy (`0.0` – `1.0`) |
| `uHigh` | `float` | Normalized treble energy (`0.0` – `1.0`) |
| `uOverall` | `float` | Weighted overall loudness (`0.0` – `1.0`) |
| `uBeat` | `float` | Smooth decaying beat impulse (`1.0` on beat hit → `0.0`) |
| `uStereoBalance` | `float` | Left/Right stereo balance (`-1.0` full left to `+1.0` full right) |
| `uColorPrimary` | `vec3` | Transformed Primary color from Color Studio |
| `uColorSecondary` | `vec3` | Transformed Secondary color from Color Studio |
| `uColorAccent` | `vec3` | Transformed Accent color from Color Studio |
| `uColorBg` | `vec3` | Transformed Background color from Color Studio |

### `uAudioTex` Texture Layout

Sample `uAudioTex` with `texture2D(uAudioTex, vec2(x, y)).r` where `x` is in `[0.0, 1.0]`:

- **`y = 0.16` (Row 0):** Left-channel time-domain waveform. Convert from `[0, 1]` to `[-1, 1]` via `sample * 2.0 - 1.0`.
- **`y = 0.50` (Row 1):** Right-channel time-domain waveform (`sample * 2.0 - 1.0`).
- **`y = 0.83` (Row 2):** Log-spaced 128-bin FFT frequency spectrum (`0.0` low to `1.0` high).

### MilkDrop-Style Feedback (`uPrevFrame`)

Enable **Feedback (`uPrevFrame`)** in the Shader Studio (or `"useFeedback": true` in JSON) to sample the previous rendered frame. Combining warped UVs with `mix(uColorBg, prev, 0.92)` produces classic MilkDrop motion trails and zoom tunnels.

### Minimal 2D Pack Example

```glsl
precision highp float;
varying vec2 vUv;

uniform float uTime, uBass, uBeat;
uniform vec2 uResolution;
uniform sampler2D uAudioTex;
uniform vec3 uColorPrimary, uColorAccent, uColorBg;

void main() {
  vec2 uv = vUv - 0.5;
  uv.x *= uResolution.x / max(1.0, uResolution.y);

  float waveL = texture2D(uAudioTex, vec2(vUv.x, 0.16)).r * 2.0 - 1.0;
  float dist = abs(uv.y - waveL * (0.2 + uBass * 0.25));
  float glow = 0.01 / (dist + 0.008);

  vec3 col = uColorBg + uColorPrimary * glow + uColorAccent * uBeat * 0.25;
  gl_FragColor = vec4(col, 1.0);
}
```

---

## 2. Declarative Parameters (`paramsSchema`)

Every entry in `paramsSchema` automatically renders a control in the UI and injects its value into 2D shaders as a `float` uniform matching `key` (or passes it to 3D scenes via `pack.paramValues[key]`):

```json
{
  "key": "uZoomRate",
  "label": "Zoom Rate",
  "type": "range",
  "defaultValue": 0.9,
  "min": -1.5,
  "max": 2.5,
  "step": 0.05
}
```

Supported parameter types:
- `"range"` — numeric slider (`min`, `max`, `step`)
- `"boolean"` — checkbox toggle (`0.0` or `1.0` in GLSL)
- `"select"` — dropdown (`options: [{ label, value }]`; numeric string values become `float` uniforms in GLSL)

---

## 3. `.viewwave.json` File Format

Exporting any pack creates a portable `.viewwave.json` bundle:

```json
{
  "id": "my-custom-pack",
  "name": "My Custom Pack",
  "author": "Your Name",
  "version": "1.0.0",
  "description": "Stereo waveform plasma shader",
  "mode": "2d",
  "kind": "shader-2d",
  "useFeedback": true,
  "fragmentShader": "precision highp float; ...",
  "paramsSchema": [],
  "paramValues": {},
  "createdAt": "2026-12-03T15:00:00.000Z",
  "updatedAt": "2026-12-03T15:00:00.000Z"
}
```

Users can import `.viewwave.json` files directly using the **Import** button in the Visual Packs panel.

---

## 4. Adding a New Built-in 3D Pack (Three.js WebGPU / WebGL2)

3D packs run via `Scene3DRenderer` (`src/engine/Scene3DRenderer.ts`), powered by Three.js `WebGPURenderer` with automatic WebGL2 fallback:

1. Add a new `sceneId` union option in `src/types/viewwave.ts` (e.g., `'nebula-swarm' | 'cyber-terrain' | 'my-3d-scene'`).
2. Add the build + per-frame update logic in `src/engine/Scene3DRenderer.ts`, reading `audio` (`AudioFrame`) and transformed palette colors (`c1`, `c2`, `c3`, `bg`).
3. Register the pack metadata and `paramsSchema` in `src/packs/builtinPacks.ts`.

# View Wave

**View Wave** is an open-source, real-time **2D & 3D GPU music visualizer** inspired by Winamp 5 / MilkDrop. It runs directly in a modern web browser and is designed for anyone playing music on a laptop, as well as DJs and musicians connecting external audio gear through a stereo audio interface.

---

## How to Start and Use View Wave

### 1. Start the App (First-Time Setup)

You need **Node.js** (which includes `npm`) installed on your computer.

1. Open your terminal and go into the `view-wave` folder:
   ```bash
   cd path/to/view-wave
   ```
2. Install the required packages (only needed once, or after pulling updates):
   ```bash
   npm install
   ```
3. Start the local web server:
   ```bash
   npm run dev
   ```
4. Open the local URL shown in your terminal (typically `http://localhost:5173`) in **Google Chrome** or **Microsoft Edge** (recommended for full system-audio and multi-screen support; 2D/3D visuals and audio interface/file inputs also work in other modern browsers).

---

### 2. Choose Your Music Input (Left Panel → *Stereo Audio Source*)

Click one of the four audio source buttons to start feeding music into the visualizer:

- **Demo Synth** *(easiest way to test)*: Plays a built-in stereo electronic groove (`124 BPM`) so you can test visuals immediately without external music. Click the speaker icon next to the status bar to mute/unmute the synth while keeping visuals running.
- **Audio File**: Pick any `.mp3`, `.wav`, `.ogg`, or `.flac` file from your computer and press play.
- **System / App** *(Chrome & Edge)*: Captures music playing in another browser tab or on your computer. In the browser popup, choose the tab or screen and make sure to check **"Share audio"**. *(Note: Firefox and Safari do not support audio capture via `getDisplayMedia`.)*
- **Audio Interface**: For DJ mixers, controllers, instruments, or microphones:
  1. Plug in your audio interface and make sure your operating system has it set to **2-channel stereo** (44.1 kHz or 48 kHz).
  2. Pick your device in the **Interface / Line-In Device** dropdown (click **Refresh** if you plugged it in after opening the page).
  3. Click **Audio Interface** and grant microphone/audio permission when prompted.
- Use **Input Gain**, **Smoothing**, and watch the **Stereo & Bands** meters (`L`/`R`, `SUB`, `BASS`, `MID`, `HIGH`, `BPM`) to tune how strongly the visuals react.

---

### 3. Display on a Second Screen or Projector

1. Plug in your second monitor or projector.
2. In the right-hand **Display & Performance** panel, click **Detect Screens** (in Chrome/Edge) and select your second display under **Target Monitor** (or leave it on the auto-selected secondary screen).
3. Click **Open Display Window** in the top bar. A clean output window opens for your audience without interrupting your audio capture.
4. **Double-click** anywhere inside the Display Window (or click its **Fullscreen** button) to make it full-screen.
5. *(Optional laptop performance tip)* Click **Pause Preview** on the Control Deck's center stage so your GPU renders only on the Display Window.

---

### 4. Switch Packs, Tune Performance & Colors

- **Visual Packs (Left Panel):** Click any of the 4 built-in packs to crossfade between 2D and 3D worlds, then adjust its sliders/toggles under **Pack Parameters** in the center panel.
- **Performance (Right Panel):** Lower **Resolution** (`0.5x`, `0.75x`, `720p`) or **Frame Rate Cap** (`24`, `30`, `60` FPS) if your laptop fan spins up or frames drop. Adjust **Transition Crossfade** (`0–2000 ms`) to control how smoothly packs blend.
- **Colors & Palettes (Right Panel):** Pick a preset theme (*Classic*, *Neon Cyber*, *Sunset Acid*, *Deep Ocean*, *Monochrome Ice*), customize the 4 color swatches, or tweak **Hue Shift**, **Saturation**, and **Brightness**.

---

### 5. Create & Share Packs (*Live Shader Studio*)

1. Click the **Live Shader Studio** tab in the top bar.
2. Edit the GLSL fragment shader code on the left while watching the low-resource **320×180 (30 FPS) preview** on the right. Syntax errors are highlighted in the status bar without affecting your main Display Window.
3. Click **Apply Live** (or press `Cmd/Ctrl + Enter`) to save your shader and crossfade it straight onto the main stage and Display Window. If no second Display Window is open, click **View Stage** to inspect it full-size.
4. Click **Save to Library** to keep it in your browser, or use the **Export** / **Import** icons in the **Visual Packs** panel to save and share `.viewwave.json` files.

---

## What is View Wave & How It's Built

View Wave is a client-side web application built with **React 19**, **TypeScript**, **Tailwind CSS**, **Vite**, and **Three.js** (`WebGPURenderer` + `WebGLRenderer`). Everything runs locally in your browser with zero backend servers.

### Architecture Overview

1. **Stereo Audio Engine (`src/audio/AudioEngine.ts`, `src/audio/dsp.ts`, `src/components/StereoMeters.tsx`)**
   - Uses the **Web Audio API** (`ChannelSplitterNode(2)` + separate Left, Right, and merged `AnalyserNode`s) to analyze true stereo signals.
   - Hardware inputs disable voice-call processing (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`, `channelCount: { ideal: 2 }`) so music from DJ gear is not distorted or collapsed to mono.
   - Pure DSP utilities compute per-channel RMS, 128-point stereo waveforms, log-spaced 128-bin FFT spectra, 4 frequency bands (`subBass`, `bass`, `mid`, `high`), adaptive beat detection, and BPM estimation.

2. **2D & 3D GPU Rendering + 4 Built-in Packs (`src/engine/`, `src/packs/builtinPacks.ts`)**
   - **2D GLSL Engine (`Shader2DRenderer.ts`):** Hardware-accelerated Three.js `WebGLRenderer` (WebGL2) pipeline with a `128×3` `AudioDataTexture` (`uAudioTex`), ping-pong `WebGLRenderTarget` feedback (`uPrevFrame`), runtime GLSL compile validation, and GPU crossfade blending between shaders.
   - **3D WebGPU Engine (`Scene3DRenderer.ts`):** Powered by Three.js `WebGPURenderer` (`three/webgpu`), which uses native **WebGPU** on supported browsers and automatically falls back to **WebGL2** on other devices.
   - **Unified Stage (`VisualizerStage.tsx`):** Stacks the 2D and 3D canvases, enforces the user's FPS cap and resolution scaling (`resolution.ts`), and smoothly crossfades across 2D↔3D pack switches.
   - **4 Built-in Example Packs:**
     1. **MilkDrop Feedback Warp (`2D`)** — Ping-pong framebuffer advection trails, dual stereo waveform oscilloscope, and beat pulse halo.
     2. **Kaleido Prism Tunnel (`2D`)** — Symmetrical radial prism tunnel driven by bass propulsion and beat transients.
     3. **Nebula Particle Swarm (`3D`)** — Up to 9,000 3D particles reacting to frequency spectrum, stereo balance, and beat shockwaves.
     4. **Cyber Monolith Terrain (`3D`)** — Scrolling 3D FFT wireframe heightmap landscape beneath a levitating reactive icosahedron monolith.

3. **Dual-Screen Sync & Performance Controls (`src/sync/dualScreen.ts`, `src/components/DisplayWindow.tsx`)**
   - Rather than streaming compressed video between windows, the Control Deck streams lightweight analyzed `AudioFrame` snapshots, state updates, and live shader packs over **`BroadcastChannel`**, while the Display Window (`?mode=display`) renders natively on the GPU.
   - Uses the **Window Management API** (`getScreenDetails()`, `requestFullscreen({ screen })`) in Chromium browsers to detect and target external monitors, with clean single-screen / Firefox / Safari fallbacks.

4. **Pack Persistence & Color System (`src/packs/packStorage.ts`, `src/packs/palettes.ts`, `src/components/ShaderStudio.tsx`)**
   - Stores custom packs and parameter overrides in `localStorage` and validates portable `.viewwave.json` imports/exports.
   - Applies unified HSL color transformations (`hueShift`, `saturation`, `brightness`) across both 2D GLSL uniforms and 3D scene materials.

---

## Development & Testing

```bash
# Run unit tests (Vitest)
npm test

# Type-check and build production bundle
npm run build
```

- See [docs/PACK_AUTHORING.md](docs/PACK_AUTHORING.md) for the full guide on writing 2D GLSL shaders, adding 3D Three.js scenes, and sharing `.viewwave.json` packs.

---

## License

Licensed under the [Apache License 2.0](LICENSE).

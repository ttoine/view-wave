import { BookOpen, X } from 'lucide-react';

interface DocsModalProps {
  open: boolean;
  onClose: () => void;
}

export function DocsModal({ open, onClose }: DocsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              View Wave — Quick Guide & Pack Authoring
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5 text-xs leading-relaxed text-zinc-300">
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-white">1. Stereo Audio Inputs</h3>
            <ul className="list-disc pl-5 space-y-1 text-zinc-400">
              <li>
                <strong className="text-zinc-200">Audio Interface / Line-in:</strong> Connect your DJ
                mixer or audio interface, select it in the device dropdown, and click{' '}
                <em>Connect</em>. View Wave disables voice-call processing (echo cancellation,
                AGC, noise suppression) and splits Left/Right channels cleanly. Make sure your OS
                sets the interface to 2-channel stereo.
              </li>
              <li>
                <strong className="text-zinc-200">System / App Audio:</strong> Works in Chrome and
                Edge. In the browser prompt, select your browser tab or screen and check{' '}
                <em>&ldquo;Share audio&rdquo;</em>. (Firefox and Safari do not support system audio
                capture.)
              </li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-white">2. Dual-Screen Performance</h3>
            <p className="text-zinc-400">
              Click <strong className="text-zinc-200">Open Display Window</strong> to launch the
              dedicated rendering output. In Chrome/Edge with a second monitor or projector
              connected, View Wave detects the secondary screen automatically; double-click the
              Display Window (or click Fullscreen) to go full-screen. Toggle{' '}
              <strong className="text-zinc-200">Pause Local Preview</strong> in the Control Deck to
              dedicate 100% of your GPU to the Display Window.
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-white">3. Creating Custom Packs</h3>
            <p className="text-zinc-400">
              Use the <strong className="text-zinc-200">Live Shader Studio</strong> tab to write
              GLSL fragment shaders with a low-resource 320×180 preview, test changes safely, and
              click <strong className="text-zinc-200">Apply Live</strong> to save and crossfade
              straight onto the main display.
            </p>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 font-mono text-[11px] text-cyan-300 space-y-1">
              <div>uniform float uTime, uDelta, uSubBass, uBass, uMid, uHigh, uOverall, uBeat, uStereoBalance;</div>
              <div>uniform vec2 uResolution;</div>
              <div>uniform sampler2D uPrevFrame; // Previous frame when Feedback is enabled</div>
              <div>uniform sampler2D uAudioTex;  // y=0.16 Left wave, y=0.50 Right wave, y=0.83 Spectrum</div>
              <div>uniform vec3 uColorPrimary, uColorSecondary, uColorAccent, uColorBg;</div>
            </div>
            <p className="text-zinc-400">
              You can save any pack to your browser library, export it as a{' '}
              <code className="text-zinc-200">.viewwave.json</code> file, or write TypeScript 3D
              Three.js packs by following <code className="text-zinc-200">docs/PACK_AUTHORING.md</code>{' '}
              in the repository.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

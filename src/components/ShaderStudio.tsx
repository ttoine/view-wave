import { AlertCircle, ArrowRight, CheckCircle2, Code2, Play, RotateCcw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { STARTER_CUSTOM_SHADER } from '../packs/builtinPacks';
import type { AudioFrame, ColorSettings, RenderSettings, VisualPack } from '../types/viewwave';
import { VisualizerStage } from './VisualizerStage';

interface ShaderStudioProps {
  activePack: VisualPack;
  colors: ColorSettings;
  renderSettings: RenderSettings;
  getAudioFrame: () => AudioFrame;
  displayConnected: boolean;
  onApplyLive: (pack: VisualPack) => void;
  onViewStage: () => void;
}

const UNIFORM_SNIPPETS = [
  'uTime',
  'uResolution',
  'uAudioTex',
  'uPrevFrame',
  'uSubBass',
  'uBass',
  'uMid',
  'uHigh',
  'uOverall',
  'uBeat',
  'uStereoBalance',
  'uColorPrimary',
  'uColorSecondary',
  'uColorAccent',
  'uColorBg',
];

export function ShaderStudio({
  activePack,
  colors,
  renderSettings,
  getAudioFrame,
  displayConnected,
  onApplyLive,
  onViewStage,
}: ShaderStudioProps) {
  const getInitialForPack = (pack: VisualPack) => {
    if (pack.kind === 'shader-2d' && pack.fragmentShader) {
      return {
        name: pack.builtIn ? `${pack.name} Remix` : pack.name,
        code: pack.fragmentShader,
        feedback: Boolean(pack.useFeedback),
      };
    }
    return {
      name: 'Custom Glow Shader',
      code: STARTER_CUSTOM_SHADER,
      feedback: false,
    };
  };

  const initial = getInitialForPack(activePack);
  const [packName, setPackName] = useState(initial.name);
  const [shaderCode, setShaderCode] = useState(initial.code);
  const [useFeedback, setUseFeedback] = useState(initial.feedback);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [previewStats, setPreviewStats] = useState({ fps: 0, backend: 'WebGL2' });
  const [appliedNotice, setAppliedNotice] = useState(false);

  // Sync editor whenever user selects another pack from the library
  useEffect(() => {
    const next = getInitialForPack(activePack);
    setPackName(next.name);
    setShaderCode(next.code);
    setUseFeedback(next.feedback);
  }, [activePack.id]);

  const previewPack: VisualPack = useMemo(
    () => ({
      id: activePack.kind === 'shader-2d' ? activePack.id : 'live-shader-draft',
      name: packName.trim() || 'Untitled Shader',
      author: 'Custom Author',
      version: '1.0.0',
      description: 'Live-coded GLSL fragment shader pack.',
      mode: '2d',
      kind: 'shader-2d',
      builtIn: false,
      useFeedback,
      fragmentShader: shaderCode,
      paramsSchema: activePack.kind === 'shader-2d' ? activePack.paramsSchema : [],
      paramValues: activePack.kind === 'shader-2d' ? activePack.paramValues : {},
      createdAt: activePack.createdAt,
      updatedAt: activePack.updatedAt,
    }),
    [activePack, packName, shaderCode, useFeedback]
  );

  // Low-resource preview settings (320x180 @ 30 FPS)
  const previewRenderSettings: RenderSettings = useMemo(
    () => ({
      ...renderSettings,
      fpsCap: 30,
      transitionMs: 0,
    }),
    [renderSettings]
  );

  const handleShaderError = useCallback((err: string | null) => {
    setCompileError(err);
  }, []);

  const handleApplyLive = () => {
    if (compileError) return;
    const now = new Date().toISOString();
    // If currently editing a built-in pack, save as a new custom pack; otherwise update custom pack in place
    const targetId =
      activePack.kind === 'shader-2d' && !activePack.builtIn
        ? activePack.id
        : `custom-${Date.now().toString(36)}`;

    onApplyLive({
      ...previewPack,
      id: targetId,
      builtIn: false,
      createdAt: activePack.builtIn ? now : activePack.createdAt,
      updatedAt: now,
    });

    setAppliedNotice(true);
    window.setTimeout(() => setAppliedNotice(false), 2500);
  };

  const handleResetToTemplate = () => {
    const next = getInitialForPack(activePack);
    setPackName(next.name);
    setShaderCode(next.code);
    setUseFeedback(next.feedback);
  };

  const lineCount = shaderCode.split('\n').length;

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Simplified Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Code2 className="h-4 w-4 text-violet-400" />
          <input
            type="text"
            value={packName}
            onChange={(e) => setPackName(e.target.value)}
            placeholder="Pack Name..."
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-sm font-medium text-zinc-100 focus:border-violet-500 focus:outline-none"
          />
          <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={useFeedback}
              onChange={(e) => setUseFeedback(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-950 accent-violet-500"
            />
            Feedback (`uPrevFrame`)
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetToTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
            title="Reset shader code to current pack"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>

          <button
            type="button"
            disabled={Boolean(compileError)}
            onClick={handleApplyLive}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg shadow-violet-950/50 hover:from-violet-500 hover:to-cyan-500 disabled:opacity-40"
          >
            {appliedNotice ? (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                Applied & Saved!
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Apply Live
              </>
            )}
          </button>

          {appliedNotice && !displayConnected && (
            <button
              type="button"
              onClick={onViewStage}
              className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-950/50 px-2.5 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-900/60"
            >
              View Stage
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Editor + Low-Resource Mini Preview */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Code Editor */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 lg:col-span-8">
          <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/60 px-3 py-1.5 text-[11px] text-zinc-400">
            <span>GLSL Fragment Shader — Cmd/Ctrl+Enter to Apply Live & Save</span>
            <span className="font-mono">{lineCount} lines</span>
          </div>

          <div className="relative flex flex-1 min-h-[280px] overflow-auto font-mono text-xs leading-5">
            <div
              aria-hidden="true"
              className="select-none border-r border-zinc-800/80 bg-zinc-900/40 px-2.5 py-3 text-right text-zinc-600"
            >
              {Array.from({ length: lineCount }, (_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>
            <textarea
              value={shaderCode}
              onChange={(e) => setShaderCode(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyLive();
                } else if (e.key === 'Tab') {
                  e.preventDefault();
                  const target = e.currentTarget;
                  const start = target.selectionStart;
                  const end = target.selectionEnd;
                  const next = `${shaderCode.slice(0, start)}  ${shaderCode.slice(end)}`;
                  setShaderCode(next);
                  requestAnimationFrame(() => {
                    target.selectionStart = start + 2;
                    target.selectionEnd = start + 2;
                  });
                }
              }}
              spellCheck={false}
              className="flex-1 resize-none bg-transparent p-3 text-zinc-100 focus:outline-none"
            />
          </div>

          {/* Compile Status Bar */}
          <div
            className={`flex items-start gap-2 border-t px-3 py-2 text-xs ${
              compileError
                ? 'border-rose-500/40 bg-rose-950/40 text-rose-200'
                : 'border-zinc-800 bg-zinc-900/40 text-emerald-300'
            }`}
          >
            {compileError ? (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed">
                  {compileError}
                </pre>
              </>
            ) : (
              <>
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>Shader compiled cleanly — click Apply Live to update Stage & Display.</span>
              </>
            )}
          </div>
        </div>

        {/* Low-Resource Preview & Uniform Reference */}
        <div className="flex flex-col gap-3 lg:col-span-4">
          <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/60">
            <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-400">
              <span>Low-Resource Preview (320×180)</span>
              <span className="font-mono text-zinc-300">
                {previewStats.fps} FPS · {previewStats.backend}
              </span>
            </div>
            <div className="aspect-video w-full bg-black">
              <VisualizerStage
                pack={previewPack}
                colors={colors}
                renderSettings={previewRenderSettings}
                getAudioFrame={getAudioFrame}
                fixedDimensions={{ width: 320, height: 180 }}
                onStats={setPreviewStats}
                onShaderError={handleShaderError}
                className="h-full w-full"
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto rounded-xl border border-zinc-800 bg-zinc-900/50 p-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Available Uniforms
            </h3>
            <p className="mb-2 text-[11px] text-zinc-400">
              <code>uAudioTex</code> rows: <code className="text-zinc-200">y=0.16</code> Left wave,{' '}
              <code className="text-zinc-200">y=0.50</code> Right wave,{' '}
              <code className="text-zinc-200">y=0.83</code> Spectrum.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {UNIFORM_SNIPPETS.map((u) => (
                <code
                  key={u}
                  className="rounded border border-zinc-700/80 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-cyan-300"
                >
                  {u}
                </code>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

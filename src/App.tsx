import {
  Activity,
  BookOpen,
  Code2,
  Copy,
  Download,
  FileAudio,
  Layers,
  Maximize2,
  Mic,
  Monitor,
  MonitorPlay,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioEngine, type AudioInputDevice } from './audio/AudioEngine';
import { DisplayWindow } from './components/DisplayWindow';
import { DocsModal } from './components/DocsModal';
import { ShaderStudio } from './components/ShaderStudio';
import { StereoMeters } from './components/StereoMeters';
import { VisualizerStage } from './components/VisualizerStage';
import { BUILTIN_PACKS } from './packs/builtinPacks';
import { exportPackJson, loadAllPacks, loadParamOverrides, parseImportedPackJson, saveCustomPacks, saveParamOverrides } from './packs/packStorage';
import { DEFAULT_COLOR_SETTINGS, loadAllPalettes, saveCustomPalettes } from './packs/palettes';
import { createSyncChannel, getAvailableScreens, isWindowManagementSupported, openDisplayPopup, type ScreenInfo } from './sync/dualScreen';
import type {
  AudioFrame,
  AudioSourceMode,
  ColorPalette,
  ColorSettings,
  FpsCap,
  ParamValue,
  RenderSettings,
  ResolutionPreset,
  VisualPack,
} from './types/viewwave';

const EMPTY_FRAME: AudioFrame = {
  timestamp: 0,
  active: false,
  sampleRate: 48000,
  leftLevel: 0,
  rightLevel: 0,
  stereoBalance: 0,
  subBass: 0,
  bass: 0,
  mid: 0,
  high: 0,
  overall: 0,
  beat: false,
  beatIntensity: 0,
  bpmEstimate: 120,
  leftWave: new Array<number>(128).fill(0),
  rightWave: new Array<number>(128).fill(0),
  spectrum: new Array<number>(128).fill(0),
};

export function App() {
  const isDisplayMode = useMemo(
    () => new URLSearchParams(window.location.search).get('mode') === 'display',
    []
  );

  if (isDisplayMode) {
    return <DisplayWindow />;
  }

  return <ControlDeck />;
}

function ControlDeck() {
  const audioEngineRef = useRef<AudioEngine | null>(null);
  const latestAudioRef = useRef<AudioFrame>(EMPTY_FRAME);
  const broadcastRef = useRef<BroadcastChannel | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const packImportRef = useRef<HTMLInputElement | null>(null);
  const paletteNameInputRef = useRef<HTMLInputElement | null>(null);

  const [packs, setPacks] = useState<VisualPack[]>(() => loadAllPacks());
  const [activePackId, setActivePackId] = useState<string>(() => BUILTIN_PACKS[0].id);
  const [transitionTrigger, setTransitionTrigger] = useState(0);

  const [palettes, setPalettes] = useState<ColorPalette[]>(() => loadAllPalettes());
  const [colors, setColors] = useState<ColorSettings>(DEFAULT_COLOR_SETTINGS);
  const [renderSettings, setRenderSettings] = useState<RenderSettings>({
    resolution: '1x',
    fpsCap: 60,
    transitionMs: 900,
    sensitivity: 1.0,
    smoothing: 0.72,
  });

  const [activeTab, setActiveTab] = useState<'stage' | 'studio'>('stage');
  const [previewPaused, setPreviewPaused] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);

  // Audio UI state
  const [audioMode, setAudioMode] = useState<AudioSourceMode>('demo');
  const [audioActive, setAudioActive] = useState(false);
  const [audioStatus, setAudioStatus] = useState('Click Demo Synth or select an input');
  const [audioError, setAudioError] = useState<string | null>(null);
  const [demoMuted, setDemoMuted] = useState(false);
  const [devices, setDevices] = useState<AudioInputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [filePaused, setFilePaused] = useState(false);

  // Dual-screen & stats state
  const [screens, setScreens] = useState<ScreenInfo[]>([]);
  const [targetScreenIdx, setTargetScreenIdx] = useState<number>(0);
  const [displayStatus, setDisplayStatus] = useState<{
    connected: boolean;
    fps: number;
    backend: string;
  }>({ connected: false, fps: 0, backend: '' });
  const [localStats, setLocalStats] = useState({ fps: 0, backend: 'WebGL2' });

  const activePack = useMemo(
    () => packs.find((p) => p.id === activePackId) ?? packs[0],
    [packs, activePackId]
  );

  const latestSyncRef = useRef({ activePack, colors, renderSettings });
  latestSyncRef.current = { activePack, colors, renderSettings };

  // Initialize AudioEngine & BroadcastChannel
  useEffect(() => {
    const engine = new AudioEngine();
    audioEngineRef.current = engine;

    void engine.listInputDevices().then((list) => {
      setDevices(list);
      if (list[0]) setSelectedDeviceId(list[0].deviceId);
    });

    void getAvailableScreens().then((list) => {
      setScreens(list);
      const secondary = list.find((s) => !s.isPrimary);
      setTargetScreenIdx(secondary ? secondary.index : 0);
    });

    let pingTimeout = 0;
    const channel = createSyncChannel((msg) => {
      if (msg.type === 'REQUEST_SYNC') {
        channel?.postMessage({
          type: 'STATE_SYNC',
          payload: latestSyncRef.current,
        });
      } else if (msg.type === 'DISPLAY_PING') {
        setDisplayStatus({
          connected: true,
          fps: msg.payload.fps,
          backend: msg.payload.backend,
        });
        window.clearTimeout(pingTimeout);
        pingTimeout = window.setTimeout(() => {
          setDisplayStatus((prev) => ({ ...prev, connected: false }));
        }, 2500);
      }
    });
    broadcastRef.current = channel;

    return () => {
      window.clearTimeout(pingTimeout);
      channel?.close();
      engine.dispose();
    };
    // Intentionally initialize once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Broadcast state updates whenever pack, colors, or renderSettings change
  useEffect(() => {
    broadcastRef.current?.postMessage({
      type: 'STATE_SYNC',
      payload: {
        activePack,
        colors,
        renderSettings,
      },
    });
  }, [activePack, colors, renderSettings]);

  // Master audio analysis + BroadcastChannel audio frame streaming loop
  useEffect(() => {
    let rafId = 0;
    const pump = () => {
      rafId = requestAnimationFrame(pump);
      const engine = audioEngineRef.current;
      if (!engine) return;
      const frame = engine.sampleFrame(renderSettings.sensitivity, renderSettings.smoothing);
      latestAudioRef.current = frame;
      broadcastRef.current?.postMessage({ type: 'AUDIO_FRAME', payload: frame });
    };
    rafId = requestAnimationFrame(pump);
    return () => cancelAnimationFrame(rafId);
  }, [renderSettings.sensitivity, renderSettings.smoothing]);

  const getAudioFrame = useCallback(() => latestAudioRef.current, []);

  // Audio source handlers
  const handleStartDemo = async () => {
    setAudioError(null);
    try {
      await audioEngineRef.current?.startDemoSynth();
      setAudioMode('demo');
      setAudioActive(true);
      setAudioStatus('Demo Stereo Synth (124 BPM)');
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Failed to start demo synth.');
    }
  };

  const handleToggleDemoMute = () => {
    const next = !demoMuted;
    setDemoMuted(next);
    audioEngineRef.current?.setDemoMuted(next);
  };

  const handleRefreshDevices = async () => {
    const list = (await audioEngineRef.current?.listInputDevices()) ?? [];
    setDevices(list);
    if (list[0] && !list.some((d) => d.deviceId === selectedDeviceId)) {
      setSelectedDeviceId(list[0].deviceId);
    }
  };

  const handleStartDevice = async () => {
    setAudioError(null);
    try {
      const info = await audioEngineRef.current?.startDeviceInput(selectedDeviceId || undefined);
      await handleRefreshDevices();
      setAudioMode('device');
      setAudioActive(true);
      setAudioStatus(
        `${info?.label ?? 'Audio Input'} (${info?.channelCount === 2 ? 'Stereo 2ch' : `${info?.channelCount ?? 1}ch`})`
      );
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Could not access audio input device.');
    }
  };

  const handleStartSystemAudio = async () => {
    setAudioError(null);
    try {
      const info = await audioEngineRef.current?.startSystemAudio();
      setAudioMode('system');
      setAudioActive(true);
      setAudioStatus(`System/App: ${info?.label ?? 'Active'}`);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'System audio capture canceled.');
    }
  };

  const handlePickAudioFile = async (file: File) => {
    setAudioError(null);
    try {
      const info = await audioEngineRef.current?.startAudioFile(file);
      setAudioMode('file');
      setAudioActive(true);
      setFilePaused(false);
      setAudioStatus(`File: ${info?.fileName ?? file.name}`);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Unable to play selected audio file.');
    }
  };

  const handleToggleFilePlayback = () => {
    const el = audioEngineRef.current?.getAudioElement();
    if (!el) return;
    if (el.paused) {
      void el.play();
      setFilePaused(false);
    } else {
      el.pause();
      setFilePaused(true);
    }
  };

  // Pack management
  const selectPack = (packId: string) => {
    if (packId === activePackId) return;
    setActivePackId(packId);
    setTransitionTrigger((n) => n + 1);
  };

  const updateActiveParam = (key: string, value: ParamValue) => {
    setPacks((prev) =>
      prev.map((p) => {
        if (p.id !== activePack.id) return p;
        const nextValues = { ...p.paramValues, [key]: value };
        const overrides = loadParamOverrides();
        overrides[p.id] = nextValues;
        saveParamOverrides(overrides);
        return { ...p, paramValues: nextValues };
      })
    );
  };

  const resetActiveParams = () => {
    const defaults: Record<string, ParamValue> = {};
    for (const def of activePack.paramsSchema) {
      defaults[def.key] = def.defaultValue;
    }
    setPacks((prev) =>
      prev.map((p) => {
        if (p.id !== activePack.id) return p;
        const overrides = loadParamOverrides();
        delete overrides[p.id];
        saveParamOverrides(overrides);
        return { ...p, paramValues: defaults };
      })
    );
  };

  const duplicateActivePack = () => {
    const now = new Date().toISOString();
    const copy: VisualPack = {
      ...activePack,
      id: `custom-${Date.now().toString(36)}`,
      name: `${activePack.name} Copy`,
      builtIn: false,
      createdAt: now,
      updatedAt: now,
    };
    const next = [...packs, copy];
    setPacks(next);
    saveCustomPacks(next);
    setActivePackId(copy.id);
    setTransitionTrigger((n) => n + 1);
  };

  const deleteCustomPack = (packId: string) => {
    const next = packs.filter((p) => p.id !== packId);
    setPacks(next);
    saveCustomPacks(next);
    if (activePackId === packId && next[0]) {
      setActivePackId(next[0].id);
      setTransitionTrigger((n) => n + 1);
    }
  };

  const handleExportPack = () => {
    const json = exportPackJson(activePack);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activePack.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.viewwave.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportPack = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseImportedPackJson(text);
      const next = [...packs, imported];
      setPacks(next);
      saveCustomPacks(next);
      setActivePackId(imported.id);
      setTransitionTrigger((n) => n + 1);
      setAudioError(null);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Failed to import pack.');
    }
  };

  // Live shader editor handler: saves/updates custom pack cleanly and crossfades live
  const handleApplyLiveShader = (livePack: VisualPack) => {
    const nextPacks = packs.some((p) => p.id === livePack.id)
      ? packs.map((p) => (p.id === livePack.id ? livePack : p))
      : [...packs, livePack];

    setPacks(nextPacks);
    saveCustomPacks(nextPacks);
    setActivePackId(livePack.id);
    setTransitionTrigger((n) => n + 1);

    broadcastRef.current?.postMessage({
      type: 'APPLY_LIVE_PACK',
      payload: { pack: livePack, transitionMs: renderSettings.transitionMs },
    });
  };

  const handleOpenDisplayWindow = async () => {
    const res = await openDisplayPopup(targetScreenIdx);
    setScreens(res.screens);
  };

  const handleRefreshScreens = async () => {
    const list = await getAvailableScreens();
    setScreens(list);
    const secondary = list.find((s) => !s.isPrimary);
    if (secondary) setTargetScreenIdx(secondary.index);
  };

  const handleFullscreenLocal = () => {
    if (stageContainerRef.current) {
      void stageContainerRef.current.requestFullscreen();
    }
  };

  // Custom color palette handlers
  const activePalette = useMemo(
    () => palettes.find((p) => p.id === colors.paletteId) ?? null,
    [palettes, colors.paletteId]
  );

  const handleAddPalette = () => {
    const customCount = palettes.filter((p) => !p.builtIn).length;
    const newPalette: ColorPalette = {
      id: `palette-${Date.now().toString(36)}`,
      name: `Custom ${customCount + 1}`,
      primary: colors.primary,
      secondary: colors.secondary,
      accent: colors.accent,
      background: colors.background,
      builtIn: false,
    };
    const next = [...palettes, newPalette];
    setPalettes(next);
    saveCustomPalettes(next);
    setColors((c) => ({ ...c, paletteId: newPalette.id }));
    requestAnimationFrame(() => {
      paletteNameInputRef.current?.focus();
      paletteNameInputRef.current?.select();
    });
  };

  const handleRenamePalette = (paletteId: string, name: string) => {
    const next = palettes.map((p) =>
      p.id === paletteId && !p.builtIn ? { ...p, name } : p
    );
    setPalettes(next);
    saveCustomPalettes(next);
  };

  const handleDeletePalette = (paletteId: string) => {
    const next = palettes.filter((p) => p.id !== paletteId || p.builtIn);
    setPalettes(next);
    saveCustomPalettes(next);
    if (colors.paletteId === paletteId && next[0]) {
      const fallback = next[0];
      setColors((c) => ({
        ...c,
        paletteId: fallback.id,
        primary: fallback.primary,
        secondary: fallback.secondary,
        accent: fallback.accent,
        background: fallback.background,
      }));
    }
  };

  const handleColorSwatchChange = (
    field: 'primary' | 'secondary' | 'accent' | 'background',
    value: string
  ) => {
    if (activePalette && !activePalette.builtIn) {
      const next = palettes.map((p) =>
        p.id === activePalette.id ? { ...p, [field]: value } : p
      );
      setPalettes(next);
      saveCustomPalettes(next);
      setColors((c) => ({ ...c, [field]: value }));
    } else {
      setColors((c) => ({ ...c, paletteId: 'custom', [field]: value }));
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handlePickAudioFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={packImportRef}
        type="file"
        accept=".json,.viewwave.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportPack(f);
          e.target.value = '';
        }}
      />

      {/* Top Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-950/90 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-cyan-500 shadow-md shadow-violet-950/50">
            <Activity className="h-4 w-4 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-white">View Wave</h1>
              <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-mono text-cyan-300">
                {localStats.backend} · {previewPaused ? 'Paused' : `${localStats.fps} FPS`}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Real-Time 2D/3D GPU Music Visualizer · Control Deck
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('stage')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                activeTab === 'stage'
                  ? 'bg-zinc-800 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              Stage & Params
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('studio')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                activeTab === 'studio'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              Live Shader Studio
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleOpenDisplayWindow()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-cyan-600 px-3 py-1.5 text-xs font-semibold text-white shadow-md hover:from-violet-500 hover:to-cyan-500"
          >
            <MonitorPlay className="h-3.5 w-3.5" />
            Open Display Window
          </button>

          <button
            type="button"
            onClick={() => setDocsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Docs
          </button>
        </div>
      </header>

      {/* Main 3-Column Workspace */}
      <main className="grid flex-1 min-h-0 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-12 lg:overflow-hidden">
        {/* LEFT COLUMN: Audio Inputs + Packs */}
        <aside className="flex flex-col gap-3 lg:col-span-3 lg:overflow-y-auto lg:pr-0.5">
          {/* Audio Input Card */}
          <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
                Stereo Audio Source
              </h2>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  audioActive
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {audioActive ? 'LIVE' : 'IDLE'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => void handleStartDemo()}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  audioMode === 'demo' && audioActive
                    ? 'border-violet-500 bg-violet-600/20 text-violet-200'
                    : 'border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Demo Synth
              </button>

              <button
                type="button"
                onClick={() => void handleStartSystemAudio()}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  audioMode === 'system' && audioActive
                    ? 'border-cyan-500 bg-cyan-600/20 text-cyan-200'
                    : 'border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                System / App
              </button>

              <button
                type="button"
                onClick={() => void handleStartDevice()}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  audioMode === 'device' && audioActive
                    ? 'border-emerald-500 bg-emerald-600/20 text-emerald-200'
                    : 'border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
                Audio Interface
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  audioMode === 'file' && audioActive
                    ? 'border-amber-500 bg-amber-600/20 text-amber-200'
                    : 'border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <FileAudio className="h-3.5 w-3.5" />
                Audio File
              </button>
            </div>

            {/* Audio Interface Selector */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Interface / Line-In Device</span>
                <button
                  type="button"
                  onClick={() => void handleRefreshDevices()}
                  className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-200"
                >
                  <RefreshCw className="h-3 w-3" />
                  Refresh
                </button>
              </div>
              <select
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 focus:border-violet-500 focus:outline-none"
              >
                {devices.length === 0 ? (
                  <option value="">Default Audio Input</option>
                ) : (
                  devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Active source controls & status */}
            <div className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/80 px-2.5 py-1.5 text-[11px] text-zinc-300">
              <span className="truncate">{audioStatus}</span>
              {audioMode === 'demo' && audioActive && (
                <button
                  type="button"
                  onClick={handleToggleDemoMute}
                  className="shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  title={demoMuted ? 'Unmute Demo Synth' : 'Mute Demo Synth'}
                >
                  {demoMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
              )}
              {audioMode === 'file' && audioActive && (
                <button
                  type="button"
                  onClick={handleToggleFilePlayback}
                  className="shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  {filePaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                </button>
              )}
            </div>

            {audioError && (
              <p className="rounded-lg border border-rose-500/30 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
                {audioError}
              </p>
            )}

            {/* Gain & Smoothing */}
            <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px]">
              <label className="space-y-1">
                <div className="flex justify-between text-zinc-400">
                  <span>Input Gain</span>
                  <span className="font-mono text-zinc-200">
                    {renderSettings.sensitivity.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={2.5}
                  step={0.05}
                  value={renderSettings.sensitivity}
                  onChange={(e) =>
                    setRenderSettings((s) => ({ ...s, sensitivity: Number(e.target.value) }))
                  }
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="space-y-1">
                <div className="flex justify-between text-zinc-400">
                  <span>Smoothing</span>
                  <span className="font-mono text-zinc-200">
                    {renderSettings.smoothing.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={0.92}
                  step={0.02}
                  value={renderSettings.smoothing}
                  onChange={(e) =>
                    setRenderSettings((s) => ({ ...s, smoothing: Number(e.target.value) }))
                  }
                  className="w-full accent-violet-400"
                />
              </label>
            </div>

            <StereoMeters getAudioFrame={getAudioFrame} />
          </section>

          {/* Visual Packs Library */}
          <section className="flex flex-1 flex-col rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                <Layers className="h-3.5 w-3.5 text-violet-400" />
                Visual Packs ({packs.length})
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => packImportRef.current?.click()}
                  title="Import .viewwave.json Pack"
                  className="rounded-md border border-zinc-800 bg-zinc-950 p-1 text-zinc-300 hover:bg-zinc-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleExportPack}
                  title="Export Active Pack"
                  className="rounded-md border border-zinc-800 bg-zinc-950 p-1 text-zinc-300 hover:bg-zinc-800"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={duplicateActivePack}
                  title="Duplicate / Save Copy"
                  className="rounded-md border border-zinc-800 bg-zinc-950 p-1 text-zinc-300 hover:bg-zinc-800"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5 overflow-y-auto pr-0.5">
              {packs.map((pack) => {
                const selected = pack.id === activePack.id;
                return (
                  <div
                    key={pack.id}
                    className={`group flex items-start justify-between gap-2 rounded-lg border p-2.5 transition cursor-pointer ${
                      selected
                        ? 'border-violet-500/70 bg-violet-950/30'
                        : 'border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700'
                    }`}
                    onClick={() => selectPack(pack.id)}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                            pack.mode === '3d'
                              ? 'bg-cyan-500/20 text-cyan-300'
                              : 'bg-violet-500/20 text-violet-300'
                          }`}
                        >
                          {pack.mode}
                        </span>
                        <span className="truncate text-xs font-semibold text-zinc-100">
                          {pack.name}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-zinc-400">
                        {pack.description}
                      </p>
                    </div>

                    {!pack.builtIn && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCustomPack(pack.id);
                        }}
                        title="Delete custom pack"
                        className="shrink-0 rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </aside>

        {/* CENTER COLUMN: Stage Preview + Params OR Live Shader Studio */}
        <section className="flex min-h-0 flex-col gap-3 lg:col-span-6">
          {activeTab === 'studio' ? (
            <ShaderStudio
              activePack={activePack}
              colors={colors}
              renderSettings={renderSettings}
              getAudioFrame={getAudioFrame}
              displayConnected={displayStatus.connected}
              onApplyLive={handleApplyLiveShader}
              onViewStage={() => setActiveTab('stage')}
            />
          ) : (
            <>
              {/* Stage Preview */}
              <div
                ref={stageContainerRef}
                className="relative flex-1 min-h-[260px] overflow-hidden rounded-xl border border-zinc-800 bg-black"
              >
                {previewPaused ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-400">
                    <Pause className="h-6 w-6 text-zinc-500" />
                    <p className="text-xs">
                      Local preview paused — GPU dedicated to Display Window
                    </p>
                    <button
                      type="button"
                      onClick={() => setPreviewPaused(false)}
                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                    >
                      Resume Preview
                    </button>
                  </div>
                ) : (
                  <VisualizerStage
                    pack={activePack}
                    colors={colors}
                    renderSettings={renderSettings}
                    getAudioFrame={getAudioFrame}
                    transitionTrigger={transitionTrigger}
                    onStats={setLocalStats}
                    className="h-full w-full"
                  />
                )}

                {/* Stage Overlay Controls */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/30 to-transparent p-3">
                  <div className="pointer-events-auto flex items-center gap-2 text-xs">
                    <span className="rounded bg-zinc-900/90 px-2 py-0.5 font-medium text-zinc-100 border border-zinc-700/70">
                      {activePack.name}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-300">
                      {activePack.mode.toUpperCase()}
                    </span>
                  </div>

                  <div className="pointer-events-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewPaused((p) => !p)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900/85 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                    >
                      {previewPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                      {previewPaused ? 'Resume Preview' : 'Pause Preview'}
                    </button>
                    <button
                      type="button"
                      onClick={handleFullscreenLocal}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900/85 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                    >
                      <Maximize2 className="h-3 w-3" />
                      Fullscreen
                    </button>
                  </div>
                </div>
              </div>

              {/* Pack Parameters Panel */}
              <div className="shrink-0 rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                    <Sliders className="h-3.5 w-3.5 text-violet-400" />
                    Pack Parameters — {activePack.name}
                  </h2>
                  <button
                    type="button"
                    onClick={resetActiveParams}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Defaults
                  </button>
                </div>

                {activePack.paramsSchema.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    This custom shader pack has no schema parameters — edit its GLSL code in the
                    Live Shader Studio tab!
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {activePack.paramsSchema.map((param) => {
                      const val = activePack.paramValues[param.key] ?? param.defaultValue;

                      if (param.type === 'boolean') {
                        return (
                          <label
                            key={param.key}
                            className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs cursor-pointer"
                          >
                            <span className="text-zinc-300">{param.label}</span>
                            <input
                              type="checkbox"
                              checked={Boolean(val)}
                              onChange={(e) => updateActiveParam(param.key, e.target.checked)}
                              className="h-4 w-4 accent-violet-500"
                            />
                          </label>
                        );
                      }

                      if (param.type === 'select') {
                        return (
                          <label key={param.key} className="space-y-1 text-xs">
                            <span className="block text-zinc-400">{param.label}</span>
                            <select
                              value={String(val)}
                              onChange={(e) => updateActiveParam(param.key, e.target.value)}
                              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-violet-500 focus:outline-none"
                            >
                              {param.options?.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        );
                      }

                      return (
                        <label key={param.key} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-400">{param.label}</span>
                            <span className="font-mono text-[11px] text-zinc-200">
                              {Number(val).toFixed(param.step && param.step < 1 ? 2 : 0)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={param.min ?? 0}
                            max={param.max ?? 1}
                            step={param.step ?? 0.05}
                            value={Number(val)}
                            onChange={(e) => updateActiveParam(param.key, Number(e.target.value))}
                            className="w-full accent-violet-500"
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {/* RIGHT COLUMN: Dual-Screen, Performance & Color Studio */}
        <aside className="flex flex-col gap-3 lg:col-span-3 lg:overflow-y-auto lg:pl-0.5">
          {/* Display & Performance */}
          <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                <MonitorPlay className="h-3.5 w-3.5 text-cyan-400" />
                Display & Performance
              </h2>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  displayStatus.connected
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {displayStatus.connected ? `2nd Screen ${displayStatus.fps} FPS` : 'Single View'}
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Target Monitor</span>
                {isWindowManagementSupported() && (
                  <button
                    type="button"
                    onClick={() => void handleRefreshScreens()}
                    className="text-cyan-400 hover:underline"
                  >
                    Detect Screens
                  </button>
                )}
              </div>
              <select
                value={targetScreenIdx}
                onChange={(e) => setTargetScreenIdx(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 focus:border-cyan-500 focus:outline-none"
              >
                {screens.map((s) => (
                  <option key={s.index} value={s.index}>
                    {s.label} ({s.availWidth}×{s.availHeight})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1">
                <span className="block text-[11px] text-zinc-400">Resolution</span>
                <select
                  value={renderSettings.resolution}
                  onChange={(e) =>
                    setRenderSettings((s) => ({
                      ...s,
                      resolution: e.target.value as ResolutionPreset,
                    }))
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="0.5x">0.5x (Fast)</option>
                  <option value="0.75x">0.75x (Balanced)</option>
                  <option value="1x">1x (Native)</option>
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p Full HD</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-zinc-400">Frame Rate Cap</span>
                <select
                  value={renderSettings.fpsCap}
                  onChange={(e) =>
                    setRenderSettings((s) => ({
                      ...s,
                      fpsCap: Number(e.target.value) as FpsCap,
                    }))
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 focus:border-cyan-500 focus:outline-none"
                >
                  <option value={24}>24 FPS (Eco)</option>
                  <option value={30}>30 FPS</option>
                  <option value={60}>60 FPS</option>
                  <option value={0}>Unlimited</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <div className="flex justify-between text-[11px] text-zinc-400">
                <span>Transition Crossfade</span>
                <span className="font-mono text-zinc-200">{renderSettings.transitionMs} ms</span>
              </div>
              <input
                type="range"
                min={0}
                max={2000}
                step={100}
                value={renderSettings.transitionMs}
                onChange={(e) =>
                  setRenderSettings((s) => ({ ...s, transitionMs: Number(e.target.value) }))
                }
                className="w-full accent-cyan-400"
              />
            </label>
          </section>

          {/* Color Studio */}
          <section className="flex-1 rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-3 space-y-3">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-200">
              <Palette className="h-3.5 w-3.5 text-rose-400" />
              Colors & Palettes
            </h2>

            <div className="flex flex-wrap gap-1.5">
              {palettes.map((pal) => {
                const active = colors.paletteId === pal.id;
                return (
                  <button
                    key={pal.id}
                    type="button"
                    onClick={() =>
                      setColors((c) => ({
                        ...c,
                        paletteId: pal.id,
                        primary: pal.primary,
                        secondary: pal.secondary,
                        accent: pal.accent,
                        background: pal.background,
                      }))
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition ${
                      active
                        ? 'border-violet-500 bg-violet-600/20 text-white'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{
                        background: `linear-gradient(135deg, ${pal.primary}, ${pal.secondary})`,
                      }}
                    />
                    {pal.name || 'Untitled'}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleAddPalette}
                title="Add custom palette"
                aria-label="Add custom palette"
                className="inline-flex items-center justify-center rounded-lg border border-dashed border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-violet-500 hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {activePalette && !activePalette.builtIn && (
              <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/80 px-2 py-1">
                <Pencil className="h-3 w-3 shrink-0 text-zinc-500" />
                <input
                  ref={paletteNameInputRef}
                  type="text"
                  value={activePalette.name}
                  onChange={(e) => handleRenamePalette(activePalette.id, e.target.value)}
                  placeholder="Palette name..."
                  className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleDeletePalette(activePalette.id)}
                  title="Delete custom palette"
                  aria-label="Delete custom palette"
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              {(
                [
                  ['primary', 'Primary'],
                  ['secondary', 'Secondary'],
                  ['accent', 'Accent'],
                  ['background', 'Background'],
                ] as const
              ).map(([field, label]) => (
                <label
                  key={field}
                  className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5"
                >
                  <span className="text-zinc-300">{label}</span>
                  <input
                    type="color"
                    value={colors[field]}
                    onChange={(e) => handleColorSwatchChange(field, e.target.value)}
                    className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                </label>
              ))}
            </div>

            <div className="space-y-2 text-[11px]">
              <label className="block space-y-1">
                <div className="flex justify-between text-zinc-400">
                  <span>Hue Shift</span>
                  <span className="font-mono text-zinc-200">{colors.hueShift}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={colors.hueShift}
                  onChange={(e) =>
                    setColors((c) => ({ ...c, hueShift: Number(e.target.value) }))
                  }
                  className="w-full accent-rose-400"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-zinc-400">
                  <span>Saturation</span>
                  <span className="font-mono text-zinc-200">
                    {Math.round(colors.saturation * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.8}
                  step={0.05}
                  value={colors.saturation}
                  onChange={(e) =>
                    setColors((c) => ({ ...c, saturation: Number(e.target.value) }))
                  }
                  className="w-full accent-violet-400"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-zinc-400">
                  <span>Brightness</span>
                  <span className="font-mono text-zinc-200">
                    {Math.round(colors.brightness * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={1.7}
                  step={0.05}
                  value={colors.brightness}
                  onChange={(e) =>
                    setColors((c) => ({ ...c, brightness: Number(e.target.value) }))
                  }
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>
          </section>
        </aside>
      </main>

      <DocsModal open={docsOpen} onClose={() => setDocsOpen(false)} />
    </div>
  );
}
export default App;

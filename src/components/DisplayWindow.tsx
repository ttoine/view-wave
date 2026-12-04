import { Maximize2, Minimize2, Radio } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BUILTIN_PACKS } from '../packs/builtinPacks';
import { DEFAULT_COLOR_SETTINGS } from '../packs/palettes';
import { createSyncChannel, enterFullscreenOnScreen } from '../sync/dualScreen';
import type {
  AudioFrame,
  ColorSettings,
  RenderSettings,
  VisualPack,
} from '../types/viewwave';
import { VisualizerStage } from './VisualizerStage';

const EMPTY_AUDIO: AudioFrame = {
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

const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  resolution: '1x',
  fpsCap: 60,
  transitionMs: 900,
  sensitivity: 1.0,
  smoothing: 0.72,
};

export function DisplayWindow() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const audioFrameRef = useRef<AudioFrame>(EMPTY_AUDIO);
  const statsRef = useRef({ fps: 0, backend: 'WebGPU' });
  const currentPackSignatureRef = useRef(
    `${BUILTIN_PACKS[0].id}:${BUILTIN_PACKS[0].updatedAt}`
  );

  const [pack, setPack] = useState<VisualPack>(BUILTIN_PACKS[0]);
  const [colors, setColors] = useState<ColorSettings>(DEFAULT_COLOR_SETTINGS);
  const [renderSettings, setRenderSettings] = useState<RenderSettings>(DEFAULT_RENDER_SETTINGS);
  const [transitionTrigger, setTransitionTrigger] = useState(0);
  const [connected, setConnected] = useState(false);
  const [stats, setStats] = useState({ fps: 0, backend: 'WebGPU' });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);

  const params = new URLSearchParams(window.location.search);
  const screenIndexParam = params.get('screen');
  const preferredScreen = screenIndexParam ? Number(screenIndexParam) : undefined;

  const handleStats = useCallback((nextStats: { fps: number; backend: string }) => {
    statsRef.current = nextStats;
    setStats(nextStats);
  }, []);

  useEffect(() => {
    document.title = 'View Wave — Display Output';

    const channel = createSyncChannel((msg) => {
      if (msg.type === 'AUDIO_FRAME') {
        audioFrameRef.current = msg.payload;
        setConnected(true);
      } else if (msg.type === 'STATE_SYNC') {
        const nextPack = msg.payload.activePack;
        const nextSig = `${nextPack.id}:${nextPack.updatedAt}:${nextPack.fragmentShader ?? ''}`;
        if (nextSig !== currentPackSignatureRef.current) {
          currentPackSignatureRef.current = nextSig;
          setTransitionTrigger((n) => n + 1);
        }
        setPack(nextPack);
        setColors(msg.payload.colors);
        setRenderSettings(msg.payload.renderSettings);
        setConnected(true);
      } else if (msg.type === 'APPLY_LIVE_PACK') {
        const nextPack = msg.payload.pack;
        currentPackSignatureRef.current = `${nextPack.id}:${nextPack.updatedAt}:${nextPack.fragmentShader ?? ''}`;
        setRenderSettings((prev) => ({
          ...prev,
          transitionMs: msg.payload.transitionMs,
        }));
        setPack(nextPack);
        setTransitionTrigger((n) => n + 1);
        setConnected(true);
      }
    });

    channel?.postMessage({ type: 'REQUEST_SYNC' });

    const pingInterval = window.setInterval(() => {
      channel?.postMessage({
        type: 'DISPLAY_PING',
        payload: {
          connected: true,
          backend: statsRef.current.backend,
          fps: statsRef.current.fps,
        },
      });
    }, 1000);

    return () => {
      window.clearInterval(pingInterval);
      channel?.close();
    };
  }, []);

  // Auto-hide HUD after inactivity
  useEffect(() => {
    let timer = window.setTimeout(() => setHudVisible(false), 3200);
    const show = () => {
      setHudVisible(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setHudVisible(false), 3200);
    };
    window.addEventListener('mousemove', show);
    window.addEventListener('keydown', show);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousemove', show);
      window.removeEventListener('keydown', show);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await enterFullscreenOnScreen(containerRef.current, preferredScreen);
    }
  };

  const getAudioFrame = useCallback(() => audioFrameRef.current, []);

  return (
    <div
      ref={containerRef}
      className="relative h-screen w-screen overflow-hidden bg-black select-none"
      onDoubleClick={() => void toggleFullscreen()}
    >
      <VisualizerStage
        pack={pack}
        colors={colors}
        renderSettings={renderSettings}
        getAudioFrame={getAudioFrame}
        transitionTrigger={transitionTrigger}
        onStats={handleStats}
        className="h-full w-full"
      />

      {/* Minimal Auto-Hiding HUD */}
      <div
        className={`pointer-events-none fixed inset-x-0 top-0 flex items-center justify-between p-4 transition-opacity duration-300 ${
          hudVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-zinc-700/70 bg-zinc-950/80 px-3.5 py-1.5 text-xs text-zinc-200 backdrop-blur-md">
          <Radio
            className={`h-3.5 w-3.5 ${connected ? 'text-emerald-400' : 'text-amber-400'}`}
          />
          <span className="font-semibold">View Wave Display</span>
          <span className="text-zinc-500">·</span>
          <span className="text-zinc-300">{pack.name}</span>
          <span className="text-zinc-500">·</span>
          <span className="font-mono text-zinc-400">
            {stats.fps} FPS · {stats.backend}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-zinc-700/70 bg-zinc-950/80 px-3.5 py-1.5 text-xs font-medium text-zinc-100 backdrop-blur-md hover:bg-zinc-800"
        >
          {isFullscreen ? (
            <>
              <Minimize2 className="h-3.5 w-3.5" />
              Exit Fullscreen
            </>
          ) : (
            <>
              <Maximize2 className="h-3.5 w-3.5" />
              Fullscreen (or Double-Click)
            </>
          )}
        </button>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Scene3DRenderer } from '../engine/Scene3DRenderer';
import { Shader2DRenderer } from '../engine/Shader2DRenderer';
import { computeRenderDimensions } from '../engine/resolution';
import type {
  AudioFrame,
  ColorSettings,
  RenderSettings,
  VisualPack,
} from '../types/viewwave';

interface VisualizerStageProps {
  pack: VisualPack;
  colors: ColorSettings;
  renderSettings: RenderSettings;
  /** Mutable ref or getter providing the latest AudioFrame without triggering React re-renders */
  getAudioFrame: () => AudioFrame;
  /** Incremented whenever a live shader or pack transition is explicitly triggered */
  transitionTrigger?: number;
  /** Optional explicit override width/height (used for low-resource editor mini-preview) */
  fixedDimensions?: { width: number; height: number };
  onStats?: (stats: { fps: number; backend: string }) => void;
  onShaderError?: (error: string | null) => void;
  className?: string;
}

export function VisualizerStage({
  pack,
  colors,
  renderSettings,
  getAudioFrame,
  transitionTrigger = 0,
  fixedDimensions,
  onStats,
  onShaderError,
  className = '',
}: VisualizerStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);

  const shaderRendererRef = useRef<Shader2DRenderer | null>(null);
  const sceneRendererRef = useRef<Scene3DRenderer | null>(null);
  const [backend3d, setBackend3d] = useState<string>('WebGPU');

  const latestPropsRef = useRef({
    pack,
    colors,
    renderSettings,
    getAudioFrame,
    onStats,
  });
  latestPropsRef.current = { pack, colors, renderSettings, getAudioFrame, onStats };

  // Track active 2D vs 3D opacity for smooth cross-mode transitions
  const activeMode = pack.mode;

  // Initialize GPU renderers once on mount
  useEffect(() => {
    const c2d = canvas2dRef.current;
    const c3d = canvas3dRef.current;
    if (!c2d || !c3d) return;

    const r2d = new Shader2DRenderer(c2d);
    const r3d = new Scene3DRenderer(c3d);
    shaderRendererRef.current = r2d;
    sceneRendererRef.current = r3d;

    let cancelled = false;
    void r3d.init().then((label) => {
      if (!cancelled) {
        setBackend3d(label);
      }
    });

    return () => {
      cancelled = true;
      r2d.dispose();
      r3d.dispose();
      shaderRendererRef.current = null;
      sceneRendererRef.current = null;
    };
  }, []);

  // Resize observer to adjust internal GPU resolution
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSizes = () => {
      const dims = fixedDimensions
        ? fixedDimensions
        : computeRenderDimensions(
            container.clientWidth,
            container.clientHeight,
            renderSettings.resolution,
            window.devicePixelRatio || 1
          );
      shaderRendererRef.current?.setSize(dims.width, dims.height);
      sceneRendererRef.current?.setSize(dims.width, dims.height);
    };

    updateSizes();
    const ro = new ResizeObserver(updateSizes);
    ro.observe(container);
    return () => ro.disconnect();
  }, [renderSettings.resolution, fixedDimensions]);

  // Sync pack changes & trigger GPU transitions
  useEffect(() => {
    if (pack.kind === 'shader-2d' && shaderRendererRef.current) {
      const transitionMs = transitionTrigger > 0 ? renderSettings.transitionMs : 0;
      const result = shaderRendererRef.current.setPack(pack, transitionMs);
      onShaderError?.(result.error);
    } else if (pack.kind === 'scene-3d' && sceneRendererRef.current) {
      sceneRendererRef.current.setPack(pack);
      onShaderError?.(null);
    }
  }, [pack, transitionTrigger, renderSettings.transitionMs, onShaderError]);

  // Fast parameter sync without recompile
  useEffect(() => {
    if (pack.kind === 'shader-2d') {
      shaderRendererRef.current?.updatePackParams(pack);
    } else {
      sceneRendererRef.current?.setPack(pack);
    }
  }, [pack]);

  // Animation loop with configurable FPS limiter
  useEffect(() => {
    let rafId = 0;
    const startTime = performance.now();
    let lastRenderTime = startTime;
    let fpsFrames = 0;
    let fpsTimer = startTime;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);

      const {
        pack: curPack,
        colors: curColors,
        renderSettings: curSettings,
        getAudioFrame: readAudio,
        onStats: reportStats,
      } = latestPropsRef.current;

      const cap = curSettings.fpsCap;
      if (cap > 0) {
        const minInterval = 1000 / cap;
        if (now - lastRenderTime < minInterval - 1) {
          return;
        }
      }

      const deltaSec = Math.min(0.1, Math.max(0.001, (now - lastRenderTime) / 1000));
      lastRenderTime = now;
      const elapsedSec = (now - startTime) / 1000;
      const audio = readAudio();

      if (curPack.kind === 'shader-2d') {
        shaderRendererRef.current?.render(elapsedSec, deltaSec, audio, curColors);
      } else {
        sceneRendererRef.current?.render(elapsedSec, deltaSec, audio, curColors);
      }

      fpsFrames++;
      if (now - fpsTimer >= 600) {
        const measuredFps = Math.round((fpsFrames * 1000) / (now - fpsTimer));
        const backend =
          curPack.kind === 'shader-2d'
            ? shaderRendererRef.current?.getBackendLabel() ?? 'WebGL2'
            : backend3d;
        reportStats?.({ fps: measuredFps, backend });
        fpsFrames = 0;
        fpsTimer = now;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [backend3d]);

  const fadeMs = Math.max(150, renderSettings.transitionMs);

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden bg-black ${className}`}
    >
      <canvas
        ref={canvas2dRef}
        className="absolute inset-0 h-full w-full block transition-opacity ease-in-out"
        style={{
          opacity: activeMode === '2d' ? 1 : 0,
          transitionDuration: `${fadeMs}ms`,
          pointerEvents: activeMode === '2d' ? 'auto' : 'none',
        }}
      />
      <canvas
        ref={canvas3dRef}
        className="absolute inset-0 h-full w-full block transition-opacity ease-in-out"
        style={{
          opacity: activeMode === '3d' ? 1 : 0,
          transitionDuration: `${fadeMs}ms`,
          pointerEvents: activeMode === '3d' ? 'auto' : 'none',
        }}
      />
    </div>
  );
}

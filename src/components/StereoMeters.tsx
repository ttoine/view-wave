import { useEffect, useRef } from 'react';
import type { AudioFrame } from '../types/viewwave';

interface StereoMetersProps {
  getAudioFrame: () => AudioFrame;
}

export function StereoMeters({ getAudioFrame }: StereoMetersProps) {
  const leftBarRef = useRef<HTMLDivElement | null>(null);
  const rightBarRef = useRef<HTMLDivElement | null>(null);
  const subBarRef = useRef<HTMLDivElement | null>(null);
  const bassBarRef = useRef<HTMLDivElement | null>(null);
  const midBarRef = useRef<HTMLDivElement | null>(null);
  const highBarRef = useRef<HTMLDivElement | null>(null);
  const beatDotRef = useRef<HTMLSpanElement | null>(null);
  const bpmRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    const update = () => {
      rafId = requestAnimationFrame(update);
      const f = getAudioFrame();

      if (leftBarRef.current) leftBarRef.current.style.width = `${Math.round(f.leftLevel * 100)}%`;
      if (rightBarRef.current) rightBarRef.current.style.width = `${Math.round(f.rightLevel * 100)}%`;
      if (subBarRef.current) subBarRef.current.style.height = `${Math.round(f.subBass * 100)}%`;
      if (bassBarRef.current) bassBarRef.current.style.height = `${Math.round(f.bass * 100)}%`;
      if (midBarRef.current) midBarRef.current.style.height = `${Math.round(f.mid * 100)}%`;
      if (highBarRef.current) highBarRef.current.style.height = `${Math.round(f.high * 100)}%`;

      if (beatDotRef.current) {
        const scale = 1 + f.beatIntensity * 0.45;
        beatDotRef.current.style.transform = `scale(${scale})`;
        beatDotRef.current.style.opacity = `${0.25 + f.beatIntensity * 0.75}`;
      }
      if (bpmRef.current) {
        bpmRef.current.textContent = f.active ? `${f.bpmEstimate} BPM` : '-- BPM';
      }
    };
    rafId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(rafId);
  }, [getAudioFrame]);

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5 space-y-2.5">
      <div className="flex items-center justify-between text-[11px] text-zinc-400">
        <span className="font-medium uppercase tracking-wider text-zinc-400">Stereo & Bands</span>
        <div className="flex items-center gap-1.5">
          <span
            ref={beatDotRef}
            className="inline-block h-2 w-2 rounded-full bg-rose-500 transition-transform duration-75"
          />
          <span ref={bpmRef} className="font-mono text-zinc-300">
            -- BPM
          </span>
        </div>
      </div>

      {/* Stereo L / R VU bars */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
          <span className="w-3">L</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-900">
            <div
              ref={leftBarRef}
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-rose-500 transition-[width] duration-75"
              style={{ width: '0%' }}
            />
          </div>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
          <span className="w-3">R</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-900">
            <div
              ref={rightBarRef}
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-rose-500 transition-[width] duration-75"
              style={{ width: '0%' }}
            />
          </div>
        </div>
      </div>

      {/* 4-Band Vertical Energy Bars */}
      <div className="grid grid-cols-4 gap-1.5 pt-1">
        {[
          { label: 'SUB', ref: subBarRef, color: 'bg-violet-500' },
          { label: 'BASS', ref: bassBarRef, color: 'bg-cyan-400' },
          { label: 'MID', ref: midBarRef, color: 'bg-emerald-400' },
          { label: 'HIGH', ref: highBarRef, color: 'bg-amber-400' },
        ].map((band) => (
          <div key={band.label} className="flex flex-col items-center gap-1">
            <div className="flex h-10 w-full items-end overflow-hidden rounded bg-zinc-900 p-0.5">
              <div
                ref={band.ref}
                className={`w-full rounded-sm ${band.color} transition-[height] duration-75`}
                style={{ height: '0%' }}
              />
            </div>
            <span className="text-[9px] font-mono text-zinc-500">{band.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

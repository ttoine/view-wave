import type { AudioFrame, AudioSourceMode } from '../types/viewwave';
import {
  BeatDetector,
  computeRms,
  downsampleSpectrum,
  downsampleWaveform,
  extractFrequencyBands,
} from './dsp';

export interface AudioInputDevice {
  deviceId: string;
  label: string;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private leftAnalyser: AnalyserNode | null = null;
  private rightAnalyser: AnalyserNode | null = null;
  private mergedAnalyser: AnalyserNode | null = null;
  private monitorGain: GainNode | null = null;

  private activeStream: MediaStream | null = null;
  private activeSourceNode: AudioNode | null = null;
  private audioElement: HTMLAudioElement | null = null;
  private fileUrl: string | null = null;
  private demoTimer: number | null = null;
  private demoOscNodes: AudioNode[] = [];

  private leftTimeData = new Float32Array(1024);
  private rightTimeData = new Float32Array(1024);
  private freqData = new Uint8Array(1024);

  private beatDetector = new BeatDetector();
  private lastSampleTime = performance.now();
  private mode: AudioSourceMode = 'demo';
  private active = false;
  private demoMuted = false;

  async listInputDevices(): Promise<AudioInputDevice[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Audio Input ${idx + 1}`,
      }));
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.splitter = this.ctx.createChannelSplitter(2);
      this.leftAnalyser = this.ctx.createAnalyser();
      this.rightAnalyser = this.ctx.createAnalyser();
      this.mergedAnalyser = this.ctx.createAnalyser();
      this.monitorGain = this.ctx.createGain();
      this.monitorGain.gain.value = this.demoMuted ? 0 : 0.35;

      for (const analyser of [this.leftAnalyser, this.rightAnalyser, this.mergedAnalyser]) {
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.72;
      }

      this.leftTimeData = new Float32Array(this.leftAnalyser.fftSize);
      this.rightTimeData = new Float32Array(this.rightAnalyser.fftSize);
      this.freqData = new Uint8Array(this.mergedAnalyser.frequencyBinCount);

      this.splitter.connect(this.leftAnalyser, 0);
      this.splitter.connect(this.rightAnalyser, 1);
      this.monitorGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  async startDemoSynth(): Promise<void> {
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    this.mode = 'demo';
    this.active = true;
    this.beatDetector.reset();

    const master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(this.splitter!);
    master.connect(this.mergedAnalyser!);
    master.connect(this.monitorGain!);
    this.monitorGain!.gain.value = this.demoMuted ? 0 : 0.32;
    this.demoOscNodes.push(master);

    // Stereo ambient groove synthesizer (124 BPM)
    let step = 0;
    const notes = [55, 55, 65.41, 73.42, 82.41, 73.42, 98.0, 110.0];

    const triggerStep = () => {
      if (!this.active || this.mode !== 'demo' || !this.ctx) return;
      const now = this.ctx.currentTime;

      // Four-on-the-floor kick
      if (step % 4 === 0) {
        const kickOsc = this.ctx.createOscillator();
        const kickGain = this.ctx.createGain();
        kickOsc.type = 'sine';
        kickOsc.frequency.setValueAtTime(140, now);
        kickOsc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        kickGain.gain.setValueAtTime(0.95, now);
        kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        kickOsc.connect(kickGain);
        kickGain.connect(master);
        kickOsc.start(now);
        kickOsc.stop(now + 0.3);
      }

      // Stereo panned synth arpeggio
      const freq = notes[step % notes.length] * (step % 16 >= 12 ? 2 : 1);
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();
      const pan = this.ctx.createStereoPanner();

      osc.type = step % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(600 + ((step * 310) % 2400), now);
      filter.Q.value = 4.5;

      pan.pan.setValueAtTime(Math.sin(step * 0.65) * 0.75, now);

      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.32, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      osc.connect(filter);
      filter.connect(env);
      env.connect(pan);
      pan.connect(master);
      osc.start(now);
      osc.stop(now + 0.24);

      // Hi-hat burst on off-beats
      if (step % 2 === 1) {
        const hatOsc = this.ctx.createOscillator();
        const hatFilter = this.ctx.createBiquadFilter();
        const hatGain = this.ctx.createGain();
        const hatPan = this.ctx.createStereoPanner();
        hatOsc.type = 'square';
        hatOsc.frequency.setValueAtTime(5200 + (step % 3) * 900, now);
        hatFilter.type = 'highpass';
        hatFilter.frequency.value = 4500;
        hatPan.pan.value = step % 4 === 1 ? -0.45 : 0.45;
        hatGain.gain.setValueAtTime(0.14, now);
        hatGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        hatOsc.connect(hatFilter);
        hatFilter.connect(hatGain);
        hatGain.connect(hatPan);
        hatPan.connect(master);
        hatOsc.start(now);
        hatOsc.stop(now + 0.07);
      }

      step++;
    };

    triggerStep();
    this.demoTimer = window.setInterval(triggerStep, 121);
  }

  async startDeviceInput(deviceId?: string): Promise<{ channelCount: number; label: string }> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Browser does not support microphone/audio interface capture.');
    }
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    };

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: false,
    });

    this.activeStream = stream;
    const track = stream.getAudioTracks()[0];
    const settings = track?.getSettings?.() ?? {};

    const source = ctx.createMediaStreamSource(stream);
    // Do NOT connect hardware input to ctx.destination to avoid acoustic feedback.
    source.connect(this.splitter!);
    source.connect(this.mergedAnalyser!);

    this.activeSourceNode = source;
    this.mode = 'device';
    this.active = true;
    this.beatDetector.reset();

    track?.addEventListener('ended', () => {
      this.active = false;
    });

    return {
      channelCount: settings.channelCount ?? 2,
      label: track?.label || 'Audio Input',
    };
  }

  async startSystemAudio(): Promise<{ label: string }> {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('System/App audio capture requires Chrome or Edge.');
    }
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // Chromium requires video: true on getDisplayMedia; we immediately stop the video track.
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        // Hint Chromium to surface system audio option where OS allows it
        systemAudio: 'include',
      } as MediaTrackConstraints,
    });

    stream.getVideoTracks().forEach((t) => t.stop());
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error(
        'No audio track was shared. In Chrome/Edge, select a tab/screen and check "Share audio". (Firefox & Safari do not support system audio capture.)'
      );
    }

    this.activeStream = stream;
    const source = ctx.createMediaStreamSource(stream);
    source.connect(this.splitter!);
    source.connect(this.mergedAnalyser!);

    this.activeSourceNode = source;
    this.mode = 'system';
    this.active = true;
    this.beatDetector.reset();

    audioTracks[0].addEventListener('ended', () => {
      this.active = false;
    });

    return { label: audioTracks[0].label || 'System / App Audio' };
  }

  async startAudioFile(file: File): Promise<{ fileName: string; audioElement: HTMLAudioElement }> {
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const url = URL.createObjectURL(file);
    this.fileUrl = url;
    const audio = new Audio(url);
    audio.crossOrigin = 'anonymous';
    audio.loop = true;
    this.audioElement = audio;

    const source = ctx.createMediaElementSource(audio);
    source.connect(this.splitter!);
    source.connect(this.mergedAnalyser!);
    source.connect(ctx.destination);

    this.activeSourceNode = source;
    this.mode = 'file';
    this.active = true;
    this.beatDetector.reset();

    await audio.play();
    return { fileName: file.name, audioElement: audio };
  }

  setDemoMuted(muted: boolean): void {
    this.demoMuted = muted;
    if (this.monitorGain && this.mode === 'demo') {
      this.monitorGain.gain.value = muted ? 0 : 0.32;
    }
  }

  getAudioElement(): HTMLAudioElement | null {
    return this.audioElement;
  }

  getMode(): AudioSourceMode {
    return this.mode;
  }

  isActive(): boolean {
    return this.active;
  }

  stopCurrentSource(): void {
    this.active = false;
    if (this.demoTimer !== null) {
      window.clearInterval(this.demoTimer);
      this.demoTimer = null;
    }
    this.demoOscNodes.forEach((node) => {
      try {
        node.disconnect();
      } catch {
        // Ignore disconnect errors during cleanup
      }
    });
    this.demoOscNodes = [];

    if (this.activeSourceNode) {
      try {
        this.activeSourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.activeSourceNode = null;
    }

    if (this.activeStream) {
      this.activeStream.getTracks().forEach((t) => t.stop());
      this.activeStream = null;
    }

    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement = null;
    }
    if (this.fileUrl) {
      URL.revokeObjectURL(this.fileUrl);
      this.fileUrl = null;
    }
  }

  sampleFrame(sensitivity = 1.0, smoothing = 0.72): AudioFrame {
    const now = performance.now();
    const dt = Math.max(0.001, (now - this.lastSampleTime) / 1000);
    this.lastSampleTime = now;

    if (
      !this.active ||
      !this.ctx ||
      !this.leftAnalyser ||
      !this.rightAnalyser ||
      !this.mergedAnalyser
    ) {
      return {
        timestamp: now,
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
    }

    const clampedSmoothing = Math.max(0.05, Math.min(0.95, smoothing));
    this.mergedAnalyser.smoothingTimeConstant = clampedSmoothing;
    this.leftAnalyser.smoothingTimeConstant = clampedSmoothing;
    this.rightAnalyser.smoothingTimeConstant = clampedSmoothing;

    this.leftAnalyser.getFloatTimeDomainData(this.leftTimeData);
    this.rightAnalyser.getFloatTimeDomainData(this.rightTimeData);
    this.mergedAnalyser.getByteFrequencyData(this.freqData);

    const leftLevel = Math.min(1, computeRms(this.leftTimeData) * sensitivity);
    const rightLevel = Math.min(1, computeRms(this.rightTimeData) * sensitivity);
    const denom = leftLevel + rightLevel;
    const stereoBalance = denom > 0.001 ? (rightLevel - leftLevel) / denom : 0;

    const leftWave = downsampleWaveform(this.leftTimeData, 128, sensitivity);
    const rightWave = downsampleWaveform(this.rightTimeData, 128, sensitivity);
    const spectrum = downsampleSpectrum(this.freqData, 128, sensitivity);
    const bands = extractFrequencyBands(spectrum);

    const beatEnergy = bands.subBass * 0.6 + bands.bass * 0.4;
    const beatInfo = this.beatDetector.update(beatEnergy, now, dt);

    return {
      timestamp: now,
      active: true,
      sampleRate: this.ctx.sampleRate,
      leftLevel,
      rightLevel,
      stereoBalance,
      subBass: bands.subBass,
      bass: bands.bass,
      mid: bands.mid,
      high: bands.high,
      overall: bands.overall,
      beat: beatInfo.beat,
      beatIntensity: beatInfo.beatIntensity,
      bpmEstimate: beatInfo.bpmEstimate,
      leftWave,
      rightWave,
      spectrum,
    };
  }

  dispose(): void {
    this.stopCurrentSource();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

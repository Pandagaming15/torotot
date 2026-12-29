import {
  createBreathNoiseBuffer,
  createReedSaturationCurve,
  expApproach,
  rampTo,
} from './AudioEnvelope';
import { SOUND_PROFILE_EXTRAS, SOUND_PROFILE_MAP } from './SoundProfiles';
import {
  TOROTOT_WORKLET_CODE,
  TOROTOT_WORKLET_NAME,
} from './TorototPhysicalWorklet';
import {
  TrumpetSoundFont,
  freqToMidi,
  type SoundFontStatus,
} from './TrumpetSoundFont';
import type {
  AudioEngineMode,
  SoundProfileId,
  SoundProfileSpec,
} from '../types/torotot';

export interface TorototAudioState {
  isBlowing: boolean;
  intensity: number; // 0..1 smoothed envelope level for visual sync
  currentPitchHz: number;
  blowingDuration: number;
}

interface PhysicalWorkletParams {
  duty: number;
  raspAmount: number;
  breathNoise: number;
  tubeFeedback: number;
  drive: number;
  highpassHz: number;
  peak1Hz: number;
  peak1Gain: number;
  peak2Hz: number;
  peak2Gain: number;
  lowpassHz: number;
}

const PHYSICAL_TUNING: Record<SoundProfileId, PhysicalWorkletParams> = {
  classic: {
    duty: 0.22,
    raspAmount: 0.48,
    breathNoise: 0.36,
    tubeFeedback: 0.46,
    drive: 3.1,
    highpassHz: 330,
    peak1Hz: 1180,
    peak1Gain: 6.5,
    peak2Hz: 2220,
    peak2Gain: 5.8,
    lowpassHz: 5100,
  },
  high: {
    duty: 0.18,
    raspAmount: 0.4,
    breathNoise: 0.34,
    tubeFeedback: 0.42,
    drive: 3.25,
    highpassHz: 460,
    peak1Hz: 1520,
    peak1Gain: 6.2,
    peak2Hz: 2780,
    peak2Gain: 6.0,
    lowpassHz: 6200,
  },
  low: {
    duty: 0.27,
    raspAmount: 0.56,
    breathNoise: 0.38,
    tubeFeedback: 0.5,
    drive: 3.4,
    highpassHz: 220,
    peak1Hz: 840,
    peak1Gain: 7.0,
    peak2Hz: 1620,
    peak2Gain: 5.6,
    lowpassHz: 4100,
  },
  festive: {
    duty: 0.21,
    raspAmount: 0.52,
    breathNoise: 0.4,
    tubeFeedback: 0.45,
    drive: 3.2,
    highpassHz: 360,
    peak1Hz: 1320,
    peak1Gain: 6.6,
    peak2Hz: 2420,
    peak2Gain: 6.0,
    lowpassHz: 5500,
  },
};

interface FallbackSynthNodes {
  kind: 'fallback';
  mainOsc: OscillatorNode;
  subOsc: OscillatorNode;
  buzzOsc: OscillatorNode;
  buzzVca: GainNode;
  envGain: GainNode;
  lowpass: BiquadFilterNode;
  releaseTimer: number | null;
}

interface SoundFontVoiceNodes {
  kind: 'soundfont';
  source: AudioBufferSourceNode;
  sampleMidi: number;
  lfoOsc: OscillatorNode;
  driftOsc: OscillatorNode;
  breathSource: AudioBufferSourceNode;
  breathGain: GainNode;
  lowpass: BiquadFilterNode;
  envGain: GainNode;
  releaseTimer: number | null;
}

type ActiveTransientVoice = FallbackSynthNodes | SoundFontVoiceNodes;

/**
 * Physical-modeling Filipino Plastic Torotot Web Audio Engine.
 *
 * Primary ('synth') mode runs a real-time AudioWorkletProcessor simulating a
 * slapping Mylar diaphragm membrane coupled to a flared hollow conical plastic
 * horn waveguide (100% procedural, zero uploads, zero network needed).
 *
 * Optional ('soundfont') mode plays the FluidR3_GM Trumpet SoundFont.
 */
export class TorototAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private timeDomainData: Float32Array<ArrayBuffer> | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Persistent AudioWorklet physical-model graph
  private workletNode: AudioWorkletNode | null = null;
  private workletHighpass: BiquadFilterNode | null = null;
  private workletPeak1: BiquadFilterNode | null = null;
  private workletPeak2: BiquadFilterNode | null = null;
  private workletLowpass: BiquadFilterNode | null = null;
  private workletLoadPromise: Promise<boolean> | null = null;
  private workletFailed = false;
  private workletBlobUrl: string | null = null;

  private periodicWaveCache = new Map<SoundProfileId, PeriodicWave>();
  private curveCache = new Map<SoundProfileId, Float32Array<ArrayBuffer>>();
  private readonly soundFont = new TrumpetSoundFont();

  private activeTransient: ActiveTransientVoice | null = null;
  private engineMode: AudioEngineMode = 'synth';
  private profileId: SoundProfileId = 'classic';
  private volume = 0.8;
  private pitchSemitones = 0;
  private muted = false;
  private isBlowing = false;
  private blowStartPerf = 0;
  private lastIntensity = 0;
  private disposed = false;

  public onSoundFontStatus(cb: (status: SoundFontStatus) => void): () => void {
    return this.soundFont.onStatusChange(cb);
  }

  public getSoundFontStatus(): SoundFontStatus {
    return this.soundFont.getStatus();
  }

  public preload(): void {
    const ctx = this.ensureContext(false);
    if (!ctx) return;
    void this.ensureWorklet(ctx);
    if (this.engineMode === 'soundfont') {
      void this.soundFont.load(ctx);
    }
  }

  private ensureContext(shouldResume = true): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 14;
      compressor.ratio.value = 6.5;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.09;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : this.volume * 0.72;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.55;

      compressor.connect(masterGain);
      masterGain.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.compressor = compressor;
      this.masterGain = masterGain;
      this.analyser = analyser;
      this.timeDomainData = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      this.noiseBuffer = createBreathNoiseBuffer(ctx);

      void this.ensureWorklet(ctx);
    }

    if (shouldResume && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Browser may require direct gesture
      });
    }

    return this.ctx;
  }

  private ensureWorklet(ctx: AudioContext): Promise<boolean> {
    if (this.workletNode) return Promise.resolve(true);
    if (this.workletFailed) return Promise.resolve(false);
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
      this.workletFailed = true;
      return Promise.resolve(false);
    }
    if (this.workletLoadPromise) return this.workletLoadPromise;

    this.workletLoadPromise = (async () => {
      try {
        const blob = new Blob([TOROTOT_WORKLET_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        this.workletBlobUrl = url;
        await ctx.audioWorklet.addModule(url);
        if (this.disposed || !this.compressor) return false;

        const node = new AudioWorkletNode(ctx, TOROTOT_WORKLET_NAME, {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        });

        // Plastic conical bell radiation EQ bank
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.Q.value = 0.85;

        const peak1 = ctx.createBiquadFilter();
        peak1.type = 'peaking';
        peak1.Q.value = 2.1;

        const peak2 = ctx.createBiquadFilter();
        peak2.type = 'peaking';
        peak2.Q.value = 2.4;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = 1.1;

        node.connect(hp);
        hp.connect(peak1);
        peak1.connect(peak2);
        peak2.connect(lp);
        lp.connect(this.compressor);

        this.workletNode = node;
        this.workletHighpass = hp;
        this.workletPeak1 = peak1;
        this.workletPeak2 = peak2;
        this.workletLowpass = lp;

        this.applyWorkletProfileParams(ctx);

        // If user is already holding the blow button when worklet finishes compiling, engage smoothly
        if (this.isBlowing && this.engineMode === 'synth') {
          this.stopTransientImmediate();
          this.triggerWorkletBlow(ctx);
        }

        return true;
      } catch (err) {
        console.warn('AudioWorklet unavailable; using standard synth fallback.', err);
        this.workletFailed = true;
        return false;
      }
    })();

    return this.workletLoadPromise;
  }

  private applyWorkletProfileParams(ctx: AudioContext): void {
    const node = this.workletNode;
    if (!node) return;
    const now = ctx.currentTime;
    const profile = SOUND_PROFILE_MAP[this.profileId];
    const extra = SOUND_PROFILE_EXTRAS[this.profileId];
    const tune = PHYSICAL_TUNING[this.profileId];
    const freq = this.computeTargetFreq(profile);

    node.parameters.get('frequency')?.setTargetAtTime(freq, now, 0.02);
    node.parameters.get('duty')?.setTargetAtTime(tune.duty, now, 0.025);
    node.parameters.get('raspAmount')?.setTargetAtTime(tune.raspAmount, now, 0.025);
    node.parameters.get('breathNoise')?.setTargetAtTime(tune.breathNoise, now, 0.025);
    node.parameters.get('tubeFeedback')?.setTargetAtTime(tune.tubeFeedback, now, 0.025);
    node.parameters.get('rapidPulseHz')?.setValueAtTime(extra.rapidPulseHz, now);
    node.parameters.get('drive')?.setTargetAtTime(tune.drive, now, 0.025);

    this.workletHighpass?.frequency.setTargetAtTime(tune.highpassHz, now, 0.025);
    if (this.workletPeak1) {
      this.workletPeak1.frequency.setTargetAtTime(tune.peak1Hz, now, 0.025);
      this.workletPeak1.gain.setTargetAtTime(tune.peak1Gain, now, 0.025);
    }
    if (this.workletPeak2) {
      this.workletPeak2.frequency.setTargetAtTime(tune.peak2Hz, now, 0.025);
      this.workletPeak2.gain.setTargetAtTime(tune.peak2Gain, now, 0.025);
    }
    this.workletLowpass?.frequency.setTargetAtTime(tune.lowpassHz, now, 0.025);
  }

  private triggerWorkletBlow(ctx: AudioContext): void {
    const node = this.workletNode;
    if (!node) return;
    this.applyWorkletProfileParams(ctx);
    const pressureParam = node.parameters.get('pressure');
    if (!pressureParam) return;
    const now = ctx.currentTime;
    pressureParam.cancelScheduledValues(now);
    pressureParam.setValueAtTime(pressureParam.value, now);
    // Cheek-pressure attack overshoot causes the real "PRRREET!" upward chirp
    pressureParam.linearRampToValueAtTime(1.26, now + 0.024);
    pressureParam.exponentialRampToValueAtTime(0.96, now + 0.14);
  }

  private releaseWorkletBlow(ctx: AudioContext): void {
    const pressureParam = this.workletNode?.parameters.get('pressure');
    if (!pressureParam) return;
    const now = ctx.currentTime;
    const rel = SOUND_PROFILE_MAP[this.profileId].releaseTime;
    pressureParam.cancelScheduledValues(now);
    pressureParam.setValueAtTime(pressureParam.value, now);
    // Smooth fall to 0 produces natural dying pitch droop & Mylar sputter!
    pressureParam.linearRampToValueAtTime(0.0, now + rel);
  }

  private computeTargetFreq(profile: SoundProfileSpec): number {
    return profile.baseFrequency * Math.pow(2, this.pitchSemitones / 12);
  }

  private getPeriodicWave(ctx: AudioContext, profile: SoundProfileSpec): PeriodicWave {
    const cached = this.periodicWaveCache.get(profile.id);
    if (cached) return cached;
    const imag = new Float32Array(profile.harmonics.length);
    const real = new Float32Array(profile.harmonics.length);
    for (let i = 1; i < profile.harmonics.length; i++) {
      const amp = profile.harmonics[i];
      real[i] = amp * Math.sin(i * 0.65);
      imag[i] = amp * Math.cos(i * 0.65);
    }
    const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    this.periodicWaveCache.set(profile.id, wave);
    return wave;
  }

  private getSaturationCurve(profile: SoundProfileSpec): Float32Array<ArrayBuffer> {
    const cached = this.curveCache.get(profile.id);
    if (cached) return cached;
    const curve = createReedSaturationCurve(profile.drive);
    this.curveCache.set(profile.id, curve);
    return curve;
  }

  public setEngineMode(mode: AudioEngineMode): void {
    this.engineMode = mode;
    if (mode === 'soundfont') {
      const ctx = this.ensureContext(false);
      if (ctx) void this.soundFont.load(ctx);
    } else if (this.ctx) {
      void this.ensureWorklet(this.ctx);
    }
  }

  public setProfile(profileId: SoundProfileId): void {
    this.profileId = profileId;
    if (!this.ctx) return;

    this.applyWorkletProfileParams(this.ctx);

    const profile = SOUND_PROFILE_MAP[profileId];
    const baseFreq = this.computeTargetFreq(profile);

    if (this.engineMode === 'soundfont' && this.soundFont.getStatus() === 'ready') {
      void this.soundFont.decodeMidi(this.ctx, freqToMidi(baseFreq));
    }

    if (this.activeTransient?.kind === 'soundfont') {
      const targetMidi = freqToMidi(baseFreq);
      const rate = Math.pow(2, (targetMidi - this.activeTransient.sampleMidi) / 12);
      this.activeTransient.source.playbackRate.setTargetAtTime(rate, this.ctx.currentTime, 0.04);
    } else if (this.activeTransient?.kind === 'fallback') {
      this.activeTransient.mainOsc.setPeriodicWave(this.getPeriodicWave(this.ctx, profile));
      this.activeTransient.mainOsc.frequency.setTargetAtTime(baseFreq, this.ctx.currentTime, 0.03);
      this.activeTransient.subOsc.frequency.setTargetAtTime(
        baseFreq * profile.detuneRatio,
        this.ctx.currentTime,
        0.03
      );
    }
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx) {
      expApproach(
        this.masterGain.gain,
        this.muted ? 0 : this.volume * 0.72,
        this.ctx.currentTime,
        0.025
      );
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      expApproach(
        this.masterGain.gain,
        this.muted ? 0 : this.volume * 0.72,
        this.ctx.currentTime,
        0.02
      );
    }
  }

  public setPitchSemitones(semitones: number): void {
    this.pitchSemitones = Math.max(-7, Math.min(7, semitones));
    if (!this.ctx) return;

    const profile = SOUND_PROFILE_MAP[this.profileId];
    const baseFreq = this.computeTargetFreq(profile);

    this.workletNode?.parameters
      .get('frequency')
      ?.setTargetAtTime(baseFreq, this.ctx.currentTime, 0.02);

    if (this.engineMode === 'soundfont' && this.soundFont.getStatus() === 'ready') {
      void this.soundFont.decodeMidi(this.ctx, freqToMidi(baseFreq));
    }

    if (this.activeTransient?.kind === 'soundfont') {
      const targetMidi = freqToMidi(baseFreq);
      const rate = Math.pow(2, (targetMidi - this.activeTransient.sampleMidi) / 12);
      this.activeTransient.source.playbackRate.setTargetAtTime(rate, this.ctx.currentTime, 0.03);
    } else if (this.activeTransient?.kind === 'fallback') {
      this.activeTransient.mainOsc.frequency.setTargetAtTime(baseFreq, this.ctx.currentTime, 0.025);
      this.activeTransient.subOsc.frequency.setTargetAtTime(
        baseFreq * profile.detuneRatio,
        this.ctx.currentTime,
        0.025
      );
    }
  }

  public startBlowing(): void {
    if (this.disposed || this.isBlowing) return;
    this.isBlowing = true;
    this.blowStartPerf = performance.now();

    const ctx = this.ensureContext(true);
    if (!ctx || !this.compressor || !this.noiseBuffer) return;

    this.stopTransientImmediate();

    const profile = SOUND_PROFILE_MAP[this.profileId];
    const baseFreq = this.computeTargetFreq(profile);

    // Optional Brass Trumpet SoundFont mode
    if (this.engineMode === 'soundfont') {
      const targetMidi = freqToMidi(baseFreq);
      const cached = this.soundFont.getBestCachedSample(targetMidi);
      if (cached) {
        this.startSoundFontVoice(
          ctx,
          profile,
          cached.sample.buffer,
          cached.sample.midi,
          cached.sample.loopStart,
          cached.sample.loopEnd,
          cached.playbackRate
        );
        if (Math.abs(cached.sample.midi - targetMidi) >= 1) {
          void this.soundFont.decodeMidi(ctx, targetMidi);
        }
        return;
      }
      void this.soundFont.load(ctx);
    }

    // Default: real-time physical-modeling AudioWorklet Mylar-reed torotot!
    if (this.workletNode) {
      this.triggerWorkletBlow(ctx);
      return;
    }

    // Ensure worklet is compiling; use lightweight fallback voice for this very first instant
    void this.ensureWorklet(ctx);
    this.startFallbackVoice(ctx, profile, baseFreq);
  }

  private startSoundFontVoice(
    ctx: AudioContext,
    profile: SoundProfileSpec,
    buffer: AudioBuffer,
    sampleMidi: number,
    loopStart: number,
    loopEnd: number,
    playbackRate: number
  ): void {
    if (!this.compressor || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = loopStart;
    source.loopEnd = loopEnd;
    source.playbackRate.setValueAtTime(playbackRate, now);

    const lfoOsc = ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.value = profile.vibratoRate;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 12;
    lfoOsc.connect(lfoGain);
    lfoGain.connect(source.detune);

    const driftOsc = ctx.createOscillator();
    driftOsc.type = 'triangle';
    driftOsc.frequency.value = profile.driftRate;
    const driftGain = ctx.createGain();
    driftGain.gain.value = 9;
    driftOsc.connect(driftGain);
    driftGain.connect(source.detune);

    const breathSource = ctx.createBufferSource();
    breathSource.buffer = this.noiseBuffer;
    breathSource.loop = true;
    const breathFilter = ctx.createBiquadFilter();
    breathFilter.type = 'bandpass';
    breathFilter.frequency.value = profile.breathFreq;
    const breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(0.001, now);
    breathGain.gain.linearRampToValueAtTime(0.08, now + 0.015);
    breathGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 6800;

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.0001, now);
    envGain.gain.linearRampToValueAtTime(1.12, now + 0.018);
    envGain.gain.exponentialRampToValueAtTime(1.0, now + 0.12);

    source.connect(lowpass);
    breathSource.connect(breathFilter);
    breathFilter.connect(breathGain);
    breathGain.connect(lowpass);
    lowpass.connect(envGain);
    envGain.connect(this.compressor);

    source.start(now, 0);
    lfoOsc.start(now);
    driftOsc.start(now);
    breathSource.start(now);

    this.activeTransient = {
      kind: 'soundfont',
      source,
      sampleMidi,
      lfoOsc,
      driftOsc,
      breathSource,
      breathGain,
      lowpass,
      envGain,
      releaseTimer: null,
    };
  }

  private startFallbackVoice(
    ctx: AudioContext,
    profile: SoundProfileSpec,
    baseFreq: number
  ): void {
    if (!this.compressor) return;
    const now = ctx.currentTime;
    const extra = SOUND_PROFILE_EXTRAS[profile.id];

    const mainOsc = ctx.createOscillator();
    mainOsc.setPeriodicWave(this.getPeriodicWave(ctx, profile));
    mainOsc.frequency.setValueAtTime(baseFreq * 0.91, now);
    mainOsc.frequency.exponentialRampToValueAtTime(baseFreq * extra.attackChirpRatio, now + 0.025);
    mainOsc.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.09);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sawtooth';
    subOsc.frequency.setValueAtTime(baseFreq * profile.detuneRatio, now);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.34;

    const buzzOsc = ctx.createOscillator();
    buzzOsc.type = 'triangle';
    buzzOsc.frequency.value = extra.buzzRate;
    const buzzVca = ctx.createGain();
    buzzVca.gain.value = 0.85;
    const buzzAmt = ctx.createGain();
    buzzAmt.gain.value = 0.15;
    buzzOsc.connect(buzzAmt);
    buzzAmt.connect(buzzVca.gain);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getSaturationCurve(profile);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = profile.lowpassFreq;

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.0001, now);
    envGain.gain.linearRampToValueAtTime(0.85, now + 0.022);

    mainOsc.connect(shaper);
    subOsc.connect(subGain);
    subGain.connect(shaper);
    shaper.connect(lowpass);
    lowpass.connect(buzzVca);
    buzzVca.connect(envGain);
    envGain.connect(this.compressor);

    mainOsc.start(now);
    subOsc.start(now);
    buzzOsc.start(now);

    this.activeTransient = {
      kind: 'fallback',
      mainOsc,
      subOsc,
      buzzOsc,
      buzzVca,
      envGain,
      lowpass,
      releaseTimer: null,
    };
  }

  public stopBlowing(): void {
    if (!this.isBlowing) return;
    this.isBlowing = false;

    const ctx = this.ctx;
    if (!ctx) return;

    this.releaseWorkletBlow(ctx);

    const voice = this.activeTransient;
    if (!voice) return;
    this.activeTransient = null;

    const now = ctx.currentTime;
    const rel = voice.kind === 'soundfont' ? 0.13 : SOUND_PROFILE_MAP[this.profileId].releaseTime;

    if (voice.kind === 'soundfont') {
      const curr = voice.source.playbackRate.value;
      voice.source.playbackRate.cancelScheduledValues(now);
      voice.source.playbackRate.setValueAtTime(curr, now);
      voice.source.playbackRate.exponentialRampToValueAtTime(curr * 0.94, now + rel);
      rampTo(voice.breathGain.gain, 0.0001, now, rel * 0.6);
    } else {
      voice.mainOsc.frequency.exponentialRampToValueAtTime(
        Math.max(80, voice.mainOsc.frequency.value * 0.84),
        now + rel
      );
    }

    rampTo(voice.envGain.gain, 0.0001, now, rel);
    voice.lowpass.frequency.setTargetAtTime(1100, now, rel * 0.35);

    voice.releaseTimer = window.setTimeout(() => {
      this.cleanupTransient(voice);
    }, Math.ceil((rel + 0.09) * 1000));
  }

  private stopTransientImmediate(): void {
    if (!this.activeTransient) return;
    const voice = this.activeTransient;
    this.activeTransient = null;
    if (voice.releaseTimer !== null) {
      window.clearTimeout(voice.releaseTimer);
    }
    this.cleanupTransient(voice);
  }

  private cleanupTransient(voice: ActiveTransientVoice): void {
    try {
      if (voice.kind === 'soundfont') {
        voice.source.stop();
        voice.lfoOsc.stop();
        voice.driftOsc.stop();
        voice.breathSource.stop();
        voice.source.disconnect();
        voice.lfoOsc.disconnect();
        voice.driftOsc.disconnect();
        voice.breathSource.disconnect();
        voice.breathGain.disconnect();
      } else {
        voice.mainOsc.stop();
        voice.subOsc.stop();
        voice.buzzOsc.stop();
        voice.mainOsc.disconnect();
        voice.subOsc.disconnect();
        voice.buzzOsc.disconnect();
        voice.buzzVca.disconnect();
      }
      voice.lowpass.disconnect();
      voice.envGain.disconnect();
    } catch {
      // Ignore already stopped/disconnected
    }
  }

  public playTestBurst(): void {
    if (this.disposed) return;
    this.startBlowing();
    window.setTimeout(() => {
      if (this.isBlowing) {
        this.stopBlowing();
      }
    }, 620);
  }

  public sampleState(): TorototAudioState {
    const profile = SOUND_PROFILE_MAP[this.profileId];
    let targetIntensity = 0;

    if (this.analyser && this.timeDomainData && this.ctx && this.ctx.state === 'running') {
      this.analyser.getFloatTimeDomainData(this.timeDomainData);
      let sumSq = 0;
      for (let i = 0; i < this.timeDomainData.length; i++) {
        const s = this.timeDomainData[i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / this.timeDomainData.length);
      targetIntensity = Math.min(1, rms * 3.1);
    } else if (this.isBlowing) {
      targetIntensity = this.muted ? 0.65 : 0.78;
    }

    if (this.isBlowing && this.muted) {
      targetIntensity = Math.max(targetIntensity, 0.72);
    }

    const alpha = targetIntensity > this.lastIntensity ? 0.32 : 0.16;
    this.lastIntensity += (targetIntensity - this.lastIntensity) * alpha;
    if (!this.isBlowing && this.lastIntensity < 0.01) {
      this.lastIntensity = 0;
    }

    return {
      isBlowing: this.isBlowing,
      intensity: this.lastIntensity,
      currentPitchHz: this.computeTargetFreq(profile),
      blowingDuration: this.isBlowing ? (performance.now() - this.blowStartPerf) / 1000 : 0,
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.isBlowing = false;
    this.stopTransientImmediate();
    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
    try {
      this.workletNode?.disconnect();
      this.workletHighpass?.disconnect();
      this.workletPeak1?.disconnect();
      this.workletPeak2?.disconnect();
      this.workletLowpass?.disconnect();
    } catch {
      // Ignore
    }
    this.soundFont.dispose();
    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore
      });
      this.ctx = null;
    }
    this.periodicWaveCache.clear();
    this.curveCache.clear();
  }
}

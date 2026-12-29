import {
  createBreathNoiseBuffer,
  createReedSaturationCurve,
  expApproach,
  rampTo,
} from './AudioEnvelope';
import { RealTorototSampler, type LoadedSample } from './RealTorototSampler';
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

interface RealHornSession {
  kind: 'real';
  busGain: GainNode;
  presenceFilter: BiquadFilterNode;
  activeSources: Set<{ source: AudioBufferSourceNode; gain: GainNode }>;
  loopTimer: number | null;
  tootTimer: number | null;
  stopped: boolean;
  loaded: LoadedSample;
  baseSemitoneOffset: number;
  tootIntervalMs: number;
}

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

type ActiveVoice = RealHornSession | FallbackSynthNodes | SoundFontVoiceNodes;

/**
 * Realistic Filipino Plastic Torotot Web Audio Engine.
 *
 * Primary ('synth' / "Real Torotot") mode plays bundled 44.1 kHz CC0
 * studio-recorded horn samples with seamless equal-power crossfade sustain
 * looping, real attack transients, rhythmic street-toot cadence in Party Toots
 * mode, subtle horn presence EQ, and natural release pitch sag.
 *
 * Secondary ('soundfont' / "Trumpet") mode plays the FluidR3_GM Trumpet SoundFont.
 */
export class TorototAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private timeDomainData: Float32Array<ArrayBuffer> | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private readonly realSampler = new RealTorototSampler();
  private readonly soundFont = new TrumpetSoundFont();

  // Lightweight AudioWorklet kept purely as an instant fallback before decode finishes
  private workletNode: AudioWorkletNode | null = null;
  private workletLoadPromise: Promise<boolean> | null = null;
  private workletFailed = false;
  private workletBlobUrl: string | null = null;

  private periodicWaveCache = new Map<SoundProfileId, PeriodicWave>();
  private curveCache = new Map<SoundProfileId, Float32Array<ArrayBuffer>>();

  private activeVoice: ActiveVoice | null = null;
  private engineMode: AudioEngineMode = 'synth';
  private profileId: SoundProfileId = 'classic';
  private volume = 0.82;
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
    void this.realSampler.loadAll(ctx);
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
      compressor.threshold.value = -10;
      compressor.knee.value = 12;
      compressor.ratio.value = 5;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.09;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : this.volume * 0.88;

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

      void this.realSampler.loadAll(ctx);
    }

    if (shouldResume && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Browser may require direct user gesture
      });
    }

    return this.ctx;
  }

  private ensureWorkletFallback(ctx: AudioContext): Promise<boolean> {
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
        node.connect(this.compressor);
        this.workletNode = node;
        return true;
      } catch {
        this.workletFailed = true;
        return false;
      }
    })();

    return this.workletLoadPromise;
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
      void this.realSampler.loadAll(this.ctx);
    }
  }

  public setProfile(profileId: SoundProfileId): void {
    this.profileId = profileId;
    if (!this.ctx || !this.isBlowing) return;
    // Seamlessly restart voice on profile change while holding for instant auditioning
    this.stopVoiceImmediate();
    this.isBlowing = false;
    this.startBlowing();
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx) {
      expApproach(
        this.masterGain.gain,
        this.muted ? 0 : this.volume * 0.88,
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
        this.muted ? 0 : this.volume * 0.88,
        this.ctx.currentTime,
        0.02
      );
    }
  }

  public setPitchSemitones(semitones: number): void {
    this.pitchSemitones = Math.max(-7, Math.min(7, semitones));
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const voice = this.activeVoice;
    if (!voice) return;

    if (voice.kind === 'real') {
      const rate = Math.pow(2, (voice.baseSemitoneOffset + this.pitchSemitones) / 12);
      voice.activeSources.forEach(({ source }) => {
        source.playbackRate.setTargetAtTime(rate, now, 0.025);
      });
    } else if (voice.kind === 'soundfont') {
      const baseFreq = this.computeTargetFreq(SOUND_PROFILE_MAP[this.profileId]);
      const targetMidi = freqToMidi(baseFreq);
      const rate = Math.pow(2, (targetMidi - voice.sampleMidi) / 12);
      voice.source.playbackRate.setTargetAtTime(rate, now, 0.03);
    } else {
      const baseFreq = this.computeTargetFreq(SOUND_PROFILE_MAP[this.profileId]);
      voice.mainOsc.frequency.setTargetAtTime(baseFreq, now, 0.025);
      voice.subOsc.frequency.setTargetAtTime(
        baseFreq * SOUND_PROFILE_MAP[this.profileId].detuneRatio,
        now,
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

    this.stopVoiceImmediate();

    const profile = SOUND_PROFILE_MAP[this.profileId];

    // Optional FluidR3_GM Trumpet SoundFont mode
    if (this.engineMode === 'soundfont') {
      const targetMidi = freqToMidi(this.computeTargetFreq(profile));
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

    // Primary mode: real studio-recorded CC0 party horn sample with crossfade sustain!
    const pick = this.realSampler.getSampleForProfile(this.profileId);
    if (pick) {
      this.startRealHornSession(ctx, pick.loaded, pick.mapping.pitchOffsetSt, pick.mapping.presenceDb, pick.mapping.tootIntervalMs);
      return;
    }

    // While local MP3 finishes decoding on the very first tap (<50ms), start cleanly
    void this.realSampler.loadAll(ctx).then((ok) => {
      if (ok && this.isBlowing && this.engineMode === 'synth' && this.activeVoice?.kind !== 'real') {
        this.stopVoiceImmediate();
        const nextPick = this.realSampler.getSampleForProfile(this.profileId);
        if (nextPick) {
          this.startRealHornSession(
            ctx,
            nextPick.loaded,
            nextPick.mapping.pitchOffsetSt,
            nextPick.mapping.presenceDb,
            nextPick.mapping.tootIntervalMs
          );
        }
      }
    });
    void this.ensureWorkletFallback(ctx);
    this.startFallbackVoice(ctx, profile, this.computeTargetFreq(profile));
  }

  /**
   * Plays a real recorded horn MP3 starting with the genuine breath attack, then
   * seamlessly crossfade-loops the steady middle sustain zone with zero clicks!
   */
  private startRealHornSession(
    ctx: AudioContext,
    loaded: LoadedSample,
    pitchOffsetSt: number,
    presenceDb: number,
    tootIntervalMs: number
  ): void {
    if (!this.compressor) return;

    const busGain = ctx.createGain();
    busGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    busGain.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 0.014);

    // Warm low-mid horn presence boost for fuller train/air-horn punch
    const presenceFilter = ctx.createBiquadFilter();
    presenceFilter.type = 'peaking';
    presenceFilter.frequency.value = 920;
    presenceFilter.Q.value = 0.85;
    presenceFilter.gain.value = presenceDb;

    busGain.connect(presenceFilter);
    presenceFilter.connect(this.compressor);

    const session: RealHornSession = {
      kind: 'real',
      busGain,
      presenceFilter,
      activeSources: new Set(),
      loopTimer: null,
      tootTimer: null,
      stopped: false,
      loaded,
      baseSemitoneOffset: pitchOffsetSt,
      tootIntervalMs,
    };
    this.activeVoice = session;

    const spawnGrain = (startOffset: number, fadeInSec: number, maxDurSec: number | null) => {
      if (session.stopped || this.disposed) return;
      const now = ctx.currentTime;
      const rate = Math.pow(2, (session.baseSemitoneOffset + this.pitchSemitones) / 12);

      const src = ctx.createBufferSource();
      src.buffer = loaded.buffer;
      src.playbackRate.setValueAtTime(rate, now);

      const g = ctx.createGain();
      if (fadeInSec > 0.005) {
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(1.0, now + fadeInSec);
      } else {
        g.gain.setValueAtTime(1.0, now);
      }

      src.connect(g);
      g.connect(busGain);

      const entry = { source: src, gain: g };
      session.activeSources.add(entry);
      src.onended = () => {
        session.activeSources.delete(entry);
        try {
          src.disconnect();
          g.disconnect();
        } catch {
          // Ignore
        }
      };

      if (maxDurSec !== null) {
        const fadeOutStart = now + Math.max(0.04, maxDurSec - 0.09);
        g.gain.setValueAtTime(1.0, fadeOutStart);
        g.gain.linearRampToValueAtTime(0.0001, now + maxDurSec);
        src.start(now, startOffset, maxDurSec + 0.02);
      } else {
        src.start(now, startOffset);
      }

      return entry;
    };

    if (tootIntervalMs > 0) {
      // Rhythmic New Year street toot-toot-toot using real attack bursts!
      const fireToot = () => {
        if (session.stopped || this.disposed) return;
        const rate = Math.pow(2, (session.baseSemitoneOffset + this.pitchSemitones) / 12);
        const durSec = Math.min(loaded.buffer.duration / rate - 0.02, 0.21);
        spawnGrain(0, 0.008, durSec);
        session.tootTimer = window.setTimeout(fireToot, tootIntervalMs);
      };
      fireToot();
      return;
    }

    // Continuous realistic horn sustain using overlapping crossfade grains
    const fadeOverlapSec = 0.11;
    const playRateNow = Math.pow(2, (pitchOffsetSt + this.pitchSemitones) / 12);
    const firstGrainDur = (loaded.spec.loopEnd - 0.0) / playRateNow;
    const sustainSpanSec = (loaded.spec.loopEnd - loaded.spec.loopStart) / playRateNow;

    let currentEntry = spawnGrain(0, 0, null);

    const scheduleNextCrossfade = (delaySec: number) => {
      const delayMs = Math.max(60, (delaySec - fadeOverlapSec) * 1000);
      session.loopTimer = window.setTimeout(() => {
        if (session.stopped || this.disposed) return;
        const now = ctx.currentTime;

        // Crossfade old grain out smoothly while new grain fades in from loopStart
        if (currentEntry) {
          const prev = currentEntry;
          prev.gain.gain.cancelScheduledValues(now);
          prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
          prev.gain.gain.linearRampToValueAtTime(0.0001, now + fadeOverlapSec);
          try {
            prev.source.stop(now + fadeOverlapSec + 0.02);
          } catch {
            // Ignore
          }
        }

        currentEntry = spawnGrain(loaded.spec.loopStart, fadeOverlapSec, null);
        scheduleNextCrossfade(sustainSpanSec);
      }, delayMs);
    };

    scheduleNextCrossfade(firstGrainDur);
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

    this.activeVoice = {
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
    mainOsc.frequency.setValueAtTime(baseFreq * 0.94, now);
    mainOsc.frequency.exponentialRampToValueAtTime(baseFreq * extra.attackChirpRatio, now + 0.025);
    mainOsc.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.08);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sawtooth';
    subOsc.frequency.setValueAtTime(baseFreq * profile.detuneRatio, now);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.28;

    const buzzOsc = ctx.createOscillator();
    buzzOsc.type = 'triangle';
    buzzOsc.frequency.value = extra.buzzRate;
    const buzzVca = ctx.createGain();
    buzzVca.gain.value = 0.88;
    const buzzAmt = ctx.createGain();
    buzzAmt.gain.value = 0.12;
    buzzOsc.connect(buzzAmt);
    buzzAmt.connect(buzzVca.gain);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getSaturationCurve(profile);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = profile.lowpassFreq;

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.0001, now);
    envGain.gain.linearRampToValueAtTime(0.7, now + 0.02);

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

    this.activeVoice = {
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
    const voice = this.activeVoice;
    if (!ctx || !voice) return;
    this.activeVoice = null;

    const now = ctx.currentTime;

    if (voice.kind === 'real') {
      voice.stopped = true;
      if (voice.loopTimer !== null) window.clearTimeout(voice.loopTimer);
      if (voice.tootTimer !== null) window.clearTimeout(voice.tootTimer);

      const rel = 0.095;
      voice.busGain.gain.cancelScheduledValues(now);
      voice.busGain.gain.setValueAtTime(Math.max(0.0001, voice.busGain.gain.value), now);
      voice.busGain.gain.exponentialRampToValueAtTime(0.0001, now + rel);

      voice.activeSources.forEach(({ source }) => {
        const curr = source.playbackRate.value;
        source.playbackRate.cancelScheduledValues(now);
        source.playbackRate.setValueAtTime(curr, now);
        source.playbackRate.exponentialRampToValueAtTime(curr * 0.955, now + rel);
        try {
          source.stop(now + rel + 0.02);
        } catch {
          // Ignore
        }
      });

      window.setTimeout(() => {
        try {
          voice.busGain.disconnect();
          voice.presenceFilter.disconnect();
        } catch {
          // Ignore
        }
      }, 180);
      return;
    }

    const rel = voice.kind === 'soundfont' ? 0.13 : SOUND_PROFILE_MAP[this.profileId].releaseTime;

    if (voice.kind === 'soundfont') {
      const curr = voice.source.playbackRate.value;
      voice.source.playbackRate.cancelScheduledValues(now);
      voice.source.playbackRate.setValueAtTime(curr, now);
      voice.source.playbackRate.exponentialRampToValueAtTime(curr * 0.94, now + rel);
      rampTo(voice.breathGain.gain, 0.0001, now, rel * 0.6);
    } else {
      voice.mainOsc.frequency.exponentialRampToValueAtTime(
        Math.max(80, voice.mainOsc.frequency.value * 0.85),
        now + rel
      );
    }

    rampTo(voice.envGain.gain, 0.0001, now, rel);
    voice.lowpass.frequency.setTargetAtTime(1100, now, rel * 0.35);

    voice.releaseTimer = window.setTimeout(() => {
      this.cleanupVoice(voice);
    }, Math.ceil((rel + 0.09) * 1000));
  }

  private stopVoiceImmediate(): void {
    const voice = this.activeVoice;
    if (!voice) return;
    this.activeVoice = null;
    this.cleanupVoice(voice);
  }

  private cleanupVoice(voice: ActiveVoice): void {
    if (voice.kind === 'real') {
      voice.stopped = true;
      if (voice.loopTimer !== null) window.clearTimeout(voice.loopTimer);
      if (voice.tootTimer !== null) window.clearTimeout(voice.tootTimer);
      voice.activeSources.forEach(({ source, gain }) => {
        try {
          source.stop();
          source.disconnect();
          gain.disconnect();
        } catch {
          // Ignore
        }
      });
      voice.activeSources.clear();
      try {
        voice.busGain.disconnect();
        voice.presenceFilter.disconnect();
      } catch {
        // Ignore
      }
      return;
    }

    if (voice.releaseTimer !== null) {
      window.clearTimeout(voice.releaseTimer);
    }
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
      // Ignore
    }
  }

  public playTestBurst(): void {
    if (this.disposed) return;
    this.startBlowing();
    window.setTimeout(() => {
      if (this.isBlowing) {
        this.stopBlowing();
      }
    }, 680);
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
      targetIntensity = Math.min(1, rms * 2.8);
    } else if (this.isBlowing) {
      targetIntensity = this.muted ? 0.65 : 0.78;
    }

    if (this.isBlowing && this.muted) {
      targetIntensity = Math.max(targetIntensity, 0.72);
    }

    const alpha = targetIntensity > this.lastIntensity ? 0.34 : 0.16;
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
    this.stopVoiceImmediate();
    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
    try {
      this.workletNode?.disconnect();
    } catch {
      // Ignore
    }
    this.realSampler.dispose();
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

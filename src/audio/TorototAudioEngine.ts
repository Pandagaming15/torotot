import {
  createBreathNoiseBuffer,
  createReedSaturationCurve,
  expApproach,
  rampTo,
} from './AudioEnvelope';
import { RealTorototSampler, type LoadedSample } from './RealTorototSampler';
import {
  buildStereoImpulseResponse,
  REVERB_PRESET_MAP,
} from './ReverbEngine';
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
  BlastPatternId,
  ChordModeId,
  ReverbPresetId,
  SoundProfileId,
  SoundProfileSpec,
} from '../types/torotot';

export interface TorototAudioState {
  isBlowing: boolean;
  intensity: number; // 0..1 smoothed envelope level for visual sync
  currentPitchHz: number;
  blowingDuration: number;
  blastNonce: number; // increments on every horn blast onset for shockwave rings
}

interface GrainEntry {
  source: AudioBufferSourceNode;
  gain: GainNode;
  detuneOffsetSt: number;
}

interface RealHornSession {
  kind: 'real';
  busGain: GainNode;
  presenceFilter: BiquadFilterNode;
  activeSources: Set<GrainEntry>;
  loopTimer: number | null;
  tootTimer: number | null;
  stopped: boolean;
  loaded: LoadedSample;
  baseSemitoneOffset: number;
  tootIntervalMs: number;
  chordMode: ChordModeId;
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
  sources: AudioBufferSourceNode[];
  offsetsSt: number[];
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

/** Classic 3-chime freight locomotive triad intervals (Nathan K3LA inspired) */
const FREIGHT_CHORD_VOICINGS: Array<{ semitones: number; gain: number }> = [
  { semitones: 0, gain: 0.72 },
  { semitones: 4, gain: 0.44 },
  { semitones: 7, gain: 0.36 },
];

const SINGLE_VOICING: Array<{ semitones: number; gain: number }> = [
  { semitones: 0, gain: 1.0 },
];

/** Timed horn blast sequences (ms) */
const BLAST_PATTERNS: Record<BlastPatternId, Array<{ onMs: number; offMs: number }>> = {
  double: [
    { onMs: 220, offMs: 120 },
    { onMs: 280, offMs: 0 },
  ],
  // Authentic railroad crossing pattern: long, long, short, long (— — • —)
  crossing: [
    { onMs: 650, offMs: 240 },
    { onMs: 650, offMs: 240 },
    { onMs: 230, offMs: 180 },
    { onMs: 920, offMs: 0 },
  ],
  fanfare: [
    { onMs: 145, offMs: 85 },
    { onMs: 145, offMs: 85 },
    { onMs: 460, offMs: 0 },
  ],
};

/**
 * Realistic Filipino Torotot & Train Horn Web Audio Engine.
 *
 * Mastering chain tuned for phone, laptop, and external speakers:
 *   voices -> sourceBus -> bassShelf (135 Hz) -> speakerSoftener (5.8 kHz)
 *     ├─ dryGain ───────────────────────────────────────────────┐
 *     ├─ reverbHP -> reverbLP -> ConvolverNode -> wetGain ──────┼─> compressor -> masterGain -> limiter -> analyser -> out
 *     └─ echoDelay (245ms) <-> echoDamp <-> echoFeedback -> wet ┘
 */
export class TorototAudioEngine {
  private ctx: AudioContext | null = null;
  private sourceBus: GainNode | null = null;
  private bassShelf: BiquadFilterNode | null = null;
  private speakerSoftener: BiquadFilterNode | null = null;
  private dryGain: GainNode | null = null;
  private reverbInput: GainNode | null = null;
  private reverbHp: BiquadFilterNode | null = null;
  private reverbLp: BiquadFilterNode | null = null;
  private convolver: ConvolverNode | null = null;
  private wetGain: GainNode | null = null;
  private echoDelay: DelayNode | null = null;
  private echoFeedback: GainNode | null = null;
  private echoWet: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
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
  private impulseCache = new Map<ReverbPresetId, AudioBuffer>();

  private activeVoice: ActiveVoice | null = null;
  private patternTimers: number[] = [];
  private activePattern: BlastPatternId | null = null;
  private patternListeners = new Set<(pattern: BlastPatternId | null) => void>();

  private engineMode: AudioEngineMode = 'synth';
  private profileId: SoundProfileId = 'classic';
  private reverbPreset: ReverbPresetId = 'street';
  private reverbMix = 0.34;
  private bassBoostDb = 3.5;
  private echoEnabled = false;
  private chordMode: ChordModeId = 'single';
  private volume = 0.82;
  private pitchSemitones = 0;
  private muted = false;
  private isBlowing = false;
  private blowStartPerf = 0;
  private lastIntensity = 0;
  private blastNonce = 0;
  private disposed = false;

  public onSoundFontStatus(cb: (status: SoundFontStatus) => void): () => void {
    return this.soundFont.onStatusChange(cb);
  }

  public onPatternChange(cb: (pattern: BlastPatternId | null) => void): () => void {
    this.patternListeners.add(cb);
    cb(this.activePattern);
    return () => {
      this.patternListeners.delete(cb);
    };
  }

  private setActivePattern(next: BlastPatternId | null): void {
    if (this.activePattern === next) return;
    this.activePattern = next;
    this.patternListeners.forEach((cb) => cb(next));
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

  private getOrBuildImpulse(ctx: AudioContext, preset: ReverbPresetId): AudioBuffer | null {
    if (preset === 'off') return null;
    const cached = this.impulseCache.get(preset);
    if (cached && cached.sampleRate === ctx.sampleRate) return cached;
    const built = buildStereoImpulseResponse(ctx, preset);
    if (built) this.impulseCache.set(preset, built);
    return built;
  }

  private updateReverbRouting(immediate = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.wetGain || !this.dryGain || !this.reverbLp || !this.reverbHp) return;
    const now = ctx.currentTime;
    const spec = REVERB_PRESET_MAP[this.reverbPreset];
    const effectiveWet = this.reverbPreset === 'off' ? 0 : this.reverbMix;

    // Equal-power-ish wet/dry balance keeping horn loud and clear on small speakers
    const targetDry = 1 - effectiveWet * 0.24;
    const targetWet = effectiveWet * 0.72;

    if (immediate) {
      this.dryGain.gain.setValueAtTime(targetDry, now);
      this.wetGain.gain.setValueAtTime(targetWet, now);
    } else {
      expApproach(this.dryGain.gain, targetDry, now, 0.035);
      expApproach(this.wetGain.gain, targetWet, now, 0.035);
    }

    this.reverbLp.frequency.setTargetAtTime(spec.dampingHz, now, 0.03);
    this.reverbHp.frequency.setTargetAtTime(spec.highpassHz, now, 0.03);
  }

  private ensureContext(shouldResume = true): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx({ latencyHint: 'interactive' });

      // Voice input bus feeding speaker EQ + dry/reverb/echo sends
      const sourceBus = ctx.createGain();
      sourceBus.gain.value = 1.0;

      // Low-shelf speaker fullness boost (gives phone/laptop speakers chesty punch)
      const bassShelf = ctx.createBiquadFilter();
      bassShelf.type = 'lowshelf';
      bassShelf.frequency.value = 140;
      bassShelf.gain.value = this.bassBoostDb;

      // Gentle upper-treble softener prevents harsh speaker fizz on loud horns
      const speakerSoftener = ctx.createBiquadFilter();
      speakerSoftener.type = 'highshelf';
      speakerSoftener.frequency.value = 5800;
      speakerSoftener.gain.value = -2.2;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 1.0;

      // Stereo convolution reverb bus
      const reverbInput = ctx.createGain();
      reverbInput.gain.value = 1.0;
      const reverbHp = ctx.createBiquadFilter();
      reverbHp.type = 'highpass';
      reverbHp.frequency.value = REVERB_PRESET_MAP[this.reverbPreset].highpassHz;
      const reverbLp = ctx.createBiquadFilter();
      reverbLp.type = 'lowpass';
      reverbLp.frequency.value = REVERB_PRESET_MAP[this.reverbPreset].dampingHz;

      const convolver = ctx.createConvolver();
      convolver.normalize = false;
      const ir = this.getOrBuildImpulse(ctx, this.reverbPreset);
      if (ir) convolver.buffer = ir;

      const wetGain = ctx.createGain();
      wetGain.gain.value = this.reverbPreset === 'off' ? 0 : this.reverbMix * 0.72;

      // Optional warm valley slapback echo
      const echoDelay = ctx.createDelay(1.0);
      echoDelay.delayTime.value = 0.26;
      const echoDamp = ctx.createBiquadFilter();
      echoDamp.type = 'lowpass';
      echoDamp.frequency.value = 2100;
      const echoFeedback = ctx.createGain();
      echoFeedback.gain.value = this.echoEnabled ? 0.36 : 0;
      const echoWet = ctx.createGain();
      echoWet.gain.value = this.echoEnabled ? 0.28 : 0;

      // Glue compressor for big horn energy
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 14;
      compressor.ratio.value = 4.5;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.11;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : this.volume * 0.92;

      // Brickwall safety limiter prevents speaker clipping with stacked chords + reverb
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 2;
      limiter.ratio.value = 18;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.05;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.55;

      // Connect mastering graph
      sourceBus.connect(bassShelf);
      bassShelf.connect(speakerSoftener);

      // Dry path
      speakerSoftener.connect(dryGain);
      dryGain.connect(compressor);

      // Reverb send path
      speakerSoftener.connect(reverbInput);
      reverbInput.connect(reverbHp);
      reverbHp.connect(reverbLp);
      reverbLp.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(compressor);

      // Echo send path
      speakerSoftener.connect(echoDelay);
      echoDelay.connect(echoDamp);
      echoDamp.connect(echoFeedback);
      echoFeedback.connect(echoDelay);
      echoDamp.connect(echoWet);
      echoWet.connect(compressor);

      // Output bus
      compressor.connect(masterGain);
      masterGain.connect(limiter);
      limiter.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.sourceBus = sourceBus;
      this.bassShelf = bassShelf;
      this.speakerSoftener = speakerSoftener;
      this.dryGain = dryGain;
      this.reverbInput = reverbInput;
      this.reverbHp = reverbHp;
      this.reverbLp = reverbLp;
      this.convolver = convolver;
      this.wetGain = wetGain;
      this.echoDelay = echoDelay;
      this.echoFeedback = echoFeedback;
      this.echoWet = echoWet;
      this.compressor = compressor;
      this.limiter = limiter;
      this.masterGain = masterGain;
      this.analyser = analyser;
      this.timeDomainData = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      this.noiseBuffer = createBreathNoiseBuffer(ctx);

      this.updateReverbRouting(true);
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
        if (this.disposed || !this.sourceBus) return false;
        const node = new AudioWorkletNode(ctx, TOROTOT_WORKLET_NAME, {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        });
        node.connect(this.sourceBus);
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
    this.stopVoiceImmediate();
    this.isBlowing = false;
    this.startBlowing();
  }

  public setReverbPreset(preset: ReverbPresetId): void {
    this.reverbPreset = preset;
    if (!this.ctx || !this.convolver) return;
    if (preset === 'off') {
      this.updateReverbRouting();
      return;
    }
    const ir = this.getOrBuildImpulse(this.ctx, preset);
    if (ir) {
      this.convolver.buffer = ir;
    }
    this.updateReverbRouting();
  }

  public setReverbMix(mix: number): void {
    this.reverbMix = Math.max(0, Math.min(1, mix));
    this.updateReverbRouting();
  }

  public setBassBoostDb(db: number): void {
    this.bassBoostDb = Math.max(0, Math.min(7, db));
    if (this.bassShelf && this.ctx) {
      expApproach(this.bassShelf.gain, this.bassBoostDb, this.ctx.currentTime, 0.03);
    }
  }

  public setEchoEnabled(enabled: boolean): void {
    this.echoEnabled = enabled;
    if (this.ctx && this.echoFeedback && this.echoWet) {
      const now = this.ctx.currentTime;
      expApproach(this.echoFeedback.gain, enabled ? 0.36 : 0, now, 0.04);
      expApproach(this.echoWet.gain, enabled ? 0.28 : 0, now, 0.04);
    }
  }

  public setChordMode(mode: ChordModeId): void {
    this.chordMode = mode;
    if (!this.ctx || !this.isBlowing) return;
    this.stopVoiceImmediate();
    this.isBlowing = false;
    this.startBlowing();
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx) {
      expApproach(
        this.masterGain.gain,
        this.muted ? 0 : this.volume * 0.92,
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
        this.muted ? 0 : this.volume * 0.92,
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
      voice.activeSources.forEach(({ source, detuneOffsetSt }) => {
        const rate = Math.pow(
          2,
          (voice.baseSemitoneOffset + this.pitchSemitones + detuneOffsetSt) / 12
        );
        source.playbackRate.setTargetAtTime(rate, now, 0.025);
      });
    } else if (voice.kind === 'soundfont') {
      const baseFreq = this.computeTargetFreq(SOUND_PROFILE_MAP[this.profileId]);
      const targetMidi = freqToMidi(baseFreq);
      voice.sources.forEach((src, idx) => {
        const rate = Math.pow(2, (targetMidi + voice.offsetsSt[idx] - voice.sampleMidi) / 12);
        src.playbackRate.setTargetAtTime(rate, now, 0.03);
      });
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
    this.blastNonce += 1;

    const ctx = this.ensureContext(true);
    if (!ctx || !this.sourceBus || !this.noiseBuffer) return;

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
          targetMidi
        );
        if (Math.abs(cached.sample.midi - targetMidi) >= 1) {
          void this.soundFont.decodeMidi(ctx, targetMidi);
        }
        return;
      }
      void this.soundFont.load(ctx);
    }

    // Primary mode: real studio-recorded CC0 train & air horn samples with crossfade sustain
    const pick = this.realSampler.getSampleForProfile(this.profileId);
    if (pick) {
      this.startRealHornSession(
        ctx,
        pick.loaded,
        pick.mapping.pitchOffsetSt,
        pick.mapping.presenceDb,
        pick.mapping.tootIntervalMs,
        this.chordMode
      );
      return;
    }

    // While local MP3 finishes decoding on first tap (<50ms), start cleanly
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
            nextPick.mapping.tootIntervalMs,
            this.chordMode
          );
        }
      }
    });
    void this.ensureWorkletFallback(ctx);
    this.startFallbackVoice(ctx, profile, this.computeTargetFreq(profile));
  }

  /**
   * Plays a real recorded horn MP3 starting with the genuine breath attack, then
   * seamlessly crossfade-loops the steady middle sustain zone with zero clicks.
   * Supports 3-tone Nathan K3LA-inspired freight chord layering.
   */
  private startRealHornSession(
    ctx: AudioContext,
    loaded: LoadedSample,
    pitchOffsetSt: number,
    presenceDb: number,
    tootIntervalMs: number,
    chordMode: ChordModeId
  ): void {
    if (!this.sourceBus) return;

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
    presenceFilter.connect(this.sourceBus);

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
      chordMode,
    };
    this.activeVoice = session;

    const voicings = chordMode === 'freight' ? FREIGHT_CHORD_VOICINGS : SINGLE_VOICING;

    const spawnChordBurst = (
      startOffset: number,
      fadeInSec: number,
      maxDurSec: number | null
    ): GrainEntry[] => {
      if (session.stopped || this.disposed) return [];
      const now = ctx.currentTime;
      const entries: GrainEntry[] = [];

      voicings.forEach((v, idx) => {
        const rate = Math.pow(
          2,
          (session.baseSemitoneOffset + this.pitchSemitones + v.semitones) / 12
        );
        const src = ctx.createBufferSource();
        src.buffer = loaded.buffer;
        src.playbackRate.setValueAtTime(rate, now);

        const g = ctx.createGain();
        const targetGain = v.gain;
        if (fadeInSec > 0.005) {
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(targetGain, now + fadeInSec);
        } else {
          g.gain.setValueAtTime(targetGain, now);
        }

        src.connect(g);
        g.connect(busGain);

        const entry: GrainEntry = { source: src, gain: g, detuneOffsetSt: v.semitones };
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

        // Slight stagger on freight chord notes (0ms, 11ms, 23ms) mimics multi-bell air manifold delay
        const staggerSec = chordMode === 'freight' ? idx * 0.011 : 0;
        const clampedOffset = Math.min(startOffset, Math.max(0, loaded.buffer.duration - 0.1));

        if (maxDurSec !== null) {
          const fadeOutStart = now + staggerSec + Math.max(0.04, maxDurSec - 0.09);
          g.gain.setValueAtTime(targetGain, fadeOutStart);
          g.gain.linearRampToValueAtTime(0.0001, now + staggerSec + maxDurSec);
          src.start(now + staggerSec, clampedOffset, maxDurSec + 0.02);
        } else {
          src.start(now + staggerSec, clampedOffset);
        }
        entries.push(entry);
      });

      return entries;
    };

    if (tootIntervalMs > 0) {
      // Rhythmic New Year street toot-toot-toot using real attack bursts!
      const fireToot = () => {
        if (session.stopped || this.disposed) return;
        this.blastNonce += 1;
        const maxChordRate = Math.pow(
          2,
          (session.baseSemitoneOffset + this.pitchSemitones + (chordMode === 'freight' ? 7 : 0)) / 12
        );
        const durSec = Math.min(loaded.buffer.duration / maxChordRate - 0.02, 0.21);
        spawnChordBurst(0, 0.008, Math.max(0.08, durSec));
        session.tootTimer = window.setTimeout(fireToot, tootIntervalMs);
      };
      fireToot();
      return;
    }

    // Continuous realistic horn sustain using overlapping crossfade grains
    // Use the highest harmonic rate to bound loop timer safely so no chord voice runs out of buffer!
    const fadeOverlapSec = 0.11;
    const highestOffset = chordMode === 'freight' ? 7 : 0;
    const fastestRate = Math.pow(2, (pitchOffsetSt + this.pitchSemitones + highestOffset) / 12);
    const firstGrainDur = loaded.spec.loopEnd / fastestRate;
    const sustainSpanSec = (loaded.spec.loopEnd - loaded.spec.loopStart) / fastestRate;

    let currentEntries = spawnChordBurst(0, 0, null);

    const scheduleNextCrossfade = (delaySec: number) => {
      const delayMs = Math.max(60, (delaySec - fadeOverlapSec) * 1000);
      session.loopTimer = window.setTimeout(() => {
        if (session.stopped || this.disposed) return;
        const now = ctx.currentTime;

        if (currentEntries.length > 0) {
          for (const prev of currentEntries) {
            prev.gain.gain.cancelScheduledValues(now);
            prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value), now);
            prev.gain.gain.linearRampToValueAtTime(0.0001, now + fadeOverlapSec);
            try {
              prev.source.stop(now + fadeOverlapSec + 0.02);
            } catch {
              // Ignore
            }
          }
        }

        currentEntries = spawnChordBurst(loaded.spec.loopStart, fadeOverlapSec, null);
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
    targetMidi: number
  ): void {
    if (!this.sourceBus || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const voicings = this.chordMode === 'freight' ? FREIGHT_CHORD_VOICINGS : SINGLE_VOICING;
    const sources: AudioBufferSourceNode[] = [];
    const offsetsSt: number[] = [];

    const lfoOsc = ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.value = profile.vibratoRate;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 12;
    lfoOsc.connect(lfoGain);

    const driftOsc = ctx.createOscillator();
    driftOsc.type = 'triangle';
    driftOsc.frequency.value = profile.driftRate;
    const driftGain = ctx.createGain();
    driftGain.gain.value = 9;
    driftOsc.connect(driftGain);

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

    voicings.forEach((v) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = loopStart;
      source.loopEnd = loopEnd;
      const rate = Math.pow(2, (targetMidi + v.semitones - sampleMidi) / 12);
      source.playbackRate.setValueAtTime(rate, now);
      lfoGain.connect(source.detune);
      driftGain.connect(source.detune);

      const g = ctx.createGain();
      g.gain.value = v.gain;
      source.connect(g);
      g.connect(lowpass);
      source.start(now, 0);
      sources.push(source);
      offsetsSt.push(v.semitones);
    });

    breathSource.connect(breathFilter);
    breathFilter.connect(breathGain);
    breathGain.connect(lowpass);
    lowpass.connect(envGain);
    envGain.connect(this.sourceBus);

    lfoOsc.start(now);
    driftOsc.start(now);
    breathSource.start(now);

    this.activeVoice = {
      kind: 'soundfont',
      sources,
      offsetsSt,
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
    if (!this.sourceBus) return;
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
    envGain.connect(this.sourceBus);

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

      const rel = 0.11;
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
      }, 200);
      return;
    }

    const rel = voice.kind === 'soundfont' ? 0.13 : SOUND_PROFILE_MAP[this.profileId].releaseTime;

    if (voice.kind === 'soundfont') {
      voice.sources.forEach((src) => {
        const curr = src.playbackRate.value;
        src.playbackRate.cancelScheduledValues(now);
        src.playbackRate.setValueAtTime(curr, now);
        src.playbackRate.exponentialRampToValueAtTime(curr * 0.94, now + rel);
      });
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
        voice.sources.forEach((src) => {
          src.stop();
          src.disconnect();
        });
        voice.lfoOsc.stop();
        voice.driftOsc.stop();
        voice.breathSource.stop();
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

  public cancelPattern(): void {
    if (this.patternTimers.length > 0) {
      for (const id of this.patternTimers) {
        window.clearTimeout(id);
      }
      this.patternTimers = [];
    }
    if (this.activePattern !== null) {
      this.setActivePattern(null);
      if (this.isBlowing) {
        this.stopBlowing();
      }
    }
  }

  public playPattern(patternId: BlastPatternId): void {
    if (this.disposed) return;
    this.cancelPattern();
    this.setActivePattern(patternId);

    const steps = BLAST_PATTERNS[patternId];
    let offsetMs = 0;

    steps.forEach((step, idx) => {
      const tStart = window.setTimeout(() => {
        if (this.disposed || this.activePattern !== patternId) return;
        this.startBlowing();
      }, offsetMs);
      this.patternTimers.push(tStart);

      offsetMs += step.onMs;

      const tStop = window.setTimeout(() => {
        if (this.disposed || this.activePattern !== patternId) return;
        this.stopBlowing();
        if (idx === steps.length - 1) {
          this.setActivePattern(null);
          this.patternTimers = [];
        }
      }, offsetMs);
      this.patternTimers.push(tStop);

      offsetMs += step.offMs;
    });
  }

  public playTestBurst(): void {
    if (this.disposed) return;
    this.cancelPattern();
    this.startBlowing();
    window.setTimeout(() => {
      if (this.isBlowing) {
        this.stopBlowing();
      }
    }, 680);
  }

  /** Copies live waveform samples (-1..1) for the real-time oscilloscope meter */
  public getWaveformData(target: Float32Array): boolean {
    if (!this.analyser || !this.timeDomainData || !this.ctx || this.ctx.state !== 'running') {
      return false;
    }
    this.analyser.getFloatTimeDomainData(this.timeDomainData);
    const len = Math.min(target.length, this.timeDomainData.length);
    for (let i = 0; i < len; i++) {
      target[i] = this.timeDomainData[i];
    }
    return true;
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
      blastNonce: this.blastNonce,
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.cancelPattern();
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
    this.patternListeners.clear();
    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore
      });
      this.ctx = null;
    }
    this.periodicWaveCache.clear();
    this.curveCache.clear();
    this.impulseCache.clear();
  }
}

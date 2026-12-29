import type { SoundProfileId } from '../types/torotot';

export type RealSampleStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface SampleSpec {
  id: 'train' | 'airhorn' | 'jumbo';
  url: string;
  /** Steady sustain window inside the decoded recording for seamless crossfade looping */
  loopStart: number;
  loopEnd: number;
  /** Default pitch offset (semitones) for the profile using this recording */
  baseSemitoneOffset: number;
}

const SAMPLE_FILES: Record<'train' | 'airhorn' | 'jumbo', SampleSpec> = {
  train: {
    id: 'train',
    url: './assets/audio/torotot_train.mp3',
    loopStart: 0.22,
    loopEnd: 0.76,
    baseSemitoneOffset: 0,
  },
  airhorn: {
    id: 'airhorn',
    url: './assets/audio/torotot_airhorn.mp3',
    loopStart: 0.22,
    loopEnd: 1.05,
    baseSemitoneOffset: 0,
  },
  jumbo: {
    id: 'jumbo',
    url: './assets/audio/torotot_jumbo.mp3',
    loopStart: 0.42,
    loopEnd: 2.82,
    baseSemitoneOffset: 0,
  },
};

export interface ProfileSampleMapping {
  sampleId: 'train' | 'airhorn' | 'jumbo';
  pitchOffsetSt: number;
  /** Slight presence EQ tweak in dB */
  presenceDb: number;
  /** Rhythmic blast cadence interval in ms (0 = continuous sustain) */
  tootIntervalMs: number;
}

export const PROFILE_SAMPLE_MAP: Record<SoundProfileId, ProfileSampleMapping> = {
  classic: {
    sampleId: 'train',
    pitchOffsetSt: 0,
    presenceDb: 1.5,
    tootIntervalMs: 0,
  },
  high: {
    sampleId: 'airhorn',
    pitchOffsetSt: 0,
    presenceDb: 1.8,
    tootIntervalMs: 0,
  },
  low: {
    sampleId: 'jumbo',
    pitchOffsetSt: 0,
    presenceDb: 1.2,
    tootIntervalMs: 0,
  },
  festive: {
    sampleId: 'airhorn',
    pitchOffsetSt: 0,
    presenceDb: 2.0,
    tootIntervalMs: 260,
  },
};

export interface LoadedSample {
  spec: SampleSpec;
  buffer: AudioBuffer;
}

/**
 * Loads and caches the bundled CC0 real studio-recorded party horn MP3 samples
 * located locally under public/assets/audio/ (works 100% offline on Web, Vercel,
 * Electron Windows, and Capacitor Android).
 */
export class RealTorototSampler {
  private buffers = new Map<'train' | 'airhorn' | 'jumbo', LoadedSample>();
  private loadingPromise: Promise<boolean> | null = null;
  private status: RealSampleStatus = 'idle';
  private listeners = new Set<(status: RealSampleStatus) => void>();

  public getStatus(): RealSampleStatus {
    return this.status;
  }

  public onStatusChange(cb: (status: RealSampleStatus) => void): () => void {
    this.listeners.add(cb);
    cb(this.status);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private setStatus(next: RealSampleStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.listeners.forEach((cb) => cb(next));
  }

  public loadAll(ctx: AudioContext): Promise<boolean> {
    if (this.status === 'ready' && this.buffers.size > 0) {
      return Promise.resolve(true);
    }
    if (this.loadingPromise) return this.loadingPromise;

    this.setStatus('loading');
    const specs = Object.values(SAMPLE_FILES);

    this.loadingPromise = (async () => {
      const results = await Promise.all(
        specs.map(async (spec) => {
          try {
            const res = await fetch(spec.url);
            if (!res.ok) throw new Error(`HTTP ${res.status} loading ${spec.url}`);
            const ab = await res.arrayBuffer();
            const buffer = await ctx.decodeAudioData(ab);
            const loaded: LoadedSample = { spec, buffer };
            this.buffers.set(spec.id, loaded);
            return true;
          } catch (err) {
            console.warn('Failed to decode bundled horn sample:', spec.url, err);
            return false;
          }
        })
      );

      const anyOk = results.some(Boolean);
      this.setStatus(anyOk ? 'ready' : 'error');
      if (!anyOk) this.loadingPromise = null;
      return anyOk;
    })();

    return this.loadingPromise;
  }

  public getSampleForProfile(profileId: SoundProfileId): {
    loaded: LoadedSample;
    mapping: ProfileSampleMapping;
  } | null {
    const mapping = PROFILE_SAMPLE_MAP[profileId];
    const loaded =
      this.buffers.get(mapping.sampleId) ??
      this.buffers.get('train') ??
      this.buffers.values().next().value ??
      null;
    if (!loaded) return null;
    return { loaded, mapping };
  }

  public dispose(): void {
    this.buffers.clear();
    this.listeners.clear();
    this.loadingPromise = null;
    this.status = 'idle';
  }
}

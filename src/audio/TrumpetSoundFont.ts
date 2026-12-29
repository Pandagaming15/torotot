/**
 * Lightweight, zero-eval FluidR3_GM Trumpet SoundFont loader & decoder
 * for Web Audio API.
 *
 * Fetches Benjamin Gleitzman's canonical MIDI.js FluidR3_GM trumpet MP3 bundle
 * (with jsDelivr CDN fallback) and decodes only the needed pitch samples on demand.
 */

export type SoundFontStatus = 'idle' | 'loading' | 'ready' | 'error';

const SOUNDFONT_URLS = [
  'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/trumpet-mp3.js',
  'https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@gh-pages/FluidR3_GM/trumpet-mp3.js',
];

const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

function base64DataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Safely extracts the JSON object literal from MIDI.js's generated
 * `trumpet-mp3.js` wrapper without using `eval` or `Function`.
 */
function parseMidiJsSoundfont(scriptText: string): Record<string, string> {
  const marker = 'MIDI.Soundfont.trumpet';
  const markerIdx = scriptText.indexOf(marker);
  const searchFrom = markerIdx >= 0 ? markerIdx + marker.length : 0;
  const start = scriptText.indexOf('{', searchFrom);
  const end = scriptText.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Unexpected SoundFont format');
  }
  const rawObject = scriptText.slice(start, end + 1);
  // MIDI.js ends the object literal with a trailing comma before `}`
  const sanitized = rawObject.replace(/,\s*}$/, '}');
  return JSON.parse(sanitized) as Record<string, string>;
}

/**
 * Estimates a click-minimized sustain loop region inside a decoded trumpet note
 * so holding the button produces a continuous brass tone instead of stopping
 * after the single sample's natural length.
 */
export interface TrumpetSample {
  buffer: AudioBuffer;
  midi: number;
  noteName: string;
  loopStart: number;
  loopEnd: number;
}

function findZeroCrossing(
  channelData: Float32Array,
  startSample: number,
  searchWindow: number
): number {
  const end = Math.min(channelData.length - 1, startSample + searchWindow);
  let bestIdx = startSample;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let i = Math.max(1, startSample); i < end; i++) {
    const prev = channelData[i - 1];
    const curr = channelData[i];
    // Prefer rising zero crossings to minimize phase discontinuity
    if (prev <= 0 && curr > 0) {
      const score = Math.abs(curr) + Math.abs(prev);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }
  return bestIdx;
}

function computeLoopRegion(buffer: AudioBuffer): { loopStart: number; loopEnd: number } {
  const sr = buffer.sampleRate;
  const dur = buffer.duration;
  if (dur < 0.7) {
    return { loopStart: Math.min(0.08, dur * 0.2), loopEnd: Math.max(0.15, dur * 0.85) };
  }
  const data = buffer.getChannelData(0);
  const rawStart = Math.floor(Math.min(dur * 0.28, 0.36) * sr);
  const rawEnd = Math.floor(Math.max(dur * 0.76, dur - 0.52) * sr);
  const search = Math.floor(0.06 * sr);
  const loopStartIdx = findZeroCrossing(data, rawStart, search);
  const loopEndIdx = findZeroCrossing(data, rawEnd, search);
  return {
    loopStart: loopStartIdx / sr,
    loopEnd: Math.max(loopStartIdx / sr + 0.18, loopEndIdx / sr),
  };
}

export class TrumpetSoundFont {
  private noteDataUrls: Record<string, string> | null = null;
  private decodedCache = new Map<string, TrumpetSample>();
  private loadingPromise: Promise<boolean> | null = null;
  private status: SoundFontStatus = 'idle';
  private listeners = new Set<(status: SoundFontStatus) => void>();

  public getStatus(): SoundFontStatus {
    return this.status;
  }

  public onStatusChange(cb: (status: SoundFontStatus) => void): () => void {
    this.listeners.add(cb);
    cb(this.status);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private setStatus(next: SoundFontStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.listeners.forEach((cb) => cb(next));
  }

  /**
   * Fetches the SoundFont index and pre-decodes the core notes used by all 4
   * Torotot sound profiles (C4, G4, A4, C5).
   */
  public load(ctx: AudioContext): Promise<boolean> {
    if (this.status === 'ready' && this.noteDataUrls) {
      return Promise.resolve(true);
    }
    if (this.loadingPromise) return this.loadingPromise;

    this.setStatus('loading');
    this.loadingPromise = (async () => {
      let lastError: unknown = null;
      for (const url of SOUNDFONT_URLS) {
        try {
          const res = await fetch(url, { mode: 'cors', cache: 'default' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const text = await res.text();
          const map = parseMidiJsSoundfont(text);
          if (!map.C4 && !map.G4) {
            throw new Error('Trumpet notes missing from SoundFont bundle');
          }
          this.noteDataUrls = map;

          // Pre-decode primary profile pitches in parallel for instant blowing
          const coreMidis = [60, 67, 69, 72]; // C4, G4, A4, C5
          const decoded = await Promise.all(coreMidis.map((m) => this.decodeMidi(ctx, m)));
          if (!decoded.some(Boolean)) {
            throw new Error('Browser could not decode trumpet MP3 samples');
          }

          this.setStatus('ready');
          return true;
        } catch (err) {
          lastError = err;
        }
      }
      console.warn('Could not load FluidR3_GM Trumpet SoundFont; using procedural synth fallback.', lastError);
      this.setStatus('error');
      this.loadingPromise = null;
      return false;
    })();

    return this.loadingPromise;
  }

  public async decodeMidi(ctx: AudioContext, targetMidi: number): Promise<TrumpetSample | null> {
    if (!this.noteDataUrls) return null;
    const clampedMidi = Math.max(52, Math.min(84, Math.round(targetMidi)));
    const noteName = midiToNoteName(clampedMidi);
    const cached = this.decodedCache.get(noteName);
    if (cached) return cached;

    const dataUrl = this.noteDataUrls[noteName];
    if (!dataUrl) return null;

    try {
      const arrayBuffer = base64DataUrlToArrayBuffer(dataUrl);
      const buffer = await ctx.decodeAudioData(arrayBuffer);
      const { loopStart, loopEnd } = computeLoopRegion(buffer);
      const sample: TrumpetSample = {
        buffer,
        midi: clampedMidi,
        noteName,
        loopStart,
        loopEnd,
      };
      this.decodedCache.set(noteName, sample);
      return sample;
    } catch {
      return null;
    }
  }

  /**
   * Returns the closest already-decoded trumpet sample for zero-latency
   * synchronous playback start inside a pointer/key press handler.
   */
  public getBestCachedSample(targetMidi: number): { sample: TrumpetSample; playbackRate: number } | null {
    if (this.decodedCache.size === 0) return null;
    let best: TrumpetSample | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const sample of this.decodedCache.values()) {
      const dist = Math.abs(sample.midi - targetMidi);
      if (dist < bestDist) {
        bestDist = dist;
        best = sample;
      }
    }
    if (!best) return null;
    const playbackRate = Math.pow(2, (targetMidi - best.midi) / 12);
    return { sample: best, playbackRate };
  }

  public dispose(): void {
    this.decodedCache.clear();
    this.noteDataUrls = null;
    this.listeners.clear();
    this.loadingPromise = null;
    this.status = 'idle';
  }
}

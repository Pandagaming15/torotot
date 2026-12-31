import type { ReverbPresetId } from '../types/torotot';

export interface ReverbPresetSpec {
  id: ReverbPresetId;
  label: string;
  description: string;
  durationSec: number;
  decayPower: number;
  preDelaySec: number;
  /** Lowpass damping cutoff for warm, natural speaker tail (Hz) */
  dampingHz: number;
  /** Highpass cutoff so reverb stays clean and never muddies low-end bass (Hz) */
  highpassHz: number;
  /** Early reflection tap timings in seconds */
  earlyTaps: Array<{ time: number; gain: number; pan: number }>;
}

export const REVERB_PRESETS: ReverbPresetSpec[] = [
  {
    id: 'off',
    label: 'Dry',
    description: 'Direct horn sound with no room reverb',
    durationSec: 0,
    decayPower: 1,
    preDelaySec: 0,
    dampingHz: 6000,
    highpassHz: 180,
    earlyTaps: [],
  },
  {
    id: 'street',
    label: 'Street',
    description: 'Natural outdoor wall reflections tuned for speakers',
    durationSec: 1.25,
    decayPower: 2.8,
    preDelaySec: 0.018,
    dampingHz: 4200,
    highpassHz: 210,
    earlyTaps: [
      { time: 0.022, gain: 0.42, pan: -0.65 },
      { time: 0.039, gain: 0.36, pan: 0.7 },
      { time: 0.071, gain: 0.25, pan: -0.3 },
      { time: 0.118, gain: 0.18, pan: 0.45 },
    ],
  },
  {
    id: 'stadium',
    label: 'Stadium',
    description: 'Wide arena acoustics with big stereo splash',
    durationSec: 2.25,
    decayPower: 2.35,
    preDelaySec: 0.036,
    dampingHz: 3600,
    highpassHz: 220,
    earlyTaps: [
      { time: 0.048, gain: 0.46, pan: -0.85 },
      { time: 0.084, gain: 0.42, pan: 0.85 },
      { time: 0.145, gain: 0.3, pan: -0.5 },
      { time: 0.215, gain: 0.24, pan: 0.55 },
      { time: 0.31, gain: 0.16, pan: -0.25 },
    ],
  },
  {
    id: 'valley',
    label: 'Valley',
    description: 'Huge open-air train horn echo across hills',
    durationSec: 3.1,
    decayPower: 1.95,
    preDelaySec: 0.055,
    dampingHz: 2700,
    highpassHz: 240,
    earlyTaps: [
      { time: 0.11, gain: 0.48, pan: -0.9 },
      { time: 0.19, gain: 0.38, pan: 0.82 },
      { time: 0.34, gain: 0.28, pan: -0.6 },
      { time: 0.52, gain: 0.22, pan: 0.65 },
      { time: 0.78, gain: 0.14, pan: -0.35 },
    ],
  },
];

export const REVERB_PRESET_MAP: Record<ReverbPresetId, ReverbPresetSpec> =
  REVERB_PRESETS.reduce(
    (acc, preset) => {
      acc[preset.id] = preset;
      return acc;
    },
    {} as Record<ReverbPresetId, ReverbPresetSpec>
  );

/** Deterministic PRNG so stereo impulse responses are consistent & artifact-free */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a realistic, warm stereo impulse response for Web Audio ConvolverNode.
 * Combines distinct early stereo reflections with a smoothly lowpass-damped diffuse
 * tail so train and air horns sound wide, deep, and natural on both phone speakers
 * and desktop monitors without harsh metallic ringing.
 */
export function buildStereoImpulseResponse(
  ctx: BaseAudioContext,
  presetId: ReverbPresetId
): AudioBuffer | null {
  const spec = REVERB_PRESET_MAP[presetId];
  if (!spec || spec.durationSec <= 0) return null;

  const sampleRate = ctx.sampleRate;
  const totalSamples = Math.max(1, Math.floor(sampleRate * spec.durationSec));
  const buffer = ctx.createBuffer(2, totalSamples, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  const randL = mulberry32(presetId === 'street' ? 101 : presetId === 'stadium' ? 202 : 303);
  const randR = mulberry32(presetId === 'street' ? 404 : presetId === 'stadium' ? 505 : 606);

  // Inject distinct stereo early reflections first
  for (const tap of spec.earlyTaps) {
    const idx = Math.floor(tap.time * sampleRate);
    if (idx >= 0 && idx < totalSamples - 4) {
      const lGain = tap.gain * Math.cos(((tap.pan + 1) * Math.PI) / 4);
      const rGain = tap.gain * Math.sin(((tap.pan + 1) * Math.PI) / 4);
      left[idx] += lGain;
      right[idx] += rGain;
      // Soft two-sample smear prevents sharp clicky spike on tiny speakers
      left[idx + 1] += lGain * 0.45;
      right[idx + 1] += rGain * 0.45;
    }
  }

  // Diffuse exponentially decaying stereo noise tail with progressive high-frequency damping
  const preDelaySamples = Math.floor(spec.preDelaySec * sampleRate);
  const baseCutoff = spec.dampingHz;
  let lpL = 0;
  let lpR = 0;

  for (let i = preDelaySamples; i < totalSamples; i++) {
    const progress = (i - preDelaySamples) / Math.max(1, totalSamples - preDelaySamples);
    // Gentle onset swell over first ~35ms so the tail blooms naturally
    const onset = Math.min(1, (i - preDelaySamples) / Math.max(1, sampleRate * 0.035));
    const env = onset * Math.pow(1 - progress, spec.decayPower);

    // Progressive darkening mimics air absorption over distance
    const fc = Math.max(650, baseCutoff * (1 - progress * 0.68));
    const alpha = Math.min(1, (2 * Math.PI * fc) / sampleRate);

    const nL = randL() * 2 - 1;
    const nR = randR() * 2 - 1;
    lpL += alpha * (nL - lpL);
    lpR += alpha * (nR - lpR);

    left[i] += lpL * env * 0.62;
    right[i] += lpR * env * 0.62;
  }

  // Normalize RMS energy gently so switching spaces keeps consistent speaker loudness
  let energy = 0;
  for (let i = 0; i < totalSamples; i++) {
    energy += left[i] * left[i] + right[i] * right[i];
  }
  const rms = Math.sqrt(energy / (totalSamples * 2));
  const norm = rms > 1e-5 ? 0.14 / rms : 1;
  for (let i = 0; i < totalSamples; i++) {
    left[i] *= norm;
    right[i] *= norm;
  }

  return buffer;
}

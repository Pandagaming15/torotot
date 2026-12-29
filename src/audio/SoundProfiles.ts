import type { SoundProfileId, SoundProfileSpec } from '../types/torotot';

/**
 * Generates Fourier harmonic coefficients approximating a narrow-duty-cycle
 * slapping plastic/Mylar diaphragm pulse wave (~18-24% duty cycle).
 * This produces the unmistakable bright, nasal, reedy honk of a Filipino
 * plastic torotot rather than a smooth orchestral trumpet or clean synth beep.
 */
function buildReedPulseHarmonics(duty: number, count: number, tilt: number): number[] {
  const harmonics: number[] = [0];
  for (let n = 1; n <= count; n++) {
    // Pulse train Fourier magnitude: |sin(n * pi * d)| / (n * pi * d)
    const sinc = Math.abs(Math.sin(n * Math.PI * duty)) / (n * Math.PI * duty);
    // Boost nasal upper-mid partials slightly for bright plastic toy buzz
    const plasticBoost = 1 + 0.55 * Math.exp(-Math.pow((n - 4.5) / 2.8, 2));
    const rolloff = Math.pow(n, -tilt);
    harmonics.push(Math.max(0.015, sinc * plasticBoost * rolloff));
  }
  return harmonics;
}

export interface TorototProfileExtra {
  /** Sub-harmonic reed rattle/buzz modulation frequency (Hz) */
  buzzRate: number;
  /** Depth of amplitude buzz rattle (0..0.45) */
  buzzAmpDepth: number;
  /** Depth of fast pitch rasp FM wobble (cents) */
  buzzPitchCents: number;
  /** Slight upward chirp overshoot on attack (ratio, e.g. 1.035) */
  attackChirpRatio: number;
  /** Pitch sag ratio when air cuts off on release (e.g. 0.84) */
  releaseDropRatio: number;
  /** Optional rhythmic street-celebration pulse gating (Hz, 0 = steady sustain) */
  rapidPulseHz: number;
}

export const SOUND_PROFILE_EXTRAS: Record<SoundProfileId, TorototProfileExtra> = {
  classic: {
    buzzRate: 41,
    buzzAmpDepth: 0.24,
    buzzPitchCents: 36,
    attackChirpRatio: 1.045,
    releaseDropRatio: 0.83,
    rapidPulseHz: 0,
  },
  high: {
    buzzRate: 49,
    buzzAmpDepth: 0.2,
    buzzPitchCents: 32,
    attackChirpRatio: 1.06,
    releaseDropRatio: 0.86,
    rapidPulseHz: 0,
  },
  low: {
    buzzRate: 31,
    buzzAmpDepth: 0.3,
    buzzPitchCents: 44,
    attackChirpRatio: 1.03,
    releaseDropRatio: 0.79,
    rapidPulseHz: 0,
  },
  festive: {
    buzzRate: 44,
    buzzAmpDepth: 0.26,
    buzzPitchCents: 42,
    attackChirpRatio: 1.055,
    releaseDropRatio: 0.82,
    rapidPulseHz: 5.5, // energetic New Year toot-toot-toot cadence!
  },
};

export const SOUND_PROFILES: SoundProfileSpec[] = [
  {
    id: 'classic',
    label: 'Classic Torotot',
    description: 'Authentic bright, raspy Filipino plastic party-horn honk',
    baseFrequency: 554.37, // C#5 — unmistakable handheld plastic torotot pitch!
    harmonics: buildReedPulseHarmonics(0.19, 28, 0.26),
    detuneRatio: 1.013,
    detuneGain: 0.34,
    formants: [
      { freq: 1180, q: 3.6, gain: 1.15 }, // nasal hollow plastic cone
      { freq: 2150, q: 4.1, gain: 1.25 }, // signature sharp toy-horn honk
      { freq: 3420, q: 2.8, gain: 0.68 }, // crackling Mylar reed edge
    ],
    breathFreq: 2400,
    breathGain: 0.24,
    drive: 4.6,
    vibratoRate: 6.8,
    vibratoDepthCents: 20,
    driftRate: 2.2,
    driftDepthCents: 26,
    attackTime: 0.022,
    releaseTime: 0.115,
    lowpassFreq: 5200,
  },
  {
    id: 'high',
    label: 'High Squeaky',
    description: 'Smaller high-pitched toy horn for loud fiesta blasts',
    baseFrequency: 739.99, // F#5
    harmonics: buildReedPulseHarmonics(0.16, 24, 0.24),
    detuneRatio: 1.015,
    detuneGain: 0.3,
    formants: [
      { freq: 1520, q: 3.8, gain: 1.1 },
      { freq: 2680, q: 4.3, gain: 1.3 },
      { freq: 4100, q: 2.6, gain: 0.64 },
    ],
    breathFreq: 3100,
    breathGain: 0.25,
    drive: 4.8,
    vibratoRate: 8.1,
    vibratoDepthCents: 22,
    driftRate: 2.6,
    driftDepthCents: 28,
    attackTime: 0.018,
    releaseTime: 0.095,
    lowpassFreq: 6400,
  },
  {
    id: 'low',
    label: 'Big Jumbo',
    description: 'Deeper, heavier honking New Year torotot with loud rattle',
    baseFrequency: 349.23, // F4
    harmonics: buildReedPulseHarmonics(0.24, 32, 0.2),
    detuneRatio: 1.011,
    detuneGain: 0.42,
    formants: [
      { freq: 820, q: 3.2, gain: 1.2 },
      { freq: 1540, q: 3.9, gain: 1.18 },
      { freq: 2560, q: 2.5, gain: 0.68 },
    ],
    breathFreq: 1850,
    breathGain: 0.22,
    drive: 5.2,
    vibratoRate: 5.4,
    vibratoDepthCents: 18,
    driftRate: 1.75,
    driftDepthCents: 24,
    attackTime: 0.03,
    releaseTime: 0.135,
    lowpassFreq: 4200,
  },
  {
    id: 'festive',
    label: 'Party Toots',
    description: 'Rhythmic New Year street toot-toot-toot bursts',
    baseFrequency: 622.25, // Eb5
    harmonics: buildReedPulseHarmonics(0.18, 26, 0.24),
    detuneRatio: 1.014,
    detuneGain: 0.36,
    formants: [
      { freq: 1320, q: 3.7, gain: 1.16 },
      { freq: 2380, q: 4.2, gain: 1.28 },
      { freq: 3750, q: 2.8, gain: 0.65 },
    ],
    breathFreq: 2650,
    breathGain: 0.26,
    drive: 4.9,
    vibratoRate: 7.4,
    vibratoDepthCents: 28,
    driftRate: 2.9,
    driftDepthCents: 34,
    attackTime: 0.018,
    releaseTime: 0.09,
    lowpassFreq: 5600,
  },
];

export const SOUND_PROFILE_MAP: Record<SoundProfileId, SoundProfileSpec> =
  SOUND_PROFILES.reduce(
    (acc, profile) => {
      acc[profile.id] = profile;
      return acc;
    },
    {} as Record<SoundProfileId, SoundProfileSpec>
  );

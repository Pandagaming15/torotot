export type TorototColorId =
  | 'red'
  | 'yellow'
  | 'blue'
  | 'green'
  | 'orange'
  | 'rainbow'
  | 'multicolor';

export type SoundProfileId = 'classic' | 'high' | 'low' | 'festive';

export type AudioEngineMode = 'synth' | 'soundfont';

export type ReverbPresetId = 'off' | 'street' | 'stadium' | 'valley';

export type ChordModeId = 'single' | 'freight';

export type BlastPatternId = 'double' | 'crossing' | 'fanfare';

export type EnvironmentId = 'studio' | 'festive';

export type CameraPresetId = 'hero' | 'bell' | 'mouthpiece' | 'side';

export interface TorototColorPreset {
  id: TorototColorId;
  label: string;
  swatchCss: string;
  primaryHex: string;
  attenuationHex: string;
  accentHex: string;
  isPattern: boolean;
}

export interface SoundProfileSpec {
  id: SoundProfileId;
  label: string;
  description: string;
  /** Fundamental reed buzz frequency in Hz before user pitch adjustment */
  baseFrequency: number;
  /** Harmonic amplitude array for PeriodicWave (index 0 = DC, 1 = fundamental, ...) */
  harmonics: number[];
  /** Secondary slight detuned reed oscillator ratio */
  detuneRatio: number;
  detuneGain: number;
  /** Nasal plastic horn body resonance bandpass frequencies (Hz) */
  formants: Array<{ freq: number; q: number; gain: number }>;
  /** Breath noise filter center frequency (Hz) */
  breathFreq: number;
  breathGain: number;
  /** Waveshaper drive amount (controlled saturation for buzzing reed bite) */
  drive: number;
  /** Low-frequency pitch flutter rate (Hz) and depth (cents) */
  vibratoRate: number;
  vibratoDepthCents: number;
  /** Slow breath pressure drift rate (Hz) and depth (cents) */
  driftRate: number;
  driftDepthCents: number;
  /** Attack/release timing in seconds */
  attackTime: number;
  releaseTime: number;
  /** Post-filter lowpass ceiling to keep tone warm & avoid digital harshness */
  lowpassFreq: number;
}

export const TOROTOT_COLOR_PRESETS: TorototColorPreset[] = [
  {
    id: 'red',
    label: 'Fiesta Red',
    swatchCss: '#e62e36',
    primaryHex: '#e62e36',
    attenuationHex: '#a3131b',
    accentHex: '#ff5259',
    isPattern: false,
  },
  {
    id: 'yellow',
    label: 'Sun Yellow',
    swatchCss: '#ffc814',
    primaryHex: '#ffc814',
    attenuationHex: '#c98800',
    accentHex: '#ffe066',
    isPattern: false,
  },
  {
    id: 'blue',
    label: 'Royal Blue',
    swatchCss: '#1859d8',
    primaryHex: '#1859d8',
    attenuationHex: '#0a2d82',
    accentHex: '#4b86ff',
    isPattern: false,
  },
  {
    id: 'green',
    label: 'Bright Green',
    swatchCss: '#16ad4e',
    primaryHex: '#16ad4e',
    attenuationHex: '#0b692e',
    accentHex: '#3dd675',
    isPattern: false,
  },
  {
    id: 'orange',
    label: 'Tangerine',
    swatchCss: '#f56e16',
    primaryHex: '#f56e16',
    attenuationHex: '#a83c00',
    accentHex: '#ff964d',
    isPattern: false,
  },
  {
    id: 'rainbow',
    label: 'Rainbow',
    swatchCss: 'linear-gradient(135deg, #ef4444, #f59e0b, #eab308, #22c55e, #3b82f6, #a855f7)',
    primaryHex: '#ef4444',
    attenuationHex: '#3b82f6',
    accentHex: '#f59e0b',
    isPattern: true,
  },
  {
    id: 'multicolor',
    label: 'Philippine Fiesta',
    swatchCss: 'linear-gradient(135deg, #1859d8 0%, #1859d8 33%, #ffc814 33%, #ffc814 66%, #e62e36 66%, #e62e36 100%)',
    primaryHex: '#1859d8',
    attenuationHex: '#e62e36',
    accentHex: '#ffc814',
    isPattern: true,
  },
];

export const COLOR_MAP: Record<TorototColorId, TorototColorPreset> =
  TOROTOT_COLOR_PRESETS.reduce(
    (acc, preset) => {
      acc[preset.id] = preset;
      return acc;
    },
    {} as Record<TorototColorId, TorototColorPreset>
  );

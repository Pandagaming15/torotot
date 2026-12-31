import React from 'react';
import { AudioLines, Play, Radio, Volume2, Waves } from 'lucide-react';
import { REVERB_PRESETS } from '../audio/ReverbEngine';
import { SOUND_PROFILES } from '../audio/SoundProfiles';
import type { SoundFontStatus } from '../audio/TrumpetSoundFont';
import { WaveformScope } from './WaveformScope';
import type {
  AudioEngineMode,
  ChordModeId,
  EnvironmentId,
  ReverbPresetId,
  SoundProfileId,
} from '../types/torotot';

interface AudioPanelProps {
  engineMode: AudioEngineMode;
  soundfontStatus: SoundFontStatus;
  profileId: SoundProfileId;
  reverbPreset: ReverbPresetId;
  reverbMix: number;
  bassBoostDb: number;
  echoEnabled: boolean;
  chordMode: ChordModeId;
  volume: number;
  pitchSemitones: number;
  muted: boolean;
  environment: EnvironmentId;
  accentHex: string;
  getWaveformData: (target: Float32Array) => boolean;
  onSelectEngineMode: (mode: AudioEngineMode) => void;
  onSelectProfile: (id: SoundProfileId) => void;
  onSelectReverbPreset: (preset: ReverbPresetId) => void;
  onChangeReverbMix: (mix: number) => void;
  onChangeBassBoost: (db: number) => void;
  onToggleEcho: (enabled: boolean) => void;
  onChangeChordMode: (mode: ChordModeId) => void;
  onChangeVolume: (v: number) => void;
  onChangePitch: (st: number) => void;
  onTestSound: () => void;
}

export const AudioPanel: React.FC<AudioPanelProps> = ({
  engineMode,
  soundfontStatus,
  profileId,
  reverbPreset,
  reverbMix,
  bassBoostDb,
  echoEnabled,
  chordMode,
  volume,
  pitchSemitones,
  muted,
  environment,
  accentHex,
  getWaveformData,
  onSelectEngineMode,
  onSelectProfile,
  onSelectReverbPreset,
  onChangeReverbMix,
  onChangeBassBoost,
  onToggleEcho,
  onChangeChordMode,
  onChangeVolume,
  onChangePitch,
  onTestSound,
}) => {
  const isDark = environment === 'festive';
  const pitchLabel =
    pitchSemitones === 0
      ? '0 st'
      : `${pitchSemitones > 0 ? '+' : ''}${pitchSemitones} st`;

  const statusNote =
    engineMode === 'soundfont'
      ? soundfontStatus === 'loading'
        ? 'Loading trumpet samples…'
        : soundfontStatus === 'error'
          ? 'Offline — using Real Horn'
          : soundfontStatus === 'ready'
            ? 'FluidR3_GM Trumpet ready'
            : ''
      : 'Speaker-tuned stereo horn master';

  return (
    <div className="flex w-full flex-col gap-2.5 max-h-[42vh] overflow-y-auto pr-0.5 sm:max-h-none sm:overflow-visible sm:pr-0">
      {/* Engine mode switcher + live scope */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`flex items-center gap-1 rounded-lg p-0.5 ${
            isDark ? 'bg-white/8' : 'bg-slate-100'
          }`}
          role="group"
          aria-label="Audio engine"
        >
          <button
            type="button"
            onClick={() => onSelectEngineMode('synth')}
            aria-pressed={engineMode === 'synth'}
            className={[
              'cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors',
              engineMode === 'synth'
                ? isDark
                  ? 'bg-white/18 text-white'
                  : 'bg-white text-slate-900 shadow-xs'
                : isDark
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900',
            ].join(' ')}
          >
            Real Horn
          </button>
          <button
            type="button"
            onClick={() => onSelectEngineMode('soundfont')}
            aria-pressed={engineMode === 'soundfont'}
            className={[
              'cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors',
              engineMode === 'soundfont'
                ? isDark
                  ? 'bg-white/18 text-white'
                  : 'bg-white text-slate-900 shadow-xs'
                : isDark
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900',
            ].join(' ')}
          >
            Trumpet SoundFont
          </button>
        </div>

        {/* Chord & Echo quick switches */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeChordMode(chordMode === 'freight' ? 'single' : 'freight')}
            aria-pressed={chordMode === 'freight'}
            title="Layer 3-tone locomotive major triad chord"
            className={[
              'flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors',
              chordMode === 'freight'
                ? 'text-white'
                : isDark
                  ? 'bg-white/8 text-slate-300 hover:bg-white/14 hover:text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
            ].join(' ')}
            style={chordMode === 'freight' ? { backgroundColor: accentHex } : undefined}
          >
            <AudioLines className="h-3.5 w-3.5" />
            <span>3-Tone Chord</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleEcho(!echoEnabled)}
            aria-pressed={echoEnabled}
            title="Add rhythmic outdoor valley slapback echo"
            className={[
              'flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors',
              echoEnabled
                ? 'text-white'
                : isDark
                  ? 'bg-white/8 text-slate-300 hover:bg-white/14 hover:text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
            ].join(' ')}
            style={echoEnabled ? { backgroundColor: accentHex } : undefined}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>Echo</span>
          </button>
        </div>

        {statusNote && (
          <span
            className={`hidden text-[11px] font-medium md:inline ${
              soundfontStatus === 'error' && engineMode === 'soundfont'
                ? 'text-amber-600 dark:text-amber-400'
                : isDark
                  ? 'text-slate-400'
                  : 'text-slate-500'
            }`}
          >
            {statusNote}
          </span>
        )}
      </div>

      {/* Live Waveform Oscilloscope */}
      <WaveformScope
        getWaveformData={getWaveformData}
        accentHex={accentHex}
        environment={environment}
      />

      {/* Sound profile selector */}
      <div className="flex flex-wrap items-center gap-1.5">
        {SOUND_PROFILES.map((profile) => {
          const active = profile.id === profileId;
          return (
            <button
              key={profile.id}
              type="button"
              onClick={() => onSelectProfile(profile.id)}
              aria-pressed={active}
              title={profile.description}
              className={[
                'flex-1 cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2',
                active
                  ? 'text-white'
                  : isDark
                    ? 'bg-white/8 text-slate-200 hover:bg-white/14'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
              ].join(' ')}
              style={active ? { backgroundColor: accentHex } : undefined}
            >
              {profile.label}
            </button>
          );
        })}

        <button
          type="button"
          onClick={onTestSound}
          title="Play short test sound"
          aria-label="Test torotot sound"
          className={[
            'flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2',
            isDark
              ? 'bg-white/14 text-white hover:bg-white/22'
              : 'bg-slate-900 text-white hover:bg-slate-800',
          ].join(' ')}
        >
          <Play className="h-3.5 w-3.5" />
          <span>Test</span>
        </button>
      </div>

      {/* Acoustic Reverb Space selector */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`flex items-center gap-1 pr-1 text-xs font-medium shrink-0 ${
            isDark ? 'text-slate-300' : 'text-slate-600'
          }`}
        >
          <Waves className="h-3.5 w-3.5" />
          Reverb
        </span>
        {REVERB_PRESETS.map((preset) => {
          const active = preset.id === reverbPreset;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectReverbPreset(preset.id)}
              aria-pressed={active}
              title={preset.description}
              className={[
                'flex-1 cursor-pointer rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors',
                active
                  ? isDark
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-900 text-white'
                  : isDark
                    ? 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900',
              ].join(' ')}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Volume, Pitch, Reverb Mix & Speaker Bass sliders */}
      <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
        <label className="flex items-center gap-2">
          <Volume2
            className={`h-3.5 w-3.5 shrink-0 ${
              isDark ? 'text-slate-300' : 'text-slate-500'
            }`}
          />
          <span
            className={`w-12 shrink-0 text-xs font-medium ${
              isDark ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            Volume
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
            aria-label="Master volume"
            className="torotot-slider flex-1"
            style={{ accentColor: accentHex }}
          />
          <span
            className={`w-9 shrink-0 text-right font-mono text-[11px] tabular-nums ${
              isDark ? 'text-slate-200' : 'text-slate-700'
            }`}
          >
            {muted ? 'Mute' : `${Math.round(volume * 100)}%`}
          </span>
        </label>

        <label className="flex items-center gap-2">
          <span
            className={`w-12 shrink-0 text-xs font-medium ${
              isDark ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            Pitch
          </span>
          <input
            type="range"
            min={-7}
            max={7}
            step={1}
            value={pitchSemitones}
            onChange={(e) => onChangePitch(parseInt(e.target.value, 10))}
            aria-label="Pitch adjustment in semitones"
            className="torotot-slider flex-1"
            style={{ accentColor: accentHex }}
          />
          <span
            className={`w-9 shrink-0 text-right font-mono text-[11px] tabular-nums ${
              isDark ? 'text-slate-200' : 'text-slate-700'
            }`}
          >
            {pitchLabel}
          </span>
        </label>

        <label className="flex items-center gap-2">
          <span
            className={`w-12 shrink-0 text-xs font-medium ${
              isDark ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            Space
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={reverbMix}
            disabled={reverbPreset === 'off'}
            onChange={(e) => onChangeReverbMix(parseFloat(e.target.value))}
            aria-label="Reverb wet mix"
            className="torotot-slider flex-1 disabled:opacity-40"
            style={{ accentColor: accentHex }}
          />
          <span
            className={`w-9 shrink-0 text-right font-mono text-[11px] tabular-nums ${
              isDark ? 'text-slate-200' : 'text-slate-700'
            }`}
          >
            {reverbPreset === 'off' ? 'Off' : `${Math.round(reverbMix * 100)}%`}
          </span>
        </label>

        <label className="flex items-center gap-2">
          <span
            className={`w-12 shrink-0 text-xs font-medium ${
              isDark ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            Bass
          </span>
          <input
            type="range"
            min={0}
            max={7}
            step={0.5}
            value={bassBoostDb}
            onChange={(e) => onChangeBassBoost(parseFloat(e.target.value))}
            aria-label="Speaker bass boost in decibels"
            className="torotot-slider flex-1"
            style={{ accentColor: accentHex }}
          />
          <span
            className={`w-9 shrink-0 text-right font-mono text-[11px] tabular-nums ${
              isDark ? 'text-slate-200' : 'text-slate-700'
            }`}
          >
            +{bassBoostDb.toFixed(1)}
          </span>
        </label>
      </div>
    </div>
  );
};

import React from 'react';
import { Play, Volume2 } from 'lucide-react';
import { SOUND_PROFILES } from '../audio/SoundProfiles';
import type { SoundFontStatus } from '../audio/TrumpetSoundFont';
import type { AudioEngineMode, EnvironmentId, SoundProfileId } from '../types/torotot';

interface AudioPanelProps {
  engineMode: AudioEngineMode;
  soundfontStatus: SoundFontStatus;
  profileId: SoundProfileId;
  volume: number;
  pitchSemitones: number;
  muted: boolean;
  environment: EnvironmentId;
  accentHex: string;
  onSelectEngineMode: (mode: AudioEngineMode) => void;
  onSelectProfile: (id: SoundProfileId) => void;
  onChangeVolume: (v: number) => void;
  onChangePitch: (st: number) => void;
  onTestSound: () => void;
}

export const AudioPanel: React.FC<AudioPanelProps> = ({
  engineMode,
  soundfontStatus,
  profileId,
  volume,
  pitchSemitones,
  muted,
  environment,
  accentHex,
  onSelectEngineMode,
  onSelectProfile,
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
          ? 'Offline — using Real Torotot'
          : soundfontStatus === 'ready'
            ? 'FluidR3_GM Trumpet ready'
            : ''
      : 'Physical reed & cone waveguide';

  return (
    <div className="flex w-full flex-col gap-2.5">
      {/* Engine mode switcher */}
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
            Real Torotot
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

        {statusNote && (
          <span
            className={`text-[11px] font-medium ${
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
                'flex-1 cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2',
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
            'flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2',
            isDark
              ? 'bg-white/14 text-white hover:bg-white/22'
              : 'bg-slate-900 text-white hover:bg-slate-800',
          ].join(' ')}
        >
          <Play className="h-3.5 w-3.5" />
          <span>Test</span>
        </button>
      </div>

      {/* Volume and Pitch sliders */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2.5">
          <Volume2
            className={`h-4 w-4 shrink-0 ${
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
            className={`w-9 shrink-0 text-right font-mono text-xs tabular-nums ${
              isDark ? 'text-slate-200' : 'text-slate-700'
            }`}
          >
            {muted ? 'Mute' : `${Math.round(volume * 100)}%`}
          </span>
        </label>

        <label className="flex items-center gap-2.5">
          <span
            className={`w-11 shrink-0 text-xs font-medium ${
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
            className={`w-10 shrink-0 text-right font-mono text-xs tabular-nums ${
              isDark ? 'text-slate-200' : 'text-slate-700'
            }`}
          >
            {pitchLabel}
          </span>
        </label>
      </div>
    </div>
  );
};

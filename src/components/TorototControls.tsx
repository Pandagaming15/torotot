import React from 'react';
import { PartyPopper, Repeat2, Sparkles, TrainFront, Wind } from 'lucide-react';
import type { BlastPatternId, EnvironmentId } from '../types/torotot';

interface TorototControlsProps {
  isBlowing: boolean;
  intensity: number;
  activePattern: BlastPatternId | null;
  environment: EnvironmentId;
  accentHex: string;
  blowButtonHandlers: React.ButtonHTMLAttributes<HTMLButtonElement>;
  onPlayPattern: (pattern: BlastPatternId) => void;
  onFireConfetti: () => void;
}

const PATTERN_ACTIONS: Array<{
  id: BlastPatternId;
  label: string;
  title: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'double',
    label: 'Double Toot',
    title: 'Two crisp horn blasts',
    icon: Repeat2,
  },
  {
    id: 'crossing',
    label: 'Train Crossing',
    title: 'Authentic railroad crossing signal (long-long-short-long)',
    icon: TrainFront,
  },
  {
    id: 'fanfare',
    label: 'Party Fanfare',
    title: 'Three-hit New Year celebration blast',
    icon: PartyPopper,
  },
];

export const TorototControls: React.FC<TorototControlsProps> = ({
  isBlowing,
  intensity,
  activePattern,
  environment,
  accentHex,
  blowButtonHandlers,
  onPlayPattern,
  onFireConfetti,
}) => {
  const isDark = environment === 'festive';
  const pct = Math.round(Math.min(1, Math.max(0, intensity)) * 100);

  return (
    <div className="flex w-full flex-col gap-2">
      <button
        type="button"
        {...blowButtonHandlers}
        aria-pressed={isBlowing}
        aria-label="Hold to blow torotot"
        className={[
          'group relative flex h-13 w-full cursor-pointer items-center justify-center gap-2.5 overflow-hidden rounded-xl font-display text-sm font-bold tracking-wide text-white transition-transform duration-100 select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 sm:h-14 sm:text-base',
          isDark
            ? 'focus-visible:ring-amber-300 focus-visible:ring-offset-slate-900'
            : 'focus-visible:ring-slate-900 focus-visible:ring-offset-white',
          isBlowing ? 'scale-[0.985]' : 'hover:brightness-105 active:scale-[0.985]',
        ].join(' ')}
        style={{
          backgroundColor: accentHex,
          boxShadow: isBlowing
            ? `0 2px 10px -2px ${accentHex}99`
            : `0 6px 18px -6px ${accentHex}88`,
        }}
      >
        <Wind
          className={`h-5 w-5 transition-transform duration-150 ${
            isBlowing ? 'translate-x-1 scale-110' : ''
          }`}
          strokeWidth={2.4}
        />
        <span className="whitespace-nowrap">
          {isBlowing ? 'Blowing!' : 'Hold to Blow'}
        </span>
        <span className="hidden text-xs font-medium text-white/80 sm:inline">
          · Space
        </span>
      </button>

      {/* Automated horn blast patterns & confetti cannon */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {PATTERN_ACTIONS.map(({ id, label, title, icon: Icon }) => {
          const isRunning = activePattern === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onPlayPattern(id)}
              title={title}
              aria-pressed={isRunning}
              className={[
                'flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors',
                isRunning
                  ? 'border-transparent text-white'
                  : isDark
                    ? 'border-white/10 bg-white/6 text-slate-200 hover:bg-white/12'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100',
              ].join(' ')}
              style={isRunning ? { backgroundColor: accentHex } : undefined}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onFireConfetti}
          title="Pop a burst of fiesta confetti & shockwave ring from the bell"
          className={[
            'flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors',
            isDark
              ? 'border-amber-400/30 bg-amber-400/12 text-amber-200 hover:bg-amber-400/20'
              : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
          ].join(' ')}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>Confetti Pop</span>
        </button>
      </div>

      {/* Blowing intensity meter */}
      <div className="flex items-center gap-2.5 px-0.5">
        <span
          className={`shrink-0 text-[11px] font-medium ${
            isDark ? 'text-slate-300' : 'text-slate-500'
          }`}
        >
          Output
        </span>
        <div
          className={`h-1.5 flex-1 overflow-hidden rounded-full ${
            isDark ? 'bg-white/12' : 'bg-slate-200'
          }`}
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Horn output intensity"
        >
          <div
            className="h-full rounded-full transition-[width,background-color] duration-75"
            style={{
              width: `${Math.max(0, pct)}%`,
              backgroundColor: accentHex,
            }}
          />
        </div>
        <span
          className={`w-8 shrink-0 text-right font-mono text-[11px] tabular-nums ${
            isDark ? 'text-slate-300' : 'text-slate-600'
          }`}
        >
          {pct}%
        </span>
      </div>
    </div>
  );
};

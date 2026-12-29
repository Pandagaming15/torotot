import React from 'react';
import { Wind } from 'lucide-react';
import type { EnvironmentId } from '../types/torotot';

interface TorototControlsProps {
  isBlowing: boolean;
  intensity: number;
  environment: EnvironmentId;
  accentHex: string;
  blowButtonHandlers: React.ButtonHTMLAttributes<HTMLButtonElement>;
}

export const TorototControls: React.FC<TorototControlsProps> = ({
  isBlowing,
  intensity,
  environment,
  accentHex,
  blowButtonHandlers,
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

      {/* Blowing intensity meter */}
      <div className="flex items-center gap-2.5 px-0.5">
        <span
          className={`shrink-0 text-[11px] font-medium ${
            isDark ? 'text-slate-300' : 'text-slate-500'
          }`}
        >
          Airflow
        </span>
        <div
          className={`h-1.5 flex-1 overflow-hidden rounded-full ${
            isDark ? 'bg-white/12' : 'bg-slate-200'
          }`}
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Blowing intensity"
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

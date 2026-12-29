import React from 'react';
import {
  TOROTOT_COLOR_PRESETS,
  type EnvironmentId,
  type TorototColorId,
} from '../types/torotot';

interface DesignSelectorProps {
  colorId: TorototColorId;
  environment: EnvironmentId;
  onSelectColor: (id: TorototColorId) => void;
}

export const DesignSelector: React.FC<DesignSelectorProps> = ({
  colorId,
  environment,
  onSelectColor,
}) => {
  const isDark = environment === 'festive';

  return (
    <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
      {TOROTOT_COLOR_PRESETS.map((preset) => {
        const selected = preset.id === colorId;
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => onSelectColor(preset.id)}
            title={preset.label}
            aria-label={`Color: ${preset.label}`}
            aria-pressed={selected}
            className={[
              'group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2',
              selected
                ? isDark
                  ? 'bg-white/14 text-white ring-1 ring-white/40'
                  : 'bg-slate-900/6 text-slate-900 ring-1 ring-slate-900/25'
                : isDark
                  ? 'text-slate-300 hover:bg-white/8 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-900/4 hover:text-slate-900',
            ].join(' ')}
          >
            <span
              className="block h-5 w-5 shrink-0 rounded-full border border-black/15 shadow-inner transition-transform duration-150 group-hover:scale-105"
              style={{ background: preset.swatchCss }}
            />
            <span className="hidden whitespace-nowrap md:inline">{preset.label}</span>
          </button>
        );
      })}
    </div>
  );
};

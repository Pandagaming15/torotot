import React from 'react';
import {
  Camera,
  RotateCcw,
  Sparkles,
  Sun,
  X,
  RefreshCw,
} from 'lucide-react';
import type { CameraPresetId, EnvironmentId } from '../types/torotot';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  environment: EnvironmentId;
  onChangeEnvironment: (env: EnvironmentId) => void;
  effectsEnabled: boolean;
  onToggleEffects: (enabled: boolean) => void;
  autoRotate: boolean;
  onToggleAutoRotate: (enabled: boolean) => void;
  onSelectCamera: (preset: CameraPresetId) => void;
  accentHex: string;
}

const CAMERA_OPTIONS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'hero', label: 'Hero 3/4' },
  { id: 'bell', label: 'Bell Opening' },
  { id: 'mouthpiece', label: 'Mouthpiece' },
  { id: 'side', label: 'Side Profile' },
];

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  onClose,
  environment,
  onChangeEnvironment,
  effectsEnabled,
  onToggleEffects,
  autoRotate,
  onToggleAutoRotate,
  onSelectCamera,
  accentHex,
}) => {
  if (!open) return null;
  const isDark = environment === 'festive';

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 14, 24, 0.42)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Simulator settings"
      onClick={onClose}
    >
      <div
        className={[
          'w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl border p-5 shadow-2xl',
          isDark
            ? 'border-white/12 bg-[#131b31] text-slate-100'
            : 'border-slate-200 bg-white text-slate-900',
        ].join(' ')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b pb-3.5 mb-4 border-current/10">
          <h2 className="font-display text-lg font-bold tracking-tight">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className={[
              'flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2',
              isDark
                ? 'text-slate-300 hover:bg-white/10 hover:text-white'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900',
            ].join(' ')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Environment selector */}
        <section className="mb-5">
          <div className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Environment
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChangeEnvironment('studio')}
              aria-pressed={environment === 'studio'}
              className={[
                'flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors',
                environment === 'studio'
                  ? 'border-transparent text-white'
                  : isDark
                    ? 'border-white/12 bg-white/5 text-slate-200 hover:bg-white/10'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100',
              ].join(' ')}
              style={
                environment === 'studio' ? { backgroundColor: accentHex } : undefined
              }
            >
              <Sun className="h-4 w-4" />
              <span>Clean Studio</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeEnvironment('festive')}
              aria-pressed={environment === 'festive'}
              className={[
                'flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors',
                environment === 'festive'
                  ? 'border-transparent text-white'
                  : isDark
                    ? 'border-white/12 bg-white/5 text-slate-200 hover:bg-white/10'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100',
              ].join(' ')}
              style={
                environment === 'festive' ? { backgroundColor: accentHex } : undefined
              }
            >
              <Sparkles className="h-4 w-4" />
              <span>New Year Night</span>
            </button>
          </div>
        </section>

        {/* Toggles */}
        <section className="mb-5 flex flex-col divide-y divide-current/8">
          <div className="flex items-center justify-between py-2.5">
            <div>
              <div className="text-sm font-medium">Airflow & Confetti Effects</div>
              <div
                className={`text-xs ${
                  isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                Air ribbons, puff particles, and New Year sparkles
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={effectsEnabled}
              onClick={() => onToggleEffects(!effectsEnabled)}
              className="relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors"
              style={{
                backgroundColor: effectsEnabled
                  ? accentHex
                  : isDark
                    ? 'rgba(255,255,255,0.16)'
                    : '#cbd5e1',
              }}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  effectsEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between py-2.5">
            <div>
              <div className="text-sm font-medium">Idle Auto-Rotation</div>
              <div
                className={`text-xs ${
                  isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                Slowly orbit the torotot when idle
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoRotate}
              onClick={() => onToggleAutoRotate(!autoRotate)}
              className="relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors"
              style={{
                backgroundColor: autoRotate
                  ? accentHex
                  : isDark
                    ? 'rgba(255,255,255,0.16)'
                    : '#cbd5e1',
              }}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  autoRotate ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </section>

        {/* Camera angles */}
        <section className="mb-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              <Camera className="h-3.5 w-3.5" />
              Camera View
            </span>
            <button
              type="button"
              onClick={() => onSelectCamera('hero')}
              className={`flex cursor-pointer items-center gap-1 text-xs font-medium transition-colors ${
                isDark
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {CAMERA_OPTIONS.map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => {
                  onSelectCamera(cam.id);
                  onClose();
                }}
                className={[
                  'cursor-pointer rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
                  isDark
                    ? 'border-white/12 bg-white/6 text-slate-200 hover:bg-white/12'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100',
                ].join(' ')}
              >
                {cam.label}
              </button>
            ))}
          </div>
        </section>

        {/* Uploaded Reference Photo */}
        <section className="border-t pt-4 border-current/10">
          <div className="mb-2 text-xs font-semibold text-slate-500">
            Reference Photograph
          </div>
          <div
            className={`overflow-hidden rounded-xl border ${
              isDark ? 'border-white/12 bg-white/5' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <img
              src="/assets/aistudio/image_bbe3974e.png"
              alt="Reference Filipino plastic torotot horns in red, green, blue, and yellow"
              className="h-36 w-full object-contain p-2 bg-white"
            />
          </div>
          <p
            className={`mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            <RefreshCw className="mt-0.5 h-3 w-3 shrink-0" />
            <span>
              Real Torotot mode uses a built-in physical-modeling AudioWorklet simulating a slapping plastic Mylar diaphragm and hollow conical horn waveguide—zero downloads or uploads required. You can also switch to the FluidR3_GM Trumpet SoundFont in the Sound tab.
            </span>
          </p>
        </section>
      </div>
    </div>
  );
};

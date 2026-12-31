import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Palette,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TorototControls } from './TorototControls';
import { DesignSelector } from './DesignSelector';
import { AudioPanel } from './AudioPanel';
import { SettingsDrawer } from './SettingsDrawer';
import { COLOR_MAP } from '../types/torotot';
import type { SoundFontStatus } from '../audio/TrumpetSoundFont';
import type {
  AudioEngineMode,
  BlastPatternId,
  CameraPresetId,
  ChordModeId,
  EnvironmentId,
  ReverbPresetId,
  SoundProfileId,
  TorototColorId,
} from '../types/torotot';

interface SimulatorUIProps {
  colorId: TorototColorId;
  onSelectColor: (id: TorototColorId) => void;
  engineMode: AudioEngineMode;
  soundfontStatus: SoundFontStatus;
  onSelectEngineMode: (mode: AudioEngineMode) => void;
  profileId: SoundProfileId;
  onSelectProfile: (id: SoundProfileId) => void;
  reverbPreset: ReverbPresetId;
  onSelectReverbPreset: (preset: ReverbPresetId) => void;
  reverbMix: number;
  onChangeReverbMix: (mix: number) => void;
  bassBoostDb: number;
  onChangeBassBoost: (db: number) => void;
  echoEnabled: boolean;
  onToggleEcho: (enabled: boolean) => void;
  chordMode: ChordModeId;
  onChangeChordMode: (mode: ChordModeId) => void;
  activePattern: BlastPatternId | null;
  onPlayPattern: (pattern: BlastPatternId) => void;
  onFireConfetti: () => void;
  getWaveformData: (target: Float32Array) => boolean;
  volume: number;
  onChangeVolume: (v: number) => void;
  pitchSemitones: number;
  onChangePitch: (st: number) => void;
  muted: boolean;
  onToggleMuted: () => void;
  onTestSound: () => void;
  environment: EnvironmentId;
  onChangeEnvironment: (env: EnvironmentId) => void;
  effectsEnabled: boolean;
  onToggleEffects: (enabled: boolean) => void;
  autoRotate: boolean;
  onToggleAutoRotate: (enabled: boolean) => void;
  onSelectCamera: (preset: CameraPresetId) => void;
  isBlowing: boolean;
  intensity: number;
  blowButtonHandlers: React.ButtonHTMLAttributes<HTMLButtonElement>;
}

type DockTab = 'play' | 'color' | 'sound';

export const SimulatorUI: React.FC<SimulatorUIProps> = ({
  colorId,
  onSelectColor,
  engineMode,
  soundfontStatus,
  onSelectEngineMode,
  profileId,
  onSelectProfile,
  reverbPreset,
  onSelectReverbPreset,
  reverbMix,
  onChangeReverbMix,
  bassBoostDb,
  onChangeBassBoost,
  echoEnabled,
  onToggleEcho,
  chordMode,
  onChangeChordMode,
  activePattern,
  onPlayPattern,
  onFireConfetti,
  getWaveformData,
  volume,
  onChangeVolume,
  pitchSemitones,
  onChangePitch,
  muted,
  onToggleMuted,
  onTestSound,
  environment,
  onChangeEnvironment,
  effectsEnabled,
  onToggleEffects,
  autoRotate,
  onToggleAutoRotate,
  onSelectCamera,
  isBlowing,
  intensity,
  blowButtonHandlers,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('play');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const isDark = environment === 'festive';
  const preset = COLOR_MAP[colorId];
  const accentHex = preset.primaryHex === '#ffc814' ? '#d97706' : preset.primaryHex;

  // Fullscreen state tracking (supports web Fullscreen API + Electron preload bridge)
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Keyboard shortcut 'H' to toggle control dock visibility for unobstructed 3D inspection
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' ||
          e.target.tagName === 'TEXTAREA' ||
          e.target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
      if (e.key === 'r' || e.key === 'R') {
        onSelectCamera('hero');
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onSelectCamera]);

  const toggleFullscreen = async () => {
    try {
      const electronBridge = (
        window as unknown as {
          torototDesktop?: { toggleFullscreen?: () => Promise<boolean> };
        }
      ).torototDesktop;
      if (electronBridge?.toggleFullscreen) {
        const next = await electronBridge.toggleFullscreen();
        setIsFullscreen(next);
        return;
      }
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be restricted in embedded preview iframes
    }
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between safe-pad">
      {/* Minimalist Top Bar — solid/rgba surface, zero backdrop-blur over WebGL */}
      <header className="flex items-center justify-between gap-4 px-4 pt-3 sm:px-6 sm:pt-4">
        <div className="pointer-events-auto flex items-baseline gap-2.5">
          <h1
            className={`font-display text-lg font-extrabold tracking-tight whitespace-nowrap sm:text-xl ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            Torotot Simulator
          </h1>
          <span
            className={`hidden text-xs font-medium whitespace-nowrap sm:inline ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            Drag to orbit · Scroll to zoom
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectCamera('hero')}
            title="Reset camera (R)"
            aria-label="Reset camera view"
            className={[
              'flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2',
              isDark
                ? 'border-white/14 bg-[#141c33]/92 text-slate-200 hover:bg-[#1c2644] hover:text-white'
                : 'border-slate-200 bg-white/94 text-slate-700 hover:bg-white hover:text-slate-900 shadow-xs',
            ].join(' ')}
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleMuted}
            title={muted ? 'Unmute sound' : 'Mute sound'}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            aria-pressed={muted}
            className={[
              'flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2',
              muted
                ? 'border-transparent bg-red-600 text-white hover:bg-red-700'
                : isDark
                  ? 'border-white/14 bg-[#141c33]/92 text-slate-200 hover:bg-[#1c2644] hover:text-white'
                  : 'border-slate-200 bg-white/94 text-slate-700 hover:bg-white hover:text-slate-900 shadow-xs',
            ].join(' ')}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Settings & reference photo"
            aria-label="Open settings"
            className={[
              'flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2',
              isDark
                ? 'border-white/14 bg-[#141c33]/92 text-slate-200 hover:bg-[#1c2644] hover:text-white'
                : 'border-slate-200 bg-white/94 text-slate-700 hover:bg-white hover:text-slate-900 shadow-xs',
            ].join(' ')}
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className={[
              'flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2',
              isDark
                ? 'border-white/14 bg-[#141c33]/92 text-slate-200 hover:bg-[#1c2644] hover:text-white'
                : 'border-slate-200 bg-white/94 text-slate-700 hover:bg-white hover:text-slate-900 shadow-xs',
            ].join(' ')}
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {/* Collapsible Unified Bottom Control Dock — Zero Viewport Occlusion */}
      <div className="flex flex-col items-center px-3 pb-3 sm:px-6 sm:pb-5">
        {/* Collapse / Expand toggle */}
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-expanded={!dockCollapsed}
          aria-label={dockCollapsed ? 'Show controls' : 'Hide controls'}
          className={[
            'pointer-events-auto mb-1.5 flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2',
            isDark
              ? 'border-white/14 bg-[#141c33]/94 text-slate-200 hover:bg-[#1e2847]'
              : 'border-slate-200 bg-white/94 text-slate-600 hover:bg-white hover:text-slate-900 shadow-xs',
          ].join(' ')}
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Show controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Hide controls</span>
            </>
          )}
        </button>

        {/* Main Dock Surface */}
        {!dockCollapsed && (
          <div
            className={[
              'pointer-events-auto w-full max-w-[780px] rounded-2xl border p-3 shadow-lg transition-colors sm:p-3.5',
              isDark
                ? 'border-white/12 bg-[#131b31]/95 text-slate-100'
                : 'border-slate-200/90 bg-white/95 text-slate-900',
            ].join(' ')}
          >
            {/* Compact segmented tab bar inside dock */}
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div
                className={`flex items-center gap-1 rounded-lg p-0.5 ${
                  isDark ? 'bg-white/8' : 'bg-slate-100'
                }`}
                role="tablist"
                aria-label="Torotot control sections"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'play'}
                  onClick={() => setActiveTab('play')}
                  className={[
                    'cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors',
                    activeTab === 'play'
                      ? isDark
                        ? 'bg-white/16 text-white'
                        : 'bg-white text-slate-900 shadow-xs'
                      : isDark
                        ? 'text-slate-300 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900',
                  ].join(' ')}
                >
                  Blow
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'color'}
                  onClick={() => setActiveTab('color')}
                  className={[
                    'flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors',
                    activeTab === 'color'
                      ? isDark
                        ? 'bg-white/16 text-white'
                        : 'bg-white text-slate-900 shadow-xs'
                      : isDark
                        ? 'text-slate-300 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900',
                  ].join(' ')}
                >
                  <Palette className="h-3.5 w-3.5" />
                  <span>Color</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'sound'}
                  onClick={() => setActiveTab('sound')}
                  className={[
                    'flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors',
                    activeTab === 'sound'
                      ? isDark
                        ? 'bg-white/16 text-white'
                        : 'bg-white text-slate-900 shadow-xs'
                      : isDark
                        ? 'text-slate-300 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900',
                  ].join(' ')}
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Sound</span>
                </button>
              </div>

              {/* Quiet unboxed current state metadata */}
              <div
                className={`hidden items-center gap-2 text-xs sm:flex ${
                  isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full border border-black/15"
                  style={{ background: preset.swatchCss }}
                />
                <span>{preset.label}</span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">
                  {environment === 'festive' ? 'New Year Night' : 'Clean Studio'}
                </span>
              </div>
            </div>

            {/* Active Tab Body */}
            {activeTab === 'play' && (
              <div className="flex flex-col gap-3">
                <TorototControls
                  isBlowing={isBlowing}
                  intensity={intensity}
                  activePattern={activePattern}
                  environment={environment}
                  accentHex={accentHex}
                  blowButtonHandlers={blowButtonHandlers}
                  onPlayPattern={onPlayPattern}
                  onFireConfetti={onFireConfetti}
                />
                {/* Quick inline color dots directly accessible under Play on desktop/tablet */}
                <div className="flex items-center justify-center gap-2 pt-0.5">
                  <DesignSelector
                    colorId={colorId}
                    environment={environment}
                    onSelectColor={onSelectColor}
                  />
                </div>
              </div>
            )}

            {activeTab === 'color' && (
              <div className="flex flex-col gap-3">
                <DesignSelector
                  colorId={colorId}
                  environment={environment}
                  onSelectColor={onSelectColor}
                />
                <TorototControls
                  isBlowing={isBlowing}
                  intensity={intensity}
                  activePattern={activePattern}
                  environment={environment}
                  accentHex={accentHex}
                  blowButtonHandlers={blowButtonHandlers}
                  onPlayPattern={onPlayPattern}
                  onFireConfetti={onFireConfetti}
                />
              </div>
            )}

            {activeTab === 'sound' && (
              <div className="flex flex-col gap-3">
                <AudioPanel
                  engineMode={engineMode}
                  soundfontStatus={soundfontStatus}
                  profileId={profileId}
                  reverbPreset={reverbPreset}
                  reverbMix={reverbMix}
                  bassBoostDb={bassBoostDb}
                  echoEnabled={echoEnabled}
                  chordMode={chordMode}
                  volume={volume}
                  pitchSemitones={pitchSemitones}
                  muted={muted}
                  environment={environment}
                  accentHex={accentHex}
                  getWaveformData={getWaveformData}
                  onSelectEngineMode={onSelectEngineMode}
                  onSelectProfile={onSelectProfile}
                  onSelectReverbPreset={onSelectReverbPreset}
                  onChangeReverbMix={onChangeReverbMix}
                  onChangeBassBoost={onChangeBassBoost}
                  onToggleEcho={onToggleEcho}
                  onChangeChordMode={onChangeChordMode}
                  onChangeVolume={onChangeVolume}
                  onChangePitch={onChangePitch}
                  onTestSound={onTestSound}
                />
                <TorototControls
                  isBlowing={isBlowing}
                  intensity={intensity}
                  activePattern={activePattern}
                  environment={environment}
                  accentHex={accentHex}
                  blowButtonHandlers={blowButtonHandlers}
                  onPlayPattern={onPlayPattern}
                  onFireConfetti={onFireConfetti}
                />
              </div>
            )}
          </div>
        )}
      </div>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        environment={environment}
        onChangeEnvironment={onChangeEnvironment}
        effectsEnabled={effectsEnabled}
        onToggleEffects={onToggleEffects}
        autoRotate={autoRotate}
        onToggleAutoRotate={onToggleAutoRotate}
        onSelectCamera={onSelectCamera}
        accentHex={accentHex}
      />
    </div>
  );
};

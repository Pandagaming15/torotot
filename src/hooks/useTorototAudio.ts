import { useCallback, useEffect, useRef, useState } from 'react';
import { TorototAudioEngine, type TorototAudioState } from '../audio/TorototAudioEngine';
import type { SoundFontStatus } from '../audio/TrumpetSoundFont';
import type {
  AudioEngineMode,
  BlastPatternId,
  ChordModeId,
  ReverbPresetId,
  SoundProfileId,
} from '../types/torotot';

const STORAGE_KEY = 'torotot_audio_prefs_v5';

interface AudioPrefs {
  engineMode: AudioEngineMode;
  profileId: SoundProfileId;
  reverbPreset: ReverbPresetId;
  reverbMix: number;
  bassBoostDb: number;
  echoEnabled: boolean;
  chordMode: ChordModeId;
  volume: number;
  pitchSemitones: number;
  muted: boolean;
}

const VALID_REVERBS: ReverbPresetId[] = ['off', 'street', 'stadium', 'valley'];

function loadAudioPrefs(): AudioPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
      return {
        engineMode: parsed.engineMode === 'soundfont' ? 'soundfont' : 'synth',
        profileId:
          parsed.profileId === 'classic' ||
          parsed.profileId === 'high' ||
          parsed.profileId === 'low' ||
          parsed.profileId === 'festive'
            ? parsed.profileId
            : 'classic',
        reverbPreset: VALID_REVERBS.includes(parsed.reverbPreset as ReverbPresetId)
          ? (parsed.reverbPreset as ReverbPresetId)
          : 'street',
        reverbMix:
          typeof parsed.reverbMix === 'number' && !Number.isNaN(parsed.reverbMix)
            ? Math.max(0, Math.min(1, parsed.reverbMix))
            : 0.34,
        bassBoostDb:
          typeof parsed.bassBoostDb === 'number' && !Number.isNaN(parsed.bassBoostDb)
            ? Math.max(0, Math.min(7, parsed.bassBoostDb))
            : 3.5,
        echoEnabled: Boolean(parsed.echoEnabled),
        chordMode: parsed.chordMode === 'freight' ? 'freight' : 'single',
        volume:
          typeof parsed.volume === 'number' && !Number.isNaN(parsed.volume)
            ? Math.max(0, Math.min(1, parsed.volume))
            : 0.85,
        pitchSemitones:
          typeof parsed.pitchSemitones === 'number' && !Number.isNaN(parsed.pitchSemitones)
            ? Math.max(-7, Math.min(7, parsed.pitchSemitones))
            : 0,
        muted: Boolean(parsed.muted),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return {
    engineMode: 'synth',
    profileId: 'classic',
    reverbPreset: 'street',
    reverbMix: 0.34,
    bassBoostDb: 3.5,
    echoEnabled: false,
    chordMode: 'single',
    volume: 0.85,
    pitchSemitones: 0,
    muted: false,
  };
}

export function useTorototAudio() {
  const initial = useRef<AudioPrefs | null>(null);
  if (initial.current === null) {
    initial.current = loadAudioPrefs();
  }

  const [engineMode, setEngineModeState] = useState<AudioEngineMode>(initial.current.engineMode);
  const [soundfontStatus, setSoundfontStatus] = useState<SoundFontStatus>('idle');
  const [profileId, setProfileIdState] = useState<SoundProfileId>(initial.current.profileId);
  const [reverbPreset, setReverbPresetState] = useState<ReverbPresetId>(initial.current.reverbPreset);
  const [reverbMix, setReverbMixState] = useState<number>(initial.current.reverbMix);
  const [bassBoostDb, setBassBoostState] = useState<number>(initial.current.bassBoostDb);
  const [echoEnabled, setEchoState] = useState<boolean>(initial.current.echoEnabled);
  const [chordMode, setChordModeState] = useState<ChordModeId>(initial.current.chordMode);
  const [activePattern, setActivePattern] = useState<BlastPatternId | null>(null);
  const [volume, setVolumeState] = useState<number>(initial.current.volume);
  const [pitchSemitones, setPitchState] = useState<number>(initial.current.pitchSemitones);
  const [muted, setMutedState] = useState<boolean>(initial.current.muted);

  const engineRef = useRef<TorototAudioEngine | null>(null);

  useEffect(() => {
    const engine = new TorototAudioEngine();
    engine.setEngineMode(initial.current!.engineMode);
    engine.setProfile(initial.current!.profileId);
    engine.setReverbPreset(initial.current!.reverbPreset);
    engine.setReverbMix(initial.current!.reverbMix);
    engine.setBassBoostDb(initial.current!.bassBoostDb);
    engine.setEchoEnabled(initial.current!.echoEnabled);
    engine.setChordMode(initial.current!.chordMode);
    engine.setVolume(initial.current!.volume);
    engine.setPitchSemitones(initial.current!.pitchSemitones);
    engine.setMuted(initial.current!.muted);
    const unsubSf = engine.onSoundFontStatus(setSoundfontStatus);
    const unsubPat = engine.onPatternChange(setActivePattern);
    engineRef.current = engine;

    engine.preload();

    return () => {
      unsubSf();
      unsubPat();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      const prefs: AudioPrefs = {
        engineMode,
        profileId,
        reverbPreset,
        reverbMix,
        bassBoostDb,
        echoEnabled,
        chordMode,
        volume,
        pitchSemitones,
        muted,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
  }, [
    engineMode,
    profileId,
    reverbPreset,
    reverbMix,
    bassBoostDb,
    echoEnabled,
    chordMode,
    volume,
    pitchSemitones,
    muted,
  ]);

  const setEngineMode = useCallback((mode: AudioEngineMode) => {
    setEngineModeState(mode);
    engineRef.current?.setEngineMode(mode);
  }, []);

  const setProfileId = useCallback((id: SoundProfileId) => {
    setProfileIdState(id);
    engineRef.current?.setProfile(id);
  }, []);

  const setReverbPreset = useCallback((preset: ReverbPresetId) => {
    setReverbPresetState(preset);
    engineRef.current?.setReverbPreset(preset);
  }, []);

  const setReverbMix = useCallback((mix: number) => {
    const clamped = Math.max(0, Math.min(1, mix));
    setReverbMixState(clamped);
    engineRef.current?.setReverbMix(clamped);
  }, []);

  const setBassBoostDb = useCallback((db: number) => {
    const clamped = Math.max(0, Math.min(7, db));
    setBassBoostState(clamped);
    engineRef.current?.setBassBoostDb(clamped);
  }, []);

  const setEchoEnabled = useCallback((enabled: boolean) => {
    setEchoState(enabled);
    engineRef.current?.setEchoEnabled(enabled);
  }, []);

  const setChordMode = useCallback((mode: ChordModeId) => {
    setChordModeState(mode);
    engineRef.current?.setChordMode(mode);
  }, []);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setVolumeState(clamped);
    engineRef.current?.setVolume(clamped);
  }, []);

  const setPitchSemitones = useCallback((st: number) => {
    const clamped = Math.max(-7, Math.min(7, st));
    setPitchState(clamped);
    engineRef.current?.setPitchSemitones(clamped);
  }, []);

  const setMuted = useCallback((next: boolean) => {
    setMutedState(next);
    engineRef.current?.setMuted(next);
  }, []);

  const toggleMuted = useCallback(() => {
    setMutedState((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const startBlowing = useCallback(() => {
    engineRef.current?.cancelPattern();
    engineRef.current?.startBlowing();
  }, []);

  const stopBlowing = useCallback(() => {
    engineRef.current?.stopBlowing();
  }, []);

  const playPattern = useCallback((patternId: BlastPatternId) => {
    engineRef.current?.playPattern(patternId);
  }, []);

  const playTestBurst = useCallback(() => {
    engineRef.current?.playTestBurst();
  }, []);

  const getWaveformData = useCallback((target: Float32Array): boolean => {
    return engineRef.current?.getWaveformData(target) ?? false;
  }, []);

  const sampleState = useCallback((): TorototAudioState => {
    return (
      engineRef.current?.sampleState() ?? {
        isBlowing: false,
        intensity: 0,
        currentPitchHz: 364,
        blowingDuration: 0,
        blastNonce: 0,
      }
    );
  }, []);

  return {
    engineMode,
    setEngineMode,
    soundfontStatus,
    profileId,
    setProfileId,
    reverbPreset,
    setReverbPreset,
    reverbMix,
    setReverbMix,
    bassBoostDb,
    setBassBoostDb,
    echoEnabled,
    setEchoEnabled,
    chordMode,
    setChordMode,
    activePattern,
    playPattern,
    volume,
    setVolume,
    pitchSemitones,
    setPitchSemitones,
    muted,
    setMuted,
    toggleMuted,
    startBlowing,
    stopBlowing,
    playTestBurst,
    getWaveformData,
    sampleState,
    engineRef,
  };
}

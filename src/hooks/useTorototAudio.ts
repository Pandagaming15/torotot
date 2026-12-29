import { useCallback, useEffect, useRef, useState } from 'react';
import { TorototAudioEngine, type TorototAudioState } from '../audio/TorototAudioEngine';
import type { SoundFontStatus } from '../audio/TrumpetSoundFont';
import type { AudioEngineMode, SoundProfileId } from '../types/torotot';

const STORAGE_KEY = 'torotot_audio_prefs_v4';

interface AudioPrefs {
  engineMode: AudioEngineMode;
  profileId: SoundProfileId;
  volume: number;
  pitchSemitones: number;
  muted: boolean;
}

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
        volume:
          typeof parsed.volume === 'number' && !Number.isNaN(parsed.volume)
            ? Math.max(0, Math.min(1, parsed.volume))
            : 0.8,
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
    volume: 0.8,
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
  const [volume, setVolumeState] = useState<number>(initial.current.volume);
  const [pitchSemitones, setPitchState] = useState<number>(initial.current.pitchSemitones);
  const [muted, setMutedState] = useState<boolean>(initial.current.muted);

  const engineRef = useRef<TorototAudioEngine | null>(null);

  useEffect(() => {
    const engine = new TorototAudioEngine();
    engine.setEngineMode(initial.current!.engineMode);
    engine.setProfile(initial.current!.profileId);
    engine.setVolume(initial.current!.volume);
    engine.setPitchSemitones(initial.current!.pitchSemitones);
    engine.setMuted(initial.current!.muted);
    const unsubSf = engine.onSoundFontStatus(setSoundfontStatus);
    engineRef.current = engine;

    // Preload AudioWorklet physical model immediately (zero uploads, instant sound)
    engine.preload();

    return () => {
      unsubSf();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      const prefs: AudioPrefs = { engineMode, profileId, volume, pitchSemitones, muted };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
  }, [engineMode, profileId, volume, pitchSemitones, muted]);

  const setEngineMode = useCallback((mode: AudioEngineMode) => {
    setEngineModeState(mode);
    engineRef.current?.setEngineMode(mode);
  }, []);

  const setProfileId = useCallback((id: SoundProfileId) => {
    setProfileIdState(id);
    engineRef.current?.setProfile(id);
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
    engineRef.current?.startBlowing();
  }, []);

  const stopBlowing = useCallback(() => {
    engineRef.current?.stopBlowing();
  }, []);

  const playTestBurst = useCallback(() => {
    engineRef.current?.playTestBurst();
  }, []);

  const sampleState = useCallback((): TorototAudioState => {
    return (
      engineRef.current?.sampleState() ?? {
        isBlowing: false,
        intensity: 0,
        currentPitchHz: 554.37,
        blowingDuration: 0,
      }
    );
  }, []);

  return {
    engineMode,
    setEngineMode,
    soundfontStatus,
    profileId,
    setProfileId,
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
    sampleState,
    engineRef,
  };
}

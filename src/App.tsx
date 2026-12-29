/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useState } from 'react';
import { TorototScene } from './components/TorototScene';
import { SimulatorUI } from './components/SimulatorUI';
import { useTorototAudio } from './hooks/useTorototAudio';
import { useBlowingInteraction } from './hooks/useBlowingInteraction';
import { useVisualEffects } from './hooks/useVisualEffects';
import type { CameraPresetId } from './types/torotot';

export default function App() {
  const audio = useTorototAudio();
  const visual = useVisualEffects();

  const [intensity, setIntensity] = useState(0);
  const [cameraRequest, setCameraRequest] = useState<{
    preset: CameraPresetId;
    nonce: number;
  } | null>(null);

  const blowing = useBlowingInteraction({
    onStart: audio.startBlowing,
    onStop: audio.stopBlowing,
  });

  const handleIntensityUpdate = useCallback((nextIntensity: number) => {
    setIntensity((prev) =>
      Math.abs(prev - nextIntensity) > 0.015 ? nextIntensity : prev
    );
  }, []);

  const handleSelectCamera = useCallback((preset: CameraPresetId) => {
    setCameraRequest({ preset, nonce: Date.now() });
  }, []);

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#f0f2f6]">
      <TorototScene
        colorId={visual.colorId}
        environment={visual.environment}
        effectsEnabled={visual.effectsEnabled}
        autoRotate={visual.autoRotate}
        cameraRequest={cameraRequest}
        sampleAudioState={audio.sampleState}
        onIntensityUpdate={handleIntensityUpdate}
      />

      <SimulatorUI
        colorId={visual.colorId}
        onSelectColor={visual.setColorId}
        engineMode={audio.engineMode}
        soundfontStatus={audio.soundfontStatus}
        onSelectEngineMode={audio.setEngineMode}
        profileId={audio.profileId}
        onSelectProfile={audio.setProfileId}
        volume={audio.volume}
        onChangeVolume={audio.setVolume}
        pitchSemitones={audio.pitchSemitones}
        onChangePitch={audio.setPitchSemitones}
        muted={audio.muted}
        onToggleMuted={audio.toggleMuted}
        onTestSound={audio.playTestBurst}
        environment={visual.environment}
        onChangeEnvironment={visual.setEnvironment}
        effectsEnabled={visual.effectsEnabled}
        onToggleEffects={visual.setEffectsEnabled}
        autoRotate={visual.autoRotate}
        onToggleAutoRotate={visual.setAutoRotate}
        onSelectCamera={handleSelectCamera}
        isBlowing={blowing.isBlowing}
        intensity={intensity}
        blowButtonHandlers={blowing.blowButtonHandlers}
      />
    </main>
  );
}

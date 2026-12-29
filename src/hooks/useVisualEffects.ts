import { useEffect, useState } from 'react';
import type { EnvironmentId, TorototColorId } from '../types/torotot';

const STORAGE_KEY = 'torotot_visual_prefs_v1';

interface VisualPrefs {
  colorId: TorototColorId;
  environment: EnvironmentId;
  effectsEnabled: boolean;
  autoRotate: boolean;
}

const VALID_COLORS: TorototColorId[] = [
  'red',
  'yellow',
  'blue',
  'green',
  'orange',
  'rainbow',
  'multicolor',
];

function loadVisualPrefs(): VisualPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<VisualPrefs>;
      return {
        colorId: VALID_COLORS.includes(parsed.colorId as TorototColorId)
          ? (parsed.colorId as TorototColorId)
          : 'red',
        environment: parsed.environment === 'festive' ? 'festive' : 'studio',
        effectsEnabled: parsed.effectsEnabled !== false,
        autoRotate: Boolean(parsed.autoRotate),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return {
    colorId: 'red',
    environment: 'studio',
    effectsEnabled: true,
    autoRotate: false,
  };
}

export function useVisualEffects() {
  const [prefs, setPrefs] = useState<VisualPrefs>(() => loadVisualPrefs());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
  }, [prefs]);

  return {
    colorId: prefs.colorId,
    setColorId: (colorId: TorototColorId) => setPrefs((p) => ({ ...p, colorId })),
    environment: prefs.environment,
    setEnvironment: (environment: EnvironmentId) => setPrefs((p) => ({ ...p, environment })),
    effectsEnabled: prefs.effectsEnabled,
    setEffectsEnabled: (effectsEnabled: boolean) => setPrefs((p) => ({ ...p, effectsEnabled })),
    autoRotate: prefs.autoRotate,
    setAutoRotate: (autoRotate: boolean) => setPrefs((p) => ({ ...p, autoRotate })),
  };
}

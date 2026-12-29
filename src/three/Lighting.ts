import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import type { EnvironmentId } from '../types/torotot';

export interface LightingRig {
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  festiveLeft: THREE.PointLight;
  festiveRight: THREE.PointLight;
  softboxes: THREE.RectAreaLight[];
  envTexture: THREE.Texture;
  dispose: () => void;
}

const STUDIO_BG = new THREE.Color('#f0f2f6');
const FESTIVE_BG = new THREE.Color('#0f1629');

export function createLightingRig(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): LightingRig {
  // Mandatory studio environment map via RoomEnvironment on every device
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTexture;
  pmrem.dispose();

  // Warm/cool contrast studio 3-point lighting rig
  const hemiLight = new THREE.HemisphereLight('#f5f8ff', '#e4dfd7', 0.85);
  hemiLight.position.set(0, 14, 0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff6ea', 2.0);
  keyLight.position.set(4.5, 7.5, 6.0);
  keyLight.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    const d = 5.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    keyLight.shadow.radius = 4;
  }
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#dce8ff', 0.82);
  fillLight.position.set(-6.0, 3.0, 4.5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#ffffff', 1.25);
  rimLight.position.set(-2.0, 4.8, -6.5);
  scene.add(rimLight);

  // Festive New Year accent lights (intensity animated smoothly when festive mode active)
  const festiveLeft = new THREE.PointLight('#ff3d6e', 0, 22, 1.5);
  festiveLeft.position.set(-4.5, 3.2, -2.5);
  scene.add(festiveLeft);

  const festiveRight = new THREE.PointLight('#ffca28', 0, 22, 1.5);
  festiveRight.position.set(5.0, 2.8, 2.2);
  scene.add(festiveRight);

  // Studio softbox RectAreaLights for elongated glossy plastic highlights (skipped on software WebGL)
  const softboxes: THREE.RectAreaLight[] = [];
  if (!isSoftwareGl) {
    RectAreaLightUniformsLib.init();
    const topStrip = new THREE.RectAreaLight('#ffffff', 2.8, 7.5, 1.4);
    topStrip.position.set(0.3, 4.4, 1.8);
    topStrip.lookAt(0.2, 0.2, 0);
    scene.add(topStrip);
    softboxes.push(topStrip);

    const sideStrip = new THREE.RectAreaLight('#eef4ff', 1.6, 5.5, 1.2);
    sideStrip.position.set(2.2, 1.5, -3.5);
    sideStrip.lookAt(0.5, 0.2, 0);
    scene.add(sideStrip);
    softboxes.push(sideStrip);
  }

  scene.background = STUDIO_BG.clone();
  scene.fog = new THREE.FogExp2('#f0f2f6', 0.022);

  return {
    keyLight,
    fillLight,
    rimLight,
    hemiLight,
    festiveLeft,
    festiveRight,
    softboxes,
    envTexture,
    dispose: () => {
      scene.remove(hemiLight, keyLight, fillLight, rimLight, festiveLeft, festiveRight);
      softboxes.forEach((sb) => scene.remove(sb));
      envTexture.dispose();
    },
  };
}

/**
 * Smoothly updates lighting colors, background, fog, and festive animated glow
 * lights without allocating objects per frame.
 */
export function updateLighting(
  rig: LightingRig,
  scene: THREE.Scene,
  envMode: EnvironmentId,
  elapsed: number,
  intensity: number,
  delta: number
): void {
  const isFestive = envMode === 'festive';
  const targetBg = isFestive ? FESTIVE_BG : STUDIO_BG;
  const dampFactor = 1 - Math.exp(-5.0 * delta);

  if (scene.background instanceof THREE.Color) {
    scene.background.lerp(targetBg, dampFactor);
  }
  if (scene.fog instanceof THREE.FogExp2) {
    scene.fog.color.lerp(targetBg, dampFactor);
    const targetDensity = isFestive ? 0.032 : 0.022;
    scene.fog.density += (targetDensity - scene.fog.density) * dampFactor;
  }

  const targetHemi = isFestive ? 0.42 : 0.85;
  const targetKey = isFestive ? 1.55 : 2.0;
  const targetRim = isFestive ? 1.65 : 1.25;

  rig.hemiLight.intensity += (targetHemi - rig.hemiLight.intensity) * dampFactor;
  rig.keyLight.intensity += (targetKey - rig.keyLight.intensity) * dampFactor;
  rig.rimLight.intensity += (targetRim - rig.rimLight.intensity) * dampFactor;

  const targetFestiveLeft = isFestive ? 14 + intensity * 22 : intensity * 4.5;
  const targetFestiveRight = isFestive ? 15 + intensity * 24 : intensity * 5.0;

  rig.festiveLeft.intensity += (targetFestiveLeft - rig.festiveLeft.intensity) * dampFactor;
  rig.festiveRight.intensity += (targetFestiveRight - rig.festiveRight.intensity) * dampFactor;

  if (isFestive) {
    rig.festiveLeft.color.setHSL((elapsed * 0.09 + 0.96) % 1, 0.88, 0.6);
    rig.festiveRight.color.setHSL((elapsed * 0.09 + 0.13) % 1, 0.92, 0.58);
  } else {
    rig.festiveLeft.color.set('#ff6b81');
    rig.festiveRight.color.set('#ffd166');
  }

  const sbTarget = isFestive ? 1.8 : 2.8;
  rig.softboxes.forEach((sb, idx) => {
    sb.intensity += ((idx === 0 ? sbTarget : sbTarget * 0.57) - sb.intensity) * dampFactor;
  });
}

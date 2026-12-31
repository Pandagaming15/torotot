import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  createTorototGeometries,
  disposeTorototGeometries,
} from '../three/TorototGeometry';
import {
  applyTorototColor,
  createTorototMaterials,
  disposeTorototMaterials,
  type TorototMaterials,
} from '../three/TorototMaterials';
import { createLightingRig, updateLighting } from '../three/Lighting';
import { TorototParticleSystem } from '../three/ParticleSystem';
import {
  createContactShadowTexture,
  detectSoftwareWebGL,
} from '../three/rendererUtils';
import { COLOR_MAP, type CameraPresetId, type EnvironmentId, type TorototColorId } from '../types/torotot';
import type { TorototAudioState } from '../audio/TorototAudioEngine';

export interface TorototSceneProps {
  colorId: TorototColorId;
  environment: EnvironmentId;
  effectsEnabled: boolean;
  autoRotate: boolean;
  cameraRequest: { preset: CameraPresetId; nonce: number } | null;
  confettiBurstNonce?: number;
  sampleAudioState: () => TorototAudioState;
  onIntensityUpdate?: (intensity: number, isBlowing: boolean) => void;
}

interface CameraPreset {
  pos: THREE.Vector3;
  target: THREE.Vector3;
}

const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  // Dynamic 3/4 hero angle showcasing BOTH the wide hollow bell mouth AND the white drum + radial nozzle
  hero: {
    pos: new THREE.Vector3(1.55, 1.35, 7.6),
    target: new THREE.Vector3(0.08, -0.05, 0),
  },
  // Close-up inspecting the flared hollow bell opening and rolled lip
  bell: {
    pos: new THREE.Vector3(6.4, 0.75, 2.3),
    target: new THREE.Vector3(2.35, 0.0, 0),
  },
  // Close-up inspecting the white diaphragm drum, dark Mylar seam, and perpendicular hollow mouthpiece
  mouthpiece: {
    pos: new THREE.Vector3(-4.6, -0.35, 2.95),
    target: new THREE.Vector3(-2.55, -0.22, 0),
  },
  // Clean orthographic-style profile matching the reference photograph silhouette
  side: {
    pos: new THREE.Vector3(0.0, 0.15, 8.6),
    target: new THREE.Vector3(0.0, -0.05, 0),
  },
};

export const TorototScene: React.FC<TorototSceneProps> = ({
  colorId,
  environment,
  effectsEnabled,
  autoRotate,
  cameraRequest,
  confettiBurstNonce = 0,
  sampleAudioState,
  onIntensityUpdate,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  // Refs synced cleanly without tearing down WebGL context
  const colorIdRef = useRef<TorototColorId>(colorId);
  const envRef = useRef<EnvironmentId>(environment);
  const effectsRef = useRef<boolean>(effectsEnabled);
  const autoRotateRef = useRef<boolean>(autoRotate);
  const sampleAudioRef = useRef(sampleAudioState);
  const intensityCbRef = useRef(onIntensityUpdate);

  const materialsRef = useRef<TorototMaterials | null>(null);
  const maxAnisoRef = useRef<number>(4);
  const cameraTransitionRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: CAMERA_PRESETS.hero.pos.clone(),
    target: CAMERA_PRESETS.hero.target.clone(),
  });
  const particleRef = useRef<TorototParticleSystem | null>(null);
  const torototGroupRef = useRef<THREE.Group | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  useEffect(() => {
    colorIdRef.current = colorId;
    if (materialsRef.current) {
      applyTorototColor(materialsRef.current, colorId, maxAnisoRef.current);
    }
  }, [colorId]);

  useEffect(() => {
    envRef.current = environment;
  }, [environment]);

  useEffect(() => {
    effectsRef.current = effectsEnabled;
    if (!effectsEnabled) {
      particleRef.current?.clearConfetti();
    }
  }, [effectsEnabled]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  useEffect(() => {
    sampleAudioRef.current = sampleAudioState;
  }, [sampleAudioState]);

  useEffect(() => {
    intensityCbRef.current = onIntensityUpdate;
  }, [onIntensityUpdate]);

  useEffect(() => {
    if (!cameraRequest) return;
    const preset = CAMERA_PRESETS[cameraRequest.preset];
    if (!preset) return;
    cameraTransitionRef.current = {
      active: true,
      pos: preset.pos.clone(),
      target: preset.target.clone(),
    };
  }, [cameraRequest]);

  useEffect(() => {
    if (!confettiBurstNonce || !effectsRef.current) return;
    if (particleRef.current && torototGroupRef.current) {
      particleRef.current.fireConfettiBurst(torototGroupRef.current, 32);
    }
  }, [confettiBurstNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const isLowEnd =
      isSoftwareGl ||
      (typeof navigator !== 'undefined' && navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    maxAnisoRef.current = maxAniso;

    const scene = new THREE.Scene();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 80);
    // Adjust camera distance slightly back on narrow portrait viewports so full horn fits cleanly
    const portraitBoost = width / height < 1.0 ? Math.min(1.85, 1.15 / (width / height)) : 1.0;
    camera.position.set(
      CAMERA_PRESETS.hero.pos.x * portraitBoost,
      CAMERA_PRESETS.hero.pos.y * portraitBoost,
      CAMERA_PRESETS.hero.pos.z * portraitBoost
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(CAMERA_PRESETS.hero.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 2.6;
    controls.maxDistance = 15.5;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 0.9;
    controls.update();
    controlsRef.current = controls;

    // Cancel scripted camera transition immediately when the user grabs controls
    const handleControlStart = () => {
      cameraTransitionRef.current.active = false;
    };
    controls.addEventListener('start', handleControlStart);

    // Studio & Festive lighting rig + RoomEnvironment reflections
    const lightingRig = createLightingRig(scene, renderer, isSoftwareGl);

    // Build realistic 10-part anatomical Filipino Torotot group
    const geometries = createTorototGeometries(!isLowEnd);
    const materials = createTorototMaterials(colorIdRef.current, maxAniso);
    materialsRef.current = materials;

    const torototPivot = new THREE.Group();
    const torototGroup = new THREE.Group();

    const coloredBellMesh = new THREE.Mesh(geometries.coloredBell, materials.coloredPlastic);
    coloredBellMesh.castShadow = !isSoftwareGl;
    coloredBellMesh.receiveShadow = !isSoftwareGl;
    coloredBellMesh.renderOrder = 2;

    const pressFitMesh = new THREE.Mesh(geometries.pressFitCollar, materials.coloredTrim);
    pressFitMesh.castShadow = !isSoftwareGl;

    const whiteDrumMesh = new THREE.Mesh(geometries.whiteDrum, materials.whiteDrumPlastic);
    whiteDrumMesh.castShadow = !isSoftwareGl;
    whiteDrumMesh.receiveShadow = !isSoftwareGl;

    const whiteNeckMesh = new THREE.Mesh(geometries.whiteNeck, materials.whiteNeckPlastic);
    whiteNeckMesh.castShadow = !isSoftwareGl;
    whiteNeckMesh.receiveShadow = !isSoftwareGl;
    whiteNeckMesh.renderOrder = 1;

    const nozzleMesh = new THREE.Mesh(geometries.mouthpieceNozzle, materials.mouthpiecePlastic);
    nozzleMesh.castShadow = !isSoftwareGl;
    nozzleMesh.receiveShadow = !isSoftwareGl;

    const filletMesh = new THREE.Mesh(geometries.nozzleFillet, materials.whiteDrumPlastic);
    filletMesh.castShadow = !isSoftwareGl;

    const rearCapMesh = new THREE.Mesh(geometries.rearCap, materials.whiteDrumPlastic);
    rearCapMesh.castShadow = !isSoftwareGl;

    const reedSeamMesh = new THREE.Mesh(geometries.reedSeamRing, materials.reedSeamGasket);
    const diaphragmMesh = new THREE.Mesh(geometries.diaphragmDisc, materials.diaphragmMembrane);
    const innerApertureMesh = new THREE.Mesh(geometries.innerApertureRing, materials.innerBaffle);

    torototGroup.add(
      coloredBellMesh,
      pressFitMesh,
      whiteDrumMesh,
      whiteNeckMesh,
      nozzleMesh,
      filletMesh,
      rearCapMesh,
      reedSeamMesh,
      diaphragmMesh,
      innerApertureMesh
    );

    // Slight heroic upward tilt echoing the energetic diagonal in the reference photo
    torototGroup.rotation.z = 0.08;
    torototGroup.position.set(0, 0.14, 0);
    torototGroupRef.current = torototGroup;
    torototPivot.add(torototGroup);
    scene.add(torototPivot);

    // Soft studio contact shadow plane grounded beneath the torotot
    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(8.6, 4.3);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0.05, -1.24, 0);
    scene.add(shadowPlane);

    // Subtle studio pedestal floor for real shadow reception on GPU devices
    const floorGeo = new THREE.CircleGeometry(18, 64);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.09 });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(0, -1.25, 0);
    floorMesh.receiveShadow = !isSoftwareGl;
    scene.add(floorMesh);

    // Airflow, ribbons, confetti & sparkles particle system
    const particles = new TorototParticleSystem(scene, isLowEnd);
    particleRef.current = particles;

    // Pre-warm shaders once on real GPU devices
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Handle WebGL context loss gracefully
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    const handleContextRestored = () => {
      setWebglError(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // Resize observer keeping canvas crisp across desktop, mobile & fullscreen toggles
    const handleResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', handleResize);

    // Animation loop with software WebGL pacing via afterDraw(tick)
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let lastIntensityReport = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const delta = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += delta;

      const audioState = sampleAudioRef.current();
      const { intensity, isBlowing, currentPitchHz, blastNonce } = audioState;

      // Report intensity smoothly to UI bar (~24Hz max to avoid excessive renders)
      if (intensityCbRef.current && now - lastIntensityReport > 42) {
        lastIntensityReport = now;
        intensityCbRef.current(intensity, isBlowing);
      }

      // Smooth damped camera preset transitions
      if (cameraTransitionRef.current.active) {
        const aspect = camera.aspect;
        const boost = aspect < 1.0 ? Math.min(1.85, 1.15 / aspect) : 1.0;
        const goalX = cameraTransitionRef.current.pos.x * boost;
        const goalY = cameraTransitionRef.current.pos.y * boost;
        const goalZ = cameraTransitionRef.current.pos.z * boost;
        const k = 1 - Math.exp(-5.5 * delta);
        camera.position.x += (goalX - camera.position.x) * k;
        camera.position.y += (goalY - camera.position.y) * k;
        camera.position.z += (goalZ - camera.position.z) * k;
        controls.target.lerp(cameraTransitionRef.current.target, k);

        const distPos =
          Math.abs(camera.position.x - goalX) +
          Math.abs(camera.position.y - goalY) +
          Math.abs(camera.position.z - goalZ);
        if (distPos < 0.025) {
          cameraTransitionRef.current.active = false;
        }
      }

      // Gentle alive hover breathing when idle + crisp noise-based blowing vibration
      const idleBob = Math.sin(elapsed * 1.4) * 0.028;
      if (intensity > 0.01) {
        const vibAmp = intensity * 0.028;
        const rotAmp = intensity * 0.022;
        const n1 = Math.sin(elapsed * 97) * 0.6 + Math.sin(elapsed * 151) * 0.4;
        const n2 = Math.cos(elapsed * 113) * 0.65 + Math.sin(elapsed * 73) * 0.35;
        const n3 = Math.sin(elapsed * 139);

        torototGroup.position.x = n1 * vibAmp * 0.55;
        torototGroup.position.y = 0.14 + idleBob + n2 * vibAmp;
        torototGroup.position.z = n3 * vibAmp * 0.4;
        torototGroup.rotation.x = n2 * rotAmp * 0.85;
        torototGroup.rotation.y = n1 * rotAmp * 0.45;
        torototGroup.rotation.z = 0.08 + n3 * rotAmp * 0.55;

        // Subtle axial diaphragm reed flutter inside the white drum
        diaphragmMesh.position.x = Math.sin(elapsed * 260) * 0.014 * intensity;
      } else {
        const damp = 1 - Math.exp(-14 * delta);
        torototGroup.position.x += (0 - torototGroup.position.x) * damp;
        torototGroup.position.y += (0.14 + idleBob - torototGroup.position.y) * damp;
        torototGroup.position.z += (0 - torototGroup.position.z) * damp;
        torototGroup.rotation.x += (0 - torototGroup.rotation.x) * damp;
        torototGroup.rotation.y += (0 - torototGroup.rotation.y) * damp;
        torototGroup.rotation.z += (0.08 - torototGroup.rotation.z) * damp;
        diaphragmMesh.position.x *= 1 - damp;
      }

      // Soften contact shadow opacity subtly in dark festive environment
      const shadowOpacityTarget = envRef.current === 'festive' ? 0.34 : 0.72;
      shadowMat.opacity += (shadowOpacityTarget - shadowMat.opacity) * Math.min(1, delta * 4);

      updateLighting(
        lightingRig,
        scene,
        envRef.current,
        elapsed,
        intensity,
        delta
      );

      particles.update({
        torototGroup,
        delta,
        elapsed,
        intensity,
        isBlowing,
        pitchHz: currentPitchHz,
        effectsEnabled: effectsRef.current,
        isFestiveEnv: envRef.current === 'festive',
        accentHex: COLOR_MAP[colorIdRef.current].accentHex,
        blastNonce,
      });

      // Subtle low-end rumble on the horn pivot itself so strong blasts feel weighty
      if (effectsRef.current && intensity > 0.18) {
        const rumble = (intensity - 0.18) * 0.014;
        torototPivot.position.x = Math.sin(elapsed * 58) * rumble;
        torototPivot.position.y = Math.cos(elapsed * 47) * rumble * 0.7;
      } else {
        const kPivot = 1 - Math.exp(-16 * delta);
        torototPivot.position.x += (0 - torototPivot.position.x) * kPivot;
        torototPivot.position.y += (0 - torototPivot.position.y) * kPivot;
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      // Draw first frame promptly then pace with afterDraw
      frameId = requestAnimationFrame(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      controls.removeEventListener('start', handleControlStart);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();
      particles.dispose(scene);
      lightingRig.dispose();
      disposeTorototGeometries(geometries);
      disposeTorototMaterials(materials);
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      materialsRef.current = null;
      particleRef.current = null;
      torototGroupRef.current = null;
      controlsRef.current = null;
    };
  }, []);

  if (webglError) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[#f0f2f6] p-6 text-center text-slate-800">
        <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <img
            src="/assets/aistudio/image_bbe3974e.png"
            alt="Traditional Filipino plastic torotot party horns"
            className="mx-auto mb-4 h-40 w-full rounded-xl object-contain bg-slate-50"
          />
          <h2 className="text-lg font-semibold">3D Preview Unavailable</h2>
          <p className="mt-1.5 text-sm text-slate-600">
            WebGL could not initialize in this browser context. You can still hold the button below or press Space to hear the torotot synthesizer.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="absolute inset-0 h-full w-full touch-none select-none"
      aria-label="Interactive 3D Filipino Torotot viewer"
    />
  );
};

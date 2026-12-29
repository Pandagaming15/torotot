import * as THREE from 'three';

/**
 * Probes the GPU renderer string (never user-agent) to detect software WebGL
 * rasterizers such as SwiftShader, llvmpipe, or WARP. Used strictly to adapt
 * rendering cost (pixel ratio, shadows, antialias, multi-pass effects, pacing)
 * while keeping scene content and layout identical across all devices.
 */
export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * Creates a soft radial contact shadow texture on a 2D canvas so the torotot
 * sits visually grounded over the studio surface without expensive multi-pass shadows.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);

    // Subtle elongated core shadow under the tapered cone & wide bell
    const mainGrad = ctx.createRadialGradient(
      width * 0.56,
      height * 0.5,
      width * 0.04,
      width * 0.52,
      height * 0.5,
      width * 0.44
    );
    mainGrad.addColorStop(0, 'rgba(18, 22, 34, 0.34)');
    mainGrad.addColorStop(0.45, 'rgba(18, 22, 34, 0.16)');
    mainGrad.addColorStop(0.78, 'rgba(18, 22, 34, 0.04)');
    mainGrad.addColorStop(1, 'rgba(18, 22, 34, 0.0)');

    ctx.save();
    ctx.scale(1, 0.42);
    ctx.fillStyle = mainGrad;
    ctx.beginPath();
    ctx.arc(width * 0.52, height * 1.18, width * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Soft secondary shadow lobe under the white diaphragm drum
    const drumGrad = ctx.createRadialGradient(
      width * 0.18,
      height * 0.52,
      width * 0.01,
      width * 0.18,
      height * 0.52,
      width * 0.14
    );
    drumGrad.addColorStop(0, 'rgba(18, 22, 34, 0.25)');
    drumGrad.addColorStop(0.55, 'rgba(18, 22, 34, 0.09)');
    drumGrad.addColorStop(1, 'rgba(18, 22, 34, 0.0)');
    ctx.fillStyle = drumGrad;
    ctx.beginPath();
    ctx.arc(width * 0.18, height * 0.52, width * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => materials.add(m));
      } else {
        materials.add(mesh.material);
      }
    }
  });

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => {
    const std = m as THREE.MeshStandardMaterial;
    if (std.map) std.map.dispose();
    if (std.roughnessMap) std.roughnessMap.dispose();
    if (std.bumpMap) std.bumpMap.dispose();
    if (std.normalMap) std.normalMap.dispose();
    m.dispose();
  });
}

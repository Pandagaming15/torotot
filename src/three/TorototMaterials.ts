import * as THREE from 'three';
import { COLOR_MAP, type TorototColorId } from '../types/torotot';

export interface TorototMaterials {
  /** Glossy semi-translucent injection-molded colored polypropylene bell */
  coloredPlastic: THREE.MeshPhysicalMaterial;
  /** Subtle darker translucent collar rim at base overlap */
  coloredTrim: THREE.MeshPhysicalMaterial;
  /** Semi-glossy milky white ABS plastic for the circular diaphragm drum */
  whiteDrumPlastic: THREE.MeshPhysicalMaterial;
  /** Slightly brighter smooth white neck/stem plastic */
  whiteNeckPlastic: THREE.MeshPhysicalMaterial;
  /** Satin matte-smooth white plastic for mouthpiece lip & gusset */
  mouthpiecePlastic: THREE.MeshStandardMaterial;
  /** Dark grey/silver thin Mylar reed gasket edge peeking from rear cap */
  reedSeamGasket: THREE.MeshStandardMaterial;
  /** Internal metallic-sheen translucent diaphragm membrane */
  diaphragmMembrane: THREE.MeshStandardMaterial;
  /** Inner bore white acoustic baffle */
  innerBaffle: THREE.MeshStandardMaterial;
  /** Shared subtle micro-roughness texture simulating injection-molded plastic */
  roughnessMap: THREE.CanvasTexture;
  /** Current dynamic pattern texture (if Rainbow or Multicolor) */
  patternTexture: THREE.CanvasTexture | null;
}

/**
 * Creates a very subtle procedural roughness/molding sheen map so the plastic
 * catches realistic studio specular highlights instead of looking CG-flat.
 */
function createPlasticMicroRoughnessTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Base smooth glossy value (~0.18 in linear roughness -> grayscale ~46)
    ctx.fillStyle = 'rgb(160,160,160)';
    ctx.fillRect(0, 0, size, size);

    // Extremely fine axial extrusion streaks + subtle mold variation
    for (let y = 0; y < size; y++) {
      const wave = Math.sin((y / size) * Math.PI * 16) * 8;
      const noise = (Math.random() - 0.5) * 10;
      const v = Math.max(115, Math.min(205, Math.round(160 + wave + noise)));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, size, 1);
    }

    // Two delicate lengthwise mold seam lines (opposite sides, just like real PP horns)
    ctx.fillStyle = 'rgba(225,225,225,0.45)';
    ctx.fillRect(0, Math.floor(size * 0.25), size, 2);
    ctx.fillRect(0, Math.floor(size * 0.75), size, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createPatternTexture(
  colorId: 'rainbow' | 'multicolor',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    if (colorId === 'rainbow') {
      const grad = ctx.createLinearGradient(0, 0, width, 0);
      grad.addColorStop(0.0, '#e62e36');
      grad.addColorStop(0.18, '#f56e16');
      grad.addColorStop(0.36, '#ffc814');
      grad.addColorStop(0.54, '#16ad4e');
      grad.addColorStop(0.76, '#1859d8');
      grad.addColorStop(0.92, '#7c3aed');
      grad.addColorStop(1.0, '#ec4899');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    } else {
      // Philippine Fiesta tricolor bands: Royal Blue, Sun Yellow, Fiesta Red with crisp subtle transitions
      const bands: Array<[number, number, string]> = [
        [0, 0.34, '#1859d8'],
        [0.34, 0.37, '#ffffff'],
        [0.37, 0.65, '#ffc814'],
        [0.65, 0.68, '#ffffff'],
        [0.68, 1.0, '#e62e36'],
      ];
      for (const [start, end, hex] of bands) {
        ctx.fillStyle = hex;
        ctx.fillRect(Math.floor(start * width), 0, Math.ceil((end - start) * width) + 1, height);
      }
      // Subtle celebratory star accents along the yellow middle band
      ctx.fillStyle = '#e62e36';
      for (let i = 0; i < 6; i++) {
        const cx = width * 0.51;
        const cy = (i + 0.5) * (height / 6);
        drawFivePointStar(ctx, cx, cy, 12, 5);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

export function createTorototMaterials(
  initialColorId: TorototColorId,
  maxAnisotropy: number
): TorototMaterials {
  const roughnessMap = createPlasticMicroRoughnessTexture();
  roughnessMap.anisotropy = maxAnisotropy;

  const coloredPlastic = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(COLOR_MAP[initialColorId].primaryHex),
    metalness: 0.0,
    roughness: 0.22,
    roughnessMap,
    clearcoat: 0.92,
    clearcoatRoughness: 0.09,
    ior: 1.49, // polypropylene plastic index of refraction
    reflectivity: 0.68,
    envMapIntensity: 1.15,
    // Subtle translucent plastic feel matching the reference photo where white inner stem shows faintly
    transparent: true,
    opacity: 0.91,
    side: THREE.FrontSide,
    depthWrite: true,
  });

  const coloredTrim = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(COLOR_MAP[initialColorId].attenuationHex),
    metalness: 0.0,
    roughness: 0.28,
    clearcoat: 0.75,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.0,
  });

  // Milky semi-gloss white injection-molded ABS drum (distinct roughness vs colored cone)
  const whiteDrumPlastic = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f4f4f1'),
    metalness: 0.0,
    roughness: 0.34,
    clearcoat: 0.35,
    clearcoatRoughness: 0.28,
    envMapIntensity: 0.85,
  });

  const whiteNeckPlastic = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f7f7f4'),
    metalness: 0.0,
    roughness: 0.28,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
    envMapIntensity: 0.9,
  });

  // Slightly more matte-satin mouthpiece lip so users visually distinguish the blowing tip
  const mouthpiecePlastic = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f0f0ec'),
    metalness: 0.0,
    roughness: 0.52,
    envMapIntensity: 0.7,
  });

  // Dark grey/silver thin Mylar reed gasket seam edge peeking out around rear cap
  const reedSeamGasket = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#5a5f66'),
    metalness: 0.25,
    roughness: 0.62,
    envMapIntensity: 0.9,
  });

  const diaphragmMembrane = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c8ced6'),
    metalness: 0.45,
    roughness: 0.32,
    side: THREE.DoubleSide,
  });

  const innerBaffle = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#e6e6e2'),
    metalness: 0.0,
    roughness: 0.65,
    side: THREE.DoubleSide,
  });

  const materials: TorototMaterials = {
    coloredPlastic,
    coloredTrim,
    whiteDrumPlastic,
    whiteNeckPlastic,
    mouthpiecePlastic,
    reedSeamGasket,
    diaphragmMembrane,
    innerBaffle,
    roughnessMap,
    patternTexture: null,
  };

  applyTorototColor(materials, initialColorId, maxAnisotropy);
  return materials;
}

export function applyTorototColor(
  materials: TorototMaterials,
  colorId: TorototColorId,
  maxAnisotropy: number
): void {
  const preset = COLOR_MAP[colorId];

  // Dispose previous pattern texture if switching away
  if (materials.patternTexture) {
    materials.patternTexture.dispose();
    materials.patternTexture = null;
  }

  if (preset.isPattern && (colorId === 'rainbow' || colorId === 'multicolor')) {
    const tex = createPatternTexture(colorId, maxAnisotropy);
    materials.patternTexture = tex;
    materials.coloredPlastic.map = tex;
    materials.coloredPlastic.color.set('#ffffff');
    materials.coloredPlastic.opacity = 0.95;
    materials.coloredPlastic.needsUpdate = true;
    materials.coloredTrim.color.set(preset.primaryHex);
  } else {
    materials.coloredPlastic.map = null;
    materials.coloredPlastic.color.set(preset.primaryHex);
    // Yellow & orange let slightly more light through just like real polypropylene horns
    materials.coloredPlastic.opacity =
      colorId === 'yellow' ? 0.89 : colorId === 'orange' ? 0.9 : 0.92;
    materials.coloredPlastic.needsUpdate = true;
    materials.coloredTrim.color.set(preset.attenuationHex);
  }
}

export function disposeTorototMaterials(materials: TorototMaterials): void {
  if (materials.patternTexture) {
    materials.patternTexture.dispose();
  }
  materials.roughnessMap.dispose();
  materials.coloredPlastic.dispose();
  materials.coloredTrim.dispose();
  materials.whiteDrumPlastic.dispose();
  materials.whiteNeckPlastic.dispose();
  materials.mouthpiecePlastic.dispose();
  materials.reedSeamGasket.dispose();
  materials.diaphragmMembrane.dispose();
  materials.innerBaffle.dispose();
}

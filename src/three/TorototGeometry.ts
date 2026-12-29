import * as THREE from 'three';

/**
 * Exact anatomical dimensions for the Filipino plastic torotot modeled directly
 * from the uploaded reference photograph (/public/assets/aistudio/image_bbe3974e.png).
 *
 * Orientation in local space:
 *   - Axis along X (from -2.92 white diaphragm drum back to +3.00 rolled bell lip)
 *   - Total length ≈ 5.92 scene units
 *   - Perpendicular blowing mouthpiece protrudes straight down (-Y) from the drum edge
 */
export const TOROTOT_DIMS = {
  drumBackX: -2.92,
  drumFrontX: -2.5,
  drumRadius: 0.46,
  drumCenterX: -2.72,
  nozzleTipY: -0.82,
  nozzleX: -2.72,
  coneStartX: -2.04,
  bellMouthX: 3.0,
  bellOuterRadius: 1.03,
  bellInnerRadius: 0.96,
} as const;

export interface TorototGeometries {
  /** Primary colored hollow cone + exponentially flared bell + rolled lip bead */
  coloredBell: THREE.BufferGeometry;
  /** White stepped circular diaphragm drum housing + collar transition */
  whiteDrum: THREE.BufferGeometry;
  /** White neck tube extending smoothly into the translucent colored cone */
  whiteNeck: THREE.BufferGeometry;
  /** Perpendicular hollow blowing nozzle protruding radially from the drum */
  mouthpieceNozzle: THREE.BufferGeometry;
  /** Molded reinforcement fillet gusset joining nozzle to drum curvature */
  nozzleFillet: THREE.BufferGeometry;
  /** Flat circular snap-on back cap on the left end of the white drum */
  rearCap: THREE.BufferGeometry;
  /** Thin dark Mylar reed gasket seam ring visible at the rear edge of the drum */
  reedSeamRing: THREE.BufferGeometry;
  /** Internal circular diaphragm membrane disc inside the drum */
  diaphragmDisc: THREE.BufferGeometry;
  /** Internal white acoustic bore baffle ring seen deep inside the hollow bell */
  innerApertureRing: THREE.BufferGeometry;
  /** Subtle lip seam ridge where the colored plastic cone slips over the white stem */
  pressFitCollar: THREE.BufferGeometry;
}

/**
 * Evaluates the outer radius of the colored conical horn & flared bell at
 * normalized parameter t ∈ [0, 1] (from narrow neck base to start of rolled lip).
 */
function evalConeOuterRadius(t: number): number {
  const rStart = 0.194; // slips cleanly over white stem
  const rLinearEnd = 0.475; // straight conical body taper
  const flareSpan = 0.505; // additional trumpet flare at bell mouth

  const linear = rStart + (rLinearEnd - rStart) * Math.pow(t, 1.05);
  // Smooth continuous exponential flare over the last ~32% of the horn length
  const flareT = Math.max(0, (t - 0.56) / 0.44);
  const flare = flareSpan * Math.pow(flareT, 3.05);

  return linear + flare;
}

/**
 * Builds the hollow colored horn + bell with proper wall thickness, smooth
 * exponential flare curvature, and a distinct rolled/beaded lip rim.
 * Rotated from LatheGeometry's default +Y axis to lie along +X.
 */
function buildColoredBellGeometry(radialSegments: number): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [];
  const xStart = TOROTOT_DIMS.coneStartX;
  const xLipCenter = TOROTOT_DIMS.bellMouthX - 0.035;
  const bodyLength = xLipCenter - xStart;
  const bodySamples = 52;

  const getWallThickness = (t: number) => 0.029 + 0.008 * Math.pow(t, 1.4);

  // Subtle rounded chamfer at the press-fit base rim (slip-over edge on white neck)
  const rBaseOut = evalConeOuterRadius(0);
  const rBaseIn = rBaseOut - getWallThickness(0);
  points.push(new THREE.Vector2(rBaseIn, xStart));
  points.push(new THREE.Vector2(rBaseOut - 0.008, xStart + 0.002));
  points.push(new THREE.Vector2(rBaseOut, xStart + 0.016));

  // Outer profile from base toward the flared bell mouth
  for (let i = 1; i <= bodySamples; i++) {
    const t = i / bodySamples;
    const x = xStart + t * bodyLength;
    const r = evalConeOuterRadius(t);
    points.push(new THREE.Vector2(r, x));
  }

  // Distinct rolled/thickened molded lip bead around the bell opening
  // Sweeps from outer-back (+0.82π) -> outer crest (+0.5π) -> front tip (0) -> inner lip (-0.52π)
  const rPreLip = evalConeOuterRadius(1);
  const preLipIn = rPreLip - getWallThickness(1);
  const lipBeadRadius = 0.036;
  const lipCenterX = xLipCenter + 0.02;
  const lipCenterR = preLipIn + lipBeadRadius;
  const lipSteps = 16;
  for (let i = 0; i <= lipSteps; i++) {
    const a = Math.PI * 0.8 - (i / lipSteps) * (Math.PI * 1.32);
    const r = lipCenterR + Math.sin(a) * lipBeadRadius;
    const x = lipCenterX + Math.cos(a) * (lipBeadRadius * 0.94);
    points.push(new THREE.Vector2(Math.max(0.05, r), x));
  }

  // Inner hollow bell wall traveling all the way back to the white stem junction
  for (let i = bodySamples; i >= 0; i--) {
    const t = i / bodySamples;
    const x = xStart + t * bodyLength;
    const rOut = evalConeOuterRadius(t);
    const rIn = Math.max(0.11, rOut - getWallThickness(t));
    points.push(new THREE.Vector2(rIn, x));
  }

  const geo = new THREE.LatheGeometry(points, radialSegments);
  // Rotate so Lathe axis (+Y) aligns with +X
  geo.rotateZ(-Math.PI / 2);

  // Remap UVs smoothly along the horn length (u = axial 0..1, v = circumferential 0..1)
  // so Rainbow and Multicolor fiesta stripes wrap cleanly without lip distortion
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const uAxial = THREE.MathUtils.clamp(
      (x - xStart) / (TOROTOT_DIMS.bellMouthX - xStart),
      0,
      1
    );
    const angle = Math.atan2(z, y) / (Math.PI * 2) + 0.5;
    uv.setXY(i, uAxial, angle);
  }
  uv.needsUpdate = true;

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the iconic white stepped circular diaphragm drum housing seen on the
 * left end of every torotot in the reference photograph.
 */
function buildWhiteDrumGeometry(radialSegments: number): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [
    // Inner rear bore lip
    new THREE.Vector2(0.14, -2.89),
    new THREE.Vector2(0.41, -2.89),
    new THREE.Vector2(0.435, -2.88),
    // Slight step at dark Mylar reed seam groove
    new THREE.Vector2(0.435, -2.865),
    new THREE.Vector2(0.462, -2.852),
    // Rear larger flange cylinder
    new THREE.Vector2(0.468, -2.835),
    new THREE.Vector2(0.468, -2.745),
    new THREE.Vector2(0.458, -2.728),
    // Recessed mid-drum waist molding groove
    new THREE.Vector2(0.435, -2.716),
    new THREE.Vector2(0.435, -2.675),
    new THREE.Vector2(0.456, -2.662),
    // Front stepped shoulder
    new THREE.Vector2(0.458, -2.575),
    new THREE.Vector2(0.445, -2.548),
    new THREE.Vector2(0.412, -2.525),
    new THREE.Vector2(0.32, -2.505),
    // Smooth molded fillet sweeping into the white neck collar
    new THREE.Vector2(0.245, -2.482),
    new THREE.Vector2(0.195, -2.445),
    new THREE.Vector2(0.172, -2.39),
    new THREE.Vector2(0.168, -2.35),
    // Inner return to form solid wall thickness
    new THREE.Vector2(0.118, -2.35),
    new THREE.Vector2(0.118, -2.62),
    new THREE.Vector2(0.34, -2.65),
    new THREE.Vector2(0.34, -2.84),
    new THREE.Vector2(0.14, -2.89),
  ];

  const geo = new THREE.LatheGeometry(points, radialSegments);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the straight white neck tube plus the inner press-fit stem that slips
 * inside the narrow start of the translucent colored plastic cone.
 */
function buildWhiteNeckGeometry(radialSegments: number): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.118, -2.38),
    new THREE.Vector2(0.169, -2.38),
    // Subtle collar bump just before the colored cone slips over
    new THREE.Vector2(0.166, -2.09),
    new THREE.Vector2(0.174, -2.075),
    new THREE.Vector2(0.174, -2.045),
    new THREE.Vector2(0.162, -2.035),
    // Inner press-fit white stem (faintly visible inside translucent colored cone!)
    new THREE.Vector2(0.159, -1.66),
    new THREE.Vector2(0.145, -1.64),
    new THREE.Vector2(0.122, -1.64),
    // Hollow inner bore leading back to the reed drum
    new THREE.Vector2(0.116, -2.38),
  ];

  const geo = new THREE.LatheGeometry(points, radialSegments);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the perpendicular hollow blowing mouthpiece nozzle extending straight
 * downward (-Y) from the side of the circular white drum, complete with real
 * inner bore thickness and rounded lip rim.
 */
function buildMouthpieceNozzleGeometry(): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [
    // Inner bore bottom (opens into drum)
    new THREE.Vector2(0.058, 0.34),
    // Outer base embedded cleanly into drum wall
    new THREE.Vector2(0.115, 0.34),
    new THREE.Vector2(0.106, 0.43),
    // Slightly tapered comfortable blowing cylinder
    new THREE.Vector2(0.098, 0.56),
    new THREE.Vector2(0.089, 0.785),
    // Smooth rounded mouth lip
    new THREE.Vector2(0.085, 0.808),
    new THREE.Vector2(0.072, 0.822),
    new THREE.Vector2(0.061, 0.816),
    new THREE.Vector2(0.056, 0.798),
    // Hollow inner blowing bore back up into the drum chamber
    new THREE.Vector2(0.058, 0.34),
  ];

  const geo = new THREE.LatheGeometry(points, 40);
  // Flip so positive lathe Y points straight downward (-Y) from drum center
  geo.rotateX(Math.PI);
  geo.translate(TOROTOT_DIMS.nozzleX, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the small flared reinforcement gusset/collar where the blowing nozzle
 * merges smoothly into the curved perimeter of the white diaphragm drum.
 */
function buildNozzleFilletGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.108, 0.145, 0.13, 36);
  geo.rotateX(Math.PI);
  geo.translate(TOROTOT_DIMS.nozzleX, -0.425, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the flat circular snap-on back cap sitting inside the rear rim of the
 * white diaphragm drum.
 */
function buildRearCapGeometry(radialSegments: number): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -2.922),
    new THREE.Vector2(0.36, -2.922),
    new THREE.Vector2(0.395, -2.918),
    new THREE.Vector2(0.416, -2.904),
    new THREE.Vector2(0.42, -2.885),
    new THREE.Vector2(0.39, -2.875),
    new THREE.Vector2(0.0, -2.875),
  ];
  const geo = new THREE.LatheGeometry(points, radialSegments);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Thin dark grey/silver Mylar reed gasket seam ring peeking around the rear
 * circular face of the white drum — clearly visible in the reference photo.
 */
function buildReedSeamRingGeometry(radialSegments: number): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(0.422, 0.011, 12, radialSegments);
  geo.rotateY(Math.PI / 2);
  geo.translate(-2.898, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Internal thin Mylar diaphragm disc mounted inside the drum chamber; vibrates
 * axially subtly during blowing.
 */
function buildDiaphragmDiscGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(0.33, 40);
  geo.rotateY(-Math.PI / 2);
  geo.translate(-2.855, 0, 0);
  return geo;
}

/**
 * Subtle white ring inside the narrow hollow bore visible when inspecting down
 * the flared bell mouth.
 */
function buildInnerApertureRingGeometry(): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(0.072, 0.132, 36);
  geo.rotateY(Math.PI / 2);
  geo.translate(-1.655, 0, 0);
  return geo;
}

/**
 * Crisp narrow raised molded ridge right where the colored plastic cone wraps
 * over the white neck collar.
 */
function buildPressFitCollarGeometry(radialSegments: number): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(0.186, 0.011, 12, radialSegments);
  geo.rotateY(Math.PI / 2);
  geo.translate(TOROTOT_DIMS.coneStartX + 0.012, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

export function createTorototGeometries(highQuality = true): TorototGeometries {
  const radial = highQuality ? 72 : 48;
  return {
    coloredBell: buildColoredBellGeometry(radial),
    whiteDrum: buildWhiteDrumGeometry(radial),
    whiteNeck: buildWhiteNeckGeometry(Math.max(40, Math.floor(radial * 0.75))),
    mouthpieceNozzle: buildMouthpieceNozzleGeometry(),
    nozzleFillet: buildNozzleFilletGeometry(),
    rearCap: buildRearCapGeometry(radial),
    reedSeamRing: buildReedSeamRingGeometry(radial),
    diaphragmDisc: buildDiaphragmDiscGeometry(),
    innerApertureRing: buildInnerApertureRingGeometry(),
    pressFitCollar: buildPressFitCollarGeometry(Math.max(40, Math.floor(radial * 0.75))),
  };
}

export function disposeTorototGeometries(geometries: TorototGeometries): void {
  Object.values(geometries).forEach((g) => g.dispose());
}

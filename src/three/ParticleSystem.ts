import * as THREE from 'three';

interface AirParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  seed: number;
}

interface ConfettiPiece {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  active: boolean;
}

interface AirRibbon {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  mat: THREE.MeshBasicMaterial;
  angleOffset: number;
  radialFraction: number;
  speed: number;
  waveFreq: number;
  phase: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  quat: THREE.Quaternion;
  life: number;
  maxLife: number;
  active: boolean;
}

const CONFETTI_COLORS = [
  '#e62e36', // fiesta red
  '#ffc814', // sun yellow
  '#1859d8', // royal blue
  '#16ad4e', // bright green
  '#f56e16', // tangerine
  '#ffffff', // crisp white
  '#ff4fa3', // fiesta pink
];

// Reusable math temporaries to avoid per-frame GC
const _dummy = new THREE.Object3D();
const _originWorld = new THREE.Vector3();
const _dirWorld = new THREE.Vector3();
const _upVec = new THREE.Vector3();
const _rightVec = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();

function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,0.92)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.5)');
    grad.addColorStop(0.75, 'rgba(255,255,255,0.12)');
    grad.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class TorototParticleSystem {
  public readonly group = new THREE.Group();

  // 1. Airflow burst particles streaming out of the bell
  private readonly airCount: number;
  private readonly airParticles: AirParticle[] = [];
  private readonly airPositions: Float32Array;
  private readonly airGeo: THREE.BufferGeometry;
  private readonly airMat: THREE.PointsMaterial;
  private readonly airPoints: THREE.Points;
  private readonly airTexture: THREE.CanvasTexture;

  // 2. Translucent flowing air ribbons emerging from the flared bell rim
  private readonly ribbons: AirRibbon[] = [];
  private readonly ribbonSegments = 22;

  // 3. Optional festive confetti & sparkles (InstancedMesh)
  private readonly confettiCount: number;
  private readonly confettiPieces: ConfettiPiece[] = [];
  private readonly confettiMesh: THREE.InstancedMesh;
  private readonly confettiGeo: THREE.PlaneGeometry;
  private readonly confettiMat: THREE.MeshStandardMaterial;

  // 4. Subtle ambient background sparkles for Festive New Year mode
  private readonly sparkleMesh: THREE.InstancedMesh;
  private readonly sparkleGeo: THREE.OctahedronGeometry;
  private readonly sparkleMat: THREE.MeshBasicMaterial;
  private readonly sparkleSeeds: Array<{ base: THREE.Vector3; phase: number; speed: number }> = [];

  // 5. Acoustic shockwave rings expanding from the flared bell on every blast onset
  private readonly shockwaveGeo: THREE.RingGeometry;
  private readonly shockwaves: ShockwaveRing[] = [];
  private lastBlastNonce = 0;

  private spawnAccumulator = 0;
  private confettiAccumulator = 0;
  private currentOpacity = 0;

  constructor(scene: THREE.Scene, isLowEnd: boolean) {
    this.airCount = isLowEnd ? 70 : 140;
    this.confettiCount = isLowEnd ? 65 : 130;

    // --- Airflow particles ---
    this.airTexture = createSoftParticleTexture();
    this.airPositions = new Float32Array(this.airCount * 3);
    for (let i = 0; i < this.airCount; i++) {
      this.airParticles.push({
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.6,
        size: 0.25,
        seed: Math.random() * Math.PI * 2,
      });
      this.airPositions[i * 3 + 1] = -100;
    }
    this.airGeo = new THREE.BufferGeometry();
    this.airGeo.setAttribute('position', new THREE.BufferAttribute(this.airPositions, 3));
    this.airMat = new THREE.PointsMaterial({
      size: 0.42,
      map: this.airTexture,
      color: new THREE.Color('#eef7ff'),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.NormalBlending,
      sizeAttenuation: true,
    });
    this.airPoints = new THREE.Points(this.airGeo, this.airMat);
    this.airPoints.frustumCulled = false;
    this.group.add(this.airPoints);

    // --- Flowing translucent airflow ribbons ---
    const ribbonCount = isLowEnd ? 4 : 6;
    for (let r = 0; r < ribbonCount; r++) {
      const segs = this.ribbonSegments;
      const verts = new Float32Array((segs + 1) * 2 * 3);
      const indices: number[] = [];
      for (let i = 0; i < segs; i++) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      geo.setIndex(indices);
      const mat = new THREE.MeshBasicMaterial({
        color: r % 2 === 0 ? '#ffffff' : '#cfe8ff',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.ribbons.push({
        mesh,
        geo,
        mat,
        angleOffset: (r / ribbonCount) * Math.PI * 2,
        radialFraction: 0.3 + (r % 3) * 0.24,
        speed: 5.5 + (r % 3) * 1.2,
        waveFreq: 3.2 + (r % 2) * 1.4,
        phase: r * 1.15,
      });
    }

    // --- Festive confetti InstancedMesh ---
    this.confettiGeo = new THREE.PlaneGeometry(0.14, 0.085);
    this.confettiMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.4,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    this.confettiMesh = new THREE.InstancedMesh(
      this.confettiGeo,
      this.confettiMat,
      this.confettiCount
    );
    this.confettiMesh.frustumCulled = false;

    const cColor = new THREE.Color();
    for (let i = 0; i < this.confettiCount; i++) {
      this.confettiPieces.push({
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        life: 0,
        maxLife: 2.2,
        scale: 0.8 + Math.random() * 0.7,
        active: false,
      });
      cColor.set(CONFETTI_COLORS[i % CONFETTI_COLORS.length]);
      this.confettiMesh.setColorAt(i, cColor);
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.confettiMesh);

    // --- Subtle festive sparkles ---
    const sparkleCount = isLowEnd ? 18 : 34;
    this.sparkleGeo = new THREE.OctahedronGeometry(0.065, 0);
    this.sparkleMat = new THREE.MeshBasicMaterial({
      color: '#ffe88a',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.sparkleMesh = new THREE.InstancedMesh(
      this.sparkleGeo,
      this.sparkleMat,
      sparkleCount
    );
    this.sparkleMesh.frustumCulled = false;
    const sColor = new THREE.Color();
    for (let i = 0; i < sparkleCount; i++) {
      const base = new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.25) * 7.5,
        -2.5 - Math.random() * 5.5
      );
      this.sparkleSeeds.push({
        base,
        phase: Math.random() * Math.PI * 2,
        speed: 0.6 + Math.random() * 1.1,
      });
      sColor.set(CONFETTI_COLORS[i % CONFETTI_COLORS.length]);
      this.sparkleMesh.setColorAt(i, sColor);
    }
    if (this.sparkleMesh.instanceColor) {
      this.sparkleMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.sparkleMesh);

    // --- Expanding acoustic shockwave pressure rings ---
    this.shockwaveGeo = new THREE.RingGeometry(0.76, 0.9, isLowEnd ? 32 : 48);
    const ringPoolSize = isLowEnd ? 4 : 6;
    for (let i = 0; i < ringPoolSize; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.shockwaveGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.shockwaves.push({
        mesh,
        mat,
        origin: new THREE.Vector3(),
        dir: new THREE.Vector3(1, 0, 0),
        quat: new THREE.Quaternion(),
        life: 0,
        maxLife: 0.72,
        active: false,
      });
    }

    scene.add(this.group);
  }

  private getBellBasis(torototGroup: THREE.Group): void {
    // Bell opening sits at local (3.0, 0, 0) pointing along local (+1, 0, 0)
    _originWorld.set(3.0, 0, 0);
    torototGroup.localToWorld(_originWorld);

    _dirWorld.set(1, 0, 0).applyQuaternion(torototGroup.quaternion).normalize();
    _upVec.set(0, 1, 0).applyQuaternion(torototGroup.quaternion).normalize();
    _rightVec.set(0, 0, 1).applyQuaternion(torototGroup.quaternion).normalize();
  }

  public update(params: {
    torototGroup: THREE.Group;
    delta: number;
    elapsed: number;
    intensity: number;
    isBlowing: boolean;
    pitchHz: number;
    effectsEnabled: boolean;
    isFestiveEnv: boolean;
    accentHex: string;
    blastNonce?: number;
  }): void {
    const {
      torototGroup,
      delta,
      elapsed,
      intensity,
      isBlowing,
      pitchHz,
      effectsEnabled,
      isFestiveEnv,
      accentHex,
      blastNonce = 0,
    } = params;

    this.getBellBasis(torototGroup);

    // Pitch subtly shifts particle speed & swirl frequency
    const pitchFactor = THREE.MathUtils.clamp(pitchHz / 392, 0.7, 1.45);
    const activeLevel = effectsEnabled ? Math.max(intensity, isBlowing ? 0.35 : 0) : 0;

    // 1. Update airflow particle stream
    const targetOpacity = isFestiveEnv ? activeLevel * 0.62 : activeLevel * 0.44;
    this.currentOpacity += (targetOpacity - this.currentOpacity) * Math.min(1, delta * 9);
    this.airMat.opacity = this.currentOpacity;
    this.airMat.color.set(isFestiveEnv ? accentHex : '#a8c8f0').lerp(new THREE.Color('#ffffff'), 0.68);

    if (effectsEnabled && isBlowing) {
      this.spawnAccumulator += delta * (48 + intensity * 85);
      while (this.spawnAccumulator >= 1) {
        this.spawnAccumulator -= 1;
        this.spawnAirParticle(intensity, pitchFactor);
      }
    }

    for (let i = 0; i < this.airCount; i++) {
      const p = this.airParticles[i];
      if (p.life > 0) {
        p.life -= delta;
        if (p.life <= 0) {
          this.airPositions[i * 3 + 1] = -100;
          continue;
        }
        // Subtle outward swirl turbulence
        const swirl = Math.sin(elapsed * 8 + p.seed) * 0.45 * delta;
        p.pos.addScaledVector(p.vel, delta);
        p.pos.y += swirl;
        p.vel.multiplyScalar(Math.pow(0.28, delta));
        this.airPositions[i * 3] = p.pos.x;
        this.airPositions[i * 3 + 1] = p.pos.y;
        this.airPositions[i * 3 + 2] = p.pos.z;
      }
    }
    (this.airGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // 2. Update translucent flowing airflow ribbons
    for (const r of this.ribbons) {
      const ribbonOpacity = isFestiveEnv ? activeLevel * 0.28 : activeLevel * 0.22;
      r.mat.opacity += (ribbonOpacity - r.mat.opacity) * Math.min(1, delta * 10);
      r.mat.color.set(isFestiveEnv ? '#e0f2fe' : '#9cc2ee');
      if (r.mat.opacity < 0.008) {
        r.mesh.visible = false;
        continue;
      }
      r.mesh.visible = true;

      const posAttr = r.geo.attributes.position as THREE.BufferAttribute;
      const baseRadius = 0.85 * r.radialFraction;
      const cosA = Math.cos(r.angleOffset);
      const sinA = Math.sin(r.angleOffset);
      const ribbonLen = 1.65 + intensity * 2.55;

      for (let i = 0; i <= this.ribbonSegments; i++) {
        const t = i / this.ribbonSegments;
        const dist = t * ribbonLen;
        const spread = baseRadius * (1 + t * 0.72);
        const wave =
          Math.sin(t * r.waveFreq * pitchFactor - elapsed * r.speed + r.phase) *
          (0.08 + t * 0.24) *
          (0.45 + intensity * 0.8);
        const halfWidth = (1 - t) * 0.065 * (0.5 + intensity * 0.65);

        _tmpPos.copy(_originWorld).addScaledVector(_dirWorld, dist);
        _tmpPos.addScaledVector(_upVec, cosA * spread + wave);
        _tmpPos.addScaledVector(_rightVec, sinA * spread);

        posAttr.setXYZ(
          i * 2,
          _tmpPos.x + _upVec.x * halfWidth,
          _tmpPos.y + _upVec.y * halfWidth,
          _tmpPos.z + _upVec.z * halfWidth
        );
        posAttr.setXYZ(
          i * 2 + 1,
          _tmpPos.x - _upVec.x * halfWidth,
          _tmpPos.y - _upVec.y * halfWidth,
          _tmpPos.z - _upVec.z * halfWidth
        );
      }
      posAttr.needsUpdate = true;
    }

    // 3. Update optional festive confetti popping out of the bell
    if (effectsEnabled && isBlowing) {
      const rate = isFestiveEnv ? 36 + intensity * 42 : 12 + intensity * 18;
      this.confettiAccumulator += delta * rate;
      while (this.confettiAccumulator >= 1) {
        this.confettiAccumulator -= 1;
        this.spawnConfetti(intensity, pitchFactor);
      }
    }

    let confettiDirty = false;
    for (let i = 0; i < this.confettiCount; i++) {
      const c = this.confettiPieces[i];
      if (!c.active) continue;
      confettiDirty = true;
      c.life -= delta;
      if (c.life <= 0) {
        c.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.confettiMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      // Air drag + gentle fluttering gravity
      c.vel.multiplyScalar(Math.pow(0.45, delta));
      c.vel.y -= 2.4 * delta;
      c.vel.x += Math.sin(elapsed * 5 + i) * 0.65 * delta;
      c.pos.addScaledVector(c.vel, delta);
      c.rot.x += c.rotVel.x * delta;
      c.rot.y += c.rotVel.y * delta;
      c.rot.z += c.rotVel.z * delta;

      const fade = Math.min(1, c.life / 0.55);
      _dummy.position.copy(c.pos);
      _dummy.rotation.copy(c.rot);
      _dummy.scale.setScalar(c.scale * fade);
      _dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (confettiDirty) {
      this.confettiMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Update subtle background festive sparkles
    const sparkleTargetOpacity = effectsEnabled && isFestiveEnv ? 0.52 + intensity * 0.35 : 0;
    this.sparkleMat.opacity +=
      (sparkleTargetOpacity - this.sparkleMat.opacity) * Math.min(1, delta * 4);
    if (this.sparkleMat.opacity > 0.01) {
      this.sparkleMesh.visible = true;
      for (let i = 0; i < this.sparkleSeeds.length; i++) {
        const s = this.sparkleSeeds[i];
        const pulse = 0.45 + 0.55 * Math.sin(elapsed * s.speed * 2.2 + s.phase);
        _dummy.position.set(
          s.base.x,
          s.base.y + Math.sin(elapsed * s.speed + s.phase) * 0.35,
          s.base.z
        );
        _dummy.rotation.set(elapsed * 0.8 + s.phase, elapsed * 1.1, 0);
        _dummy.scale.setScalar(0.55 + pulse * (0.75 + intensity * 0.6));
        _dummy.updateMatrix();
        this.sparkleMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.sparkleMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.sparkleMesh.visible = false;
    }

    // 5. Update expanding acoustic shockwave pressure rings
    if (blastNonce > this.lastBlastNonce) {
      this.lastBlastNonce = blastNonce;
      if (effectsEnabled) {
        this.spawnShockwave(accentHex, isFestiveEnv);
      }
    }

    for (const ring of this.shockwaves) {
      if (!ring.active) continue;
      ring.life += delta;
      if (ring.life >= ring.maxLife) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      const t = ring.life / ring.maxLife;
      const eased = 1 - Math.pow(1 - t, 2.2);
      ring.mesh.position.copy(ring.origin).addScaledVector(ring.dir, eased * 4.4);
      ring.mesh.quaternion.copy(ring.quat);
      const s = 0.72 + eased * 2.55;
      ring.mesh.scale.set(s, s, 1);
      ring.mat.opacity = (1 - t) * (1 - t) * (isFestiveEnv ? 0.56 : 0.34);
    }
  }

  private spawnAirParticle(intensity: number, pitchFactor: number): void {
    const slot = this.airParticles.find((p) => p.life <= 0);
    if (!slot) return;

    const r = Math.sqrt(Math.random()) * 0.78;
    const angle = Math.random() * Math.PI * 2;
    slot.pos.copy(_originWorld);
    slot.pos.addScaledVector(_upVec, Math.cos(angle) * r);
    slot.pos.addScaledVector(_rightVec, Math.sin(angle) * r);

    const speed = (3.4 + Math.random() * 2.8) * (0.75 + intensity * 0.85) * pitchFactor;
    slot.vel.copy(_dirWorld).multiplyScalar(speed);
    slot.vel.addScaledVector(_upVec, Math.cos(angle) * (0.5 + Math.random() * 0.7));
    slot.vel.addScaledVector(_rightVec, Math.sin(angle) * (0.5 + Math.random() * 0.7));

    slot.maxLife = 0.52 + Math.random() * 0.38;
    slot.life = slot.maxLife;
  }

  private spawnConfetti(intensity: number, pitchFactor: number): void {
    const slot = this.confettiPieces.find((c) => !c.active);
    if (!slot) return;

    const r = Math.random() * 0.65;
    const angle = Math.random() * Math.PI * 2;
    slot.pos.copy(_originWorld).addScaledVector(_dirWorld, 0.08);
    slot.pos.addScaledVector(_upVec, Math.cos(angle) * r);
    slot.pos.addScaledVector(_rightVec, Math.sin(angle) * r);

    const speed = (3.8 + Math.random() * 3.4) * (0.75 + intensity * 0.75);
    slot.vel.copy(_dirWorld).multiplyScalar(speed);
    slot.vel.y += 1.6 + Math.random() * 2.1 * pitchFactor;
    slot.vel.x += (Math.random() - 0.5) * 1.4;
    slot.vel.z += (Math.random() - 0.5) * 2.2;

    slot.rot.set(
      Math.random() * Math.PI,
      Math.random() * Math.PI,
      Math.random() * Math.PI
    );
    slot.rotVel.set(
      (Math.random() - 0.5) * 9,
      (Math.random() - 0.5) * 9,
      (Math.random() - 0.5) * 9
    );
    slot.maxLife = 1.6 + Math.random() * 1.1;
    slot.life = slot.maxLife;
    slot.active = true;
  }

  private spawnShockwave(accentHex: string, isFestiveEnv: boolean): void {
    const slot = this.shockwaves.find((r) => !r.active) ?? this.shockwaves[0];
    if (!slot) return;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.68;
    slot.origin.copy(_originWorld);
    slot.dir.copy(_dirWorld);
    // Align RingGeometry normal (+Z) with horn bell forward direction (_dirWorld)
    slot.quat.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _dirWorld);
    slot.mesh.position.copy(slot.origin);
    slot.mesh.quaternion.copy(slot.quat);
    slot.mesh.scale.setScalar(0.75);
    slot.mat.color.set(isFestiveEnv ? accentHex : '#60a5fa').lerp(new THREE.Color('#ffffff'), 0.55);
    slot.mat.opacity = isFestiveEnv ? 0.56 : 0.34;
    slot.mesh.visible = true;
  }

  public fireConfettiBurst(torototGroup: THREE.Group, count = 28): void {
    this.getBellBasis(torototGroup);
    for (let i = 0; i < count; i++) {
      this.spawnConfetti(1.0, 1.15);
    }
    this.spawnShockwave('#ffc814', true);
  }

  public clearConfetti(): void {
    for (let i = 0; i < this.confettiCount; i++) {
      this.confettiPieces[i].active = false;
      this.confettiPieces[i].life = 0;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    for (const r of this.shockwaves) {
      r.active = false;
      r.mesh.visible = false;
    }
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.group);
    this.airGeo.dispose();
    this.airMat.dispose();
    this.airTexture.dispose();
    this.ribbons.forEach((r) => {
      r.geo.dispose();
      r.mat.dispose();
    });
    this.confettiGeo.dispose();
    this.confettiMat.dispose();
    this.sparkleGeo.dispose();
    this.sparkleMat.dispose();
    this.shockwaveGeo.dispose();
    this.shockwaves.forEach((r) => r.mat.dispose());
  }
}

import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { DestructibleWorld } from '../world/DestructibleWorld';
import { getTerrainHeight } from '../world/terrain';

export type CasterTeam = 'player' | 'ai';

export interface SpellTarget {
  team: CasterTeam;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  forward: THREE.Vector3;
  wardActive: boolean;
  onDamage: (amount: number, knockback: THREE.Vector3, isFrost?: boolean) => void;
}

export interface SpellCallbacks {
  onSfx: (kind: string, intensity?: number) => void;
  onCameraShake: (amount: number) => void;
  onFoliageImpulse: (pos: THREE.Vector3, strength: number) => void;
}

export interface ThreatInfo {
  kind: 'fire' | 'frost' | 'singularity' | 'tornado';
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
}

interface Projectile {
  kind: 'fire' | 'frost';
  owner: CasterTeam;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  damage: number;
  force: number;
  life: number;
  power: number;
}

interface ShockRing {
  mesh: THREE.Mesh;
  maxScale: number;
  age: number;
  duration: number;
}

interface ActiveSingularity {
  owner: CasterTeam;
  group: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  duration: number;
}

interface ActiveTornado {
  owner: CasterTeam;
  group: THREE.Group;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  age: number;
  duration: number;
}

interface CleaveSlashVfx {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
}

interface TelegraphedCleave {
  owner: CasterTeam;
  mesh: THREE.Mesh;
  origin: THREE.Vector3;
  normal: THREE.Vector3;
  midDir: THREE.Vector3;
  age: number;
  delay: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  duration: number;
  gravity: number;
}

export class SpellSystem {
  public readonly group = new THREE.Group();

  private projectiles: Projectile[] = [];
  private rings: ShockRing[] = [];
  private singularities: ActiveSingularity[] = [];
  private tornadoes: ActiveTornado[] = [];
  private cleaveSlashes: CleaveSlashVfx[] = [];
  private telegraphedCleaves: TelegraphedCleave[] = [];
  private particles: SparkParticle[] = [];

  public playerTimeSlowTimer = 0;
  public aiTimeSlowTimer = 0;

  // Shared geometries & materials to prevent GC and shader recompilation spikes
  private sharedParticleGeo = new THREE.OctahedronGeometry(0.12, 0);
  private sharedFireGeo = new THREE.SphereGeometry(1, 12, 10);
  private sharedFrostGeo = (() => {
    const g = new THREE.ConeGeometry(0.11, 0.52, 5);
    g.rotateX(Math.PI / 2);
    return g;
  })();
  private sharedRingSphereGeo = new THREE.SphereGeometry(0.6, 14, 10);
  private sharedFireMat = new THREE.MeshBasicMaterial({ color: '#ff7a29' });
  private sharedFireChargeMat = new THREE.MeshBasicMaterial({ color: '#ffbc42' });
  private sharedFireHaloMat = new THREE.MeshBasicMaterial({
    color: '#ff4500',
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  private sharedFrostMat = new THREE.MeshBasicMaterial({ color: '#8ef0ff' });

  constructor(
    private readonly destructible: DestructibleWorld,
    private readonly callbacks: SpellCallbacks
  ) {}

  public reset() {
    for (const p of this.projectiles) this.group.remove(p.mesh);
    for (const r of this.rings) this.group.remove(r.mesh);
    for (const s of this.singularities) this.group.remove(s.group);
    for (const t of this.tornadoes) this.group.remove(t.group);
    for (const c of this.cleaveSlashes) this.group.remove(c.mesh);
    for (const tc of this.telegraphedCleaves) this.group.remove(tc.mesh);
    for (const pt of this.particles) this.group.remove(pt.mesh);

    this.projectiles = [];
    this.rings = [];
    this.singularities = [];
    this.tornadoes = [];
    this.cleaveSlashes = [];
    this.telegraphedCleaves = [];
    this.particles = [];
    this.playerTimeSlowTimer = 0;
    this.aiTimeSlowTimer = 0;
  }

  public getActiveThreatsFor(team: CasterTeam): ThreatInfo[] {
    const out: ThreatInfo[] = [];
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (p.owner !== team) {
        out.push({ kind: p.kind, pos: p.pos, vel: p.vel, radius: p.radius });
      }
    }
    for (let i = 0; i < this.singularities.length; i++) {
      const s = this.singularities[i];
      if (s.owner !== team) {
        out.push({ kind: 'singularity', pos: s.pos, vel: s.vel, radius: 7.5 });
      }
    }
    for (let i = 0; i < this.tornadoes.length; i++) {
      const t = this.tornadoes[i];
      if (t.owner !== team) {
        out.push({ kind: 'tornado', pos: t.pos, vel: t.dir, radius: 5.5 });
      }
    }
    return out;
  }

  public castFire(owner: CasterTeam, origin: THREE.Vector3, dir: THREE.Vector3, charge: number) {
    const power = 0.35 + charge * 0.95;
    const radius = 0.24 + charge * 0.42;

    const mesh = new THREE.Mesh(
      this.sharedFireGeo,
      charge > 0.5 ? this.sharedFireChargeMat : this.sharedFireMat
    );
    mesh.scale.setScalar(radius);
    mesh.position.copy(origin);

    const halo = new THREE.Mesh(this.sharedFireGeo, this.sharedFireHaloMat);
    halo.scale.setScalar(1.48);
    mesh.add(halo);
    this.group.add(mesh);

    const speed = 28 + charge * 10;
    this.projectiles.push({
      kind: 'fire',
      owner,
      mesh,
      pos: origin.clone(),
      vel: dir.clone().normalize().multiplyScalar(speed),
      radius,
      damage: 16 + charge * 22,
      force: 18 + charge * 30,
      life: 4.5,
      power,
    });

    this.callbacks.onSfx('fire', power);
  }

  public castFrostShard(owner: CasterTeam, origin: THREE.Vector3, dir: THREE.Vector3) {
    const spread = 0.055;
    const d = dir
      .clone()
      .add(
        new THREE.Vector3(
          (Math.random() - 0.5) * spread,
          (Math.random() - 0.5) * spread,
          (Math.random() - 0.5) * spread
        )
      )
      .normalize();

    const mesh = new THREE.Mesh(this.sharedFrostGeo, this.sharedFrostMat);
    mesh.position.copy(origin);
    mesh.lookAt(origin.clone().add(d));
    this.group.add(mesh);

    this.projectiles.push({
      kind: 'frost',
      owner,
      mesh,
      pos: origin.clone(),
      vel: d.multiplyScalar(34),
      radius: 0.22,
      damage: 4.5,
      force: 3.5,
      life: 1.6,
      power: 0.4,
    });

    this.callbacks.onSfx('frost', 0.5);
  }

  public castWind(
    owner: CasterTeam,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    charge: number,
    targets: SpellTarget[]
  ) {
    const forward = dir.clone().normalize();
    const power = 0.5 + charge * 0.8;
    const range = 14 + charge * 8;

    for (let i = 0; i < 3; i++) {
      const ringGeo = new THREE.TorusGeometry(0.9 + i * 0.55, 0.06, 6, 20);
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#d9fff0',
        transparent: true,
        opacity: 0.65,
      });
      const mesh = new THREE.Mesh(ringGeo, ringMat);
      mesh.position.copy(origin).addScaledVector(forward, 1.8 + i * 1.6);
      mesh.lookAt(mesh.position.clone().add(forward));
      this.group.add(mesh);
      this.rings.push({ mesh, maxScale: 3.2 + charge * 1.8, age: i * 0.04, duration: 0.45 });
    }

    const tmp = new THREE.Vector3();
    for (const b of this.destructible.blocks) {
      tmp.set(b.body.position.x, b.body.position.y, b.body.position.z).sub(origin);
      const dist = tmp.length();
      if (dist > range || dist < 0.3) continue;
      const dot = tmp.clone().normalize().dot(forward);
      if (dot > 0.42) {
        b.body.wakeUp();
        const f = (1 - dist / range) * (24 + charge * 26);
        b.body.applyImpulse(
          new CANNON.Vec3(
            forward.x * f,
            Math.max(0.25, forward.y + 0.35) * f,
            forward.z * f
          )
        );
      }
    }

    for (const p of this.projectiles) {
      if (p.pos.distanceTo(origin) < range * 0.85) {
        const toP = p.pos.clone().sub(origin).normalize();
        if (toP.dot(forward) > 0.35) {
          p.vel.copy(forward).multiplyScalar(p.vel.length() * 1.15);
          p.owner = owner;
        }
      }
    }

    for (const t of targets) {
      if (t.team === owner) continue;
      const toT = t.position.clone().add(new THREE.Vector3(0, 1, 0)).sub(origin);
      const dist = toT.length();
      if (dist < range && toT.clone().normalize().dot(forward) > 0.4) {
        const kb = forward.clone().multiplyScalar((1 - dist / range) * (16 + charge * 14));
        kb.y = Math.max(kb.y, 7.5);
        t.onDamage(t.wardActive ? 2 : 8 + charge * 8, kb);
      }
    }

    this.callbacks.onFoliageImpulse(origin.clone().addScaledVector(forward, 4), 2.4 * power);
    this.callbacks.onCameraShake(0.14 * power);
    this.callbacks.onSfx('wind', power);
  }

  public castGrowth(origin: THREE.Vector3, dir: THREE.Vector3, charge: number) {
    const hit = this.raycastWorld(origin, dir, 38);
    const point = hit ?? origin.clone().addScaledVector(dir, 10);
    point.y = getTerrainHeight(point.x, point.z);

    const count = charge > 0.45 ? 3 : 1;
    const right = new THREE.Vector3(-dir.z, 0, dir.x).normalize();

    for (let i = 0; i < count; i++) {
      const offset = count === 1 ? 0 : (i - 1) * 1.65;
      const p = point.clone().addScaledVector(right, offset);
      const h = 3.8 + charge * 2.2 + (i === 1 ? 0.8 : 0);
      this.destructible.spawnGrowthPillar(p, h, 1.45);
      this.spawnParticles(p.clone().add(new THREE.Vector3(0, 0.4, 0)), '#68e376', 8, 5.5);
    }

    this.callbacks.onFoliageImpulse(point, 1.8);
    this.callbacks.onCameraShake(0.12);
    this.callbacks.onSfx('growth', 0.8 + charge * 0.4);
  }

  public castExplosion(
    owner: CasterTeam,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    charge: number,
    targets: SpellTarget[]
  ) {
    const hit = this.raycastWorld(origin, dir, 46);
    const center = hit ?? origin.clone().addScaledVector(dir, 18);
    const radius = 6.2 + charge * 5.0;
    const force = 26 + charge * 34;

    this.detonateAt(owner, center, radius, force, 24 + charge * 22, '#ffae38', targets);
    this.callbacks.onSfx('explosion', 0.7 + charge * 0.6);
  }

  public castExplosionAtPoint(
    owner: CasterTeam,
    center: THREE.Vector3,
    charge: number,
    targets: SpellTarget[]
  ) {
    const radius = 6.2 + charge * 4.5;
    const force = 26 + charge * 30;
    this.detonateAt(owner, center, radius, force, 22 + charge * 18, '#ffae38', targets);
    this.callbacks.onSfx('explosion', 0.7 + charge * 0.5);
  }

  private detonateAt(
    owner: CasterTeam,
    center: THREE.Vector3,
    radius: number,
    force: number,
    maxDamage: number,
    color: string,
    targets: SpellTarget[]
  ) {
    const ringMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const sphere = new THREE.Mesh(this.sharedRingSphereGeo, ringMat);
    sphere.position.copy(center);
    this.group.add(sphere);
    this.rings.push({ mesh: sphere, maxScale: radius * 1.55, age: 0, duration: 0.42 });

    this.spawnParticles(center, color, 16, 11);
    this.destructible.applyRadialImpulse(center, radius, force, 0.55, 2.8);
    this.callbacks.onFoliageImpulse(center, 3.0);
    this.callbacks.onCameraShake(0.32);

    for (const t of targets) {
      const tPos = t.position.clone().add(new THREE.Vector3(0, 1.0, 0));
      const dist = tPos.distanceTo(center);
      if (dist <= radius) {
        const falloff = 1 - dist / radius;
        const dir = tPos.sub(center);
        if (dir.lengthSq() < 0.01) dir.set(0, 1, 0);
        dir.normalize();
        dir.y = Math.max(dir.y, 0.45);
        dir.normalize();

        const mult = t.team === owner ? 0.35 : t.wardActive ? 0.25 : 1.0;
        t.onDamage(maxDamage * falloff * mult, dir.multiplyScalar(16 * falloff));
      }
    }
  }

  public castSingularity(owner: CasterTeam, origin: THREE.Vector3, dir: THREE.Vector3) {
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 14, 12),
      new THREE.MeshBasicMaterial({ color: '#090412' })
    );
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.08, 6, 22),
      new THREE.MeshBasicMaterial({ color: '#b46bff', transparent: true, opacity: 0.85 })
    );
    group.add(core, halo);
    group.position.copy(origin).addScaledVector(dir, 1.8);
    this.group.add(group);

    this.singularities.push({
      owner,
      group,
      pos: group.position.clone(),
      vel: dir.clone().normalize().multiplyScalar(12),
      age: 0,
      duration: 4.0,
    });
    this.callbacks.onSfx('singularity', 1);
  }

  public castTornado(owner: CasterTeam, origin: THREE.Vector3, dir: THREE.Vector3) {
    const group = new THREE.Group();
    const flatDir = new THREE.Vector3(dir.x, 0, dir.z);
    if (flatDir.lengthSq() < 0.01) flatDir.set(0, 0, -1);
    flatDir.normalize();

    const startPos = origin.clone().addScaledVector(flatDir, 3.2);
    startPos.y = getTerrainHeight(startPos.x, startPos.z);

    for (let i = 0; i < 7; i++) {
      const r = 0.55 + i * 0.4;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(r, 0.08 + i * 0.015, 5, 16),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#d8eefc' : '#9cc7e3',
          transparent: true,
          opacity: 0.42 - i * 0.025,
        })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.5 + i * 1.15;
      group.add(ring);
    }

    group.position.copy(startPos);
    this.group.add(group);

    this.tornadoes.push({
      owner,
      group,
      pos: startPos.clone(),
      dir: flatDir,
      age: 0,
      duration: 5.8,
    });
    this.callbacks.onSfx('tornado', 1);
  }

  public castTime(owner: CasterTeam) {
    if (owner === 'player') {
      this.playerTimeSlowTimer = 6.0;
    } else {
      this.aiTimeSlowTimer = 3.2;
    }
    this.callbacks.onSfx('time', 1);
  }

  public telegraphAiCleave(origin: THREE.Vector3, targetPoint: THREE.Vector3) {
    const midDir = targetPoint.clone().sub(origin).normalize();
    const roll = (Math.random() - 0.5) * 1.4;
    const up = new THREE.Vector3(Math.sin(roll), Math.cos(roll), 0).normalize();
    const normal = new THREE.Vector3().crossVectors(midDir, up).normalize();
    const cutTangent = new THREE.Vector3().crossVectors(midDir, normal).normalize();

    const warnGeo = new THREE.PlaneGeometry(32, 0.14);
    const warnMat = new THREE.MeshBasicMaterial({
      color: '#ff96b8',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(warnGeo, warnMat);
    mesh.position.copy(origin).addScaledVector(midDir, 15);
    const basis = new THREE.Matrix4().makeBasis(cutTangent, normal, midDir);
    mesh.quaternion.setFromRotationMatrix(basis);
    this.group.add(mesh);

    this.telegraphedCleaves.push({
      owner: 'ai',
      mesh,
      origin: origin.clone(),
      normal,
      midDir,
      age: 0,
      delay: 0.48,
    });
    this.callbacks.onSfx('timestop', 0.7);
  }

  public castCleave(
    owner: CasterTeam,
    camera: THREE.PerspectiveCamera,
    ndcStart: THREE.Vector2,
    ndcEnd: THREE.Vector2,
    targets: SpellTarget[]
  ) {
    const p1 = new THREE.Vector3(ndcStart.x, ndcStart.y, 0.5).unproject(camera);
    const p2 = new THREE.Vector3(ndcEnd.x, ndcEnd.y, 0.5).unproject(camera);
    const camPos = camera.position.clone();

    const v1 = p1.sub(camPos).normalize();
    const v2 = p2.sub(camPos).normalize();
    const planeNormal = new THREE.Vector3().crossVectors(v1, v2);
    if (planeNormal.lengthSq() < 0.0001) {
      planeNormal.set(0, 1, 0);
    }
    planeNormal.normalize();

    const midDir = v1.clone().add(v2).normalize();
    this.executeCleaveCut(owner, camPos, planeNormal, midDir, targets);
  }

  private executeCleaveCut(
    owner: CasterTeam,
    origin: THREE.Vector3,
    planeNormal: THREE.Vector3,
    midDir: THREE.Vector3,
    targets: SpellTarget[]
  ) {
    const slashLength = 34;
    const ribbonGeo = new THREE.PlaneGeometry(slashLength, 0.28);
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: owner === 'ai' ? '#ffdbe6' : '#eef8ff',
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    });
    const slashMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    slashMesh.position.copy(origin).addScaledVector(midDir, 15);

    const cutTangent = new THREE.Vector3().crossVectors(midDir, planeNormal).normalize();
    const basis = new THREE.Matrix4().makeBasis(cutTangent, planeNormal, midDir);
    slashMesh.quaternion.setFromRotationMatrix(basis);
    this.group.add(slashMesh);
    this.cleaveSlashes.push({ mesh: slashMesh, age: 0, duration: 0.45 });

    this.destructible.cleaveByPlane(origin, planeNormal, midDir, 44);

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const toP = p.pos.clone().sub(origin);
      if (toP.dot(midDir) > 0 && Math.abs(toP.dot(planeNormal)) < 1.8) {
        this.spawnParticles(p.pos, '#e8f6ff', 6, 6);
        this.group.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    for (const t of targets) {
      if (t.team === owner) continue;
      const tPos = t.position.clone().add(new THREE.Vector3(0, 1.0, 0));
      const toT = tPos.sub(origin);
      const fwd = toT.dot(midDir);
      if (fwd > 0.8 && fwd < 42 && Math.abs(toT.dot(planeNormal)) < 1.35) {
        const kb = planeNormal.clone().multiplyScalar(11).add(new THREE.Vector3(0, 6, 0));
        t.onDamage(t.wardActive ? 12 : owner === 'ai' ? 24 : 34, kb);
      }
    }

    this.callbacks.onCameraShake(0.26);
    this.callbacks.onSfx('cleave', 1);
  }

  public hasLineOfSightObstacle(origin: THREE.Vector3, target: THREE.Vector3): boolean {
    const dir = target.clone().sub(origin);
    const dist = dir.length();
    if (dist < 1) return false;
    dir.divideScalar(dist);
    const raycaster = new THREE.Raycaster(origin, dir, 0.6, dist - 0.6);
    const hits = raycaster.intersectObjects(this.destructible.getBlockMeshes(), false);
    return hits.length > 0;
  }

  private raycastWorld(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): THREE.Vector3 | null {
    const normalized = dir.clone().normalize();
    const raycaster = new THREE.Raycaster(origin, normalized, 0.5, maxDist);
    const hits = raycaster.intersectObjects(this.destructible.getBlockMeshes(), false);
    const bestDist = hits.length > 0 ? hits[0].distance : maxDist;
    const hitPoint = hits.length > 0 ? hits[0].point.clone() : null;

    const steps = 32;
    const stepLen = bestDist / steps;
    const probe = new THREE.Vector3();
    for (let i = 1; i <= steps; i++) {
      const d = i * stepLen;
      probe.copy(origin).addScaledVector(normalized, d);
      const ty = getTerrainHeight(probe.x, probe.z);
      if (probe.y <= ty) {
        probe.y = ty;
        return probe;
      }
    }
    return hitPoint;
  }

  private spawnParticles(origin: THREE.Vector3, colorHex: string, count: number, speed: number) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 110) break;
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 });
      const mesh = new THREE.Mesh(this.sharedParticleGeo, mat);
      mesh.position.copy(origin);
      this.group.add(mesh);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.4 + 0.2,
        (Math.random() - 0.5) * 2
      )
        .normalize()
        .multiplyScalar(speed * (0.4 + Math.random() * 0.7));
      this.particles.push({ mesh, vel, age: 0, duration: 0.32 + Math.random() * 0.3, gravity: 14 });
    }
  }

  public update(dt: number, worldTimeScale: number, targets: SpellTarget[]) {
    this.playerTimeSlowTimer = Math.max(0, this.playerTimeSlowTimer - dt);
    this.aiTimeSlowTimer = Math.max(0, this.aiTimeSlowTimer - dt);

    const wDt = dt * worldTimeScale;

    // 0. Telegraphed AI Cleaves
    for (let i = this.telegraphedCleaves.length - 1; i >= 0; i--) {
      const tc = this.telegraphedCleaves[i];
      tc.age += wDt;
      const mat = tc.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.4 + Math.sin(tc.age * 30) * 0.35;
      if (tc.age >= tc.delay) {
        this.group.remove(tc.mesh);
        tc.mesh.geometry.dispose();
        mat.dispose();
        this.telegraphedCleaves.splice(i, 1);
        this.executeCleaveCut(tc.owner, tc.origin, tc.normal, tc.midDir, targets);
      }
    }

    // 1. Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const ownerScale = p.owner === 'player' && this.playerTimeSlowTimer > 0 ? 1.0 : worldTimeScale;
      const pDt = dt * ownerScale;
      p.life -= pDt;

      if (p.kind === 'fire') {
        p.vel.y -= 2.8 * pDt;
        if (Math.random() < 0.35) {
          this.spawnParticles(p.pos, '#ff8024', 1, 2.5);
        }
      }

      p.pos.addScaledVector(p.vel, pDt);
      p.mesh.position.copy(p.pos);

      let collided = p.life <= 0;

      const gy = getTerrainHeight(p.pos.x, p.pos.z);
      if (p.pos.y <= gy + p.radius * 0.4) {
        p.pos.y = gy;
        collided = true;
      }

      if (!collided) {
        for (let bi = 0; bi < this.destructible.blocks.length; bi++) {
          const b = this.destructible.blocks[bi];
          const bp = b.body.position;
          const reach = b.halfExtents.length() + p.radius;
          if (
            Math.abs(p.pos.x - bp.x) < reach &&
            Math.abs(p.pos.y - bp.y) < reach &&
            Math.abs(p.pos.z - bp.z) < reach
          ) {
            collided = true;
            break;
          }
        }
      }

      if (!collided) {
        for (const t of targets) {
          if (t.team === p.owner) continue;
          const center = t.position.clone().add(new THREE.Vector3(0, 1.05, 0));
          const dist = p.pos.distanceTo(center);
          if (dist < 0.92 + p.radius) {
            const incomingDir = p.vel.clone().normalize();
            const facingDot = incomingDir.dot(t.forward);
            if (t.wardActive && facingDot < -0.1) {
              p.vel.reflect(t.forward).multiplyScalar(1.12);
              p.owner = t.team;
              this.spawnParticles(p.pos, '#9ee8ff', 8, 6);
              this.callbacks.onSfx('ward', 1);
            } else {
              if (p.kind === 'frost') {
                t.onDamage(p.damage, incomingDir.multiplyScalar(3), true);
              }
              collided = true;
            }
            break;
          }
        }
      }

      if (collided) {
        if (p.kind === 'fire') {
          this.detonateAt(p.owner, p.pos, 3.6 + p.power * 2.5, p.force, p.damage, '#ff6e24', targets);
        } else {
          this.destructible.freezeInRadius(p.pos, 2.4, 5.5);
          this.spawnParticles(p.pos, '#8ef0ff', 5, 4.5);
        }
        this.group.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // 2. Singularities
    for (let i = this.singularities.length - 1; i >= 0; i--) {
      const s = this.singularities[i];
      s.age += wDt;
      if (s.age < 1.1) {
        s.pos.addScaledVector(s.vel, wDt);
      } else {
        s.vel.multiplyScalar(0.92);
      }
      const gy = getTerrainHeight(s.pos.x, s.pos.z) + 2.4;
      s.pos.y = Math.max(s.pos.y, gy);
      s.group.position.copy(s.pos);
      s.group.rotation.y += wDt * 6;
      s.group.rotation.x += wDt * 3;

      this.destructible.applyPullOrSwirl(s.pos, 15, 34, 16, 6, wDt);

      for (const p of this.projectiles) {
        const toS = s.pos.clone().sub(p.pos);
        const d = toS.length();
        if (d < 12 && d > 0.4) {
          p.vel.addScaledVector(toS.normalize(), 45 * wDt);
        }
      }
      for (const t of targets) {
        if (t.team === s.owner) continue;
        const tPos = t.position.clone().add(new THREE.Vector3(0, 1, 0));
        const toS = s.pos.clone().sub(tPos);
        const d = toS.length();
        if (d < 13 && d > 0.6) {
          t.velocity.addScaledVector(toS.normalize(), 24 * wDt);
        }
      }

      if (s.age >= s.duration) {
        this.detonateAt(s.owner, s.pos, 7.5, 32, 22, '#b066ff', targets);
        this.group.remove(s.group);
        this.singularities.splice(i, 1);
      }
    }

    // 3. Tornadoes
    for (let i = this.tornadoes.length - 1; i >= 0; i--) {
      const tor = this.tornadoes[i];
      tor.age += wDt;
      tor.pos.addScaledVector(tor.dir, 6.5 * wDt);
      tor.pos.y = getTerrainHeight(tor.pos.x, tor.pos.z);
      tor.group.position.copy(tor.pos);
      tor.group.rotation.y += wDt * 9;

      const swirlCenter = tor.pos.clone().add(new THREE.Vector3(0, 4.2, 0));
      this.destructible.applyPullOrSwirl(swirlCenter, 10.5, 22, 34, 26, wDt);
      this.callbacks.onFoliageImpulse(tor.pos, 2.2);

      for (const t of targets) {
        if (t.team === tor.owner) continue;
        const d = Math.hypot(t.position.x - tor.pos.x, t.position.z - tor.pos.z);
        if (d < 5.5) {
          const pull = tor.pos.clone().sub(t.position).normalize();
          t.velocity.x += pull.x * 16 * wDt;
          t.velocity.z += pull.z * 16 * wDt;
          t.velocity.y += 28 * wDt;
          t.onDamage(10 * wDt, new THREE.Vector3(0, 0, 0));
        }
      }

      if (tor.age >= tor.duration) {
        this.group.remove(tor.group);
        this.tornadoes.splice(i, 1);
      }
    }

    // 4. Shock rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const t = Math.min(1, r.age / r.duration);
      const scale = THREE.MathUtils.lerp(0.6, r.maxScale, 1 - Math.pow(1 - t, 2));
      r.mesh.scale.setScalar(scale);
      const mat = r.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t) * 0.72;
      if (t >= 1) {
        this.group.remove(r.mesh);
        if (r.mesh.geometry !== this.sharedRingSphereGeo) r.mesh.geometry.dispose();
        mat.dispose();
        this.rings.splice(i, 1);
      }
    }

    // 5. Cleave slashes
    for (let i = this.cleaveSlashes.length - 1; i >= 0; i--) {
      const c = this.cleaveSlashes[i];
      c.age += dt;
      const t = Math.min(1, c.age / c.duration);
      const mat = c.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - t;
      c.mesh.scale.set(1 + t * 0.35, Math.max(0.05, 1 - t * 0.8), 1);
      if (t >= 1) {
        this.group.remove(c.mesh);
        c.mesh.geometry.dispose();
        mat.dispose();
        this.cleaveSlashes.splice(i, 1);
      }
    }

    // 6. Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += wDt;
      pt.vel.y -= pt.gravity * wDt;
      pt.mesh.position.addScaledVector(pt.vel, wDt);
      const t = Math.min(1, pt.age / pt.duration);
      (pt.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      pt.mesh.scale.setScalar(1 - t * 0.6);
      if (t >= 1) {
        this.group.remove(pt.mesh);
        (pt.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      }
    }
  }
}

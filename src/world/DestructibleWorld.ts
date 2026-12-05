import * as THREE from 'three';
import * as CANNON from 'cannon-es';

export type BlockKind = 'stone' | 'wood' | 'roof' | 'growth';

export interface PhysicsBlock {
  id: number;
  mesh: THREE.Mesh;
  body: CANNON.Body;
  halfExtents: THREE.Vector3;
  kind: BlockKind;
  baseMaterial: THREE.Material;
  frozenTimer: number;
  igniteTimer: number;
  splitDepth: number;
}

const STONE_SHADES = ['#959086', '#8b867c', '#a19b90'];

export class DestructibleWorld {
  public readonly world: CANNON.World;
  public readonly group: THREE.Group;
  public blocks: PhysicsBlock[] = [];

  private cachedMeshes: THREE.Mesh[] = [];
  private meshesDirty = true;
  private nextId = 1;
  private stoneMatDefault: CANNON.Material;
  private groundBody: CANNON.Body;
  private growthAnimations: Array<{ block: PhysicsBlock; targetY: number; progress: number }> = [];

  // Shared materials to avoid WebGL program/state thrashing
  private sharedStoneMats: THREE.MeshLambertMaterial[];
  private sharedWoodMat: THREE.MeshLambertMaterial;
  private sharedRoofMat: THREE.MeshLambertMaterial;
  private sharedGrowthMat: THREE.MeshLambertMaterial;
  private sharedFrozenMat: THREE.MeshLambertMaterial;
  private sharedIgniteMat: THREE.MeshLambertMaterial;

  // Reusable scratch objects for zero-GC per-frame collision/impulse loops
  private _invQuat = new THREE.Quaternion();
  private _quat = new THREE.Quaternion();
  private _localPos = new THREE.Vector3();
  private _closest = new THREE.Vector3();
  private _diff = new THREE.Vector3();
  private _worldPush = new THREE.Vector3();
  private _tmpA = new THREE.Vector3();
  private _tmpB = new THREE.Vector3();
  private _tmpC = new THREE.Vector3();

  constructor() {
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -22, 0),
    });
    this.world.allowSleep = true;
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    (this.world.solver as CANNON.GSSolver).iterations = 5;

    this.stoneMatDefault = new CANNON.Material('stone');
    const groundMat = new CANNON.Material('ground');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.stoneMatDefault, groundMat, {
        friction: 0.72,
        restitution: 0.12,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.stoneMatDefault, this.stoneMatDefault, {
        friction: 0.68,
        restitution: 0.1,
      })
    );

    this.groundBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: groundMat,
    });
    this.groundBody.addShape(new CANNON.Plane());
    this.groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(this.groundBody);

    this.sharedStoneMats = STONE_SHADES.map(
      (hex) => new THREE.MeshLambertMaterial({ color: hex })
    );
    this.sharedWoodMat = new THREE.MeshLambertMaterial({ color: '#7c5536' });
    this.sharedRoofMat = new THREE.MeshLambertMaterial({ color: '#754032' });
    this.sharedGrowthMat = new THREE.MeshLambertMaterial({ color: '#568d52' });
    this.sharedFrozenMat = new THREE.MeshLambertMaterial({
      color: '#93efff',
      emissive: '#1e6e8f',
      emissiveIntensity: 0.45,
    });
    this.sharedIgniteMat = new THREE.MeshLambertMaterial({
      color: '#c97848',
      emissive: '#ff4800',
      emissiveIntensity: 0.48,
    });

    this.group = new THREE.Group();
    this.rebuild();
  }

  public getBlockMeshes(): THREE.Mesh[] {
    if (this.meshesDirty) {
      this.cachedMeshes = this.blocks.map((b) => b.mesh);
      this.meshesDirty = false;
    }
    return this.cachedMeshes;
  }

  public rebuild() {
    for (const b of this.blocks) {
      this.world.removeBody(b.body);
      this.group.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
    this.blocks = [];
    this.cachedMeshes = [];
    this.meshesDirty = true;
    this.growthAnimations = [];

    this.buildStoneArchway(0, -1.5);
    this.buildRuinedWall(-9.5, 5.5, 0.35);
    this.buildRuinedWall(9.5, -5.5, -0.35);
    this.buildWatchtower(-15.5, -8.5);
    this.buildHamletCottage(14.5, 7.5);
  }

  private createBlock(
    pos: THREE.Vector3,
    size: THREE.Vector3,
    kind: BlockKind,
    yaw = 0,
    massScale = 1,
    splitDepth = 0,
    startAsleep = true
  ): PhysicsBlock {
    const half = size.clone().multiplyScalar(0.5);
    const geo = new THREE.BoxGeometry(size.x, size.y, size.z);

    let mat: THREE.Material = this.sharedStoneMats[this.nextId % this.sharedStoneMats.length];
    if (kind === 'wood') mat = this.sharedWoodMat;
    else if (kind === 'roof') mat = this.sharedRoofMat;
    else if (kind === 'growth') mat = this.sharedGrowthMat;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.copy(pos);
    mesh.rotation.y = yaw;
    this.group.add(mesh);

    const volume = size.x * size.y * size.z;
    const density = kind === 'wood' ? 1.1 : kind === 'growth' ? 2.2 : 2.0;
    const mass = Math.max(0.6, volume * density * massScale);

    const body = new CANNON.Body({
      mass,
      material: this.stoneMatDefault,
      position: new CANNON.Vec3(pos.x, pos.y, pos.z),
      linearDamping: 0.08,
      angularDamping: 0.14,
      sleepSpeedLimit: 0.25,
      sleepTimeLimit: 0.65,
    });
    body.quaternion.setFromEuler(0, yaw, 0);
    body.addShape(new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)));
    if (startAsleep) {
      body.sleep();
    }
    this.world.addBody(body);

    const block: PhysicsBlock = {
      id: this.nextId++,
      mesh,
      body,
      halfExtents: half,
      kind,
      baseMaterial: mat,
      frozenTimer: 0,
      igniteTimer: 0,
      splitDepth,
    };
    this.blocks.push(block);
    this.meshesDirty = true;
    return block;
  }

  private buildStoneArchway(cx: number, cz: number) {
    const pillarOffsets = [-3.6, 3.6];
    for (const ox of pillarOffsets) {
      for (let y = 0; y < 4; y++) {
        this.createBlock(
          new THREE.Vector3(cx + ox, 0.5 + y * 1.0, cz),
          new THREE.Vector3(1.25, 0.98, 1.25),
          'stone'
        );
      }
    }
    this.createBlock(new THREE.Vector3(cx - 2.1, 4.45, cz), new THREE.Vector3(2.8, 0.88, 1.2), 'stone');
    this.createBlock(new THREE.Vector3(cx + 2.1, 4.45, cz), new THREE.Vector3(2.8, 0.88, 1.2), 'stone');
    this.createBlock(new THREE.Vector3(cx, 5.25, cz), new THREE.Vector3(2.2, 0.72, 1.1), 'stone');
  }

  private buildRuinedWall(cx: number, cz: number, yaw: number) {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const place = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number) => {
      const wx = cx + lx * cos - lz * sin;
      const wz = cz + lx * sin + lz * cos;
      this.createBlock(new THREE.Vector3(wx, ly, wz), new THREE.Vector3(sx, sy, sz), 'stone', yaw);
    };

    for (let i = -2; i <= 2; i++) {
      place(i * 1.28, 0.45, 0, 1.24, 0.9, 0.85);
    }
    for (let i = -2; i <= 1; i++) {
      place(i * 1.28 + 0.55, 1.35, 0, 1.22, 0.9, 0.82);
    }
    place(-1.2, 2.22, 0, 1.2, 0.85, 0.8);
    place(0.1, 2.22, 0, 1.1, 0.85, 0.8);
  }

  private buildWatchtower(cx: number, cz: number) {
    const levels = 5;
    const r = 1.95;
    for (let l = 0; l < levels; l++) {
      const y = 0.5 + l * 1.02;
      const rot = l % 2 === 0 ? 0 : Math.PI / 4;
      for (let s = 0; s < 4; s++) {
        if (l <= 1 && s === 0) continue;
        const angle = rot + (s * Math.PI) / 2;
        const bx = cx + Math.cos(angle) * r;
        const bz = cz + Math.sin(angle) * r;
        this.createBlock(
          new THREE.Vector3(bx, y, bz),
          new THREE.Vector3(1.1, 1.0, 2.55),
          'stone',
          -angle
        );
      }
    }
    for (let s = 0; s < 4; s++) {
      const angle = (s * Math.PI) / 2 + Math.PI / 4;
      this.createBlock(
        new THREE.Vector3(cx + Math.cos(angle) * 2.1, 5.55, cz + Math.sin(angle) * 2.1),
        new THREE.Vector3(0.95, 0.95, 0.95),
        'stone',
        -angle
      );
    }
  }

  private buildHamletCottage(cx: number, cz: number) {
    const w = 3.6;
    const d = 3.2;
    for (let x = -1; x <= 1; x++) {
      for (let y = 0; y < 3; y++) {
        this.createBlock(
          new THREE.Vector3(cx + x * 1.25, 0.48 + y * 0.96, cz - d * 0.5),
          new THREE.Vector3(1.22, 0.94, 0.72),
          'stone'
        );
      }
    }
    for (const sx of [-w * 0.5, w * 0.5]) {
      for (let z = -1; z <= 1; z++) {
        for (let y = 0; y < 3; y++) {
          this.createBlock(
            new THREE.Vector3(cx + sx, 0.48 + y * 0.96, cz + z * 1.05),
            new THREE.Vector3(0.72, 0.94, 1.02),
            'stone'
          );
        }
      }
    }
    for (const sx of [-1.25, 1.25]) {
      for (let y = 0; y < 3; y++) {
        this.createBlock(
          new THREE.Vector3(cx + sx, 0.48 + y * 0.96, cz + d * 0.5),
          new THREE.Vector3(1.22, 0.94, 0.72),
          'stone'
        );
      }
    }
    this.createBlock(new THREE.Vector3(cx, 2.4, cz + d * 0.5), new THREE.Vector3(1.3, 0.92, 0.72), 'wood');

    for (const rz of [-1.05, 0, 1.05]) {
      this.createBlock(new THREE.Vector3(cx - 1.1, 3.35, cz + rz), new THREE.Vector3(2.4, 0.48, 1.05), 'roof');
      this.createBlock(new THREE.Vector3(cx + 1.1, 3.35, cz + rz), new THREE.Vector3(2.4, 0.48, 1.05), 'roof');
    }
    this.createBlock(new THREE.Vector3(cx, 3.9, cz), new THREE.Vector3(1.4, 0.55, 3.3), 'roof');
  }

  public spawnGrowthPillar(pos: THREE.Vector3, height = 4.2, width = 1.45): PhysicsBlock {
    const startPos = new THREE.Vector3(pos.x, -height * 0.45, pos.z);
    const block = this.createBlock(
      startPos,
      new THREE.Vector3(width, height, width),
      'growth',
      Math.random() * Math.PI,
      1.8,
      0,
      false
    );
    block.body.type = CANNON.Body.KINEMATIC;
    block.body.updateMassProperties();
    this.growthAnimations.push({
      block,
      targetY: height * 0.48,
      progress: 0,
    });
    return block;
  }

  public step(dt: number, timeScale: number) {
    const scaledDt = dt * timeScale;
    if (scaledDt > 0.0001) {
      this.world.step(1 / 60, scaledDt, 2);
    }

    for (let i = this.growthAnimations.length - 1; i >= 0; i--) {
      const anim = this.growthAnimations[i];
      anim.progress = Math.min(1, anim.progress + dt * 4.5);
      const ease = 1 - Math.pow(1 - anim.progress, 3);
      anim.block.body.position.y = THREE.MathUtils.lerp(-anim.block.halfExtents.y, anim.targetY, ease);
      if (anim.progress >= 1) {
        anim.block.body.type = CANNON.Body.DYNAMIC;
        anim.block.body.mass = 12;
        anim.block.body.updateMassProperties();
        anim.block.body.velocity.set(0, 0, 0);
        this.growthAnimations.splice(i, 1);
      }
    }

    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      // Skip transform sync for sleeping bodies unless status timer is ticking
      if (b.body.sleepState !== CANNON.Body.SLEEPING) {
        b.mesh.position.set(b.body.position.x, b.body.position.y, b.body.position.z);
        b.mesh.quaternion.set(
          b.body.quaternion.x,
          b.body.quaternion.y,
          b.body.quaternion.z,
          b.body.quaternion.w
        );
      }

      if (b.frozenTimer > 0) {
        b.frozenTimer = Math.max(0, b.frozenTimer - scaledDt);
        if (b.mesh.material !== this.sharedFrozenMat) {
          b.mesh.material = this.sharedFrozenMat;
        }
      } else if (b.igniteTimer > 0) {
        b.igniteTimer = Math.max(0, b.igniteTimer - scaledDt);
        if (b.mesh.material !== this.sharedIgniteMat) {
          b.mesh.material = this.sharedIgniteMat;
        }
      } else if (b.mesh.material !== b.baseMaterial) {
        b.mesh.material = b.baseMaterial;
      }
    }
  }

  public applyRadialImpulse(
    origin: THREE.Vector3,
    radius: number,
    force: number,
    upwardBias = 0.45,
    igniteSeconds = 0
  ) {
    const radiusSq = radius * radius;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      this._tmpA.set(b.body.position.x, b.body.position.y, b.body.position.z);
      const distSq = this._tmpA.distanceToSquared(origin);
      if (distSq > radiusSq) continue;

      const dist = Math.sqrt(distSq);
      const falloff = Math.pow(1 - dist / radius, 0.75);
      const dir = this._tmpB.copy(this._tmpA).sub(origin);
      if (dir.lengthSq() < 0.0001) dir.set(0, 1, 0);
      dir.normalize();
      dir.y = Math.max(dir.y, upwardBias);
      dir.normalize();

      b.body.wakeUp();
      if (b.body.type === CANNON.Body.KINEMATIC) {
        b.body.type = CANNON.Body.DYNAMIC;
        b.body.mass = 8;
        b.body.updateMassProperties();
      }
      const impulseMag = force * falloff;
      b.body.applyImpulse(
        new CANNON.Vec3(dir.x * impulseMag, dir.y * impulseMag, dir.z * impulseMag)
      );
      b.body.angularVelocity.set(
        (Math.random() - 0.5) * 6 * falloff,
        (Math.random() - 0.5) * 6 * falloff,
        (Math.random() - 0.5) * 6 * falloff
      );

      if (igniteSeconds > 0) {
        b.igniteTimer = Math.max(b.igniteTimer, igniteSeconds);
      }
    }
  }

  public applyPullOrSwirl(
    origin: THREE.Vector3,
    radius: number,
    inwardForce: number,
    swirlForce: number,
    liftForce: number,
    dt: number
  ) {
    const radiusSq = radius * radius;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      this._tmpA.set(b.body.position.x, b.body.position.y, b.body.position.z);
      const toCenter = this._tmpB.copy(origin).sub(this._tmpA);
      const distSq = toCenter.lengthSq();
      if (distSq > radiusSq || distSq < 0.0625) continue;

      const dist = Math.sqrt(distSq);
      b.body.wakeUp();
      const falloff = 1 - dist / radius;
      toCenter.divideScalar(dist);
      this._tmpC.set(-toCenter.z, 0, toCenter.x).normalize();

      const fx = (toCenter.x * inwardForce + this._tmpC.x * swirlForce) * falloff * b.body.mass * dt;
      const fy = (toCenter.y * inwardForce + liftForce) * falloff * b.body.mass * dt;
      const fz = (toCenter.z * inwardForce + this._tmpC.z * swirlForce) * falloff * b.body.mass * dt;
      b.body.applyImpulse(new CANNON.Vec3(fx, fy, fz));
    }
  }

  public freezeInRadius(origin: THREE.Vector3, radius: number, duration = 6) {
    const rSq = radius * radius;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      this._tmpA.set(b.body.position.x, b.body.position.y, b.body.position.z);
      if (this._tmpA.distanceToSquared(origin) <= rSq) {
        b.frozenTimer = Math.max(b.frozenTimer, duration);
      }
    }
  }

  public cleaveByPlane(
    planePoint: THREE.Vector3,
    planeNormal: THREE.Vector3,
    cameraForward: THREE.Vector3,
    maxDistance = 42
  ): number {
    const normal = planeNormal.clone().normalize();
    const toBlock = new THREE.Vector3();
    const hits: PhysicsBlock[] = [];

    for (const b of this.blocks) {
      const bp = new THREE.Vector3(b.body.position.x, b.body.position.y, b.body.position.z);
      toBlock.copy(bp).sub(planePoint);
      const forwardDist = toBlock.dot(cameraForward);
      if (forwardDist < 0.5 || forwardDist > maxDistance) continue;

      const planeDist = Math.abs(toBlock.dot(normal));
      const approxRadius = b.halfExtents.length();
      if (planeDist <= approxRadius * 0.92) {
        hits.push(b);
      }
    }

    let cleavedCount = 0;
    for (const b of hits) {
      b.body.wakeUp();
      if (b.body.type === CANNON.Body.KINEMATIC) {
        b.body.type = CANNON.Body.DYNAMIC;
        b.body.mass = 8;
        b.body.updateMassProperties();
      }

      if (b.splitDepth < 1 && this.blocks.length < 240 && b.halfExtents.length() > 0.55) {
        const sx = b.halfExtents.x * 2;
        const sy = b.halfExtents.y * 2;
        const sz = b.halfExtents.z * 2;
        const bp = new THREE.Vector3(b.body.position.x, b.body.position.y, b.body.position.z);
        const quat = new THREE.Quaternion(
          b.body.quaternion.x,
          b.body.quaternion.y,
          b.body.quaternion.z,
          b.body.quaternion.w
        );

        const splitAxis = new THREE.Vector3(1, 0, 0);
        const halfA = new THREE.Vector3(sx, sy, sz);
        let offsetDist = sx * 0.26;
        if (sy >= sx && sy >= sz) {
          splitAxis.set(0, 1, 0);
          halfA.y *= 0.48;
          offsetDist = sy * 0.26;
        } else if (sz >= sx && sz >= sy) {
          splitAxis.set(0, 0, 1);
          halfA.z *= 0.48;
          offsetDist = sz * 0.26;
        } else {
          halfA.x *= 0.48;
        }
        splitAxis.applyQuaternion(quat);

        const posA = bp.clone().addScaledVector(splitAxis, offsetDist);
        const posB = bp.clone().addScaledVector(splitAxis, -offsetDist);
        const kind = b.kind;
        const depth = b.splitDepth + 1;

        this.removeBlock(b);

        const blockA = this.createBlock(posA, halfA, kind, 0, 1, depth, false);
        const blockB = this.createBlock(posB, halfA, kind, 0, 1, depth, false);
        blockA.body.quaternion.set(quat.x, quat.y, quat.z, quat.w);
        blockB.body.quaternion.set(quat.x, quat.y, quat.z, quat.w);

        const push = 9;
        blockA.body.applyImpulse(
          new CANNON.Vec3(
            normal.x * push + cameraForward.x * 5,
            normal.y * push + 4,
            normal.z * push + cameraForward.z * 5
          )
        );
        blockB.body.applyImpulse(
          new CANNON.Vec3(
            -normal.x * push + cameraForward.x * 5,
            -normal.y * push + 2,
            -normal.z * push + cameraForward.z * 5
          )
        );
      } else {
        const push = 12;
        const bp = new THREE.Vector3(b.body.position.x, b.body.position.y, b.body.position.z);
        const side = bp.sub(planePoint).dot(normal) >= 0 ? 1 : -1;
        b.body.applyImpulse(
          new CANNON.Vec3(
            normal.x * push * side + cameraForward.x * 6,
            4.5,
            normal.z * push * side + cameraForward.z * 6
          )
        );
      }
      cleavedCount++;
    }

    return cleavedCount;
  }

  private removeBlock(b: PhysicsBlock) {
    const idx = this.blocks.indexOf(b);
    if (idx !== -1) this.blocks.splice(idx, 1);
    this.world.removeBody(b.body);
    this.group.remove(b.mesh);
    b.mesh.geometry.dispose();
    this.meshesDirty = true;
  }

  public resolveCharacterCollision(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    radius: number,
    height: number
  ): boolean {
    let groundedOnBlock = false;
    const radiusSq = radius * radius;

    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      const bp = b.body.position;
      const maxExt = b.halfExtents.length() + radius + 0.5;
      if (
        Math.abs(pos.x - bp.x) > maxExt ||
        Math.abs(pos.z - bp.z) > maxExt ||
        pos.y > bp.y + maxExt + 0.5 ||
        pos.y + height < bp.y - maxExt
      ) {
        continue;
      }

      this._quat.set(b.body.quaternion.x, b.body.quaternion.y, b.body.quaternion.z, b.body.quaternion.w);
      this._invQuat.copy(this._quat).invert();
      const checkY = Math.min(Math.max(pos.y + radius, bp.y - b.halfExtents.y), pos.y + height - radius);
      this._localPos.set(pos.x - bp.x, checkY - bp.y, pos.z - bp.z).applyQuaternion(this._invQuat);

      this._closest.set(
        THREE.MathUtils.clamp(this._localPos.x, -b.halfExtents.x, b.halfExtents.x),
        THREE.MathUtils.clamp(this._localPos.y, -b.halfExtents.y, b.halfExtents.y),
        THREE.MathUtils.clamp(this._localPos.z, -b.halfExtents.z, b.halfExtents.z)
      );

      this._diff.copy(this._localPos).sub(this._closest);
      const distSq = this._diff.lengthSq();
      if (distSq < radiusSq) {
        const topWorldY = bp.y + b.halfExtents.y;
        if (
          pos.y >= topWorldY - 0.45 &&
          vel.y <= 0.5 &&
          Math.abs(this._localPos.x) <= b.halfExtents.x &&
          Math.abs(this._localPos.z) <= b.halfExtents.z
        ) {
          pos.y = topWorldY;
          vel.y = 0;
          groundedOnBlock = true;
          continue;
        }

        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          this._worldPush.copy(this._diff).divideScalar(dist).multiplyScalar(radius - dist);
          this._worldPush.applyQuaternion(this._quat);
          pos.x += this._worldPush.x;
          pos.z += this._worldPush.z;
          if (this._worldPush.y > 0.05 && vel.y < 0) {
            pos.y += this._worldPush.y;
            vel.y = 0;
            groundedOnBlock = true;
          }
        }
      }
    }

    return groundedOnBlock;
  }
}

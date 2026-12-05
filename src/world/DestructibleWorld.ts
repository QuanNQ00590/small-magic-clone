import * as THREE from 'three';
import * as CANNON from 'cannon-es';

export type BlockKind = 'stone' | 'wood' | 'roof' | 'growth';

export interface PhysicsBlock {
  id: number;
  mesh: THREE.Mesh;
  body: CANNON.Body;
  halfExtents: THREE.Vector3;
  kind: BlockKind;
  baseColor: THREE.Color;
  frozenTimer: number;
  igniteTimer: number;
  splitDepth: number;
}

export class DestructibleWorld {
  public readonly world: CANNON.World;
  public readonly group: THREE.Group;
  public blocks: PhysicsBlock[] = [];

  private nextId = 1;
  private stoneMatDefault: CANNON.Material;
  private groundBody: CANNON.Body;
  private growthAnimations: Array<{ block: PhysicsBlock; targetY: number; progress: number }> = [];

  constructor() {
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -22, 0),
    });
    this.world.allowSleep = true;
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    (this.world.solver as CANNON.GSSolver).iterations = 7;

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

    this.group = new THREE.Group();
    this.rebuild();
  }

  public rebuild() {
    for (const b of this.blocks) {
      this.world.removeBody(b.body);
      this.group.remove(b.mesh);
      b.mesh.geometry.dispose();
      (b.mesh.material as THREE.Material).dispose();
    }
    this.blocks = [];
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

    let colorHex = '#9b968c';
    if (kind === 'stone') {
      const shade = 0.88 + ((this.nextId * 13) % 24) * 0.01;
      colorHex = new THREE.Color('#979288').multiplyScalar(shade).getStyle();
    } else if (kind === 'wood') {
      colorHex = '#7c5536';
    } else if (kind === 'roof') {
      colorHex = '#754032';
    } else if (kind === 'growth') {
      colorHex = '#568d52';
    }

    const baseColor = new THREE.Color(colorHex);
    const mat = new THREE.MeshStandardMaterial({
      color: baseColor.clone(),
      roughness: kind === 'wood' ? 0.86 : 0.92,
      metalness: 0.04,
      flatShading: true,
    });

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
      baseColor,
      frozenTimer: 0,
      igniteTimer: 0,
      splitDepth,
    };
    this.blocks.push(block);
    return block;
  }

  private buildStoneArchway(cx: number, cz: number) {
    // Two tall stone pillars flanking the central dirt path + lintel bridge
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
    // Arch top lintels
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
      const sides = 4;
      for (let s = 0; s < sides; s++) {
        // Leave ground doorway on +X side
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
    // Crenellations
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
    // Back wall (-Z)
    for (let x = -1; x <= 1; x++) {
      for (let y = 0; y < 3; y++) {
        this.createBlock(
          new THREE.Vector3(cx + x * 1.25, 0.48 + y * 0.96, cz - d * 0.5),
          new THREE.Vector3(1.22, 0.94, 0.72),
          'stone'
        );
      }
    }
    // Side walls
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
    // Front wall with doorway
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

    // Roof planks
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
      this.world.step(1 / 60, scaledDt, 3);
    }

    // Animate rising Growth pillars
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

    // Sync meshes and visual status tints
    for (const b of this.blocks) {
      b.mesh.position.set(b.body.position.x, b.body.position.y, b.body.position.z);
      b.mesh.quaternion.set(
        b.body.quaternion.x,
        b.body.quaternion.y,
        b.body.quaternion.z,
        b.body.quaternion.w
      );

      const mat = b.mesh.material as THREE.MeshStandardMaterial;
      if (b.frozenTimer > 0) {
        b.frozenTimer = Math.max(0, b.frozenTimer - scaledDt);
        mat.color.copy(b.baseColor).lerp(new THREE.Color('#8beeff'), 0.65);
        mat.emissive.set('#1f6e8c');
        mat.emissiveIntensity = 0.35;
        mat.roughness = 0.2;
      } else if (b.igniteTimer > 0) {
        b.igniteTimer = Math.max(0, b.igniteTimer - scaledDt);
        mat.color.copy(b.baseColor).lerp(new THREE.Color('#ff8c42'), 0.35);
        mat.emissive.set('#ff4500');
        mat.emissiveIntensity = 0.45 * Math.min(1, b.igniteTimer);
        mat.roughness = 0.85;
      } else {
        mat.color.copy(b.baseColor);
        mat.emissive.set('#000000');
        mat.emissiveIntensity = 0;
        mat.roughness = b.kind === 'wood' ? 0.86 : 0.92;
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
    const tmp = new THREE.Vector3();
    for (const b of this.blocks) {
      tmp.set(b.body.position.x, b.body.position.y, b.body.position.z);
      const dist = tmp.distanceTo(origin);
      if (dist > radius) continue;

      const falloff = Math.pow(1 - dist / radius, 0.75);
      const dir = tmp.sub(origin);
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
    const tmp = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    for (const b of this.blocks) {
      tmp.set(b.body.position.x, b.body.position.y, b.body.position.z);
      const toCenter = origin.clone().sub(tmp);
      const dist = toCenter.length();
      if (dist > radius || dist < 0.25) continue;

      b.body.wakeUp();
      const falloff = 1 - dist / radius;
      toCenter.normalize();
      tangent.set(-toCenter.z, 0, toCenter.x).normalize();

      const fx = (toCenter.x * inwardForce + tangent.x * swirlForce) * falloff * b.body.mass * dt;
      const fy = (toCenter.y * inwardForce + liftForce) * falloff * b.body.mass * dt;
      const fz = (toCenter.z * inwardForce + tangent.z * swirlForce) * falloff * b.body.mass * dt;
      b.body.applyImpulse(new CANNON.Vec3(fx, fy, fz));
    }
  }

  public freezeInRadius(origin: THREE.Vector3, radius: number, duration = 6) {
    const tmp = new THREE.Vector3();
    for (const b of this.blocks) {
      tmp.set(b.body.position.x, b.body.position.y, b.body.position.z);
      if (tmp.distanceTo(origin) <= radius) {
        b.frozenTimer = Math.max(b.frozenTimer, duration);
      }
    }
  }

  /**
   * Cleaves blocks intersecting a world-space cut plane within maxDist of ray/camera origin.
   */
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

      if (b.splitDepth < 1 && this.blocks.length < 300 && b.halfExtents.length() > 0.55) {
        // Split block into 2 pieces along its longest axis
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

        let splitAxis = new THREE.Vector3(1, 0, 0);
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
    (b.mesh.material as THREE.Material).dispose();
  }

  /**
   * Resolves horizontal & vertical support against physics blocks for a character cylinder.
   */
  public resolveCharacterCollision(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    radius: number,
    height: number
  ): boolean {
    let groundedOnBlock = false;
    const invQuat = new THREE.Quaternion();
    const localPos = new THREE.Vector3();
    const closest = new THREE.Vector3();
    const worldPush = new THREE.Vector3();

    for (const b of this.blocks) {
      const bp = b.body.position;
      // Quick broadphase check
      const maxExt = b.halfExtents.length() + radius + 0.5;
      if (
        Math.abs(pos.x - bp.x) > maxExt ||
        Math.abs(pos.z - bp.z) > maxExt ||
        pos.y > bp.y + maxExt + 0.5 ||
        pos.y + height < bp.y - maxExt
      ) {
        continue;
      }

      invQuat.set(b.body.quaternion.x, b.body.quaternion.y, b.body.quaternion.z, b.body.quaternion.w).invert();
      // Check capsule center sample
      const checkY = Math.min(Math.max(pos.y + radius, bp.y - b.halfExtents.y), pos.y + height - radius);
      localPos.set(pos.x - bp.x, checkY - bp.y, pos.z - bp.z).applyQuaternion(invQuat);

      closest.set(
        THREE.MathUtils.clamp(localPos.x, -b.halfExtents.x, b.halfExtents.x),
        THREE.MathUtils.clamp(localPos.y, -b.halfExtents.y, b.halfExtents.y),
        THREE.MathUtils.clamp(localPos.z, -b.halfExtents.z, b.halfExtents.z)
      );

      const diff = localPos.clone().sub(closest);
      const distSq = diff.lengthSq();
      if (distSq < radius * radius) {
        // Check if standing on top of block
        const topWorldY = bp.y + b.halfExtents.y;
        if (pos.y >= topWorldY - 0.45 && vel.y <= 0.5 && Math.abs(localPos.x) <= b.halfExtents.x && Math.abs(localPos.z) <= b.halfExtents.z) {
          pos.y = topWorldY;
          vel.y = 0;
          groundedOnBlock = true;
          continue;
        }

        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          worldPush.copy(diff).normalize().multiplyScalar(radius - dist);
          worldPush.applyQuaternion(invQuat.clone().invert());
          pos.x += worldPush.x;
          pos.z += worldPush.z;
          if (worldPush.y > 0.05 && vel.y < 0) {
            pos.y += worldPush.y;
            vel.y = 0;
            groundedOnBlock = true;
          }
        }
      }
    }

    return groundedOnBlock;
  }
}

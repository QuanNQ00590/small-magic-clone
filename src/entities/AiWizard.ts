import * as THREE from 'three';
import { SPELLS } from '../types';
import { DestructibleWorld } from '../world/DestructibleWorld';
import { getTerrainHeight } from '../world/terrain';
import { SpellSystem, SpellTarget } from '../spells/SpellSystem';
import { createWizardRig, WizardRig } from './WizardModel';

export class AiWizard {
  public readonly rig: WizardRig;
  public position = new THREE.Vector3(0, 0, -16);
  public velocity = new THREE.Vector3();
  public yaw = Math.PI;
  public grounded = true;
  public hp = 100;
  public maxHp = 100;
  public wardActive = false;
  public frostSlowTimer = 0;

  private strafeDir = 1;
  private strafeTimer = 2.0;
  private castCooldown = 1.6;
  private wardTimer = 0;
  private castPulse = 0;
  private frostBurstLeft = 0;
  private frostBurstTick = 0;

  constructor() {
    this.rig = createWizardRig('#5c233a', '#e7c675');
    this.reset(0, -16);
  }

  public reset(x = 0, z = -16) {
    this.position.set(x, getTerrainHeight(x, z), z);
    this.velocity.set(0, 0, 0);
    this.yaw = Math.atan2(-x, -z) + Math.PI;
    this.grounded = true;
    this.hp = this.maxHp;
    this.wardActive = false;
    this.frostSlowTimer = 0;
    this.castCooldown = 1.4;
    this.wardTimer = 0;
    this.castPulse = 0;
    this.frostBurstLeft = 0;
    this.rig.setWardActive(false);
    this.rig.setSpellColor(SPELLS[0].colorHex);
    this.syncTransform();
  }

  public getForwardVector(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
  }

  public applyDamage(amount: number, knockback: THREE.Vector3, isFrost = false) {
    this.hp = Math.max(0, this.hp - amount);
    this.velocity.add(knockback);
    if (knockback.y > 1) this.grounded = false;
    if (isFrost) {
      this.frostSlowTimer = Math.max(this.frostSlowTimer, 2.8);
    }
    // Reactive dash or ward on hit
    if (Math.random() < 0.45 && this.wardTimer <= 0) {
      this.wardTimer = 0.85;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    destructible: DestructibleWorld,
    spells: SpellSystem,
    targets: SpellTarget[],
    canAct: boolean
  ) {
    this.frostSlowTimer = Math.max(0, this.frostSlowTimer - dt);
    this.castPulse = Math.max(0, this.castPulse - dt * 4);
    this.wardTimer = Math.max(0, this.wardTimer - dt);
    this.wardActive = this.wardTimer > 0 && canAct;
    this.rig.setWardActive(this.wardActive);

    // Face toward player
    const dx = playerPos.x - this.position.x;
    const dz = playerPos.z - this.position.z;
    const distToPlayer = Math.hypot(dx, dz);
    const targetYaw = Math.atan2(-dx, -dz);

    // Smooth shortest-angle yaw
    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, dt * 7);

    if (canAct && this.hp > 0) {
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeDir = Math.random() < 0.5 ? 1 : -1;
        this.strafeTimer = 1.4 + Math.random() * 1.8;
        if (Math.random() < 0.25 && this.grounded) {
          this.velocity.y = 9.0;
          this.grounded = false;
        }
      }

      const forward = this.getForwardVector();
      const right = new THREE.Vector3(forward.z, 0, -forward.x);
      const wish = new THREE.Vector3().addScaledVector(right, this.strafeDir);

      if (distToPlayer > 21) wish.add(forward);
      else if (distToPlayer < 10) wish.sub(forward);
      if (wish.lengthSq() > 0) wish.normalize();

      const speedMult = (this.frostSlowTimer > 0 ? 0.52 : 1.0) * (this.wardActive ? 0.6 : 1.0);
      const moveSpeed = 6.2 * speedMult;
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, wish.x * moveSpeed, Math.min(1, dt * 8));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, wish.z * moveSpeed, Math.min(1, dt * 8));

      // Frost channel continuation
      if (this.frostBurstLeft > 0) {
        this.frostBurstTick -= dt;
        if (this.frostBurstTick <= 0) {
          this.frostBurstLeft--;
          this.frostBurstTick = 0.1;
          const origin = this.position.clone().add(new THREE.Vector3(0, 1.45, 0));
          const aim = playerPos.clone().add(new THREE.Vector3(0, 1.2, 0)).sub(origin).normalize();
          spells.castFrostShard('ai', origin, aim);
        }
      }

      // Spell casting AI
      this.castCooldown -= dt;
      if (this.castCooldown <= 0 && !this.wardActive) {
        this.performSpellCast(playerPos, distToPlayer, spells, targets);
      }
    } else {
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, 0, Math.min(1, dt * 6));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, 0, Math.min(1, dt * 6));
    }

    // Physics integration
    this.velocity.y -= 23.5 * dt;
    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;

    const r = Math.hypot(this.position.x, this.position.z);
    if (r > 48) {
      this.position.x *= 48 / r;
      this.position.z *= 48 / r;
    }

    const gy = getTerrainHeight(this.position.x, this.position.z);
    let onGround = false;
    if (this.position.y <= gy) {
      this.position.y = gy;
      if (this.velocity.y < 0) this.velocity.y = 0;
      onGround = true;
    }

    const onBlock = destructible.resolveCharacterCollision(this.position, this.velocity, 0.45, 1.85);
    this.grounded = onGround || onBlock;

    this.syncTransform();
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.rig.updateAnimation(dt, hSpeed, this.grounded, this.castPulse, elapsed);
  }

  private performSpellCast(
    playerPos: THREE.Vector3,
    distToPlayer: number,
    spells: SpellSystem,
    targets: SpellTarget[]
  ) {
    const origin = this.position.clone().add(new THREE.Vector3(0, 1.45, 0));
    const leadTarget = playerPos.clone().add(new THREE.Vector3(0, 1.25, 0));
    const aimDir = leadTarget.sub(origin).normalize();

    const roll = Math.random();
    this.castPulse = 1;

    if (distToPlayer < 8 && roll < 0.45) {
      this.rig.setSpellColor(SPELLS[2].colorHex); // Wind
      spells.castWind('ai', origin, aimDir, 0.55, targets);
      this.castCooldown = 1.6;
    } else if (roll < 0.36) {
      this.rig.setSpellColor(SPELLS[0].colorHex); // Fireball
      spells.castFire('ai', origin, aimDir, 0.45 + Math.random() * 0.4);
      this.castCooldown = 1.55;
    } else if (roll < 0.56) {
      this.rig.setSpellColor(SPELLS[1].colorHex); // Frost burst
      this.frostBurstLeft = 5;
      this.frostBurstTick = 0;
      this.castCooldown = 2.0;
    } else if (roll < 0.72) {
      this.rig.setSpellColor(SPELLS[4].colorHex); // Explosion
      spells.castExplosion('ai', origin, aimDir, 0.35, targets);
      this.castCooldown = 2.3;
    } else if (roll < 0.84) {
      this.rig.setSpellColor(SPELLS[3].colorHex); // Growth cover
      const coverPos = origin.clone().addScaledVector(aimDir, 4);
      spells.castGrowth(origin, coverPos.sub(origin).normalize(), 0.2);
      this.castCooldown = 1.9;
    } else if (roll < 0.93) {
      this.rig.setSpellColor(SPELLS[6].colorHex); // Tornado
      spells.castTornado('ai', origin, aimDir);
      this.castCooldown = 3.1;
    } else {
      this.rig.setSpellColor(SPELLS[5].colorHex); // Singularity
      spells.castSingularity('ai', origin, aimDir);
      this.castCooldown = 3.2;
    }
  }

  private syncTransform() {
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;
  }
}

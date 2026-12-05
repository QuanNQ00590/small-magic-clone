import * as THREE from 'three';
import { BotDifficulty, SPELLS } from '../types';
import { DestructibleWorld } from '../world/DestructibleWorld';
import { getTerrainHeight } from '../world/terrain';
import { SpellSystem, SpellTarget } from '../spells/SpellSystem';
import { createWizardRig, WizardRig } from './WizardModel';

interface QueuedComboStep {
  delay: number;
  action: 'explosion_at_target' | 'cleave_at_target' | 'fire_barrage' | 'wind_peel';
  charge?: number;
}

interface DifficultyProfile {
  moveSpeed: number;
  dashCooldown: number;
  castIntervalMin: number;
  castIntervalMax: number;
  leadAccuracy: number;
  aimJitter: number;
  reactionInterval: number;
  wardChance: number;
  canCleave: boolean;
  canTime: boolean;
  comboChance: number;
  robeColor: string;
}

const PROFILES: Record<BotDifficulty, DifficultyProfile> = {
  easy: {
    moveSpeed: 4.8,
    dashCooldown: 4.2,
    castIntervalMin: 1.85,
    castIntervalMax: 2.55,
    leadAccuracy: 0.15,
    aimJitter: 0.11,
    reactionInterval: 0.55,
    wardChance: 0.22,
    canCleave: false,
    canTime: false,
    comboChance: 0.0,
    robeColor: '#375e78', // Cerulean apprentice robe
  },
  hard: {
    moveSpeed: 7.2,
    dashCooldown: 1.5,
    castIntervalMin: 0.95,
    castIntervalMax: 1.38,
    leadAccuracy: 0.82,
    aimJitter: 0.025,
    reactionInterval: 0.14,
    wardChance: 0.58,
    canCleave: true,
    canTime: false,
    comboChance: 0.55,
    robeColor: '#69243f', // Crimson battlemage robe
  },
  nightmare: {
    moveSpeed: 8.9,
    dashCooldown: 0.85,
    castIntervalMin: 0.62,
    castIntervalMax: 0.96,
    leadAccuracy: 1.0,
    aimJitter: 0.004,
    reactionInterval: 0.05,
    wardChance: 0.72,
    canCleave: true,
    canTime: true,
    comboChance: 0.88,
    robeColor: '#1f162b', // Obsidian archmage robe
  },
};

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
  public difficulty: BotDifficulty = 'hard';

  private strafeDir = 1;
  private strafeTimer = 1.6;
  private castCooldown = 1.4;
  private dashCooldown = 0;
  private dashTimer = 0;
  private reactionTimer = 0;
  private wardTimer = 0;
  private castPulse = 0;
  private frostBurstLeft = 0;
  private frostBurstTick = 0;
  private comboQueue: QueuedComboStep[] = [];
  private lastAimTarget = new THREE.Vector3();

  // Reusable scratch vectors
  private _origin = new THREE.Vector3();
  private _pred = new THREE.Vector3();
  private _forward = new THREE.Vector3();
  private _right = new THREE.Vector3();
  private _wish = new THREE.Vector3();

  constructor(difficulty: BotDifficulty = 'hard') {
    this.difficulty = difficulty;
    this.rig = createWizardRig(PROFILES[difficulty].robeColor, '#e7c675');
    this.reset(0, -16);
  }

  public setDifficulty(diff: BotDifficulty) {
    this.difficulty = diff;
    const robe = this.rig.bodyGroup.children[0] as THREE.Mesh | undefined;
    if (robe && robe.material instanceof THREE.MeshStandardMaterial) {
      robe.material.color.set(PROFILES[diff].robeColor);
    }
    const mantle = this.rig.bodyGroup.children[1] as THREE.Mesh | undefined;
    if (mantle && mantle.material instanceof THREE.MeshStandardMaterial) {
      mantle.material.color.set(PROFILES[diff].robeColor);
    }
  }

  public reset(x = 0, z = -16) {
    this.position.set(x, getTerrainHeight(x, z), z);
    this.velocity.set(0, 0, 0);
    this.yaw = Math.atan2(-x, -z) + Math.PI;
    this.grounded = true;
    this.hp = this.maxHp;
    this.wardActive = false;
    this.frostSlowTimer = 0;
    this.castCooldown = 1.1;
    this.dashCooldown = 0;
    this.dashTimer = 0;
    this.reactionTimer = 0;
    this.wardTimer = 0;
    this.castPulse = 0;
    this.frostBurstLeft = 0;
    this.comboQueue = [];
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

    const prof = PROFILES[this.difficulty];
    if (this.wardTimer <= 0 && Math.random() < prof.wardChance * 0.65) {
      this.wardTimer = this.difficulty === 'nightmare' ? 0.55 : 0.8;
    } else if (this.dashCooldown <= 0 && this.difficulty !== 'easy') {
      const side = Math.random() < 0.5 ? 1 : -1;
      const fwd = this.getForwardVector(this._forward);
      const dodge = new THREE.Vector3(fwd.z * side, 0.25, -fwd.x * side).normalize();
      this.triggerDash(dodge, !this.grounded);
    }
  }

  private triggerDash(dir: THREE.Vector3, upward = false) {
    const prof = PROFILES[this.difficulty];
    this.dashCooldown = prof.dashCooldown;
    this.dashTimer = 0.16;
    const speed = this.difficulty === 'nightmare' ? 21 : 17.5;
    this.velocity.x = dir.x * speed;
    this.velocity.z = dir.z * speed;
    if (upward || !this.grounded) {
      this.velocity.y = Math.max(this.velocity.y, 9.6);
      this.grounded = false;
    }
  }

  private predictTargetPosition(
    origin: THREE.Vector3,
    targetPos: THREE.Vector3,
    targetVel: THREE.Vector3,
    projSpeed: number,
    gravity: number,
    leadAccuracy: number
  ): THREE.Vector3 {
    const baseTarget = this._pred.set(targetPos.x, targetPos.y + 1.15, targetPos.z);
    if (leadAccuracy <= 0.01) return baseTarget.clone();

    const guess = baseTarget.clone();
    for (let iter = 0; iter < 3; iter++) {
      const dist = origin.distanceTo(guess);
      const t = Math.min(1.4, dist / projSpeed);
      guess.set(
        targetPos.x + targetVel.x * t * leadAccuracy,
        targetPos.y + 1.15 + targetVel.y * t * leadAccuracy * 0.85 + 0.5 * gravity * t * t,
        targetPos.z + targetVel.z * t * leadAccuracy
      );
      const minY = getTerrainHeight(guess.x, guess.z) + 0.95;
      if (guess.y < minY) guess.y = minY;
    }
    return guess;
  }

  private evaluateThreats(
    playerPos: THREE.Vector3,
    spells: SpellSystem,
    targets: SpellTarget[]
  ) {
    const prof = PROFILES[this.difficulty];
    const threats = spells.getActiveThreatsFor('ai');
    const aiCenter = this._origin.set(this.position.x, this.position.y + 1.1, this.position.z);

    for (let i = 0; i < threats.length; i++) {
      const th = threats[i];
      const toAi = aiCenter.clone().sub(th.pos);
      const dist = toAi.length();

      if (th.kind === 'singularity' || th.kind === 'tornado') {
        if (dist < th.radius + 3.2 && this.dashCooldown <= 0) {
          const away = new THREE.Vector3(toAi.x, 0, toAi.z).normalize();
          this.triggerDash(away, true);
          return;
        }
        continue;
      }

      // Incoming Fire or Frost projectile
      if (dist > 22) continue;
      const speed = th.vel.length();
      if (speed < 1) continue;
      const velDir = th.vel.clone().divideScalar(speed);
      const approachDot = velDir.dot(toAi.clone().divideScalar(Math.max(0.01, dist)));
      if (approachDot < 0.82) continue;

      const timeToHit = dist / speed;
      if (timeToHit > 0.78) continue;

      // Closest point of approach check
      const closestPt = th.pos.clone().addScaledVector(velDir, dist);
      if (closestPt.distanceTo(aiCenter) > 2.1 + th.radius) continue;

      // Threat confirmed! Decide evasion or counter
      if (this.difficulty === 'nightmare' && dist < 11 && this.castCooldown < 0.25 && Math.random() < 0.4) {
        // Counter incoming fireball with Wind gust!
        this.rig.setSpellColor(SPELLS[2].colorHex);
        spells.castWind('ai', aiCenter, th.pos.clone().sub(aiCenter).normalize(), 0.4, targets);
        this.castCooldown = 0.8;
        return;
      }

      if (this.wardTimer <= 0 && Math.random() < prof.wardChance) {
        // Face threat & raise Ward to deflect back at player!
        this.wardTimer = this.difficulty === 'nightmare' ? 0.45 : 0.65;
        return;
      }

      if (this.dashCooldown <= 0) {
        const side = Math.random() < 0.5 ? 1 : -1;
        const perp = new THREE.Vector3(-velDir.z * side, 0, velDir.x * side).normalize();
        this.triggerDash(perp, timeToHit < 0.3 && Math.random() < 0.5);
        return;
      }
    }

    // Nightmare proactive spacing when player rushes close
    const distToPlayer = Math.hypot(playerPos.x - this.position.x, playerPos.z - this.position.z);
    if (this.difficulty === 'nightmare' && distToPlayer < 6.5 && this.dashCooldown <= 0) {
      const away = new THREE.Vector3(this.position.x - playerPos.x, 0, this.position.z - playerPos.z).normalize();
      this.triggerDash(away, true);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    destructible: DestructibleWorld,
    spells: SpellSystem,
    targets: SpellTarget[],
    canAct: boolean
  ) {
    const prof = PROFILES[this.difficulty];
    this.frostSlowTimer = Math.max(0, this.frostSlowTimer - dt);
    this.castPulse = Math.max(0, this.castPulse - dt * 4);
    this.wardTimer = Math.max(0, this.wardTimer - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.dashTimer = Math.max(0, this.dashTimer - dt);
    this.wardActive = this.wardTimer > 0 && canAct;
    this.rig.setWardActive(this.wardActive);

    const dx = playerPos.x - this.position.x;
    const dz = playerPos.z - this.position.z;
    const distToPlayer = Math.hypot(dx, dz);
    const targetYaw = Math.atan2(-dx, -dz);

    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, dt * (this.difficulty === 'nightmare' ? 14 : 8));

    if (canAct && this.hp > 0) {
      // Threat awareness
      this.reactionTimer -= dt;
      if (this.reactionTimer <= 0) {
        this.reactionTimer = prof.reactionInterval;
        this.evaluateThreats(playerPos, spells, targets);
      }

      // Dynamic strafe + vertical mobility
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeDir = Math.random() < 0.5 ? 1 : -1;
        this.strafeTimer = this.difficulty === 'nightmare' ? 0.7 + Math.random() * 0.9 : 1.3 + Math.random() * 1.4;
        if (this.grounded && Math.random() < (this.difficulty === 'easy' ? 0.15 : 0.45)) {
          this.velocity.y = 9.4;
          this.grounded = false;
        }
      }

      const forward = this.getForwardVector(this._forward);
      const right = this._right.set(forward.z, 0, -forward.x);
      const wish = this._wish.set(0, 0, 0).addScaledVector(right, this.strafeDir);

      const idealMax = this.difficulty === 'nightmare' ? 19 : 21;
      const idealMin = this.difficulty === 'nightmare' ? 11 : 10;
      if (distToPlayer > idealMax) wish.add(forward);
      else if (distToPlayer < idealMin) wish.sub(forward);
      if (wish.lengthSq() > 0) wish.normalize();

      if (this.dashTimer <= 0) {
        const speedMult = (this.frostSlowTimer > 0 ? 0.52 : 1.0) * (this.wardActive ? 0.65 : 1.0);
        const moveSpeed = prof.moveSpeed * speedMult;
        const accel = this.grounded ? 11 : 5.5;
        this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, wish.x * moveSpeed, Math.min(1, dt * accel));
        this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, wish.z * moveSpeed, Math.min(1, dt * accel));
      }

      // Frost channel continuation
      if (this.frostBurstLeft > 0) {
        this.frostBurstTick -= dt;
        if (this.frostBurstTick <= 0) {
          this.frostBurstLeft--;
          this.frostBurstTick = 0.09;
          const origin = this.position.clone().add(new THREE.Vector3(0, 1.45, 0));
          const pred = this.predictTargetPosition(origin, playerPos, playerVel, 34, 0, prof.leadAccuracy);
          const aim = pred.sub(origin).normalize();
          spells.castFrostShard('ai', origin, aim);
        }
      }

      // Process queued combo follow-ups!
      for (let i = this.comboQueue.length - 1; i >= 0; i--) {
        const step = this.comboQueue[i];
        step.delay -= dt;
        if (step.delay <= 0) {
          this.comboQueue.splice(i, 1);
          this.executeComboStep(step, playerPos, playerVel, spells, targets);
        }
      }

      // Primary spell decision
      this.castCooldown -= dt;
      if (this.castCooldown <= 0 && !this.wardActive && this.comboQueue.length === 0) {
        this.performSpellCast(playerPos, playerVel, distToPlayer, spells, targets);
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

  private executeComboStep(
    step: QueuedComboStep,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    spells: SpellSystem,
    targets: SpellTarget[]
  ) {
    const prof = PROFILES[this.difficulty];
    const origin = this.position.clone().add(new THREE.Vector3(0, 1.45, 0));
    this.castPulse = 1;

    if (step.action === 'explosion_at_target') {
      this.rig.setSpellColor(SPELLS[4].colorHex);
      const pred = this.predictTargetPosition(origin, playerPos, playerVel, 26, 0, prof.leadAccuracy);
      // Blend toward singularity trap center if still recent
      const center = pred.lerp(this.lastAimTarget, 0.35);
      spells.castExplosionAtPoint('ai', center, step.charge ?? 0.55, targets);
    } else if (step.action === 'cleave_at_target') {
      this.rig.setSpellColor(SPELLS[8].colorHex);
      const pred = this.predictTargetPosition(origin, playerPos, playerVel, 40, 0, prof.leadAccuracy);
      spells.telegraphAiCleave(origin, pred);
    } else if (step.action === 'fire_barrage') {
      this.rig.setSpellColor(SPELLS[0].colorHex);
      const pred = this.predictTargetPosition(origin, playerPos, playerVel, 34, 2.8, prof.leadAccuracy);
      const aim = pred.sub(origin).normalize();
      spells.castFire('ai', origin, aim, step.charge ?? 0.65);
    } else if (step.action === 'wind_peel') {
      this.rig.setSpellColor(SPELLS[2].colorHex);
      const aim = playerPos.clone().add(new THREE.Vector3(0, 1, 0)).sub(origin).normalize();
      spells.castWind('ai', origin, aim, 0.6, targets);
    }
  }

  private applyAimJitter(dir: THREE.Vector3, jitter: number): THREE.Vector3 {
    if (jitter <= 0.001) return dir;
    dir.x += (Math.random() - 0.5) * jitter;
    dir.y += (Math.random() - 0.5) * jitter * 0.5;
    dir.z += (Math.random() - 0.5) * jitter;
    return dir.normalize();
  }

  private performSpellCast(
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    distToPlayer: number,
    spells: SpellSystem,
    targets: SpellTarget[]
  ) {
    const prof = PROFILES[this.difficulty];
    const origin = this.position.clone().add(new THREE.Vector3(0, 1.45, 0));
    const playerEye = playerPos.clone().add(new THREE.Vector3(0, 1.3, 0));
    const blockedByCover =
      this.difficulty !== 'easy' && spells.hasLineOfSightObstacle(origin, playerEye);

    this.castPulse = 1;
    const nextCd =
      prof.castIntervalMin + Math.random() * (prof.castIntervalMax - prof.castIntervalMin);

    // Close range peel
    if (distToPlayer < 8 && Math.random() < 0.55) {
      this.rig.setSpellColor(SPELLS[2].colorHex);
      const aim = playerEye.clone().sub(origin).normalize();
      spells.castWind('ai', origin, aim, 0.65, targets);
      if (this.difficulty === 'nightmare') {
        this.comboQueue.push({ delay: 0.38, action: 'fire_barrage', charge: 0.5 });
      }
      this.castCooldown = nextCd;
      return;
    }

    // Cover breaking / jumping over obstacles
    if (blockedByCover) {
      if (this.grounded && Math.random() < 0.55) {
        this.velocity.y = 11.2;
        this.grounded = false;
      }
      if (Math.random() < 0.65) {
        this.rig.setSpellColor(SPELLS[4].colorHex);
        const aim = playerEye.clone().sub(origin).normalize();
        spells.castExplosion('ai', origin, aim, 0.55, targets);
        this.castCooldown = nextCd;
        return;
      }
    }

    // Combo roll for Hard & Nightmare!
    if (Math.random() < prof.comboChance) {
      const comboRoll = Math.random();
      if (comboRoll < 0.34) {
        // Combo 1: Singularity pull -> Explosion trap!
        this.rig.setSpellColor(SPELLS[5].colorHex);
        const pred = this.predictTargetPosition(origin, playerPos, playerVel, 14, 0, prof.leadAccuracy);
        this.lastAimTarget.copy(pred);
        spells.castSingularity('ai', origin, pred.clone().sub(origin).normalize());
        this.comboQueue.push({ delay: 0.72, action: 'explosion_at_target', charge: 0.65 });
        this.castCooldown = nextCd + 0.5;
        return;
      } else if (comboRoll < 0.66) {
        // Combo 2: Frost chill -> Cleave (Hard/Nightmare) or Explosion!
        this.rig.setSpellColor(SPELLS[1].colorHex);
        this.frostBurstLeft = this.difficulty === 'nightmare' ? 6 : 4;
        this.frostBurstTick = 0;
        this.comboQueue.push({
          delay: 0.58,
          action: prof.canCleave ? 'cleave_at_target' : 'explosion_at_target',
          charge: 0.6,
        });
        this.castCooldown = nextCd + 0.55;
        return;
      } else if (prof.canTime && comboRoll < 0.86) {
        // Combo 3 (Nightmare): Time slow -> Double predictive Fireball barrage!
        this.rig.setSpellColor(SPELLS[7].colorHex);
        spells.castTime('ai');
        this.comboQueue.push({ delay: 0.25, action: 'fire_barrage', charge: 0.75 });
        this.comboQueue.push({ delay: 0.62, action: 'fire_barrage', charge: 0.85 });
        this.castCooldown = nextCd + 0.6;
        return;
      } else if (prof.canCleave) {
        // Combo 4: Tornado pressure -> Cleave!
        this.rig.setSpellColor(SPELLS[6].colorHex);
        const pred = this.predictTargetPosition(origin, playerPos, playerVel, 10, 0, prof.leadAccuracy);
        spells.castTornado('ai', origin, pred.sub(origin).normalize());
        this.comboQueue.push({ delay: 0.55, action: 'cleave_at_target' });
        this.castCooldown = nextCd + 0.5;
        return;
      }
    }

    // Standard single spell selection
    const roll = Math.random();
    if (roll < 0.44) {
      this.rig.setSpellColor(SPELLS[0].colorHex);
      const charge = this.difficulty === 'easy' ? 0.25 : 0.55 + Math.random() * 0.4;
      const projSpeed = 28 + charge * 10;
      const pred = this.predictTargetPosition(origin, playerPos, playerVel, projSpeed, 2.8, prof.leadAccuracy);
      const aim = this.applyAimJitter(pred.sub(origin).normalize(), prof.aimJitter);
      spells.castFire('ai', origin, aim, charge);
    } else if (roll < 0.68) {
      this.rig.setSpellColor(SPELLS[1].colorHex);
      this.frostBurstLeft = this.difficulty === 'easy' ? 3 : 5;
      this.frostBurstTick = 0;
    } else if (roll < 0.84 && this.difficulty !== 'easy') {
      this.rig.setSpellColor(SPELLS[4].colorHex);
      const pred = this.predictTargetPosition(origin, playerPos, playerVel, 28, 0, prof.leadAccuracy);
      spells.castExplosionAtPoint('ai', pred, 0.45, targets);
    } else if (roll < 0.93) {
      this.rig.setSpellColor(SPELLS[3].colorHex);
      const coverPos = origin.clone().add(playerEye.clone().sub(origin).normalize().multiplyScalar(3.5));
      spells.castGrowth(origin, coverPos.sub(origin).normalize(), 0.2);
    } else {
      this.rig.setSpellColor(SPELLS[6].colorHex);
      spells.castTornado('ai', origin, playerEye.clone().sub(origin).normalize());
    }

    this.castCooldown = nextCd;
  }

  private syncTransform() {
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;
  }
}

import * as THREE from 'three';
import { ViewMode } from '../types';
import { getTerrainHeight } from '../world/terrain';
import { DestructibleWorld } from '../world/DestructibleWorld';

export class PlayerController {
  public position = new THREE.Vector3(0, 0, 18);
  public velocity = new THREE.Vector3();
  public yaw = 0;
  public pitch = -0.04;
  public grounded = true;
  public jumpsLeft = 2;
  public hp = 100;
  public maxHp = 100;

  public dashCooldown = 0;
  public dashTimer = 0;
  public frostSlowTimer = 0;
  public castPulse = 0;
  public wardActive = false;

  private keys = new Set<string>();
  private sensitivityScale = 1.0;

  private readonly radius = 0.45;
  private readonly height = 1.85;
  private readonly eyeHeight = 1.58;

  public resetPosition(x = 0, z = 18, yaw = 0) {
    this.position.set(x, getTerrainHeight(x, z), z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = -0.04;
    this.grounded = true;
    this.jumpsLeft = 2;
    this.hp = this.maxHp;
    this.dashCooldown = 0;
    this.dashTimer = 0;
    this.frostSlowTimer = 0;
    this.wardActive = false;
  }

  public setSensitivity(mode: 'low' | 'normal' | 'high') {
    this.sensitivityScale = mode === 'low' ? 0.6 : mode === 'high' ? 1.5 : 1.0;
  }

  public handleKeyDown(code: string) {
    const firstPress = !this.keys.has(code);
    this.keys.add(code);

    if (!firstPress) return;

    if (code === 'Space' && this.jumpsLeft > 0) {
      this.velocity.y = this.jumpsLeft === 2 ? 9.6 : 8.9;
      this.grounded = false;
      this.jumpsLeft--;
    }

    if ((code === 'ShiftLeft' || code === 'ShiftRight') && this.dashCooldown <= 0) {
      this.triggerDash();
    }
  }

  public handleKeyUp(code: string) {
    this.keys.delete(code);
  }

  public clearKeys() {
    this.keys.clear();
  }

  public handleMouseMove(dx: number, dy: number) {
    const sens = 0.0022 * this.sensitivityScale;
    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -1.42, 1.42);
  }

  private triggerDash() {
    this.dashCooldown = 0.72;
    this.dashTimer = 0.16;
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const moveDir = new THREE.Vector3();

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveDir.add(forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveDir.sub(forward);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveDir.add(right);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveDir.sub(right);

    if (moveDir.lengthSq() < 0.01) moveDir.copy(forward);
    moveDir.normalize();

    const dashSpeed = 20;
    this.velocity.x = moveDir.x * dashSpeed;
    this.velocity.z = moveDir.z * dashSpeed;

    // Space + Shift => upward dash
    if (this.keys.has('Space') || !this.grounded) {
      this.velocity.y = Math.max(this.velocity.y, 10.5);
      this.grounded = false;
    }
  }

  public applyKnockback(impulse: THREE.Vector3) {
    this.velocity.add(impulse);
    if (impulse.y > 1.5) this.grounded = false;
  }

  public getHorizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  public getForwardVector(out = new THREE.Vector3()): THREE.Vector3 {
    const cosPitch = Math.cos(this.pitch);
    out.set(
      -Math.sin(this.yaw) * cosPitch,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cosPitch
    );
    return out.normalize();
  }

  public getEyePosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + this.eyeHeight, this.position.z);
  }

  public update(dt: number, destructible: DestructibleWorld) {
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.dashTimer = Math.max(0, this.dashTimer - dt);
    this.frostSlowTimer = Math.max(0, this.frostSlowTimer - dt);
    this.castPulse = Math.max(0, this.castPulse - dt * 4);

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wishDir = new THREE.Vector3();

    if (this.keys.has('KeyW')) wishDir.add(forward);
    if (this.keys.has('KeyS')) wishDir.sub(forward);
    if (this.keys.has('KeyD')) wishDir.add(right);
    if (this.keys.has('KeyA')) wishDir.sub(right);
    if (wishDir.lengthSq() > 0) wishDir.normalize();

    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const slowMult = this.frostSlowTimer > 0 ? 0.52 : 1.0;
    const wardMult = this.wardActive ? 0.65 : 1.0;
    const targetSpeed = (sprinting ? 11.4 : 7.4) * slowMult * wardMult;

    if (this.dashTimer <= 0) {
      const accel = this.grounded ? 14 : 6.5;
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, wishDir.x * targetSpeed, Math.min(1, dt * accel));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, wishDir.z * targetSpeed, Math.min(1, dt * accel));
    }

    // Gravity
    this.velocity.y -= 23.5 * dt;

    // Integrate
    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;

    // Keep inside meadow hills
    const distFromCenter = Math.hypot(this.position.x, this.position.z);
    if (distFromCenter > 56) {
      const scale = 56 / distFromCenter;
      this.position.x *= scale;
      this.position.z *= scale;
    }

    const groundY = getTerrainHeight(this.position.x, this.position.z);
    let onGround = false;
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      if (this.velocity.y < 0) this.velocity.y = 0;
      onGround = true;
    }

    const onBlock = destructible.resolveCharacterCollision(
      this.position,
      this.velocity,
      this.radius,
      this.height
    );

    this.grounded = onGround || onBlock;
    if (this.grounded) {
      this.jumpsLeft = 2;
    }
  }

  public updateCamera(camera: THREE.PerspectiveCamera, view: ViewMode, shakeAmount: number) {
    const eye = this.getEyePosition();
    const shakeX = (Math.random() - 0.5) * shakeAmount;
    const shakeY = (Math.random() - 0.5) * shakeAmount;

    if (view === 'first') {
      camera.position.set(eye.x + shakeX, eye.y + shakeY, eye.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.y = this.yaw;
      camera.rotation.x = this.pitch;
      camera.rotation.z = 0;
    } else {
      const forward = this.getForwardVector();
      const camOffset = forward.clone().multiplyScalar(-4.6);
      camOffset.y += 1.05;
      const desired = eye.clone().add(camOffset);
      const minY = getTerrainHeight(desired.x, desired.z) + 0.6;
      if (desired.y < minY) desired.y = minY;

      camera.position.set(desired.x + shakeX, desired.y + shakeY, desired.z);
      const lookTarget = eye.clone().addScaledVector(forward, 10);
      camera.lookAt(lookTarget);
    }
  }
}

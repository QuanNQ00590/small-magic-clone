import * as THREE from 'three';
import './style.css';
import { BotDifficulty, GameMode, GameSettings, QualityMode, SPELLS } from './types';
import {
  createDistantMountains,
  createMeadowTrees,
  createSkyDome,
  createTerrainMesh,
  createWindmill,
  getTerrainHeight,
} from './world/terrain';
import { createFoliageSystem } from './world/foliage';
import { DestructibleWorld } from './world/DestructibleWorld';
import { createFirstPersonStaff, createWizardRig } from './entities/WizardModel';
import { PlayerController } from './entities/PlayerController';
import { AiWizard } from './entities/AiWizard';
import { SpellSystem, SpellTarget } from './spells/SpellSystem';
import { AudioEngine } from './audio/AudioEngine';
import { UIManager } from './ui/UIManager';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});

const settings: GameSettings = {
  sound: true,
  music: true,
  view: 'first',
  difficulty: 'hard',
  sensitivity: 'normal',
  quality: 'medium',
};

function applyRendererQuality(quality: QualityMode) {
  const maxDpr = quality === 'low' ? 1 : quality === 'medium' ? 1.35 : 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.shadowMap.enabled = quality !== 'low';
}

applyRendererQuality(settings.quality);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#c3ddd8', 0.0062);

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 320);
scene.add(camera);

// Sky & Lighting
const sky = createSkyDome();
scene.add(sky.mesh);

const hemiLight = new THREE.HemisphereLight('#c8e8ff', '#4b7a35', 0.92);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight('#fff1d0', 1.85);
sunLight.position.copy(sky.sunDir).multiplyScalar(65);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 140;
const shadowBound = 32;
sunLight.shadow.camera.left = -shadowBound;
sunLight.shadow.camera.right = shadowBound;
sunLight.shadow.camera.top = shadowBound;
sunLight.shadow.camera.bottom = -shadowBound;
sunLight.shadow.bias = -0.0006;
scene.add(sunLight);

// Meadow World
scene.add(createTerrainMesh());
scene.add(createDistantMountains());
scene.add(createMeadowTrees());
const windmill = createWindmill(24, -16);
scene.add(windmill.group);

const foliage = createFoliageSystem(settings.quality);
scene.add(foliage.group);

const destructible = new DestructibleWorld();
scene.add(destructible.group);

// Entities
const player = new PlayerController();
const playerThirdRig = createWizardRig('#224b3d', '#e7c675');
scene.add(playerThirdRig.root);

const fpStaff = createFirstPersonStaff();
camera.add(fpStaff.group);

const aiWizard = new AiWizard(settings.difficulty);
scene.add(aiWizard.rig.root);

// Audio
const audio = new AudioEngine();

let cameraShake = 0;
let damageFlash = 0;

const spellSystem = new SpellSystem(destructible, {
  onSfx: (kind, intensity) => audio.playSfx(kind, intensity),
  onCameraShake: (amount) => {
    cameraShake = Math.max(cameraShake, amount);
  },
  onFoliageImpulse: (pos, strength) => foliage.update(0, elapsed, pos, strength),
});
scene.add(spellSystem.group);

// Game State — default mode is Wizard Duel!
let gameMode: GameMode = 'duel';
let hasEnteredGame = false;
let activeSpellIdx = 0;
let isCharging = false;
let chargeAmount = 0;
let frostTick = 0;
let staffRecoil = 0;
let elapsed = 0;

// Cleave state
let isCleaving = false;
let cleaveStart = new THREE.Vector2();
let cleaveEnd = new THREE.Vector2();

// Duel state
let duelRound = 1;
let playerWins = 0;
let aiWins = 0;
let roundFreezeTimer = 0;
let roundEnded = false;

const ui = new UIManager({
  onStartMode: (mode) => startMode(mode),
  onSetDifficulty: (diff) => setDifficulty(diff),
  onResume: () => resumeGame(),
  onSwitchMode: () => {
    const next: GameMode = gameMode === 'sandbox' ? 'duel' : 'sandbox';
    startMode(next);
  },
  onResetMeadow: () => {
    resetMeadow();
    audio.playSfx('switch');
  },
  onLeaveToTitle: () => {
    exitPointerLock();
    hasEnteredGame = false;
    isCharging = false;
    isCleaving = false;
    ui.setCleaveMode(false);
    ui.setScreen('title');
  },
  onToggleSetting: (key) => toggleSetting(key),
  onNavigateSfx: () => {
    audio.unlock();
    audio.playSfx('ui');
  },
});

function setDifficulty(diff: BotDifficulty) {
  settings.difficulty = diff;
  aiWizard.setDifficulty(diff);
  ui.syncSettings(settings);
}

function selectSpell(idx: number) {
  const clamped = ((idx % SPELLS.length) + SPELLS.length) % SPELLS.length;
  if (clamped === activeSpellIdx) return;
  activeSpellIdx = clamped;
  isCharging = false;
  chargeAmount = 0;
  ui.setChargeRatio(0);

  const sp = SPELLS[activeSpellIdx];
  ui.setActiveSpell(activeSpellIdx);
  fpStaff.setSpellColor(sp.colorHex);
  playerThirdRig.setSpellColor(sp.colorHex);
  audio.playSfx('switch');
}

function resetMeadow() {
  destructible.rebuild();
  spellSystem.reset();
  if (gameMode === 'duel') {
    startDuelRound(false);
  }
}

function startMode(mode: GameMode) {
  audio.unlock();
  hasEnteredGame = true;
  gameMode = mode;
  ui.setMode(mode);
  destructible.rebuild();
  spellSystem.reset();
  isCharging = false;
  isCleaving = false;
  chargeAmount = 0;
  ui.setCleaveMode(false);
  ui.setChargeRatio(0);

  if (mode === 'sandbox') {
    player.resetPosition(0, 18, 0);
    aiWizard.rig.root.visible = false;
    ui.setScreen('playing');
  } else {
    duelRound = 1;
    playerWins = 0;
    aiWins = 0;
    aiWizard.setDifficulty(settings.difficulty);
    aiWizard.rig.root.visible = true;
    ui.setScreen('playing');
    startDuelRound(true);
  }

  ui.setPointerLocked(document.pointerLockElement === canvas, false);
  requestPointerLock();
}

function startDuelRound(announce: boolean) {
  destructible.rebuild();
  spellSystem.reset();
  player.resetPosition(0, 17, 0);
  aiWizard.reset(0, -17);
  roundEnded = false;
  roundFreezeTimer = 1.4;
  ui.updateDuelHud(duelRound, player.hp, aiWizard.hp, playerWins, aiWins, settings.difficulty, 2);
  if (announce) {
    const roman = ['I', 'II', 'III', 'IV', 'V'][duelRound - 1] ?? String(duelRound);
    const sub =
      settings.difficulty === 'nightmare'
        ? 'NIGHTMARE ARCHMAGE AWAITS'
        : settings.difficulty === 'hard'
        ? 'TAKE UP YOUR STAFF'
        : 'APPRENTICE DUEL';
    ui.showDuelBanner(`ROUND ${roman}`, sub, 1650);
  }
}

function resumeGame() {
  audio.unlock();
  ui.setScreen('playing');
  requestPointerLock();
}

function pauseGame() {
  isCharging = false;
  chargeAmount = 0;
  player.clearKeys();
  player.wardActive = false;
  if (isCleaving) {
    isCleaving = false;
    ui.setCleaveMode(false);
  }
  ui.setChargeRatio(0);
  exitPointerLock();
  ui.setScreen('paused');
}

function toggleSetting(key: keyof GameSettings) {
  if (key === 'sound') {
    settings.sound = !settings.sound;
    audio.setSoundEnabled(settings.sound);
  } else if (key === 'music') {
    settings.music = !settings.music;
    audio.setMusicEnabled(settings.music);
  } else if (key === 'view') {
    settings.view = settings.view === 'first' ? 'third' : 'first';
  } else if (key === 'difficulty') {
    const order: BotDifficulty[] = ['easy', 'hard', 'nightmare'];
    const next = order[(order.indexOf(settings.difficulty) + 1) % order.length];
    setDifficulty(next);
    return;
  } else if (key === 'sensitivity') {
    settings.sensitivity =
      settings.sensitivity === 'low' ? 'normal' : settings.sensitivity === 'normal' ? 'high' : 'low';
    player.setSensitivity(settings.sensitivity);
  } else if (key === 'quality') {
    const order: QualityMode[] = ['low', 'medium', 'high'];
    settings.quality = order[(order.indexOf(settings.quality) + 1) % order.length];
    applyRendererQuality(settings.quality);
    renderer.setSize(window.innerWidth, window.innerHeight);
    foliage.rebuild(settings.quality);
  }
  ui.syncSettings(settings);
}

function requestPointerLock() {
  if (document.pointerLockElement !== canvas && typeof canvas.requestPointerLock === 'function') {
    Promise.resolve(canvas.requestPointerLock()).catch(() => {});
  }
}

function exitPointerLock() {
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock();
  }
}

// Initialize initial spell color & settings UI
fpStaff.setSpellColor(SPELLS[0].colorHex);
playerThirdRig.setSpellColor(SPELLS[0].colorHex);
ui.setActiveSpell(0);
ui.setMode('duel');
ui.syncSettings(settings);

// Input Listeners
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  ui.setPointerLocked(locked, isCleaving);
  if (!locked && !isCleaving) {
    player.clearKeys();
  }
});

window.addEventListener('keydown', (e) => {
  if (ui.getScreen() !== 'playing') {
    if (ui.handleMenuKey(e.code)) {
      e.preventDefault();
    }
    return;
  }

  if (e.code === 'KeyP' || e.code === 'Escape') {
    e.preventDefault();
    pauseGame();
    return;
  }

  if (e.code === 'KeyV') {
    settings.view = settings.view === 'first' ? 'third' : 'first';
    ui.syncSettings(settings);
    audio.playSfx('switch');
    return;
  }

  if (e.code === 'KeyR') {
    resetMeadow();
    audio.playSfx('switch');
    return;
  }

  if (e.code === 'KeyM') {
    settings.sound = !settings.sound;
    audio.setSoundEnabled(settings.sound);
    ui.syncSettings(settings);
    return;
  }

  if (e.code === 'KeyH') {
    ui.toggleControlsLine();
    return;
  }

  if (e.code.startsWith('Digit')) {
    const num = parseInt(e.code.replace('Digit', ''), 10);
    if (num >= 1 && num <= 9) {
      selectSpell(num - 1);
      return;
    }
  }

  player.handleKeyDown(e.code);
});

window.addEventListener('keyup', (e) => {
  player.handleKeyUp(e.code);
});

window.addEventListener(
  'wheel',
  (e) => {
    if (ui.getScreen() !== 'playing' || isCleaving) return;
    if (Math.abs(e.deltaY) < 4) return;
    selectSpell(activeSpellIdx + (e.deltaY > 0 ? 1 : -1));
  },
  { passive: true }
);

window.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('mousedown', (e) => {
  if (ui.getScreen() !== 'playing') return;
  audio.unlock();

  if (e.button === 2) {
    if (isCleaving) {
      isCleaving = false;
      ui.setCleaveMode(false);
      requestPointerLock();
      audio.playSfx('switch');
      return;
    }
    player.wardActive = true;
    return;
  }

  if (e.button !== 0) return;

  const spell = SPELLS[activeSpellIdx];
  if (spell.id === 'cleave') {
    if (!isCleaving) {
      isCleaving = true;
      const startX = document.pointerLockElement === canvas ? window.innerWidth * 0.5 : e.clientX;
      const startY = document.pointerLockElement === canvas ? window.innerHeight * 0.5 : e.clientY;
      cleaveStart.set(startX, startY);
      cleaveEnd.set(startX, startY);
      exitPointerLock();
      ui.setCleaveMode(true);
      ui.drawCleaveLine(cleaveStart.x, cleaveStart.y, cleaveEnd.x, cleaveEnd.y);
      audio.playSfx('timestop');
    }
    return;
  }

  if (document.pointerLockElement !== canvas) {
    requestPointerLock();
    return;
  }

  isCharging = true;
  chargeAmount = 0;
});

window.addEventListener('mousemove', (e) => {
  if (ui.getScreen() !== 'playing') return;

  if (isCleaving) {
    cleaveEnd.set(e.clientX, e.clientY);
    ui.drawCleaveLine(cleaveStart.x, cleaveStart.y, cleaveEnd.x, cleaveEnd.y);
    return;
  }

  if (document.pointerLockElement === canvas) {
    player.handleMouseMove(e.movementX, e.movementY);
  }
});

window.addEventListener('mouseup', (e) => {
  if (ui.getScreen() !== 'playing') return;

  if (e.button === 2) {
    player.wardActive = false;
    return;
  }

  if (e.button !== 0) return;

  if (isCleaving) {
    isCleaving = false;
    ui.setCleaveMode(false);

    let endX = cleaveEnd.x;
    let endY = cleaveEnd.y;
    if (cleaveStart.distanceTo(cleaveEnd) < 20) {
      cleaveStart.set(window.innerWidth * 0.25, window.innerHeight * 0.5);
      endX = window.innerWidth * 0.75;
      endY = window.innerHeight * 0.5;
    }

    const ndc1 = new THREE.Vector2(
      (cleaveStart.x / window.innerWidth) * 2 - 1,
      -(cleaveStart.y / window.innerHeight) * 2 + 1
    );
    const ndc2 = new THREE.Vector2(
      (endX / window.innerWidth) * 2 - 1,
      -(endY / window.innerHeight) * 2 + 1
    );

    spellSystem.castCleave('player', camera, ndc1, ndc2, getTargets());
    player.castPulse = 1;
    staffRecoil = 1;
    requestPointerLock();
    return;
  }

  if (isCharging) {
    releasePlayerSpell();
    isCharging = false;
    chargeAmount = 0;
    ui.setChargeRatio(0);
  }
});

function getCastOrigin(): THREE.Vector3 {
  if (settings.view === 'first') {
    const out = new THREE.Vector3();
    fpStaff.getTipWorldPosition(out);
    return out.addScaledVector(player.getForwardVector(), 0.35);
  }
  return player.getEyePosition().addScaledVector(player.getForwardVector(), 0.75);
}

function getTargets(): SpellTarget[] {
  const list: SpellTarget[] = [
    {
      team: 'player',
      position: player.position,
      velocity: player.velocity,
      forward: player.getForwardVector(),
      wardActive: player.wardActive,
      onDamage: (amount, kb, isFrost) => {
        player.applyKnockback(kb);
        if (isFrost) player.frostSlowTimer = Math.max(player.frostSlowTimer, 2.5);
        if (gameMode === 'duel' && !roundEnded) {
          player.hp = Math.max(0, player.hp - amount);
          damageFlash = 0.75;
          cameraShake = Math.max(cameraShake, 0.22);
        }
      },
    },
  ];

  if (gameMode === 'duel') {
    list.push({
      team: 'ai',
      position: aiWizard.position,
      velocity: aiWizard.velocity,
      forward: aiWizard.getForwardVector(),
      wardActive: aiWizard.wardActive,
      onDamage: (amount, kb, isFrost) => {
        if (!roundEnded) {
          aiWizard.applyDamage(amount, kb, isFrost);
        }
      },
    });
  }
  return list;
}

function releasePlayerSpell() {
  const spell = SPELLS[activeSpellIdx];
  const origin = getCastOrigin();
  const dir = player.getForwardVector();
  const targets = getTargets();

  player.castPulse = 1;
  staffRecoil = 1;

  switch (spell.id) {
    case 'fire':
      spellSystem.castFire('player', origin, dir, chargeAmount);
      break;
    case 'frost':
      spellSystem.castFrostShard('player', origin, dir);
      break;
    case 'wind':
      spellSystem.castWind('player', player.getEyePosition(), dir, chargeAmount, targets);
      break;
    case 'growth':
      spellSystem.castGrowth(player.getEyePosition(), dir, chargeAmount);
      break;
    case 'explosion':
      spellSystem.castExplosion('player', player.getEyePosition(), dir, chargeAmount, targets);
      break;
    case 'singularity':
      spellSystem.castSingularity('player', origin, dir);
      break;
    case 'tornado':
      spellSystem.castTornado('player', player.position, dir);
      break;
    case 'time':
      spellSystem.castTime('player');
      break;
    case 'cleave':
      break;
  }
}

// Main Loop
let lastTime = performance.now();

function animate(now: number) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  const screen = ui.getScreen();
  const timeStopped = isCleaving;

  const skyUniforms = (sky.mesh.material as THREE.ShaderMaterial).uniforms;
  skyUniforms.uTimeTint.value = THREE.MathUtils.lerp(skyUniforms.uTimeTint.value, timeStopped ? 1 : 0, 0.2);

  if (!hasEnteredGame) {
    elapsed += rawDt;
    windmill.update(rawDt);
    foliage.update(rawDt, elapsed);
    destructible.step(rawDt, 1);

    playerThirdRig.root.visible = true;
    playerThirdRig.root.position.set(0, getTerrainHeight(0, 7.5), 7.5);
    playerThirdRig.root.rotation.y = 0;
    playerThirdRig.updateAnimation(rawDt, 0, true, 0, elapsed);

    aiWizard.rig.root.visible = true;
    aiWizard.rig.root.position.set(0, getTerrainHeight(0, -7.5), -7.5);
    aiWizard.rig.root.rotation.y = Math.PI;
    aiWizard.rig.updateAnimation(rawDt, 0, true, 0, elapsed + 1.2);

    fpStaff.group.visible = false;

    const orbit = Math.sin(elapsed * 0.16) * 1.1;
    camera.position.set(-7.6 + orbit, 3.4, 12.6);
    camera.lookAt(2.2, 2.2, -3.5);

    renderer.render(scene, camera);
    return;
  }

  const playing = screen === 'playing';
  const worldTimeScale = timeStopped
    ? 0
    : spellSystem.playerTimeSlowTimer > 0
    ? 0.25
    : 1.0;

  if (playing && !timeStopped) {
    const playerDt = rawDt * (spellSystem.aiTimeSlowTimer > 0 ? 0.55 : 1.0);
    elapsed += rawDt * worldTimeScale;

    windmill.update(rawDt * worldTimeScale);
    foliage.update(rawDt * worldTimeScale, elapsed);

    if (isCharging) {
      const spell = SPELLS[activeSpellIdx];
      if (spell.id === 'frost') {
        frostTick -= rawDt;
        if (frostTick <= 0) {
          frostTick = 0.085;
          spellSystem.castFrostShard('player', getCastOrigin(), player.getForwardVector());
          staffRecoil = 0.25;
        }
        chargeAmount = 0.4;
      } else if (spell.chargeable) {
        chargeAmount = Math.min(1, chargeAmount + rawDt * 0.85);
      } else {
        chargeAmount = 0.15;
      }
      ui.setChargeRatio(spell.chargeable ? chargeAmount : 0);
    }

    staffRecoil = Math.max(0, staffRecoil - rawDt * 5.5);
    cameraShake = Math.max(0, cameraShake - rawDt * 1.1);
    damageFlash = Math.max(0, damageFlash - rawDt * 2.2);

    player.update(playerDt, destructible);
    destructible.step(rawDt, worldTimeScale);

    const targets = getTargets();
    spellSystem.update(rawDt, worldTimeScale, targets);

    if (gameMode === 'duel') {
      roundFreezeTimer = Math.max(0, roundFreezeTimer - rawDt);
      const aiDt = rawDt * worldTimeScale;
      aiWizard.update(
        aiDt,
        elapsed,
        player.position,
        player.velocity,
        destructible,
        spellSystem,
        targets,
        roundFreezeTimer <= 0 && !roundEnded
      );

      ui.updateDuelHud(
        duelRound,
        player.hp,
        aiWizard.hp,
        playerWins,
        aiWins,
        settings.difficulty,
        2
      );

      if (!roundEnded && (aiWizard.hp <= 0 || player.hp <= 0)) {
        roundEnded = true;
        const playerWonRound = aiWizard.hp <= 0;
        if (playerWonRound) playerWins++;
        else aiWins++;
        ui.updateDuelHud(
          duelRound,
          player.hp,
          aiWizard.hp,
          playerWins,
          aiWins,
          settings.difficulty,
          2
        );

        if (playerWins >= 2 || aiWins >= 2) {
          const wonMatch = playerWins >= 2;
          ui.showDuelBanner(
            wonMatch ? 'YOU WIN' : 'YOU LOSE',
            wonMatch ? 'Master of the Meadow' : 'The Rival Prevails',
            2800
          );
          window.setTimeout(() => {
            if (ui.getScreen() === 'playing' && gameMode === 'duel') {
              duelRound = 1;
              playerWins = 0;
              aiWins = 0;
              startDuelRound(true);
            }
          }, 2900);
        } else {
          ui.showDuelBanner(
            playerWonRound ? 'ROUND WON' : 'ROUND LOST',
            'Preparing the next duel...',
            2000
          );
          duelRound++;
          window.setTimeout(() => {
            if (ui.getScreen() === 'playing' && gameMode === 'duel') {
              startDuelRound(true);
            }
          }, 2100);
        }
      }
    }

    ui.updateScreenEffects(
      spellSystem.playerTimeSlowTimer > 0 || spellSystem.aiTimeSlowTimer > 0,
      player.frostSlowTimer,
      damageFlash
    );
  }

  const isFirst = settings.view === 'first';
  fpStaff.group.visible = isFirst && screen === 'playing';
  playerThirdRig.root.visible = !isFirst;

  if (isFirst) {
    fpStaff.update(
      rawDt,
      elapsed,
      player.getHorizontalSpeed(),
      isCharging && SPELLS[activeSpellIdx].chargeable ? chargeAmount : 0,
      staffRecoil,
      player.wardActive
    );
  } else {
    playerThirdRig.root.position.copy(player.position);
    playerThirdRig.root.rotation.y = player.yaw;
    playerThirdRig.setWardActive(player.wardActive);
    playerThirdRig.updateAnimation(
      rawDt,
      player.getHorizontalSpeed(),
      player.grounded,
      player.castPulse,
      elapsed
    );
  }

  player.updateCamera(camera, settings.view, playing && !timeStopped ? cameraShake : 0);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);

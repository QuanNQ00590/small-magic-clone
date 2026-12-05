import { BotDifficulty, GameMode, GameSettings, ScreenState, SPELLS } from '../types';
import { getSpellIconSvg } from './SpellIcons';

export interface UIActions {
  onStartMode: (mode: GameMode) => void;
  onSetDifficulty: (diff: BotDifficulty) => void;
  onResume: () => void;
  onSwitchMode: () => void;
  onResetMeadow: () => void;
  onLeaveToTitle: () => void;
  onToggleSetting: (key: keyof GameSettings) => void;
  onNavigateSfx: () => void;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export class UIManager {
  private titleScreen = document.getElementById('title-screen')!;
  private pauseScreen = document.getElementById('pause-screen')!;
  private controlsScreen = document.getElementById('controls-screen')!;
  private settingsScreen = document.getElementById('settings-screen')!;
  private hud = document.getElementById('hud')!;
  private duelHud = document.getElementById('duel-hud')!;
  private modePill = document.getElementById('mode-pill')!;
  private switchModeLabel = document.getElementById('switch-mode-label')!;
  private clickToPlay = document.getElementById('click-to-play')!;
  private controlsBar = document.getElementById('controls-bar')!;
  private cleaveHint = document.getElementById('cleave-hint')!;
  private screenFx = document.getElementById('screen-fx')!;
  private chargeRing = document.querySelector('.charge-ring') as SVGElement;
  private chargeRingFill = document.getElementById('charge-ring-fill') as unknown as SVGCircleElement;
  private activeSpellName = document.getElementById('active-spell-name')!;
  private spellBar = document.getElementById('spell-bar')!;
  private duelBanner = document.getElementById('duel-banner')!;
  private duelBannerTitle = document.getElementById('duel-banner-title')!;
  private duelBannerSub = document.getElementById('duel-banner-sub')!;
  private playerHpFill = document.getElementById('player-hp-fill')!;
  private aiHpFill = document.getElementById('ai-hp-fill')!;
  private playerRounds = document.getElementById('player-rounds')!;
  private aiRounds = document.getElementById('ai-rounds')!;
  private duelRoundLabel = document.getElementById('duel-round-label')!;
  private duelDiffLabel = document.getElementById('duel-diff-label')!;

  private cleaveCanvas = document.getElementById('cleave-canvas') as HTMLCanvasElement;

  private slotEls: HTMLElement[] = [];
  private currentScreen: ScreenState = 'title';
  private returnToScreen: 'title' | 'paused' = 'title';
  private controlsVisible = true;
  private bannerTimeout: number | null = null;

  // Dirty-check cache to prevent 60Hz DOM thrashing
  private lastPlayerHp = -1;
  private lastAiHp = -1;
  private lastRound = -1;
  private lastPlayerWins = -1;
  private lastAiWins = -1;
  private lastDiffLabel = '';
  private lastTimeSlowed = false;
  private lastFrostHit = false;
  private lastDamageHit = false;
  private lastChargePct = -1;

  constructor(private readonly actions: UIActions) {
    this.buildSpellIcons();
    this.wireMenus();
    this.resizeCleaveCanvas();
    window.addEventListener('resize', () => this.resizeCleaveCanvas());
  }

  private resizeCleaveCanvas() {
    this.cleaveCanvas.width = window.innerWidth;
    this.cleaveCanvas.height = window.innerHeight;
  }

  private buildSpellIcons() {
    const titleStrip = document.getElementById('title-spell-icons')!;
    titleStrip.innerHTML = '';
    this.spellBar.innerHTML = '';
    this.slotEls = [];

    for (let i = 0; i < SPELLS.length; i++) {
      const sp = SPELLS[i];

      const mini = document.createElement('div');
      mini.className = 'title-mini-icon';
      mini.title = `${sp.slot}: ${sp.name}`;
      mini.innerHTML = getSpellIconSvg(sp.id, sp.colorHex);
      titleStrip.appendChild(mini);

      const slot = document.createElement('div');
      slot.className = 'spell-slot' + (i === 0 ? ' active' : '');
      slot.style.setProperty('--slot-glow', sp.glowCss);
      slot.innerHTML = `${getSpellIconSvg(sp.id, sp.colorHex)}<span class="slot-num">${sp.slot}</span>`;
      this.spellBar.appendChild(slot);
      this.slotEls.push(slot);
    }
  }

  private wireMenus() {
    const titleMenu = document.getElementById('title-menu')!;
    titleMenu.addEventListener('click', (e) => {
      const diffChip = (e.target as HTMLElement).closest<HTMLButtonElement>('.diff-chip');
      if (diffChip && diffChip.dataset.diff) {
        this.actions.onNavigateSfx();
        this.actions.onSetDifficulty(diffChip.dataset.diff as BotDifficulty);
        return;
      }
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.menu-item');
      if (!btn) return;
      this.triggerTitleAction(btn.dataset.action!);
    });

    const pauseMenu = document.getElementById('pause-menu')!;
    pauseMenu.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.menu-item');
      if (!btn) return;
      this.triggerPauseAction(btn.dataset.action!);
    });

    const controlsMenu = document.getElementById('controls-menu')!;
    controlsMenu.addEventListener('click', () => {
      this.actions.onNavigateSfx();
      this.setScreen(this.returnToScreen);
    });

    const settingsMenu = document.getElementById('settings-menu')!;
    settingsMenu.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.menu-item');
      if (!btn) return;
      this.actions.onNavigateSfx();
      if (btn.dataset.action === 'back') {
        this.setScreen(this.returnToScreen);
      } else if (btn.dataset.setting) {
        this.actions.onToggleSetting(btn.dataset.setting as keyof GameSettings);
      }
    });

    document.getElementById('btn-reset-meadow')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.actions.onResetMeadow();
    });

    document.querySelectorAll('.menu-list').forEach((list) => {
      list.addEventListener('mouseover', (e) => {
        const btn = (e.target as HTMLElement).closest('.menu-item');
        if (!btn) return;
        list.querySelectorAll('.menu-item').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
      });
    });
  }

  private triggerTitleAction(action: string) {
    this.actions.onNavigateSfx();
    if (action === 'sandbox') {
      this.actions.onStartMode('sandbox');
    } else if (action === 'duel') {
      this.actions.onStartMode('duel');
    } else if (action === 'controls') {
      this.returnToScreen = 'title';
      this.setScreen('controls');
    } else if (action === 'settings') {
      this.returnToScreen = 'title';
      this.setScreen('settings');
    }
  }

  private triggerPauseAction(action: string) {
    this.actions.onNavigateSfx();
    if (action === 'resume') this.actions.onResume();
    else if (action === 'switch-mode') this.actions.onSwitchMode();
    else if (action === 'cycle-difficulty') this.actions.onToggleSetting('difficulty');
    else if (action === 'reset') this.actions.onResetMeadow();
    else if (action === 'controls') {
      this.returnToScreen = 'paused';
      this.setScreen('controls');
    } else if (action === 'settings') {
      this.returnToScreen = 'paused';
      this.setScreen('settings');
    } else if (action === 'title') {
      this.actions.onLeaveToTitle();
    }
  }

  public handleMenuKey(code: string): boolean {
    if (this.currentScreen === 'playing') return false;

    const containerId =
      this.currentScreen === 'title'
        ? 'title-menu'
        : this.currentScreen === 'paused'
        ? 'pause-menu'
        : this.currentScreen === 'controls'
        ? 'controls-menu'
        : 'settings-menu';

    const list = document.getElementById(containerId);
    if (!list) return false;
    const items = Array.from(list.querySelectorAll<HTMLButtonElement>('.menu-item'));
    let idx = items.findIndex((el) => el.classList.contains('active'));
    if (idx < 0) idx = 0;

    if (this.currentScreen === 'title' && (code === 'ArrowLeft' || code === 'ArrowRight')) {
      const order: BotDifficulty[] = ['easy', 'hard', 'nightmare'];
      const activeChip = document.querySelector<HTMLButtonElement>('#title-difficulty-picker .diff-chip.active');
      const cur = (activeChip?.dataset.diff as BotDifficulty) || 'hard';
      const curIdx = order.indexOf(cur);
      const nextIdx = (curIdx + (code === 'ArrowRight' ? 1 : -1) + order.length) % order.length;
      this.actions.onNavigateSfx();
      this.actions.onSetDifficulty(order[nextIdx]);
      return true;
    }

    if (code === 'ArrowDown' || code === 'KeyS') {
      items[idx]?.classList.remove('active');
      idx = (idx + 1) % items.length;
      items[idx]?.classList.add('active');
      this.actions.onNavigateSfx();
      return true;
    }
    if (code === 'ArrowUp' || code === 'KeyW') {
      items[idx]?.classList.remove('active');
      idx = (idx - 1 + items.length) % items.length;
      items[idx]?.classList.add('active');
      this.actions.onNavigateSfx();
      return true;
    }
    if (code === 'Enter') {
      items[idx]?.click();
      return true;
    }
    if (code === 'Escape' || code === 'KeyP') {
      if (this.currentScreen === 'controls' || this.currentScreen === 'settings') {
        this.actions.onNavigateSfx();
        this.setScreen(this.returnToScreen);
        return true;
      }
      if (this.currentScreen === 'paused') {
        this.actions.onResume();
        return true;
      }
    }
    return false;
  }

  public setScreen(screen: ScreenState) {
    this.currentScreen = screen;
    this.titleScreen.classList.toggle('hidden', screen !== 'title');
    this.pauseScreen.classList.toggle('hidden', screen !== 'paused');
    this.controlsScreen.classList.toggle('hidden', screen !== 'controls');
    this.settingsScreen.classList.toggle('hidden', screen !== 'settings');
    this.hud.classList.toggle('hidden', screen !== 'playing');
  }

  public getScreen(): ScreenState {
    return this.currentScreen;
  }

  public setMode(mode: GameMode) {
    this.modePill.textContent = mode === 'sandbox' ? 'SANDBOX' : 'WIZARD DUEL';
    this.duelHud.classList.toggle('hidden', mode !== 'duel');
    this.switchModeLabel.textContent =
      mode === 'sandbox' ? 'Switch to Wizard Duel' : 'Switch to Meadow Sandbox';
    // Reset cached duel HUD state so next frame renders fresh
    this.lastRound = -1;
    this.lastPlayerHp = -1;
    this.lastAiHp = -1;
  }

  public setActiveSpell(slotIndex: number) {
    const sp = SPELLS[slotIndex];
    this.slotEls.forEach((el, i) => el.classList.toggle('active', i === slotIndex));
    this.activeSpellName.textContent = sp.name;
    this.chargeRingFill.style.stroke = sp.colorHex;
  }

  public setChargeRatio(ratio: number) {
    const pct = Math.round(Math.min(1, ratio) * 100);
    if (pct === this.lastChargePct) return;
    this.lastChargePct = pct;

    if (pct <= 2) {
      this.chargeRing.classList.remove('active');
      this.chargeRingFill.style.strokeDashoffset = '113.1';
    } else {
      this.chargeRing.classList.add('active');
      const offset = 113.1 * (1 - pct / 100);
      this.chargeRingFill.style.strokeDashoffset = String(offset);
    }
  }

  public setPointerLocked(locked: boolean, isCleaving: boolean) {
    this.clickToPlay.classList.toggle('hidden', locked || isCleaving || this.currentScreen !== 'playing');
  }

  public setCleaveMode(active: boolean) {
    this.cleaveHint.classList.toggle('hidden', !active);
    this.screenFx.classList.toggle('time-stop', active);
    if (!active) {
      this.clearCleaveLine();
    }
  }

  public drawCleaveLine(x1: number, y1: number, x2: number, y2: number) {
    const ctx = this.cleaveCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.cleaveCanvas.width, this.cleaveCanvas.height);

    ctx.save();
    ctx.shadowColor = '#bfe8ff';
    ctx.shadowBlur = 18;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.fillStyle = '#e7c675';
    ctx.beginPath();
    ctx.arc(x1, y1, 5, 0, Math.PI * 2);
    ctx.arc(x2, y2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  public clearCleaveLine() {
    const ctx = this.cleaveCanvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, this.cleaveCanvas.width, this.cleaveCanvas.height);
  }

  public updateScreenEffects(timeSlowed: boolean, frostTimer: number, damageFlash: number) {
    const frostOn = frostTimer > 0.1;
    const dmgOn = damageFlash > 0.05;
    if (timeSlowed !== this.lastTimeSlowed) {
      this.lastTimeSlowed = timeSlowed;
      this.screenFx.classList.toggle('time-slow', timeSlowed);
    }
    if (frostOn !== this.lastFrostHit) {
      this.lastFrostHit = frostOn;
      this.screenFx.classList.toggle('frost-hit', frostOn);
    }
    if (dmgOn !== this.lastDamageHit) {
      this.lastDamageHit = dmgOn;
      this.screenFx.classList.toggle('damage-hit', dmgOn);
    }
  }

  public toggleControlsLine() {
    this.controlsVisible = !this.controlsVisible;
    this.controlsBar.classList.toggle('hidden', !this.controlsVisible);
  }

  public syncSettings(settings: GameSettings) {
    document.getElementById('val-sound')!.textContent = settings.sound ? 'on' : 'off';
    document.getElementById('val-music')!.textContent = settings.music ? 'on' : 'off';
    document.getElementById('val-view')!.textContent =
      settings.view === 'first' ? 'through his eyes' : 'from behind him';
    document.getElementById('val-difficulty')!.textContent = settings.difficulty;
    document.getElementById('pause-val-difficulty')!.textContent = settings.difficulty;
    document.getElementById('val-sensitivity')!.textContent = settings.sensitivity;
    document.getElementById('val-quality')!.textContent = settings.quality;

    document.querySelectorAll<HTMLButtonElement>('#title-difficulty-picker .diff-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.diff === settings.difficulty);
    });
  }

  public updateDuelHud(
    roundNumber: number,
    playerHp: number,
    aiHp: number,
    playerWins: number,
    aiWins: number,
    difficulty: BotDifficulty,
    winsNeeded = 2
  ) {
    const pHp = Math.round(Math.max(0, playerHp) * 2) / 2;
    const aHp = Math.round(Math.max(0, aiHp) * 2) / 2;

    if (pHp !== this.lastPlayerHp) {
      this.lastPlayerHp = pHp;
      this.playerHpFill.style.width = `${pHp}%`;
    }
    if (aHp !== this.lastAiHp) {
      this.lastAiHp = aHp;
      this.aiHpFill.style.width = `${aHp}%`;
    }

    if (roundNumber !== this.lastRound) {
      this.lastRound = roundNumber;
      this.duelRoundLabel.textContent = `ROUND ${ROMAN[Math.min(roundNumber - 1, ROMAN.length - 1)]}`;
    }

    const diffLabel = `${difficulty.toUpperCase()} BOT`;
    if (diffLabel !== this.lastDiffLabel) {
      this.lastDiffLabel = diffLabel;
      this.duelDiffLabel.textContent = diffLabel;
    }

    if (playerWins !== this.lastPlayerWins || aiWins !== this.lastAiWins) {
      this.lastPlayerWins = playerWins;
      this.lastAiWins = aiWins;
      this.playerRounds.innerHTML = '';
      this.aiRounds.innerHTML = '';
      for (let i = 0; i < winsNeeded; i++) {
        const pPip = document.createElement('span');
        pPip.className = 'round-pip' + (i < playerWins ? ' won' : '');
        this.playerRounds.appendChild(pPip);

        const aPip = document.createElement('span');
        aPip.className = 'round-pip' + (i < aiWins ? ' won' : '');
        this.aiRounds.appendChild(aPip);
      }
    }
  }

  public showDuelBanner(title: string, subtitle: string, durationMs = 2000) {
    if (this.bannerTimeout !== null) window.clearTimeout(this.bannerTimeout);
    this.duelBannerTitle.textContent = title;
    this.duelBannerSub.textContent = subtitle;
    this.duelBanner.classList.remove('hidden');
    this.bannerTimeout = window.setTimeout(() => {
      this.duelBanner.classList.add('hidden');
    }, durationMs);
  }
}

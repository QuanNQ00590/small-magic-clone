export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public soundEnabled = true;
  public musicEnabled = true;
  private musicInterval: number | null = null;
  private stepIdx = 0;

  public unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.soundEnabled ? 0.65 : 0;
      this.masterGain.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.22 : 0;
      this.musicGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.masterGain);

      // Shared white noise buffer
      const sr = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, sr * 1.5, sr);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this.startMusicLoop();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setSoundEnabled(on: boolean) {
    this.soundEnabled = on;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(on ? 0.65 : 0, this.ctx.currentTime, 0.04);
    }
  }

  public setMusicEnabled(on: boolean) {
    this.musicEnabled = on;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.08);
    }
  }

  private startMusicLoop() {
    if (this.musicInterval !== null) return;
    // Gentle pastoral D Lydian arpeggio
    const melody = [293.66, 369.99, 440.0, 554.37, 440.0, 369.99, 329.63, 440.0, 587.33, 554.37, 440.0, 369.99];
    const bass = [146.83, 146.83, 164.81, 164.81, 196.0, 196.0, 164.81, 146.83];

    this.musicInterval = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || !this.soundEnabled || !this.musicEnabled) return;
      if (this.ctx.state !== 'running') return;

      const t = this.ctx.currentTime;
      const freq = melody[this.stepIdx % melody.length];
      this.playPluck(freq, t, 1.35, 0.16);

      if (this.stepIdx % 3 === 0) {
        const bFreq = bass[Math.floor(this.stepIdx / 3) % bass.length];
        this.playPluck(bFreq, t, 2.2, 0.14);
      }
      this.stepIdx++;
    }, 520);
  }

  private playPluck(freq: number, time: number, dur: number, vol: number) {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.exponentialRampToValueAtTime(vol, time + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + dur);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  public playSfx(kind: string, intensity = 1) {
    if (!this.ctx || !this.sfxGain || !this.soundEnabled) return;
    const t = this.ctx.currentTime;

    switch (kind) {
      case 'fire':
        this.playNoise(t, 0.28 + intensity * 0.18, 650, 'lowpass', 0.28 * intensity);
        this.playTone('sawtooth', 260, 95, t, 0.24, 0.14);
        break;
      case 'frost':
        this.playTone('sine', 1200 + Math.random() * 500, 1850, t, 0.12, 0.07);
        this.playNoise(t, 0.12, 3400, 'highpass', 0.08);
        break;
      case 'wind':
        this.playNoise(t, 0.45, 950, 'bandpass', 0.32 * intensity);
        break;
      case 'growth':
        this.playTone('triangle', 95, 58, t, 0.42, 0.24);
        this.playNoise(t, 0.35, 320, 'lowpass', 0.22);
        break;
      case 'explosion':
        this.playTone('sine', 135, 32, t, 0.55, 0.36);
        this.playNoise(t, 0.55, 550, 'lowpass', 0.42);
        break;
      case 'singularity':
        this.playTone('sine', 220, 62, t, 0.7, 0.22);
        this.playTone('triangle', 440, 110, t, 0.7, 0.1);
        break;
      case 'tornado':
        this.playNoise(t, 0.75, 620, 'bandpass', 0.25);
        break;
      case 'time':
        this.playTone('sine', 680, 340, t, 0.5, 0.18);
        this.playTone('sine', 1020, 510, t + 0.05, 0.5, 0.12);
        break;
      case 'timestop':
        this.playTone('sine', 880, 190, t, 0.32, 0.22);
        break;
      case 'cleave':
        this.playTone('sawtooth', 1600, 260, t, 0.24, 0.22);
        this.playNoise(t, 0.2, 2800, 'highpass', 0.22);
        break;
      case 'ward':
        this.playTone('sine', 580, 920, t, 0.18, 0.18);
        break;
      case 'switch':
        this.playTone('triangle', 520, 640, t, 0.07, 0.08);
        break;
      case 'ui':
        this.playTone('sine', 440, 540, t, 0.06, 0.06);
        break;
      default:
        break;
    }
  }

  private playTone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    time: number,
    dur: number,
    vol: number
  ) {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), time + dur);
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  private playNoise(
    time: number,
    dur: number,
    cutoff: number,
    filterType: BiquadFilterType,
    vol: number
  ) {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoff, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(time);
    src.stop(time + dur + 0.02);
  }
}

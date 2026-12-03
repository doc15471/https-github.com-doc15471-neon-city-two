import { RADIO_STATIONS } from './constants';
import type { WeaponId } from './types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public muted = false;
  public radioIndex = 1; // Default to HEAD FM once unlocked!

  private radioStep = 0;
  private radioAccum = 0;
  private sirenPhase = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);

      this.createNoiseBuffer();
      this.setupContinuousLoops();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private setupContinuousLoops(): void {
    if (!this.ctx || !this.masterGain) return;

    // Car engine rumble
    const engOsc = this.ctx.createOscillator();
    const engFilter = this.ctx.createBiquadFilter();
    const engGain = this.ctx.createGain();
    engOsc.type = 'sawtooth';
    engOsc.frequency.value = 55;
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 220;
    engGain.gain.value = 0;
    engOsc.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(this.masterGain);
    engOsc.start();
    this.engineOsc = engOsc;
    this.engineGain = engGain;

    // Police siren
    const sirOsc = this.ctx.createOscillator();
    const sirGain = this.ctx.createGain();
    sirOsc.type = 'triangle';
    sirOsc.frequency.value = 660;
    sirGain.gain.value = 0;
    sirOsc.connect(sirGain);
    sirGain.connect(this.masterGain);
    sirOsc.start();
    this.sirenOsc = sirOsc;
    this.sirenGain = sirGain;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.45, this.ctx.currentTime, 0.03);
    }
  }

  public cycleRadio(): number {
    this.radioIndex = (this.radioIndex + 1) % RADIO_STATIONS.length;
    this.playRadioStatic();
    return this.radioIndex;
  }

  public updateContinuous(
    dt: number,
    inVehicle: boolean,
    speedNorm: number,
    drifting: boolean,
    wantedLevel: number,
    paused: boolean
  ): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (paused || this.muted) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.06);
      this.sirenGain?.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    // Engine hum scales with speed
    if (this.engineOsc && this.engineGain) {
      if (inVehicle) {
        const gearMod = (speedNorm * 3.2) % 1;
        const freq = 46 + speedNorm * 82 + gearMod * 24 + (drifting ? 18 : 0);
        this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
        this.engineGain.gain.setTargetAtTime(0.055 + speedNorm * 0.055, now, 0.06);
      } else {
        this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      }
    }

    // Police siren wail
    if (this.sirenOsc && this.sirenGain) {
      if (wantedLevel >= 1) {
        this.sirenPhase += dt * (wantedLevel >= 3 ? 3.2 : 2.1);
        const wail = Math.sin(this.sirenPhase * Math.PI) > 0 ? 780 : 560;
        this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.07);
        this.sirenGain.gain.setTargetAtTime(0.035 + Math.min(wantedLevel, 4) * 0.006, now, 0.1);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.12);
      }
    }

    // Retro GTA2 Car Radio Sequencer (plays in vehicle or softly on foot!)
    const station = RADIO_STATIONS[this.radioIndex];
    if (station.bpm > 0) {
      const stepDur = 60 / station.bpm / 2; // 8th notes
      this.radioAccum += dt;
      if (this.radioAccum >= stepDur) {
        this.radioAccum -= stepDur;
        this.playRadioNote(this.radioIndex, this.radioStep, inVehicle ? 0.095 : 0.032);
        this.radioStep = (this.radioStep + 1) % 16;
      }
    }
  }

  private playRadioNote(stationIdx: number, step: number, vol: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 3 distinct catchy 90s top-down synth loops
    const patterns: Record<number, { bass: number[]; lead: number[] }> = {
      1: {
        // HEAD FM (driving electro house)
        bass: [110, 0, 110, 130.8, 146.8, 0, 130.8, 110, 98, 0, 98, 110, 130.8, 0, 146.8, 164.8],
        lead: [440, 0, 523.25, 0, 587.33, 659.25, 0, 523.25, 392, 0, 440, 0, 523.25, 0, 659.25, 0]
      },
      2: {
        // K-NEON (dark cyberpunk synthwave)
        bass: [82.4, 82.4, 0, 82.4, 98, 98, 0, 98, 73.4, 73.4, 0, 73.4, 65.4, 65.4, 73.4, 82.4],
        lead: [329.6, 0, 0, 392, 0, 493.88, 0, 440, 293.66, 0, 329.6, 0, 392, 0, 329.6, 0]
      },
      3: {
        // LOONIEZ (acid rave)
        bass: [130.8, 130.8, 155.5, 130.8, 174.6, 130.8, 196, 155.5, 130.8, 130.8, 233, 196, 174.6, 155.5, 130.8, 98],
        lead: [523.25, 0, 622.25, 0, 698.46, 0, 783.99, 622.25, 0, 523.25, 0, 622.25, 783.99, 0, 698.46, 0]
      }
    };

    const pat = patterns[stationIdx];
    if (!pat) return;

    const bFreq = pat.bass[step];
    if (bFreq > 0) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filt = this.ctx.createBiquadFilter();
      osc.type = stationIdx === 3 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(bFreq, now);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(stationIdx === 3 ? 680 : 420, now);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(filt);
      filt.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
    }

    const lFreq = pat.lead[step];
    if (lFreq > 0) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = stationIdx === 2 ? 'sine' : 'square';
      osc.frequency.setValueAtTime(lFreq, now);
      gain.gain.setValueAtTime(vol * 0.42, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.16);
    }

    // Subtle hi-hat / kick pulse on beats
    if (step % 4 === 0) {
      const kick = this.ctx.createOscillator();
      const kg = this.ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(135, now);
      kick.frequency.exponentialRampToValueAtTime(40, now + 0.1);
      kg.gain.setValueAtTime(vol * 0.9, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      kick.connect(kg);
      kg.connect(this.masterGain);
      kick.start(now);
      kick.stop(now + 0.12);
    }
  }

  public playWeapon(weapon: WeaponId): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (weapon === 'fists') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(85, now + 0.09);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.11);
      return;
    }

    if (weapon === 'rocket') {
      this.playNoiseBurst(0.28, 700, 0.25);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.28);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.29);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.3);
      return;
    }

    const dur = weapon === 'shotgun' ? 0.19 : weapon === 'pistol' ? 0.09 : 0.06;
    const cutoff = weapon === 'shotgun' ? 1100 : weapon === 'pistol' ? 1900 : 2600;
    const vol = weapon === 'shotgun' ? 0.32 : weapon === 'pistol' ? 0.2 : 0.14;
    this.playNoiseBurst(dur, cutoff, vol);
  }

  public playExplosion(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    this.playNoiseBurst(0.55, 420, 0.5);

    const boom = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(115, now);
    boom.frequency.exponentialRampToValueAtTime(24, now + 0.5);
    g.gain.setValueAtTime(0.48, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    boom.connect(g);
    g.connect(this.masterGain);
    boom.start(now);
    boom.stop(now + 0.55);
  }

  public playDriftScreech(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    this.playNoiseBurst(0.09, 2800, 0.06, 'bandpass');
  }

  public playCrash(intensity = 0.5): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    this.playNoiseBurst(0.14, 650, Math.min(0.32, 0.1 + intensity * 0.22));
  }

  public playJack(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Double car alarm chirp
    [0, 0.1].forEach((offset) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1040, now + offset);
      osc.frequency.setValueAtTime(1320, now + offset + 0.035);
      g.gain.setValueAtTime(0.12, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.085);
    });
  }

  public playCash(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [880, 1318.5];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.055);
      g.gain.setValueAtTime(0.16, now + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.12);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.13);
    });
  }

  public playFanfare(good: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = good ? [523.25, 659.25, 783.99, 1046.5] : [293.66, 261.63, 220, 164.81];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = good ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(f, now + i * 0.09);
      g.gain.setValueAtTime(0.18, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.24);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.26);
    });
  }

  public playSpray(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    this.playNoiseBurst(0.35, 3400, 0.16, 'bandpass');
    this.playFanfare(true);
  }

  public playRadioStatic(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    this.playNoiseBurst(0.12, 2400, 0.12, 'bandpass');
  }

  private playNoiseBurst(
    duration: number,
    cutoff: number,
    volume: number,
    filterType: BiquadFilterType = 'lowpass'
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoff, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + duration + 0.02);
  }
}

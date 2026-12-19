const STORAGE_KEY = 'catan-sound-enabled';

class SoundEngine {
  constructor() {
    this.ctx = null;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      this.enabled = saved === null ? true : saved === '1';
    } catch {
      this.enabled = true;
    }
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    try {
      localStorage.setItem(STORAGE_KEY, this.enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }

  ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, duration = 0.14, type = 'triangle', gainPeak = 0.06, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playDice() {
    this.tone(240, 0.05, 'square', 0.025, 0);
    this.tone(310, 0.05, 'square', 0.022, 0.05);
    this.tone(210, 0.06, 'square', 0.026, 0.1);
    this.tone(360, 0.07, 'triangle', 0.03, 0.16);
  }

  playPlace() {
    this.tone(185, 0.09, 'triangle', 0.07, 0);
    this.tone(120, 0.11, 'sine', 0.05, 0.02);
  }

  playGain() {
    this.tone(523.25, 0.12, 'sine', 0.04, 0);
    this.tone(659.25, 0.16, 'sine', 0.035, 0.06);
  }

  playTrade() {
    this.tone(440, 0.11, 'triangle', 0.045, 0);
    this.tone(587.33, 0.16, 'triangle', 0.045, 0.07);
  }

  playRobber() {
    this.tone(190, 0.18, 'sawtooth', 0.025, 0);
    this.tone(145, 0.25, 'sawtooth', 0.022, 0.1);
  }

  playVictory() {
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((f, i) => this.tone(f, 0.42, 'triangle', 0.055, i * 0.11));
  }
}

export const sound = new SoundEngine();

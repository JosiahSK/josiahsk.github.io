import { soundManager } from '../../../sound/soundManager';
import type { PinballSoundEvent } from './types';

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export class PinballAudio {
  private ctx: AudioContext | null = null;
  private localEnabled = true;
  private lastBumperAt = 0;
  private visibilityHandler: (() => void) | null = null;

  public setEnabled(enabled: boolean): void {
    this.localEnabled = enabled;
  }

  public isEnabled(): boolean {
    return this.localEnabled;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted')) {
      void ctx.resume().catch(() => {});
    }
  }

  private isGloballyEnabled(): boolean {
    const s = soundManager.getSettings();
    return s.soundEnabled && !s.isMuted && s.scheme !== 'no-sounds';
  }

  private ensureContext(): AudioContext | null {
    if (!this.localEnabled || !this.isGloballyEnabled()) {
      return null;
    }
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;
    if (!this.ctx) {
      try {
        this.ctx = new Ctor();
        if (typeof document !== 'undefined' && !this.visibilityHandler) {
          this.visibilityHandler = () => {
            if (!document.hidden && this.ctx && (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')) {
              if (this.localEnabled && this.isGloballyEnabled()) {
                void this.ctx.resume().catch(() => {});
              }
            }
          };
          document.addEventListener('visibilitychange', this.visibilityHandler);
        }
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  private getVolume(base = 1): number {
    const { volume } = soundManager.getSettings();
    return Math.min(0.32, volume * 0.28 * base);
  }

  public play(event: PinballSoundEvent): void {
    if (!this.localEnabled || !this.isGloballyEnabled()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted') {
      const requestedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      void ctx
        .resume()
        .then(() => {
          const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - requestedAt;
          if (elapsed <= 180 && ctx.state === 'running') {
            this.renderEvent(ctx, event);
          }
        })
        .catch(() => {});
      return;
    }

    this.renderEvent(ctx, event);
  }

  private renderEvent(ctx: AudioContext, event: PinballSoundEvent): void {
    const now = ctx.currentTime;

    switch (event.type) {
      case 'flipper': {
        this.tone(ctx, now, 'triangle', 175, 62, 0.055, this.getVolume(0.7));
        this.tone(ctx, now, 'square', 980, 420, 0.018, this.getVolume(0.22));
        break;
      }
      case 'bumper': {
        if (now - this.lastBumperAt < 0.045) return;
        this.lastBumperAt = now;
        const pitches = [523.25, 622.25, 740, 880];
        const base = pitches[event.pitchIndex % pitches.length] ?? 587.33;
        this.tone(ctx, now, 'triangle', base * 0.65, base * 1.15, 0.075, this.getVolume(0.85));
        this.tone(ctx, now + 0.012, 'sine', base * 1.4, base * 1.1, 0.09, this.getVolume(0.45));
        break;
      }
      case 'slingshot': {
        this.tone(ctx, now, 'sawtooth', 330, 128, 0.055, this.getVolume(0.5));
        this.tone(ctx, now, 'triangle', 620, 290, 0.045, this.getVolume(0.4));
        break;
      }
      case 'target': {
        this.tone(ctx, now, 'square', 660, 880, 0.07, this.getVolume(0.42));
        if (event.bankCompleted) {
          this.tone(ctx, now + 0.07, 'triangle', 880, 1175, 0.11, this.getVolume(0.65));
          this.tone(ctx, now + 0.16, 'sine', 1318, 1568, 0.13, this.getVolume(0.55));
        }
        break;
      }
      case 'lane': {
        this.tone(ctx, now, 'sine', 784, 1046, 0.08, this.getVolume(0.45));
        if (event.setCompleted) {
          this.tone(ctx, now + 0.08, 'triangle', 1046, 1318, 0.11, this.getVolume(0.6));
          this.tone(ctx, now + 0.17, 'sine', 1568, 1568, 0.14, this.getVolume(0.55));
        }
        break;
      }
      case 'ramp': {
        const startFreq = event.rampId === 'launch-ramp' ? 392 : 493.88;
        this.tone(ctx, now, 'triangle', startFreq, startFreq * 2.1, 0.16, this.getVolume(0.68));
        this.tone(ctx, now + 0.09, 'sine', startFreq * 1.5, startFreq * 2.6, 0.14, this.getVolume(0.5));
        break;
      }
      case 'kickback': {
        this.tone(ctx, now, 'square', 280, 720, 0.09, this.getVolume(0.55));
        this.tone(ctx, now + 0.07, 'triangle', 720, 988, 0.11, this.getVolume(0.6));
        break;
      }
      case 'mission-complete': {
        const seq = [523.25, 659.25, 783.99, 1046.5];
        seq.forEach((freq, i) => {
          this.tone(ctx, now + i * 0.075, 'triangle', freq, freq, 0.12, this.getVolume(0.65));
        });
        break;
      }
      case 'rank-up': {
        const fanfare = [392, 523.25, 659.25, 783.99, 987.77];
        fanfare.forEach((freq, i) => {
          this.tone(ctx, now + i * 0.08, 'square', freq, freq, 0.14, this.getVolume(0.45));
        });
        break;
      }
      case 'launch': {
        const topFreq = 260 + event.charge * 220;
        this.tone(ctx, now, 'triangle', 135, topFreq, 0.18, this.getVolume(0.75));
        break;
      }
      case 'start': {
        this.tone(ctx, now, 'triangle', 440, 554, 0.08, this.getVolume(0.55));
        this.tone(ctx, now + 0.08, 'triangle', 554, 659, 0.1, this.getVolume(0.6));
        break;
      }
      case 'drain': {
        this.tone(ctx, now, 'sawtooth', 240, 128, 0.22, this.getVolume(0.55));
        break;
      }
      case 'game-over': {
        const notes = [392, 329.63, 261.63, 196];
        notes.forEach((freq, idx) => {
          this.tone(ctx, now + idx * 0.12, 'triangle', freq, freq * 0.96, 0.14, this.getVolume(0.55));
        });
        break;
      }
    }
  }

  private tone(
    ctx: AudioContext,
    startAt: number,
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    peakGain: number,
  ): void {
    if (peakGain <= 0.001) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, startAt);
      if (Math.abs(freqEnd - freqStart) > 1) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), startAt + durationSec);
      }

      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(peakGain, startAt + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + durationSec + 0.02);
    } catch {
      // Ignore hardware restrictions cleanly
    }
  }

  public dispose(): void {
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

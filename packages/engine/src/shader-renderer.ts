import type { ShaderPreset } from '@fightcade-neo/shared';

export interface CustomShaderPlugin {
  id: string;
  name: string;
  author: string;
  cssFilter: string;
  scanlineOpacity: number;
  vignetteStrength: number;
  curvaturePx: number;
}

export const BUILTIN_SHADERS: Record<ShaderPreset, CustomShaderPlugin> = {
  'pixel-perfect': {
    id: 'pixel-perfect',
    name: 'Pixel Perfect',
    author: 'Fightcade Neo',
    cssFilter: 'none',
    scanlineOpacity: 0,
    vignetteStrength: 0,
    curvaturePx: 0,
  },
  'sharp-bilinear': {
    id: 'sharp-bilinear',
    name: 'Sharp Bilinear',
    author: 'Fightcade Neo',
    cssFilter: 'contrast(1.04) saturate(1.06)',
    scanlineOpacity: 0.06,
    vignetteStrength: 0.1,
    curvaturePx: 0,
  },
  scanlines: {
    id: 'scanlines',
    name: 'Arcade Scanlines',
    author: 'Fightcade Neo',
    cssFilter: 'contrast(1.08) saturate(1.12)',
    scanlineOpacity: 0.28,
    vignetteStrength: 0.2,
    curvaturePx: 0,
  },
  'crt-classic': {
    id: 'crt-classic',
    name: 'CRT Trinitron Classic',
    author: 'Fightcade Neo',
    cssFilter: 'contrast(1.14) saturate(1.18) brightness(1.04)',
    scanlineOpacity: 0.36,
    vignetteStrength: 0.42,
    curvaturePx: 14,
  },
};

/**
 * Low-latency Web Audio API arcade sound synthesizer (zero external audio files needed).
 */
export class ArcadeAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private volume = 0.35;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
  }

  public play(event: 'hit' | 'block' | 'parry' | 'super' | 'ko' | 'hadou' | 'challenge'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    switch (event) {
      case 'hit':
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.08);
        gain.gain.setValueAtTime(this.volume * 0.6, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.start(now);
        osc.stop(now + 0.09);
        break;
      case 'block':
        osc.type = 'square';
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(180, now + 0.05);
        gain.gain.setValueAtTime(this.volume * 0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        osc.start(now);
        osc.stop(now + 0.06);
        break;
      case 'parry':
        // Crisp 3rd Strike-inspired metallic chime!
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1180, now);
        osc.frequency.exponentialRampToValueAtTime(1760, now + 0.12);
        gain.gain.setValueAtTime(this.volume * 0.7, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now);
        osc.stop(now + 0.16);
        break;
      case 'super':
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(1320, now + 0.25);
        gain.gain.setValueAtTime(this.volume * 0.75, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.start(now);
        osc.stop(now + 0.28);
        break;
      case 'hadou':
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(280, now);
        osc.frequency.exponentialRampToValueAtTime(620, now + 0.12);
        gain.gain.setValueAtTime(this.volume * 0.4, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.start(now);
        osc.stop(now + 0.14);
        break;
      case 'ko':
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(32, now + 0.4);
        gain.gain.setValueAtTime(this.volume * 0.85, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.start(now);
        osc.stop(now + 0.42);
        break;
      case 'challenge':
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.setValueAtTime(880, now + 0.09);
        gain.gain.setValueAtTime(this.volume * 0.5, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.22);
        break;
    }
  }
}

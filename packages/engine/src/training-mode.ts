import { InputBit } from '@fightcade-neo/shared';
import type { FighterDebugState, HitboxRect } from './neofighter-core.js';

export type DummyGuardMode = 'none' | 'all' | 'after-first-hit' | 'random';

export interface InputHistoryEntry {
  mask: number;
  frames: number;
  directionLabel: string;
  buttons: string[];
}

export interface TrainingConfig {
  enabled: boolean;
  showInputDisplay: boolean;
  showHitboxes: boolean;
  showFrameData: boolean;
  autoRefill: boolean;
  guardMode: DummyGuardMode;
  activeSlot: number; // 0..4 (5 slots)
  playbackMode: 'off' | 'slot' | 'random-slots';
  recordingSlot: number | null;
}

export function decodeDirectionLabel(mask: number): string {
  const up = (mask & InputBit.UP) !== 0;
  const down = (mask & InputBit.DOWN) !== 0;
  const left = (mask & InputBit.LEFT) !== 0;
  const right = (mask & InputBit.RIGHT) !== 0;

  if (up && left) return '↖';
  if (up && right) return '↗';
  if (down && left) return '↙';
  if (down && right) return '↘';
  if (up) return '↑';
  if (down) return '↓';
  if (left) return '←';
  if (right) return '→';
  return '•';
}

export function decodeButtonLabels(mask: number): string[] {
  const list: string[] = [];
  if (mask & InputBit.LP) list.push('LP');
  if (mask & InputBit.MP) list.push('MP');
  if (mask & InputBit.HP) list.push('HP');
  if (mask & InputBit.LK) list.push('LK');
  if (mask & InputBit.MK) list.push('MK');
  if (mask & InputBit.HK) list.push('HK');
  return list;
}

/**
 * Training Mode++ Controller (Stage 5):
 * - Input Display with exact frame duration
 * - 5-slot Programmable Dummy Recorder/Player (sequential or random mixups)
 * - Guard modes (none, all, after-first-hit, random)
 * - Hitbox / Hurtbox / Frame Data overlay renderer
 */
export class TrainingModeController {
  public config: TrainingConfig = {
    enabled: false,
    showInputDisplay: true,
    showHitboxes: true,
    showFrameData: true,
    autoRefill: true,
    guardMode: 'after-first-hit',
    activeSlot: 0,
    playbackMode: 'off',
    recordingSlot: null,
  };

  private readonly p1History: InputHistoryEntry[] = [];
  private readonly slots: number[][] = [[], [], [], [], []];
  private playbackCursor = 0;
  private currentPlaybackSlot = 0;
  private savedState: Uint8Array | null = null;
  private rngSeed = 42;

  public recordP1InputHistory(mask: number): void {
    const clean = mask & 0x3ff; // directions + 6 attack buttons
    const top = this.p1History[0];
    if (top && top.mask === clean) {
      top.frames = Math.min(999, top.frames + 1);
      return;
    }
    this.p1History.unshift({
      mask: clean,
      frames: 1,
      directionLabel: decodeDirectionLabel(clean),
      buttons: decodeButtonLabels(clean),
    });
    if (this.p1History.length > 18) this.p1History.pop();
  }

  public getInputHistory(): InputHistoryEntry[] {
    return this.p1History;
  }

  public startRecordingSlot(slotIndex: number): void {
    const idx = Math.max(0, Math.min(4, slotIndex));
    this.slots[idx] = [];
    this.config.activeSlot = idx;
    this.config.recordingSlot = idx;
    this.config.playbackMode = 'off';
  }

  public stopRecording(): void {
    this.config.recordingSlot = null;
  }

  public getSlotLengths(): number[] {
    return this.slots.map((s) => s.length);
  }

  public setSavedState(bytes: Uint8Array): void {
    this.savedState = new Uint8Array(bytes);
  }

  public getSavedState(): Uint8Array | null {
    return this.savedState;
  }

  private nextRand(): number {
    this.rngSeed = (Math.imul(this.rngSeed, 1664525) + 1013904223) >>> 0;
    return this.rngSeed / 4294967296;
  }

  /**
   * Computes the P2 (Dummy) input for this frame based on recording, playback, or guard mode.
   */
  public computeDummyInput(p1RawInput: number, p2State: FighterDebugState): { p1Input: number; p2Input: number } {
    // When recording a dummy slot, P1's controller drives P2 directly!
    if (this.config.recordingSlot !== null) {
      const slot = this.slots[this.config.recordingSlot];
      if (slot.length < 60 * 10) {
        slot.push(p1RawInput);
      } else {
        this.config.recordingSlot = null;
      }
      return { p1Input: 0, p2Input: p1RawInput };
    }

    // Playing back recorded dummy slot(s)
    if (this.config.playbackMode !== 'off') {
      const nonEmpty = this.slots
        .map((s, idx) => ({ idx, len: s.length }))
        .filter((x) => x.len > 0);

      if (nonEmpty.length > 0) {
        const activeList =
          this.config.playbackMode === 'slot'
            ? this.slots[this.config.activeSlot]
            : this.slots[this.currentPlaybackSlot];

        if (activeList && activeList.length > 0) {
          const out = activeList[this.playbackCursor % activeList.length];
          this.playbackCursor++;
          if (this.playbackCursor >= activeList.length) {
            this.playbackCursor = 0;
            if (this.config.playbackMode === 'random-slots') {
              const pick = nonEmpty[Math.floor(this.nextRand() * nonEmpty.length)];
              this.currentPlaybackSlot = pick.idx;
            }
          }
          return { p1Input: p1RawInput, p2Input: out };
        }
      }
    }

    // Automatic Guard Modes
    const backBit = p2State.facing === 1 ? InputBit.LEFT : InputBit.RIGHT;
    let p2Input = 0;
    if (this.config.guardMode === 'all') {
      p2Input = backBit;
    } else if (this.config.guardMode === 'after-first-hit') {
      if (p2State.action === 'hitstun' || p2State.action === 'blockstun') {
        p2Input = backBit;
      }
    } else if (this.config.guardMode === 'random') {
      if (this.nextRand() > 0.45) p2Input = backBit;
    }

    return { p1Input: p1RawInput, p2Input };
  }

  /**
   * Renders color-coded Hitboxes, Hurtboxes, Pushboxes, and Parry Windows onto an overlay Canvas.
   */
  public renderHitboxOverlay(
    overlayCanvas: HTMLCanvasElement,
    stageWidth: number,
    stageHeight: number,
    p1: FighterDebugState,
    p2: FighterDebugState
  ): void {
    if (overlayCanvas.width !== stageWidth) overlayCanvas.width = stageWidth;
    if (overlayCanvas.height !== stageHeight) overlayCanvas.height = stageHeight;
    const ctx = overlayCanvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, stageWidth, stageHeight);
    if (!this.config.showHitboxes) return;

    const drawBoxes = (boxes: HitboxRect[]) => {
      for (const b of boxes) {
        if (b.kind === 'hurtbox') {
          ctx.strokeStyle = '#22c55e';
          ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
        } else if (b.kind === 'hitbox') {
          ctx.strokeStyle = '#ef4444';
          ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
        } else if (b.kind === 'pushbox') {
          ctx.strokeStyle = '#eab308';
          ctx.fillStyle = 'rgba(234, 179, 8, 0.10)';
        } else if (b.kind === 'parry') {
          ctx.strokeStyle = '#38bdf8';
          ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
        } else {
          ctx.strokeStyle = '#a855f7';
          ctx.fillStyle = 'rgba(168, 85, 247, 0.22)';
        }
        ctx.lineWidth = 1;
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeRect(b.x, b.y, b.w, b.h);
      }
    };

    drawBoxes(p1.boxes);
    drawBoxes(p2.boxes);
  }
}

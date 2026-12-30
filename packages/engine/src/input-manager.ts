import { InputBit, type InputButtonName, type SocdMode } from '@fightcade-neo/shared';

export interface MacroBinding {
  id: string;
  label: string;
  keyCode: string;
  gamepadButton?: number;
  mask: number;
}

export interface InputProfile {
  socdMode: SocdMode;
  keyboard: Record<InputButtonName, string>;
  gamepadButtons: Partial<Record<InputButtonName, number>>;
  macros: MacroBinding[];
}

export const DEFAULT_INPUT_PROFILE: InputProfile = {
  socdMode: 'neutral',
  keyboard: {
    UP: 'KeyW',
    DOWN: 'KeyS',
    LEFT: 'KeyA',
    RIGHT: 'KeyD',
    LP: 'KeyU',
    MP: 'KeyI',
    HP: 'KeyO',
    LK: 'KeyJ',
    MK: 'KeyK',
    HK: 'KeyL',
    START: 'Enter',
    COIN: 'ShiftRight',
  },
  gamepadButtons: {
    LP: 2,     // X / Square
    MP: 3,     // Y / Triangle
    HP: 5,     // RB / R1
    LK: 0,     // A / Cross
    MK: 1,     // B / Circle
    HK: 7,     // RT / R2
    START: 9,
    COIN: 8,
  },
  macros: [
    { id: '3p', label: '3P (EX Punch)', keyCode: 'KeyP', gamepadButton: 4, mask: InputBit.LP | InputBit.MP | InputBit.HP },
    { id: '3k', label: '3K (EX Kick)', keyCode: 'Semicolon', gamepadButton: 6, mask: InputBit.LK | InputBit.MK | InputBit.HK },
    { id: 'throw', label: 'Throw (LP+LK)', keyCode: 'KeyH', mask: InputBit.LP | InputBit.LK },
    { id: 'overhead', label: 'Overhead (MP+MK)', keyCode: 'KeyN', mask: InputBit.MP | InputBit.MK },
  ],
};

const STORAGE_KEY = 'fightcade-neo-input-profile-v1';

export function loadInputProfile(gameId?: string): InputProfile {
  try {
    const raw = localStorage.getItem(gameId ? `${STORAGE_KEY}:${gameId}` : STORAGE_KEY) ?? localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<InputProfile>;
      return {
        socdMode: parsed.socdMode ?? DEFAULT_INPUT_PROFILE.socdMode,
        keyboard: { ...DEFAULT_INPUT_PROFILE.keyboard, ...parsed.keyboard },
        gamepadButtons: { ...DEFAULT_INPUT_PROFILE.gamepadButtons, ...parsed.gamepadButtons },
        macros: parsed.macros ?? DEFAULT_INPUT_PROFILE.macros,
      };
    }
  } catch {
    // ignore
  }
  return structuredClone(DEFAULT_INPUT_PROFILE);
}

export function saveInputProfile(profile: InputProfile, gameId?: string): void {
  try {
    localStorage.setItem(gameId ? `${STORAGE_KEY}:${gameId}` : STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

/**
 * Pure SOCD Cleaner for Keyboard / Hitbox players.
 */
export function applySocdCleaner(
  rawMask: number,
  mode: SocdMode,
  lastHoriz: 'left' | 'right' | null,
  lastVert: 'up' | 'down' | null
): number {
  let mask = rawMask;
  const left = (mask & InputBit.LEFT) !== 0;
  const right = (mask & InputBit.RIGHT) !== 0;
  const up = (mask & InputBit.UP) !== 0;
  const down = (mask & InputBit.DOWN) !== 0;

  if (left && right) {
    mask &= ~(InputBit.LEFT | InputBit.RIGHT);
    if (mode === 'last-input' && lastHoriz) {
      mask |= lastHoriz === 'left' ? InputBit.LEFT : InputBit.RIGHT;
    }
  }

  if (up && down) {
    mask &= ~(InputBit.UP | InputBit.DOWN);
    if (mode === 'up-priority') {
      mask |= InputBit.UP;
    } else if (mode === 'last-input' && lastVert) {
      mask |= lastVert === 'up' ? InputBit.UP : InputBit.DOWN;
    }
  }

  return mask;
}

/**
 * Synchronous 60Hz Keyboard + Gamepad API + Virtual Touch input manager.
 */
export class InputManager {
  private profile: InputProfile;
  private readonly pressedKeys = new Set<string>();
  private virtualTouchMask = 0;
  private lastHoriz: 'left' | 'right' | null = null;
  private lastVert: 'up' | 'down' | null = null;
  private activeGamepadIndex: number | null = null;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;

  constructor(profile?: InputProfile) {
    this.profile = profile ?? loadInputProfile();

    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (this.isTypingInInput(e.target)) return;
      this.pressedKeys.add(e.code);
      if (e.code === this.profile.keyboard.LEFT) this.lastHoriz = 'left';
      if (e.code === this.profile.keyboard.RIGHT) this.lastHoriz = 'right';
      if (e.code === this.profile.keyboard.UP) this.lastVert = 'up';
      if (e.code === this.profile.keyboard.DOWN) this.lastVert = 'down';
    };

    this.onKeyUpBound = (e: KeyboardEvent) => {
      this.pressedKeys.delete(e.code);
    };

    this.onBlurBound = () => {
      this.pressedKeys.clear();
    };
  }

  public attach(): void {
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
  }

  public detach(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
  }

  public setProfile(profile: InputProfile): void {
    this.profile = profile;
  }

  public setVirtualTouchMask(mask: number): void {
    this.virtualTouchMask = mask;
  }

  public getConnectedGamepads(): { index: number; id: string; buttons: number; axes: number }[] {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
    const pads = navigator.getGamepads();
    const list: { index: number; id: string; buttons: number; axes: number }[] = [];
    for (const gp of pads) {
      if (gp && gp.connected) {
        list.push({ index: gp.index, id: gp.id, buttons: gp.buttons.length, axes: gp.axes.length });
      }
    }
    return list;
  }

  public poll(): number {
    let mask = this.virtualTouchMask;

    // 1. Keyboard bindings
    for (const [btn, code] of Object.entries(this.profile.keyboard) as [InputButtonName, string][]) {
      if (this.pressedKeys.has(code)) {
        mask |= InputBit[btn];
      }
    }

    // Also allow Arrow keys as fallback directional keys
    if (this.pressedKeys.has('ArrowUp')) { mask |= InputBit.UP; this.lastVert = 'up'; }
    if (this.pressedKeys.has('ArrowDown')) { mask |= InputBit.DOWN; this.lastVert = 'down'; }
    if (this.pressedKeys.has('ArrowLeft')) { mask |= InputBit.LEFT; this.lastHoriz = 'left'; }
    if (this.pressedKeys.has('ArrowRight')) { mask |= InputBit.RIGHT; this.lastHoriz = 'right'; }

    // Keyboard macros
    for (const macro of this.profile.macros) {
      if (macro.keyCode && this.pressedKeys.has(macro.keyCode)) {
        mask |= macro.mask;
      }
    }

    // 2. Gamepad API polling
    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      const pads = navigator.getGamepads();
      const gp =
        (this.activeGamepadIndex !== null ? pads[this.activeGamepadIndex] : null) ??
        Array.from(pads).find((p) => p && p.connected) ??
        null;

      if (gp) {
        this.activeGamepadIndex = gp.index;
        // Standard D-Pad (buttons 12-15) + Left Stick (axes 0-1)
        const deadzone = 0.35;
        if (gp.buttons[12]?.pressed || (gp.axes[1] ?? 0) < -deadzone) { mask |= InputBit.UP; this.lastVert = 'up'; }
        if (gp.buttons[13]?.pressed || (gp.axes[1] ?? 0) > deadzone) { mask |= InputBit.DOWN; this.lastVert = 'down'; }
        if (gp.buttons[14]?.pressed || (gp.axes[0] ?? 0) < -deadzone) { mask |= InputBit.LEFT; this.lastHoriz = 'left'; }
        if (gp.buttons[15]?.pressed || (gp.axes[0] ?? 0) > deadzone) { mask |= InputBit.RIGHT; this.lastHoriz = 'right'; }

        for (const [btn, gpIdx] of Object.entries(this.profile.gamepadButtons) as [InputButtonName, number | undefined][]) {
          if (gpIdx !== undefined && gp.buttons[gpIdx]?.pressed) {
            mask |= InputBit[btn];
          }
        }

        for (const macro of this.profile.macros) {
          if (macro.gamepadButton !== undefined && gp.buttons[macro.gamepadButton]?.pressed) {
            mask |= macro.mask;
          }
        }
      }
    }

    // 3. Apply SOCD Cleaner
    return applySocdCleaner(mask, this.profile.socdMode, this.lastHoriz, this.lastVert);
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  }
}

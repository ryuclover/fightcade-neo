import { InputBit } from '@fightcade-neo/shared';

export interface HitboxRect {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'hurtbox' | 'hitbox' | 'pushbox' | 'throwbox' | 'parry';
}

export interface FighterDebugState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  stun: number;
  maxStun: number;
  superMeter: number;
  maxSuper: number;
  action: 'idle' | 'walk' | 'crouch' | 'jump' | 'attack' | 'hitstun' | 'blockstun' | 'parry' | 'ko';
  moveName: string;
  actionFrame: number;
  totalMoveFrames: number;
  frameAdvantage: number;
  comboCount: number;
  comboDamage: number;
  parryWindowFrames: number;
  boxes: HitboxRect[];
}

export interface NeoFighterSnapshot {
  frame: number;
  timerFrames: number;
  round: number;
  p1Wins: number;
  p2Wins: number;
  p1: FighterState;
  p2: FighterState;
  projectiles: Projectile[];
  hitstop: number;
  lastEvent: string;
}

interface MoveDef {
  name: string;
  startup: number;
  active: number;
  recovery: number;
  damage: number;
  stun: number;
  hitstun: number;
  blockstun: number;
  pushback: number;
  rangeX: number;
  rangeY: number;
  offsetY: number;
  isLow?: boolean;
  isOverhead?: boolean;
  isSuper?: boolean;
  spawnsProjectile?: boolean;
}

interface FighterState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  stun: number;
  superMeter: number;
  action: FighterDebugState['action'];
  moveKey: string | null;
  actionFrame: number;
  stunFrames: number;
  moveHasHit: boolean;
  prevInput: number;
  parryTimer: number;
  parryCooldown: number;
  comboCount: number;
  comboDamage: number;
  frameAdvantage: number;
}

interface Projectile {
  owner: 1 | 2;
  x: number;
  y: number;
  vx: number;
  life: number;
}

const STAGE_W = 384;
const STAGE_H = 224;
const FLOOR_Y = 196;
const GRAVITY = 0.62;
const MAX_HP = 1000;
const MAX_STUN = 640;
const MAX_SUPER = 1000;

const MOVES: Record<string, MoveDef> = {
  LP: { name: 'Jab (LP)', startup: 3, active: 3, recovery: 6, damage: 45, stun: 35, hitstun: 11, blockstun: 9, pushback: 10, rangeX: 34, rangeY: 16, offsetY: -46 },
  MP: { name: 'Strong (MP)', startup: 5, active: 4, recovery: 10, damage: 85, stun: 70, hitstun: 16, blockstun: 12, pushback: 16, rangeX: 44, rangeY: 18, offsetY: -44 },
  HP: { name: 'Fierce (HP)', startup: 8, active: 4, recovery: 16, damage: 135, stun: 120, hitstun: 21, blockstun: 15, pushback: 24, rangeX: 52, rangeY: 22, offsetY: -46 },
  LK: { name: 'Short (LK)', startup: 4, active: 3, recovery: 7, damage: 50, stun: 40, hitstun: 12, blockstun: 9, pushback: 12, rangeX: 40, rangeY: 14, offsetY: -14, isLow: true },
  MK: { name: 'Cr.MK (3S)', startup: 6, active: 4, recovery: 12, damage: 90, stun: 75, hitstun: 17, blockstun: 13, pushback: 18, rangeX: 54, rangeY: 16, offsetY: -12, isLow: true },
  HK: { name: 'Roundhouse (HK)', startup: 9, active: 5, recovery: 18, damage: 145, stun: 135, hitstun: 22, blockstun: 15, pushback: 28, rangeX: 58, rangeY: 22, offsetY: -38 },
  OVERHEAD: { name: 'Universal Overhead', startup: 14, active: 4, recovery: 12, damage: 75, stun: 65, hitstun: 16, blockstun: 12, pushback: 14, rangeX: 44, rangeY: 24, offsetY: -48, isOverhead: true },
  HADOU: { name: 'Hadouken (3P)', startup: 11, active: 2, recovery: 24, damage: 80, stun: 60, hitstun: 16, blockstun: 14, pushback: 16, rangeX: 28, rangeY: 20, offsetY: -42, spawnsProjectile: true },
  SUPER: { name: 'Super Art (3K)', startup: 5, active: 8, recovery: 22, damage: 260, stun: 180, hitstun: 30, blockstun: 16, pushback: 36, rangeX: 74, rangeY: 36, offsetY: -48, isSuper: true },
};

function createFighter(x: number, facing: 1 | -1): FighterState {
  return {
    x,
    y: FLOOR_Y,
    vx: 0,
    vy: 0,
    facing,
    hp: MAX_HP,
    stun: 0,
    superMeter: 300,
    action: 'idle',
    moveKey: null,
    actionFrame: 0,
    stunFrames: 0,
    moveHasHit: false,
    prevInput: 0,
    parryTimer: 0,
    parryCooldown: 0,
    comboCount: 0,
    comboDamage: 0,
    frameAdvantage: 0,
  };
}

function rectsOverlap(a: HitboxRect, b: HitboxRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * 100% Deterministic 60 FPS 2-Player Fighting Game Engine inspired by Street Fighter III: 3rd Strike.
 * Supports Parry, Universal Overhead, Hadouken, Super Art, Stun, Hitboxes/Hurtboxes, Frame Data,
 * Instant Save/Load States (serialize/unserialize), Rollback Netcode, Training Mode++, and Replay Takeover.
 */
export class NeoFighterCore {
  public readonly width = STAGE_W;
  public readonly height = STAGE_H;

  private state: NeoFighterSnapshot;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  public onAudioEvent?: (event: 'hit' | 'block' | 'parry' | 'super' | 'ko' | 'hadou') => void;

  constructor() {
    this.state = this.createInitialState();
  }

  private createInitialState(): NeoFighterSnapshot {
    return {
      frame: 0,
      timerFrames: 99 * 60,
      round: 1,
      p1Wins: 0,
      p2Wins: 0,
      p1: createFighter(110, 1),
      p2: createFighter(274, -1),
      projectiles: [],
      hitstop: 0,
      lastEvent: 'ROUND 1 — FIGHT!',
    };
  }

  public attachCanvas(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.canvas.width = STAGE_W;
    this.canvas.height = STAGE_H;
    this.ctx = canvas.getContext('2d');
  }

  public reset(): void {
    this.state = this.createInitialState();
    this.render();
  }

  public resetPositions(preset: 'left' | 'center' | 'right'): void {
    const p1x = preset === 'left' ? 48 : preset === 'right' ? 286 : 124;
    const p2x = preset === 'left' ? 96 : preset === 'right' ? 336 : 260;
    this.state.p1 = { ...createFighter(p1x, 1), superMeter: this.state.p1.superMeter };
    this.state.p2 = { ...createFighter(p2x, -1), superMeter: this.state.p2.superMeter };
    this.state.projectiles = [];
    this.state.hitstop = 0;
  }

  public refillTrainingMeters(): void {
    if (this.state.p1.action !== 'hitstun') this.state.p1.hp = MAX_HP;
    if (this.state.p2.action !== 'hitstun') this.state.p2.hp = MAX_HP;
    this.state.p1.stun = 0;
    this.state.p2.stun = 0;
    this.state.p1.superMeter = MAX_SUPER;
    this.state.p2.superMeter = MAX_SUPER;
    this.state.timerFrames = 99 * 60;
  }

  public serialize(): Uint8Array {
    const json = JSON.stringify(this.state);
    return new TextEncoder().encode(json);
  }

  public unserialize(buf: Uint8Array): void {
    const json = new TextDecoder().decode(buf);
    this.state = JSON.parse(json) as NeoFighterSnapshot;
  }

  public checksum(): number {
    const s = this.state;
    let h = 2166136261;
    const mix = (n: number) => {
      h ^= Math.round(n * 100) | 0;
      h = Math.imul(h, 16777619);
    };
    mix(s.frame);
    mix(s.p1.x); mix(s.p1.y); mix(s.p1.hp); mix(s.p1.actionFrame);
    mix(s.p2.x); mix(s.p2.y); mix(s.p2.hp); mix(s.p2.actionFrame);
    mix(s.projectiles.length);
    return h >>> 0;
  }

  public getSnapshot(): NeoFighterSnapshot {
    return this.state;
  }

  public getDebugState(): { p1: FighterDebugState; p2: FighterDebugState; frame: number; lastEvent: string } {
    return {
      frame: this.state.frame,
      lastEvent: this.state.lastEvent,
      p1: this.buildDebugFighter(this.state.p1),
      p2: this.buildDebugFighter(this.state.p2),
    };
  }

  private buildDebugFighter(f: FighterState): FighterDebugState {
    const move = f.moveKey ? MOVES[f.moveKey] : null;
    const boxes = this.getFighterBoxes(f);
    return {
      x: f.x,
      y: f.y,
      vx: f.vx,
      vy: f.vy,
      facing: f.facing,
      hp: f.hp,
      maxHp: MAX_HP,
      stun: f.stun,
      maxStun: MAX_STUN,
      superMeter: f.superMeter,
      maxSuper: MAX_SUPER,
      action: f.action,
      moveName: move?.name ?? f.action.toUpperCase(),
      actionFrame: f.actionFrame,
      totalMoveFrames: move ? move.startup + move.active + move.recovery : 0,
      frameAdvantage: f.frameAdvantage,
      comboCount: f.comboCount,
      comboDamage: f.comboDamage,
      parryWindowFrames: f.parryTimer,
      boxes,
    };
  }

  private getFighterBoxes(f: FighterState): HitboxRect[] {
    const boxes: HitboxRect[] = [];
    const crouching = f.action === 'crouch';
    const h = crouching ? 42 : 64;
    // Pushbox
    boxes.push({ x: f.x - 14, y: f.y - h + 8, w: 28, h: h - 8, kind: 'pushbox' });
    // Hurtbox
    boxes.push({ x: f.x - 18, y: f.y - h, w: 36, h, kind: 'hurtbox' });

    // Parry visual box
    if (f.parryTimer > 0) {
      boxes.push({ x: f.x - 22, y: f.y - h - 4, w: 44, h: h + 8, kind: 'parry' });
    }

    // Active attack hitbox
    if (f.action === 'attack' && f.moveKey) {
      const m = MOVES[f.moveKey];
      if (m && f.actionFrame >= m.startup && f.actionFrame < m.startup + m.active) {
        const hx = f.facing === 1 ? f.x + 8 : f.x - 8 - m.rangeX;
        boxes.push({
          x: hx,
          y: f.y + m.offsetY,
          w: m.rangeX,
          h: m.rangeY,
          kind: 'hitbox',
        });
      }
    }
    return boxes;
  }

  public step(p1Input: number, p2Input: number, render = true): void {
    const s = this.state;
    s.frame++;

    if (s.hitstop > 0) {
      s.hitstop--;
      if (render) this.render();
      return;
    }

    if (s.timerFrames > 0 && s.p1.hp > 0 && s.p2.hp > 0) {
      s.timerFrames--;
    }

    // Auto facing when grounded & neutral
    if (s.p1.y >= FLOOR_Y && (s.p1.action === 'idle' || s.p1.action === 'walk' || s.p1.action === 'crouch')) {
      s.p1.facing = s.p1.x <= s.p2.x ? 1 : -1;
    }
    if (s.p2.y >= FLOOR_Y && (s.p2.action === 'idle' || s.p2.action === 'walk' || s.p2.action === 'crouch')) {
      s.p2.facing = s.p2.x >= s.p1.x ? -1 : 1;
    }

    this.updateFighter(s.p1, p1Input, 1);
    this.updateFighter(s.p2, p2Input, 2);

    // Pushbox collision resolution
    const dx = s.p2.x - s.p1.x;
    const minSep = 28;
    if (Math.abs(dx) < minSep && Math.abs(s.p1.y - s.p2.y) < 48) {
      const push = (minSep - Math.abs(dx)) / 2;
      if (dx >= 0) {
        s.p1.x -= push;
        s.p2.x += push;
      } else {
        s.p1.x += push;
        s.p2.x -= push;
      }
    }

    // Stage bounds
    s.p1.x = Math.max(24, Math.min(STAGE_W - 24, s.p1.x));
    s.p2.x = Math.max(24, Math.min(STAGE_W - 24, s.p2.x));

    // Melee hit checks
    this.resolveMeleeHit(s.p1, s.p2, p2Input, render);
    this.resolveMeleeHit(s.p2, s.p1, p1Input, render);

    // Update projectiles
    this.updateProjectiles(p1Input, p2Input, render);

    // Stun decay
    if (s.p1.stun > 0 && s.p1.action !== 'hitstun') s.p1.stun = Math.max(0, s.p1.stun - 0.8);
    if (s.p2.stun > 0 && s.p2.action !== 'hitstun') s.p2.stun = Math.max(0, s.p2.stun - 0.8);

    // Round KO check
    if (s.p1.hp <= 0 || s.p2.hp <= 0) {
      if (s.p1.hp <= 0 && s.p1.action !== 'ko') {
        s.p1.action = 'ko';
        s.p2Wins++;
        s.lastEvent = 'K.O.! P2 WINS ROUND';
        if (render) this.onAudioEvent?.('ko');
      }
      if (s.p2.hp <= 0 && s.p2.action !== 'ko') {
        s.p2.action = 'ko';
        s.p1Wins++;
        s.lastEvent = 'K.O.! P1 WINS ROUND';
        if (render) this.onAudioEvent?.('ko');
      }
    }

    s.p1.prevInput = p1Input;
    s.p2.prevInput = p2Input;

    if (render) this.render();
  }

  private updateFighter(f: FighterState, input: number, owner: 1 | 2): void {
    const justPressed = input & ~f.prevInput;

    if (f.parryTimer > 0) f.parryTimer--;
    if (f.parryCooldown > 0) f.parryCooldown--;

    // 3rd Strike-style forward tap Parry (10-frame window)
    const forwardBit = f.facing === 1 ? InputBit.RIGHT : InputBit.LEFT;
    if ((justPressed & forwardBit) && f.parryCooldown === 0 && (f.action === 'idle' || f.action === 'walk' || f.action === 'jump')) {
      f.parryTimer = 10;
      f.parryCooldown = 18;
    }

    if (f.action === 'ko') {
      f.vx *= 0.85;
      f.x += f.vx;
      return;
    }

    if (f.action === 'hitstun' || f.action === 'blockstun' || f.action === 'parry') {
      f.stunFrames--;
      f.vx *= 0.82;
      f.x += f.vx;
      if (f.y < FLOOR_Y || f.vy < 0) {
        f.vy += GRAVITY;
        f.y = Math.min(FLOOR_Y, f.y + f.vy);
      }
      if (f.stunFrames <= 0) {
        f.action = f.y < FLOOR_Y ? 'jump' : 'idle';
        f.comboCount = 0;
        f.comboDamage = 0;
      }
      return;
    }

    if (f.action === 'attack' && f.moveKey) {
      const m = MOVES[f.moveKey];
      f.actionFrame++;
      if (m.spawnsProjectile && f.actionFrame === m.startup) {
        this.state.projectiles.push({
          owner,
          x: f.x + f.facing * 26,
          y: f.y - 38,
          vx: f.facing * 4.2,
          life: 110,
        });
        this.onAudioEvent?.('hadou');
      }
      if (f.y < FLOOR_Y || f.vy < 0) {
        f.vy += GRAVITY;
        f.y = Math.min(FLOOR_Y, f.y + f.vy);
        f.x += f.vx;
      }
      if (f.actionFrame >= m.startup + m.active + m.recovery) {
        f.action = f.y < FLOOR_Y ? 'jump' : 'idle';
        f.moveKey = null;
        f.actionFrame = 0;
      }
      return;
    }

    // Trigger attacks
    const threeP = (input & (InputBit.LP | InputBit.MP | InputBit.HP)) === (InputBit.LP | InputBit.MP | InputBit.HP);
    const threeK = (input & (InputBit.LK | InputBit.MK | InputBit.HK)) === (InputBit.LK | InputBit.MK | InputBit.HK);
    const overhead = (justPressed & InputBit.MP) && (input & InputBit.MK);

    let chosenMove: string | null = null;
    if (threeK && (justPressed & (InputBit.LK | InputBit.MK | InputBit.HK)) && f.superMeter >= 500) {
      chosenMove = 'SUPER';
      f.superMeter -= 500;
      this.state.hitstop = 10;
      this.state.lastEvent = `P${owner} SUPER ART!`;
      this.onAudioEvent?.('super');
    } else if (threeP && (justPressed & (InputBit.LP | InputBit.MP | InputBit.HP))) {
      chosenMove = 'HADOU';
    } else if (overhead) {
      chosenMove = 'OVERHEAD';
    } else if (justPressed & InputBit.HP) chosenMove = 'HP';
    else if (justPressed & InputBit.HK) chosenMove = 'HK';
    else if (justPressed & InputBit.MP) chosenMove = 'MP';
    else if (justPressed & InputBit.MK) chosenMove = 'MK';
    else if (justPressed & InputBit.LP) chosenMove = 'LP';
    else if (justPressed & InputBit.LK) chosenMove = 'LK';

    if (chosenMove) {
      f.action = 'attack';
      f.moveKey = chosenMove;
      f.actionFrame = 0;
      f.moveHasHit = false;
      f.vx = f.y < FLOOR_Y ? f.vx : 0;
      return;
    }

    // Movement & Jump
    const left = (input & InputBit.LEFT) !== 0;
    const right = (input & InputBit.RIGHT) !== 0;
    const down = (input & InputBit.DOWN) !== 0;
    const up = (input & InputBit.UP) !== 0;

    if (f.y < FLOOR_Y) {
      f.vy += GRAVITY;
      f.y += f.vy;
      f.x += f.vx;
      if (f.y >= FLOOR_Y) {
        f.y = FLOOR_Y;
        f.vy = 0;
        f.vx = 0;
        f.action = 'idle';
      }
      return;
    }

    if (up) {
      f.vy = -10.8;
      f.vx = right ? 3.2 : left ? -3.2 : 0;
      f.action = 'jump';
      return;
    }

    if (down) {
      f.vx = 0;
      f.action = 'crouch';
      return;
    }

    if (right) {
      f.vx = f.facing === 1 ? 3.1 : 2.3;
      f.x += f.vx;
      f.action = 'walk';
    } else if (left) {
      f.vx = f.facing === -1 ? -3.1 : -2.3;
      f.x += f.vx;
      f.action = 'walk';
    } else {
      f.vx = 0;
      f.action = 'idle';
    }
  }

  private resolveMeleeHit(attacker: FighterState, defender: FighterState, defInput: number, render: boolean): void {
    if (attacker.action !== 'attack' || !attacker.moveKey || attacker.moveHasHit) return;
    const m = MOVES[attacker.moveKey];
    if (!m || m.spawnsProjectile) return;

    const atkBoxes = this.getFighterBoxes(attacker).filter((b) => b.kind === 'hitbox');
    const defBoxes = this.getFighterBoxes(defender).filter((b) => b.kind === 'hurtbox');
    if (atkBoxes.length === 0 || defBoxes.length === 0) return;

    if (!rectsOverlap(atkBoxes[0], defBoxes[0])) return;

    attacker.moveHasHit = true;
    this.applyHit(attacker, defender, m, defInput, render);
  }

  private applyHit(
    attacker: FighterState,
    defender: FighterState,
    m: MoveDef,
    defInput: number,
    render: boolean
  ): void {
    const remainingRecovery = Math.max(0, m.startup + m.active + m.recovery - attacker.actionFrame);

    // 1. Check 3rd Strike Parry!
    if (defender.parryTimer > 0) {
      defender.action = 'parry';
      defender.stunFrames = 6;
      defender.parryTimer = 0;
      defender.superMeter = Math.min(MAX_SUPER, defender.superMeter + 120);
      this.state.hitstop = 9;
      attacker.frameAdvantage = 6 - remainingRecovery;
      defender.frameAdvantage = remainingRecovery - 6;
      this.state.lastEvent = `PARRY! (+${defender.frameAdvantage}F)`;
      if (render) this.onAudioEvent?.('parry');
      return;
    }

    // 2. Check Guard (holding back relative to facing)
    const holdingBack =
      (defender.facing === 1 && (defInput & InputBit.LEFT) !== 0) ||
      (defender.facing === -1 && (defInput & InputBit.RIGHT) !== 0);
    const holdingDown = (defInput & InputBit.DOWN) !== 0;

    const canBlock =
      holdingBack &&
      (defender.action === 'idle' || defender.action === 'walk' || defender.action === 'crouch' || defender.action === 'blockstun') &&
      !(m.isLow && !holdingDown) &&
      !(m.isOverhead && holdingDown);

    if (canBlock) {
      defender.action = 'blockstun';
      defender.stunFrames = m.blockstun;
      defender.vx = attacker.facing * (m.pushback * 0.25);
      if (m.isSuper) defender.hp = Math.max(1, defender.hp - Math.round(m.damage * 0.12));
      attacker.superMeter = Math.min(MAX_SUPER, attacker.superMeter + 35);
      defender.superMeter = Math.min(MAX_SUPER, defender.superMeter + 25);
      this.state.hitstop = 5;
      attacker.frameAdvantage = m.blockstun - remainingRecovery;
      defender.frameAdvantage = remainingRecovery - m.blockstun;
      this.state.lastEvent = `BLOCKED (${attacker.frameAdvantage >= 0 ? '+' : ''}${attacker.frameAdvantage}F)`;
      if (render) this.onAudioEvent?.('block');
      return;
    }

    // 3. Clean Hit!
    const wasInHitstun = defender.action === 'hitstun';
    defender.comboCount = wasInHitstun ? defender.comboCount + 1 : 1;
    const scaling = Math.max(0.4, 1 - (defender.comboCount - 1) * 0.12);
    const dmg = Math.round(m.damage * scaling);

    defender.hp = Math.max(0, defender.hp - dmg);
    defender.stun = Math.min(MAX_STUN, defender.stun + m.stun);
    defender.comboDamage = wasInHitstun ? defender.comboDamage + dmg : dmg;
    defender.action = 'hitstun';
    defender.stunFrames = m.hitstun;
    defender.vx = attacker.facing * (m.pushback * 0.32);

    attacker.superMeter = Math.min(MAX_SUPER, attacker.superMeter + 75);
    defender.superMeter = Math.min(MAX_SUPER, defender.superMeter + 45);
    this.state.hitstop = m.isSuper ? 10 : 6;
    attacker.frameAdvantage = m.hitstun - remainingRecovery;
    defender.frameAdvantage = remainingRecovery - m.hitstun;
    this.state.lastEvent =
      defender.comboCount > 1
        ? `${defender.comboCount} HIT COMBO! (${defender.comboDamage} DMG)`
        : `${m.name} HIT! (${attacker.frameAdvantage >= 0 ? '+' : ''}${attacker.frameAdvantage}F)`;
    if (render) this.onAudioEvent?.('hit');
  }

  private updateProjectiles(p1Input: number, p2Input: number, render: boolean): void {
    const remaining: Projectile[] = [];
    for (const p of this.state.projectiles) {
      p.x += p.vx;
      p.life--;
      if (p.life <= 0 || p.x < -20 || p.x > STAGE_W + 20) continue;

      const target = p.owner === 1 ? this.state.p2 : this.state.p1;
      const attacker = p.owner === 1 ? this.state.p1 : this.state.p2;
      const defInput = p.owner === 1 ? p2Input : p1Input;

      const projBox: HitboxRect = { x: p.x - 10, y: p.y - 10, w: 20, h: 20, kind: 'hitbox' };
      const hurt = this.getFighterBoxes(target).find((b) => b.kind === 'hurtbox')!;
      if (rectsOverlap(projBox, hurt)) {
        this.applyHit(attacker, target, MOVES.HADOU, defInput, render);
        continue;
      }
      remaining.push(p);
    }
    this.state.projectiles = remaining;
  }

  public render(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const s = this.state;

    // Arcade stage background (3rd Strike inspired urban sunset / subway palette)
    const grad = ctx.createLinearGradient(0, 0, 0, STAGE_H);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.55, '#1e1b4b');
    grad.addColorStop(0.84, '#312e81');
    grad.addColorStop(1, '#111827');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    // Subtle city skyline & arcade floor grid
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    for (let x = 0; x < STAGE_W; x += 32) {
      ctx.fillRect(x, 60 + ((x * 13) % 45), 22, 136);
    }
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, FLOOR_Y, STAGE_W, STAGE_H - FLOOR_Y);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, FLOOR_Y);
    ctx.lineTo(STAGE_W, FLOOR_Y);
    ctx.stroke();

    // Fighters
    this.drawFighter(ctx, s.p1, '#f97316', '#fed7aa', 'P1');
    this.drawFighter(ctx, s.p2, '#22d3ee', '#cffafe', 'P2');

    // Projectiles
    for (const p of s.projectiles) {
      ctx.fillStyle = p.owner === 1 ? '#fb923c' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // HUD: HP Bars, Timer, Super Meters
    this.drawHud(ctx);
  }

  private drawFighter(ctx: CanvasRenderingContext2D, f: FighterState, primary: string, accent: string, label: string): void {
    const crouching = f.action === 'crouch';
    const h = crouching ? 42 : 64;
    const w = 26;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(f.x, FLOOR_Y + 3, 18, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Parry flash aura
    if (f.action === 'parry' || f.parryTimer > 0) {
      ctx.strokeStyle = f.action === 'parry' ? '#60a5fa' : 'rgba(96,165,250,0.45)';
      ctx.lineWidth = f.action === 'parry' ? 3 : 1.5;
      ctx.strokeRect(f.x - 19, f.y - h - 3, 38, h + 6);
    }

    // Torso / gi
    ctx.fillStyle = f.action === 'hitstun' ? '#ef4444' : f.action === 'blockstun' ? '#60a5fa' : primary;
    ctx.fillRect(f.x - w / 2, f.y - h + 16, w, h - 16);

    // Head + headband
    ctx.fillStyle = accent;
    ctx.fillRect(f.x - 8, f.y - h, 16, 15);
    ctx.fillStyle = primary;
    ctx.fillRect(f.x - 9, f.y - h + 3, 18, 4);

    // Active limb strike visual
    if (f.action === 'attack' && f.moveKey) {
      const m = MOVES[f.moveKey];
      if (m && f.actionFrame >= m.startup && f.actionFrame < m.startup + m.active) {
        ctx.fillStyle = m.isSuper ? '#fde047' : '#ffffff';
        const hx = f.facing === 1 ? f.x + 8 : f.x - 8 - m.rangeX;
        ctx.fillRect(hx, f.y + m.offsetY, m.rangeX, m.rangeY);
      }
    }

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, f.x, f.y - h - 6);
  }

  private drawHud(ctx: CanvasRenderingContext2D): void {
    const s = this.state;
    const barW = 148;

    // P1 HP (fills from center leftwards)
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(14, 12, barW, 12);
    const p1Fill = (s.p1.hp / MAX_HP) * barW;
    ctx.fillStyle = s.p1.hp < 250 ? '#ef4444' : '#f59e0b';
    ctx.fillRect(14 + (barW - p1Fill), 12, p1Fill, 12);

    // P2 HP
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(STAGE_W - 14 - barW, 12, barW, 12);
    const p2Fill = (s.p2.hp / MAX_HP) * barW;
    ctx.fillStyle = s.p2.hp < 250 ? '#ef4444' : '#22d3ee';
    ctx.fillRect(STAGE_W - 14 - barW, 12, p2Fill, 12);

    // Timer
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.ceil(s.timerFrames / 60)).padStart(2, '0'), STAGE_W / 2, 23);

    // Super Bars
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(14, STAGE_H - 14, 110, 7);
    ctx.fillStyle = s.p1.superMeter >= 500 ? '#facc15' : '#38bdf8';
    ctx.fillRect(14, STAGE_H - 14, (s.p1.superMeter / MAX_SUPER) * 110, 7);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(STAGE_W - 124, STAGE_H - 14, 110, 7);
    ctx.fillStyle = s.p2.superMeter >= 500 ? '#facc15' : '#38bdf8';
    ctx.fillRect(STAGE_W - 124, STAGE_H - 14, (s.p2.superMeter / MAX_SUPER) * 110, 7);

    // Event banner
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = 'bold 9px monospace';
    ctx.fillText(s.lastEvent, STAGE_W / 2, 36);
  }
}

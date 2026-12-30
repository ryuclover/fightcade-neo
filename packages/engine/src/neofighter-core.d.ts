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
/**
 * 100% Deterministic 60 FPS 2-Player Fighting Game Engine inspired by Street Fighter III: 3rd Strike.
 * Supports Parry, Universal Overhead, Hadouken, Super Art, Stun, Hitboxes/Hurtboxes, Frame Data,
 * Instant Save/Load States (serialize/unserialize), Rollback Netcode, Training Mode++, and Replay Takeover.
 */
export declare class NeoFighterCore {
    readonly width = 384;
    readonly height = 224;
    private state;
    private canvas;
    private ctx;
    onAudioEvent?: (event: 'hit' | 'block' | 'parry' | 'super' | 'ko' | 'hadou') => void;
    constructor();
    private createInitialState;
    attachCanvas(canvas: HTMLCanvasElement): void;
    reset(): void;
    resetPositions(preset: 'left' | 'center' | 'right'): void;
    refillTrainingMeters(): void;
    serialize(): Uint8Array;
    unserialize(buf: Uint8Array): void;
    checksum(): number;
    getSnapshot(): NeoFighterSnapshot;
    getDebugState(): {
        p1: FighterDebugState;
        p2: FighterDebugState;
        frame: number;
        lastEvent: string;
    };
    private buildDebugFighter;
    private getFighterBoxes;
    step(p1Input: number, p2Input: number, render?: boolean): void;
    private updateFighter;
    private resolveMeleeHit;
    private applyHit;
    private updateProjectiles;
    render(): void;
    private drawFighter;
    private drawHud;
}
export {};
//# sourceMappingURL=neofighter-core.d.ts.map
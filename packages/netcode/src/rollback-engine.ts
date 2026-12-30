import { PacketType, fnv1a32, type InputPacket, type SyncSnapshotPacket } from './protocol.js';

export interface RollbackSimulation {
  /** Advance simulation by 1 frame. When render=false, skip video/audio output (fast-forward). */
  step(p1Input: number, p2Input: number, render: boolean): void;
  /** Serialize deterministic simulation state into a byte buffer. */
  serialize(): Uint8Array;
  /** Restore deterministic simulation state from a byte buffer. */
  unserialize(state: Uint8Array): void;
  /** Optional fast state checksum; falls back to FNV-1a over serialize(). */
  checksum?(): number;
}

export interface RollbackConfig {
  localPlayer: 1 | 2;
  /** Local input delay in frames (0..6). */
  inputDelay: number;
  /** Maximum rollback depth in frames (default 8). */
  maxRollbackFrames: number;
  /** Number of redundant past frames packed in each input packet. */
  redundancyFrames: number;
  /** Interval in frames for anti-desync checksum verification. */
  checksumInterval: number;
}

export interface RollbackMetrics {
  currentFrame: number;
  confirmedFrame: number;
  lastRollbackFrames: number;
  maxRollbackSeen: number;
  totalRollbacks: number;
  frameAdvantage: number;
  desyncDetected: boolean;
  desyncFrame: number | null;
  recommendedSkipFrame: boolean;
}

export interface SaveStateBenchmark {
  stateSizeBytes: number;
  avgSerializeMs: number;
  p99SerializeMs: number;
  avgUnserializeMs: number;
  avgStepMs: number;
  recommendedMaxRollback: number;
}

interface StateSlot {
  frame: number;
  length: number;
  buffer: Uint8Array;
}

const INPUT_RING_SIZE = 256;

export class RollbackEngine {
  private readonly sim: RollbackSimulation;
  private config: RollbackConfig;

  private currentFrame = 0;
  private confirmedFrame = -1;
  private remoteHighestFrame = -1;

  private readonly localInputs = new Uint16Array(INPUT_RING_SIZE);
  private readonly localInputFrames = new Int32Array(INPUT_RING_SIZE).fill(-1);

  private readonly remoteInputs = new Uint16Array(INPUT_RING_SIZE);
  private readonly remoteInputFrames = new Int32Array(INPUT_RING_SIZE).fill(-1);

  private readonly predictedRemoteInputs = new Uint16Array(INPUT_RING_SIZE);
  private readonly predictedRemoteFrames = new Int32Array(INPUT_RING_SIZE).fill(-1);

  private lastConfirmedRemoteInput = 0;

  // Pre-allocated Save State Ring Buffer to eliminate GC spikes
  private readonly stateRing: StateSlot[];
  private readonly stateRingSize: number;

  // Anti-desync checksum history
  private readonly localChecksums = new Map<number, number>();
  private readonly remoteChecksums = new Map<number, number>();

  private lastRollbackFrames = 0;
  private maxRollbackSeen = 0;
  private totalRollbacks = 0;
  private frameAdvantage = 0;
  private desyncDetected = false;
  private desyncFrame: number | null = null;

  constructor(sim: RollbackSimulation, partialConfig?: Partial<RollbackConfig>) {
    this.sim = sim;
    this.config = {
      localPlayer: partialConfig?.localPlayer ?? 1,
      inputDelay: partialConfig?.inputDelay ?? 2,
      maxRollbackFrames: partialConfig?.maxRollbackFrames ?? 8,
      redundancyFrames: partialConfig?.redundancyFrames ?? 8,
      checksumInterval: partialConfig?.checksumInterval ?? 60,
    };

    this.stateRingSize = Math.max(12, this.config.maxRollbackFrames + 4);
    this.stateRing = Array.from({ length: this.stateRingSize }, () => ({
      frame: -1,
      length: 0,
      buffer: new Uint8Array(0),
    }));

    // Seed initial delay frames with neutral input (0)
    for (let f = 0; f < this.config.inputDelay; f++) {
      this.setLocalInput(f, 0);
      this.setRemoteInput(f, 0);
    }
    this.confirmedFrame = this.config.inputDelay - 1;
  }

  public setInputDelay(delay: number): void {
    this.config.inputDelay = Math.max(0, Math.min(6, Math.round(delay)));
  }

  public getInputDelay(): number {
    return this.config.inputDelay;
  }

  public static computeAutoDelay(rttMs: number): number {
    const oneWayFrames = rttMs / 2 / 16.6667;
    if (oneWayFrames <= 1.5) return 0;
    if (oneWayFrames <= 3) return 1;
    if (oneWayFrames <= 5) return 2;
    if (oneWayFrames <= 7) return 3;
    return Math.min(6, Math.ceil(oneWayFrames - 4));
  }

  private saveStateAt(frame: number): void {
    const raw = this.sim.serialize();
    const slot = this.stateRing[frame % this.stateRingSize];
    if (slot.buffer.byteLength < raw.byteLength) {
      slot.buffer = new Uint8Array(raw.byteLength);
    }
    slot.buffer.set(raw, 0);
    slot.length = raw.byteLength;
    slot.frame = frame;
  }

  private loadStateAt(frame: number): boolean {
    const slot = this.stateRing[frame % this.stateRingSize];
    if (slot.frame !== frame || slot.length === 0) return false;
    this.sim.unserialize(slot.buffer.subarray(0, slot.length));
    return true;
  }

  private setLocalInput(frame: number, input: number): void {
    const idx = frame & (INPUT_RING_SIZE - 1);
    this.localInputs[idx] = input & 0xffff;
    this.localInputFrames[idx] = frame;
  }

  private getLocalInput(frame: number): number {
    const idx = frame & (INPUT_RING_SIZE - 1);
    return this.localInputFrames[idx] === frame ? this.localInputs[idx] : 0;
  }

  private setRemoteInput(frame: number, input: number): void {
    const idx = frame & (INPUT_RING_SIZE - 1);
    this.remoteInputs[idx] = input & 0xffff;
    this.remoteInputFrames[idx] = frame;
  }

  private hasRemoteInput(frame: number): boolean {
    const idx = frame & (INPUT_RING_SIZE - 1);
    return this.remoteInputFrames[idx] === frame;
  }

  private getRemoteInput(frame: number): number {
    const idx = frame & (INPUT_RING_SIZE - 1);
    return this.remoteInputFrames[idx] === frame ? this.remoteInputs[idx] : this.lastConfirmedRemoteInput;
  }

  private setPredictedRemoteInput(frame: number, input: number): void {
    const idx = frame & (INPUT_RING_SIZE - 1);
    this.predictedRemoteInputs[idx] = input & 0xffff;
    this.predictedRemoteFrames[idx] = frame;
  }

  private getPredictedRemoteInput(frame: number): number | null {
    const idx = frame & (INPUT_RING_SIZE - 1);
    return this.predictedRemoteFrames[idx] === frame ? this.predictedRemoteInputs[idx] : null;
  }

  private computeChecksum(): number {
    if (this.sim.checksum) return this.sim.checksum() >>> 0;
    return fnv1a32(this.sim.serialize());
  }

  /**
   * Process an incoming remote input packet.
   * Performs rollback + fast-forward immediately if any predicted frame diverged.
   */
  public onRemotePacket(packet: InputPacket): void {
    const startFrame = packet.frame - packet.inputs.length + 1;
    let earliestMisprediction = Number.MAX_SAFE_INTEGER;

    for (let i = 0; i < packet.inputs.length; i++) {
      const f = startFrame + i;
      if (f < 0) continue;
      const incoming = packet.inputs[i] & 0xffff;

      if (!this.hasRemoteInput(f)) {
        this.setRemoteInput(f, incoming);
        if (f > this.remoteHighestFrame) {
          this.remoteHighestFrame = f;
        }
        const predicted = this.getPredictedRemoteInput(f);
        if (predicted !== null && predicted !== incoming && f < this.currentFrame) {
          if (f < earliestMisprediction) earliestMisprediction = f;
        }
      }
    }

    // Advance confirmed frame contiguously
    while (this.hasRemoteInput(this.confirmedFrame + 1)) {
      this.confirmedFrame++;
      this.lastConfirmedRemoteInput = this.getRemoteInput(this.confirmedFrame);
    }

    // Anti-desync checksum verification
    if (packet.checksum !== 0 && packet.frame % this.config.checksumInterval === 0) {
      this.remoteChecksums.set(packet.frame, packet.checksum >>> 0);
      this.verifyChecksumAt(packet.frame);
    }

    // Track frame advantage for smooth time sync
    this.frameAdvantage = this.currentFrame - (this.remoteHighestFrame + 1);

    // Trigger Rollback + Fast-Forward if misprediction occurred
    if (earliestMisprediction < this.currentFrame) {
      this.performRollback(earliestMisprediction);
    }
  }

  /**
   * Apply a full state snapshot received for anti-desync recovery.
   */
  public onSyncSnapshot(packet: SyncSnapshotPacket): void {
    this.sim.unserialize(packet.state);
    this.currentFrame = packet.frame;
    this.confirmedFrame = packet.frame - 1;
    this.desyncDetected = false;
    this.desyncFrame = null;
    this.saveStateAt(packet.frame);
  }

  public createSyncSnapshot(): SyncSnapshotPacket {
    return {
      type: PacketType.SYNC_SNAPSHOT,
      frame: this.currentFrame,
      state: this.sim.serialize(),
    };
  }

  private performRollback(fromFrame: number): void {
    const rollbackDepth = this.currentFrame - fromFrame;
    if (rollbackDepth <= 0) return;

    if (!this.loadStateAt(fromFrame)) {
      return;
    }

    const targetFrame = this.currentFrame;
    for (let f = fromFrame; f < targetFrame; f++) {
      // Save updated state before stepping so future rollbacks stay valid
      this.saveStateAt(f);

      const localIn = this.getLocalInput(f);
      let remoteIn: number;
      if (this.hasRemoteInput(f)) {
        remoteIn = this.getRemoteInput(f);
      } else {
        remoteIn = this.lastConfirmedRemoteInput;
        this.setPredictedRemoteInput(f, remoteIn);
      }

      const [p1, p2] = this.config.localPlayer === 1 ? [localIn, remoteIn] : [remoteIn, localIn];
      // Fast-forward: render=false skips WebGL/Audio work!
      this.sim.step(p1, p2, f === targetFrame - 1);

      if (f % this.config.checksumInterval === 0 && f <= this.confirmedFrame) {
        this.localChecksums.set(f, this.computeChecksum());
        this.verifyChecksumAt(f);
      }
    }

    this.lastRollbackFrames = rollbackDepth;
    this.totalRollbacks++;
    if (rollbackDepth > this.maxRollbackSeen) {
      this.maxRollbackSeen = rollbackDepth;
    }
  }

  private verifyChecksumAt(frame: number): void {
    const localCs = this.localChecksums.get(frame);
    const remoteCs = this.remoteChecksums.get(frame);
    if (localCs !== undefined && remoteCs !== undefined && localCs !== remoteCs) {
      this.desyncDetected = true;
      this.desyncFrame = frame;
    }
  }

  /**
   * Advance local simulation by 1 frame using the player's raw input.
   * Returns an InputPacket ready to transmit over WebRTC DataChannel,
   * or null if paused waiting for remote peer beyond maxRollbackFrames.
   */
  public tick(rawLocalInput: number): { packet: InputPacket | null; stalled: boolean } {
    const inputFrame = this.currentFrame + this.config.inputDelay;
    this.setLocalInput(inputFrame, rawLocalInput);

    // Build redundant input packet
    const count = Math.min(this.config.redundancyFrames, inputFrame + 1);
    const inputs: number[] = new Array(count);
    for (let i = 0; i < count; i++) {
      inputs[i] = this.getLocalInput(inputFrame - count + 1 + i);
    }

    const checksumToSend =
      this.currentFrame > 0 && this.currentFrame % this.config.checksumInterval === 0
        ? this.localChecksums.get(this.currentFrame) ?? 0
        : 0;

    const packet: InputPacket = {
      type: PacketType.INPUT,
      frame: inputFrame,
      ackFrame: Math.max(0, this.confirmedFrame),
      checksum: checksumToSend,
      inputs,
    };

    // Stall if we are too far ahead of confirmed remote frames
    const unconfirmedAhead = this.currentFrame - this.confirmedFrame;
    if (unconfirmedAhead > this.config.maxRollbackFrames) {
      return { packet, stalled: true };
    }

    // Save state before advancing currentFrame
    this.saveStateAt(this.currentFrame);

    const localIn = this.getLocalInput(this.currentFrame);
    let remoteIn: number;
    if (this.hasRemoteInput(this.currentFrame)) {
      remoteIn = this.getRemoteInput(this.currentFrame);
    } else {
      remoteIn = this.lastConfirmedRemoteInput;
      this.setPredictedRemoteInput(this.currentFrame, remoteIn);
    }

    const [p1, p2] = this.config.localPlayer === 1 ? [localIn, remoteIn] : [remoteIn, localIn];
    this.sim.step(p1, p2, true);

    if (
      this.currentFrame % this.config.checksumInterval === 0 &&
      this.currentFrame <= this.confirmedFrame
    ) {
      this.localChecksums.set(this.currentFrame, this.computeChecksum());
      this.verifyChecksumAt(this.currentFrame);
    }

    this.currentFrame++;
    this.lastRollbackFrames = 0;

    return { packet, stalled: false };
  }

  public getMetrics(): RollbackMetrics {
    return {
      currentFrame: this.currentFrame,
      confirmedFrame: this.confirmedFrame,
      lastRollbackFrames: this.lastRollbackFrames,
      maxRollbackSeen: this.maxRollbackSeen,
      totalRollbacks: this.totalRollbacks,
      frameAdvantage: this.frameAdvantage,
      desyncDetected: this.desyncDetected,
      desyncFrame: this.desyncFrame,
      recommendedSkipFrame: this.frameAdvantage >= 3,
    };
  }
}

/**
 * Benchmarks serialize(), unserialize(), and step() to calibrate rollback depth (e.g. for CPS3/SF3).
 */
export function benchmarkSaveStates(sim: RollbackSimulation, iterations = 30): SaveStateBenchmark {
  const serializeTimes: number[] = [];
  const unserializeTimes: number[] = [];
  const stepTimes: number[] = [];
  let lastState: Uint8Array = new Uint8Array(0);

  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    lastState = sim.serialize();
    const t1 = performance.now();
    sim.unserialize(lastState);
    const t2 = performance.now();
    sim.step(0, 0, false);
    const t3 = performance.now();

    serializeTimes.push(t1 - t0);
    unserializeTimes.push(t2 - t1);
    stepTimes.push(t3 - t2);
  }

  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
  const sortedSer = [...serializeTimes].sort((a, b) => a - b);
  const p99Ser = sortedSer[Math.min(sortedSer.length - 1, Math.floor(sortedSer.length * 0.99))] ?? 0;

  const avgSer = avg(serializeTimes);
  const avgUnser = avg(unserializeTimes);
  const avgStep = avg(stepTimes);

  // Target budget: keep worst-case rollback under 10ms inside a 16.67ms frame
  const perRollbackFrameMs = Math.max(0.1, avgSer + avgStep);
  const budgetAfterLoad = Math.max(1, 10 - avgUnser);
  const recommendedMaxRollback = Math.max(2, Math.min(8, Math.floor(budgetAfterLoad / perRollbackFrameMs)));

  return {
    stateSizeBytes: lastState.byteLength,
    avgSerializeMs: Number(avgSer.toFixed(3)),
    p99SerializeMs: Number(p99Ser.toFixed(3)),
    avgUnserializeMs: Number(avgUnser.toFixed(3)),
    avgStepMs: Number(avgStep.toFixed(3)),
    recommendedMaxRollback,
  };
}

import { decodePacket, encodePacket, type NetPacket } from './protocol.js';

export interface SimulatedNetworkOptions {
  /** One-way latency in milliseconds (RTT = 2x). */
  oneWayLatencyMs: number;
  /** Random jitter amplitude in milliseconds. */
  jitterMs: number;
  /** Probability of dropping a packet (0..1). */
  packetLossRate: number;
  /** Deterministic PRNG seed for reproducible tests. */
  seed?: number;
}

interface QueuedDelivery {
  deliverAtMs: number;
  toPeer: 1 | 2;
  payload: ArrayBuffer;
}

/**
 * Deterministic virtual network simulator for testing rollback netcode under
 * arbitrary latency, jitter, packet loss, and out-of-order delivery.
 */
export class NetworkSimulator {
  private readonly opts: SimulatedNetworkOptions;
  private rngState: number;
  private nowMs = 0;
  private queue: QueuedDelivery[] = [];
  private sentCount = 0;
  private droppedCount = 0;

  constructor(opts: SimulatedNetworkOptions) {
    this.opts = opts;
    this.rngState = (opts.seed ?? 1337) >>> 0;
  }

  private nextRandom(): number {
    // Mulberry32 deterministic PRNG
    this.rngState = (this.rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public send(fromPeer: 1 | 2, packet: NetPacket): void {
    this.sentCount++;
    if (this.nextRandom() < this.opts.packetLossRate) {
      this.droppedCount++;
      return;
    }
    const jitter = (this.nextRandom() * 2 - 1) * this.opts.jitterMs;
    const delay = Math.max(0, this.opts.oneWayLatencyMs + jitter);
    this.queue.push({
      deliverAtMs: this.nowMs + delay,
      toPeer: fromPeer === 1 ? 2 : 1,
      payload: encodePacket(packet),
    });
  }

  public advanceTime(deltaMs: number): { toPeer1: NetPacket[]; toPeer2: NetPacket[] } {
    this.nowMs += deltaMs;
    const toPeer1: NetPacket[] = [];
    const toPeer2: NetPacket[] = [];
    const remaining: QueuedDelivery[] = [];

    for (const item of this.queue) {
      if (item.deliverAtMs <= this.nowMs) {
        const decoded = decodePacket(item.payload);
        if (decoded) {
          if (item.toPeer === 1) toPeer1.push(decoded);
          else toPeer2.push(decoded);
        }
      } else {
        remaining.push(item);
      }
    }

    this.queue = remaining;
    return { toPeer1, toPeer2 };
  }

  public getStats() {
    return {
      sentCount: this.sentCount,
      droppedCount: this.droppedCount,
      actualLossRate: this.sentCount > 0 ? this.droppedCount / this.sentCount : 0,
    };
  }
}

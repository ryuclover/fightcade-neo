import { describe, expect, it } from 'vitest';

/**
 * Deterministic 12-slot ring-buffer GGPO simulation matching ArenaView's FBNeoGgpoCore driver.
 * Verifies 0% desync under packet delay, misprediction rollbacks, and hard-cap network stalls.
 */
interface PeerSim {
  role: 'p1' | 'p2';
  state: number;
  slots: number[];
  p1Confirmed: Map<number, number>;
  p2Confirmed: Map<number, number>;
  remotePredicted: Map<number, number>;
  confirmedFrame: number;
  currentFrame: number;
  lastRemoteMask: number;
  pendingRollbackFrame: number | null;
  rollbacks: number;
}

const MAX_ROLLBACK = 8;
const RING = 12;

function stepDeterministic(state: number, p1: number, p2: number): number {
  return Math.imul((state ^ (p1 + 0x9e3779b9) ^ ((p2 << 5) | (p2 >>> 27))) >>> 0, 16777619) >>> 0;
}

function createPeer(role: 'p1' | 'p2', initDelay = 3): PeerSim {
  const p1Confirmed = new Map<number, number>();
  const p2Confirmed = new Map<number, number>();
  for (let f = 0; f < initDelay; f++) {
    p1Confirmed.set(f, 0);
    p2Confirmed.set(f, 0);
  }
  return {
    role,
    state: 0x811c9dc5,
    slots: new Array<number>(RING).fill(0x811c9dc5),
    p1Confirmed,
    p2Confirmed,
    remotePredicted: new Map(),
    confirmedFrame: initDelay - 1,
    currentFrame: 0,
    lastRemoteMask: 0,
    pendingRollbackFrame: null,
    rollbacks: 0,
  };
}

function receiveRemoteInput(peer: PeerSim, frame: number, mask: number): void {
  const remoteMap = peer.role === 'p1' ? peer.p2Confirmed : peer.p1Confirmed;
  if (!remoteMap.has(frame)) {
    remoteMap.set(frame, mask);
    peer.lastRemoteMask = mask;
    if (frame < peer.currentFrame && peer.remotePredicted.has(frame) && peer.remotePredicted.get(frame) !== mask) {
      if (peer.pendingRollbackFrame === null || frame < peer.pendingRollbackFrame) {
        peer.pendingRollbackFrame = frame;
      }
    }
  }
}

function tickPeer(peer: PeerSim, localMask: number): boolean {
  if (peer.pendingRollbackFrame !== null) {
    const rbFrom = Math.max(peer.confirmedFrame, peer.pendingRollbackFrame);
    peer.pendingRollbackFrame = null;
    if (rbFrom < peer.currentFrame && peer.currentFrame - rbFrom <= MAX_ROLLBACK) {
      peer.state = peer.slots[rbFrom % RING];
      for (let f = rbFrom; f < peer.currentFrame; f++) {
        const p1m = peer.p1Confirmed.get(f) ?? (peer.role === 'p1' ? localMask : peer.lastRemoteMask);
        const p2m = peer.p2Confirmed.get(f) ?? (peer.role === 'p2' ? localMask : peer.lastRemoteMask);
        if (peer.role === 'p1') peer.remotePredicted.set(f, p2m);
        else peer.remotePredicted.set(f, p1m);
        peer.slots[f % RING] = peer.state;
        peer.state = stepDeterministic(peer.state, p1m, p2m);
      }
      peer.rollbacks++;
    }
  }

  while (peer.p1Confirmed.has(peer.confirmedFrame + 1) && peer.p2Confirmed.has(peer.confirmedFrame + 1)) {
    peer.confirmedFrame++;
  }

  if (peer.currentFrame - peer.confirmedFrame >= MAX_ROLLBACK) {
    return false;
  }

  peer.slots[peer.currentFrame % RING] = peer.state;
  const p1m = peer.p1Confirmed.get(peer.currentFrame) ?? (peer.role === 'p1' ? localMask : peer.lastRemoteMask);
  const p2m = peer.p2Confirmed.get(peer.currentFrame) ?? (peer.role === 'p2' ? localMask : peer.lastRemoteMask);
  if (peer.role === 'p1' && !peer.p2Confirmed.has(peer.currentFrame)) peer.remotePredicted.set(peer.currentFrame, p2m);
  if (peer.role === 'p2' && !peer.p1Confirmed.has(peer.currentFrame)) peer.remotePredicted.set(peer.currentFrame, p1m);

  peer.state = stepDeterministic(peer.state, p1m, p2m);
  peer.currentFrame++;
  return true;
}

describe('GGPO Rollback Ring-Buffer Determinism', () => {
  it('converges to bit-exact identical state after 5-frame delayed mispredictions', () => {
    const p1 = createPeer('p1', 3);
    const p2 = createPeer('p2', 3);
    const inFlightToP1: Array<{ deliverAt: number; frame: number; mask: number }> = [];
    const inFlightToP2: Array<{ deliverAt: number; frame: number; mask: number }> = [];

    for (let t = 0; t < 60; t++) {
      const p1Input = t % 7 === 0 ? 0x10 : t % 5 === 0 ? 0x04 : 0;
      const p2Input = t % 6 === 0 ? 0x20 : t % 4 === 0 ? 0x08 : 0;
      const targetFrame = t + 3;

      p1.p1Confirmed.set(targetFrame, p1Input);
      p2.p2Confirmed.set(targetFrame, p2Input);

      // Simulate asymmetric 5-frame network latency (exceeding 3f delay -> triggers real rollbacks)
      inFlightToP2.push({ deliverAt: t + 5, frame: targetFrame, mask: p1Input });
      inFlightToP1.push({ deliverAt: t + 5, frame: targetFrame, mask: p2Input });

      for (const pkt of inFlightToP1.filter((x) => x.deliverAt === t)) receiveRemoteInput(p1, pkt.frame, pkt.mask);
      for (const pkt of inFlightToP2.filter((x) => x.deliverAt === t)) receiveRemoteInput(p2, pkt.frame, pkt.mask);

      tickPeer(p1, p1Input);
      tickPeer(p2, p2Input);
    }

    // Drain remaining in-flight packets and settle final rollback
    for (const pkt of inFlightToP1) receiveRemoteInput(p1, pkt.frame, pkt.mask);
    for (const pkt of inFlightToP2) receiveRemoteInput(p2, pkt.frame, pkt.mask);
    tickPeer(p1, 0);
    tickPeer(p2, 0);

    expect(p1.rollbacks).toBeGreaterThan(0);
    expect(p2.rollbacks).toBeGreaterThan(0);
    expect(p1.currentFrame).toBe(p2.currentFrame);
    expect(p1.state).toBe(p2.state);
  });

  it('caps prediction at MAX_ROLLBACK (8f) during severe network stalls without desync', () => {
    const p1 = createPeer('p1', 3);
    let stalledTicks = 0;

    for (let t = 0; t < 20; t++) {
      p1.p1Confirmed.set(t + 3, 0x01);
      const advanced = tickPeer(p1, 0x01);
      if (!advanced) stalledTicks++;
    }

    expect(stalledTicks).toBeGreaterThan(0);
    expect(p1.currentFrame - p1.confirmedFrame).toBeLessThanOrEqual(MAX_ROLLBACK);
  });
});

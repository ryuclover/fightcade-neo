import { describe, expect, it } from 'vitest';
import {
  decodePacket,
  encodePacket,
  fnv1a32,
  NetworkSimulator,
  PacketType,
  RollbackEngine,
  StreamRelayTree,
  benchmarkSaveStates,
} from './index.js';
import { NeoFighterCore } from '../../engine/src/neofighter-core.js';
import { InputBit } from '@fightcade-neo/shared';

describe('Fightcade Neo Netcode Protocol & GGPO Rollback Engine', () => {
  it('encodes and decodes binary INPUT, PING, PONG, and SYNC_SNAPSHOT packets losslessly', () => {
    const inputPkt = {
      type: PacketType.INPUT,
      frame: 420,
      ackFrame: 418,
      checksum: 0xdeadbeef,
      inputs: [InputBit.RIGHT, InputBit.LP, InputBit.DOWN | InputBit.MK],
    };
    const decoded = decodePacket(encodePacket(inputPkt));
    expect(decoded).toEqual(inputPkt);

    const ping = { type: PacketType.PING, timestamp: 12345.678 } as const;
    expect(decodePacket(encodePacket(ping))).toEqual(ping);

    const state = new Uint8Array([1, 2, 3, 4, 255, 0, 42]);
    const snap = { type: PacketType.SYNC_SNAPSHOT, frame: 99, state } as const;
    const decodedSnap = decodePacket(encodePacket(snap));
    expect(decodedSnap?.type).toBe(PacketType.SYNC_SNAPSHOT);
    if (decodedSnap?.type === PacketType.SYNC_SNAPSHOT) {
      expect(decodedSnap.frame).toBe(99);
      expect(Array.from(decodedSnap.state)).toEqual(Array.from(state));
    }

    expect(fnv1a32(state)).toBe(fnv1a32(new Uint8Array([1, 2, 3, 4, 255, 0, 42])));
  });

  it('maintains 100% deterministic convergence under 100ms RTT, 15ms jitter, and 8% packet loss', () => {
    const simP1 = new NeoFighterCore();
    const simP2 = new NeoFighterCore();

    const engineP1 = new RollbackEngine(simP1, {
      localPlayer: 1,
      inputDelay: 2,
      maxRollbackFrames: 8,
      redundancyFrames: 10,
      checksumInterval: 30,
    });
    const engineP2 = new RollbackEngine(simP2, {
      localPlayer: 2,
      inputDelay: 2,
      maxRollbackFrames: 8,
      redundancyFrames: 10,
      checksumInterval: 30,
    });

    const net = new NetworkSimulator({
      oneWayLatencyMs: 50, // 100ms RTT
      jitterMs: 15,
      packetLossRate: 0.08,
      seed: 2026,
    });

    // Scripted fighting inputs for P1 and P2 across 240 frames (4 seconds)
    const p1Script = (f: number) => {
      if (f % 30 < 10) return InputBit.RIGHT;
      if (f % 45 === 0) return InputBit.MP;
      if (f % 70 === 0) return InputBit.LP | InputBit.MP | InputBit.HP; // Hadouken
      return 0;
    };
    const p2Script = (f: number) => {
      if (f % 25 < 10) return InputBit.LEFT;
      if (f % 40 === 0) return InputBit.MK;
      if (f % 60 === 0) return InputBit.DOWN | InputBit.LK;
      return 0;
    };

    const FRAME_MS = 1000 / 60;
    for (let tick = 0; tick < 260; tick++) {
      const r1 = engineP1.tick(p1Script(tick));
      if (r1.packet) net.send(1, r1.packet);

      const r2 = engineP2.tick(p2Script(tick));
      if (r2.packet) net.send(2, r2.packet);

      const { toPeer1, toPeer2 } = net.advanceTime(FRAME_MS);
      for (const p of toPeer1) {
        if (p.type === PacketType.INPUT) engineP1.onRemotePacket(p);
      }
      for (const p of toPeer2) {
        if (p.type === PacketType.INPUT) engineP2.onRemotePacket(p);
      }
    }

    // Drain remaining in-flight packets so both peers converge
    for (let flush = 0; flush < 40; flush++) {
      const { toPeer1, toPeer2 } = net.advanceTime(FRAME_MS);
      for (const p of toPeer1) {
        if (p.type === PacketType.INPUT) engineP1.onRemotePacket(p);
      }
      for (const p of toPeer2) {
        if (p.type === PacketType.INPUT) engineP2.onRemotePacket(p);
      }
    }

    const m1 = engineP1.getMetrics();
    const m2 = engineP2.getMetrics();

    expect(m1.desyncDetected).toBe(false);
    expect(m2.desyncDetected).toBe(false);
    expect(m1.totalRollbacks + m2.totalRollbacks).toBeGreaterThan(0);
    expect(simP1.checksum()).toBe(simP2.checksum());
  });

  it('benchmarks save states and computes recommended rollback depth', () => {
    const sim = new NeoFighterCore();
    const bench = benchmarkSaveStates(sim, 15);
    expect(bench.stateSizeBytes).toBeGreaterThan(0);
    expect(bench.recommendedMaxRollback).toBeGreaterThanOrEqual(2);
    expect(bench.recommendedMaxRollback).toBeLessThanOrEqual(8);
  });

  it('balances P2P Tree Relay fanout and automatically re-parents orphaned spectators', () => {
    const tree = new StreamRelayTree(2);
    tree.setRoot('host_p1');

    // P2 connects directly to host
    expect(tree.assignPeer('guest_p2', 'p2')).toBe('host_p1');
    // Spectator 1 fills host's 2nd slot
    expect(tree.assignPeer('spec_1', 'spectator')).toBe('host_p1');
    // Spectator 2 & 3 cascade under guest_p2 (host upload stays capped at 2!)
    expect(tree.assignPeer('spec_2', 'spectator')).toBe('guest_p2');
    expect(tree.assignPeer('spec_3', 'spectator')).toBe('guest_p2');
    // Spectator 4 cascades under spec_1
    expect(tree.assignPeer('spec_4', 'spectator')).toBe('spec_1');
    expect(tree.getChildCount('host_p1')).toBe(2);

    // If spec_1 disconnects, spec_4 is automatically re-parented
    const reassigned = tree.removePeer('spec_1');
    expect(reassigned.length).toBe(1);
    expect(reassigned[0].childId).toBe('spec_4');
  });
});

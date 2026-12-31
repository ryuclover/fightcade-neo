import { describe, expect, it } from 'vitest';
import {
  decodeUdpPacket,
  encodeGgpoBatchPacket,
  encodeLockstepBatchPacket,
  encodeP2InputPacket,
} from './p2p-protocol.js';
import { sanitizeAvatarSrc } from './supabase-client.js';

describe('P2P UDP Binary Protocol', () => {
  it('encodes and decodes Type 1 (P2 input mask)', () => {
    const buf = encodeP2InputPacket(0x0a5f);
    expect(decodeUdpPacket(buf)).toEqual({ type: 1, mask: 0x0a5f });
  });

  it('encodes and decodes Type 2 (Lockstep batch)', () => {
    const entries: Array<[number, number]> = [
      [100, 0x0010],
      [101, 0x0800],
      [102, 0x0000],
    ];
    const buf = encodeLockstepBatchPacket(entries);
    expect(decodeUdpPacket(buf)).toEqual({ type: 2, entries });
  });

  it('encodes and decodes Type 3 (GGPO sliding window with ack + delay)', () => {
    const entries: Array<[number, number]> = [
      [420, 0x0004],
      [421, 0x0014],
    ];
    const buf = encodeGgpoBatchPacket(418, 422, entries, 3);
    expect(decodeUdpPacket(buf)).toEqual({
      type: 3,
      remoteAckFrame: 418,
      remoteCurrentFrame: 422,
      sharedDelay: 3,
      entries,
    });
  });

  it('caps Type 3 batches at 24 frames and rejects malformed short packets', () => {
    const many: Array<[number, number]> = Array.from({ length: 30 }, (_, i) => [i, i & 0xff]);
    const decoded = decodeUdpPacket(encodeGgpoBatchPacket(10, 30, many, 4));
    expect(decoded?.type).toBe(3);
    if (decoded?.type === 3) {
      expect(decoded.entries.length).toBe(24);
      expect(decoded.entries[0][0]).toBe(6);
    }
    expect(decodeUdpPacket(new ArrayBuffer(2))).toBeNull();
  });
});

describe('Avatar Path Sanitization', () => {
  it('accepts local avatar assets and rejects external or traversal URLs', () => {
    expect(sanitizeAvatarSrc('/assets/avatars/avatar_4.png')).toBe('/assets/avatars/avatar_4.png');
    expect(sanitizeAvatarSrc('https://evil.example/a.png')).toBe('/assets/avatars/avatar_0.png');
    expect(sanitizeAvatarSrc('/assets/avatars/../../secret.png')).toBe('/assets/avatars/avatar_0.png');
    expect(sanitizeAvatarSrc(null)).toBe('/assets/avatars/avatar_0.png');
  });
});

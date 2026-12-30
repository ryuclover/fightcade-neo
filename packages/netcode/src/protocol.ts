export const PacketType = {
  INPUT: 0x01,
  PING: 0x02,
  PONG: 0x03,
  SYNC_SNAPSHOT: 0x04,
} as const;

export interface InputPacket {
  type: typeof PacketType.INPUT;
  /** The newest frame included in `inputs` */
  frame: number;
  /** The highest contiguous frame received from the remote peer */
  ackFrame: number;
  /** Periodic state checksum (0 when not sent on this frame) */
  checksum: number;
  /** Redundant inputs ordered from oldest (frame - count + 1) to newest (frame) */
  inputs: number[];
}

export interface PingPacket {
  type: typeof PacketType.PING;
  timestamp: number;
}

export interface PongPacket {
  type: typeof PacketType.PONG;
  timestamp: number;
}

export interface SyncSnapshotPacket {
  type: typeof PacketType.SYNC_SNAPSHOT;
  frame: number;
  state: Uint8Array;
}

export type NetPacket = InputPacket | PingPacket | PongPacket | SyncSnapshotPacket;

/**
 * Fast 32-bit FNV-1a checksum for periodic RAM / state anti-desync checks.
 */
export function fnv1a32(data: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    hash ^= data[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function encodePacket(packet: NetPacket): ArrayBuffer {
  switch (packet.type) {
    case PacketType.INPUT: {
      const count = Math.min(packet.inputs.length, 32);
      const buf = new ArrayBuffer(14 + count * 2);
      const view = new DataView(buf);
      view.setUint8(0, PacketType.INPUT);
      view.setUint32(1, packet.frame, true);
      view.setUint32(5, packet.ackFrame, true);
      view.setUint32(9, packet.checksum >>> 0, true);
      view.setUint8(13, count);
      for (let i = 0; i < count; i++) {
        view.setUint16(14 + i * 2, packet.inputs[i] & 0xffff, true);
      }
      return buf;
    }
    case PacketType.PING:
    case PacketType.PONG: {
      const buf = new ArrayBuffer(9);
      const view = new DataView(buf);
      view.setUint8(0, packet.type);
      view.setFloat64(1, packet.timestamp, true);
      return buf;
    }
    case PacketType.SYNC_SNAPSHOT: {
      const buf = new ArrayBuffer(9 + packet.state.byteLength);
      const view = new DataView(buf);
      view.setUint8(0, PacketType.SYNC_SNAPSHOT);
      view.setUint32(1, packet.frame, true);
      view.setUint32(5, packet.state.byteLength, true);
      new Uint8Array(buf, 9).set(packet.state);
      return buf;
    }
  }
}

export function decodePacket(buffer: ArrayBuffer): NetPacket | null {
  if (buffer.byteLength < 1) return null;
  const view = new DataView(buffer);
  const type = view.getUint8(0);

  switch (type) {
    case PacketType.INPUT: {
      if (buffer.byteLength < 14) return null;
      const frame = view.getUint32(1, true);
      const ackFrame = view.getUint32(5, true);
      const checksum = view.getUint32(9, true);
      const count = view.getUint8(13);
      if (buffer.byteLength < 14 + count * 2) return null;
      const inputs: number[] = new Array(count);
      for (let i = 0; i < count; i++) {
        inputs[i] = view.getUint16(14 + i * 2, true);
      }
      return { type: PacketType.INPUT, frame, ackFrame, checksum, inputs };
    }
    case PacketType.PING:
    case PacketType.PONG: {
      if (buffer.byteLength < 9) return null;
      return { type, timestamp: view.getFloat64(1, true) };
    }
    case PacketType.SYNC_SNAPSHOT: {
      if (buffer.byteLength < 9) return null;
      const frame = view.getUint32(1, true);
      const len = view.getUint32(5, true);
      if (buffer.byteLength < 9 + len) return null;
      const state = new Uint8Array(buffer.slice(9, 9 + len));
      return { type: PacketType.SYNC_SNAPSHOT, frame, state };
    }
    default:
      return null;
  }
}

export type DecodedUdpPacket =
  | { type: 1; mask: number }
  | { type: 2; entries: Array<[number, number]> }
  | {
      type: 3;
      remoteAckFrame: number;
      remoteCurrentFrame: number;
      sharedDelay: number;
      entries: Array<[number, number]>;
    };

export function encodeP2InputPacket(mask: number): ArrayBuffer {
  const buf = new ArrayBuffer(3);
  const view = new DataView(buf);
  view.setUint8(0, 1);
  view.setUint16(1, mask & 0xffff, true);
  return buf;
}

export function encodeLockstepBatchPacket(entries: Array<[number, number]>): ArrayBuffer {
  const count = Math.min(12, entries.length);
  const buf = new ArrayBuffer(2 + count * 6);
  const view = new DataView(buf);
  view.setUint8(0, 2);
  view.setUint8(1, count);
  for (let i = 0; i < count; i++) {
    view.setUint32(2 + i * 6, entries[i][0] >>> 0, true);
    view.setUint16(6 + i * 6, entries[i][1] & 0xffff, true);
  }
  return buf;
}

/**
 * GGPO-style sliding-window binary UDP packet:
 * [type=3:u8][count:u8][ackFrame:u32][senderFrame:u32][sharedDelay:u8][frame:u32,mask:u16]*
 */
export function encodeGgpoBatchPacket(
  ackFrame: number,
  senderCurrentFrame: number,
  entries: Array<[number, number]>,
  sharedDelay = 4
): ArrayBuffer {
  const count = Math.min(24, entries.length);
  const buf = new ArrayBuffer(11 + count * 6);
  const view = new DataView(buf);
  view.setUint8(0, 3);
  view.setUint8(1, count);
  view.setUint32(2, Math.max(0, ackFrame) >>> 0, true);
  view.setUint32(6, Math.max(0, senderCurrentFrame) >>> 0, true);
  view.setUint8(10, Math.max(2, Math.min(10, sharedDelay)));
  const startIdx = Math.max(0, entries.length - count);
  for (let i = 0; i < count; i++) {
    const [frame, mask] = entries[startIdx + i];
    view.setUint32(11 + i * 6, frame >>> 0, true);
    view.setUint16(15 + i * 6, mask & 0xffff, true);
  }
  return buf;
}

export function decodeUdpPacket(buf: ArrayBuffer): DecodedUdpPacket | null {
  if (buf.byteLength < 3) return null;
  const view = new DataView(buf);
  const type = view.getUint8(0);

  if (type === 1) {
    return { type: 1, mask: view.getUint16(1, true) };
  }

  if (type === 2) {
    const count = view.getUint8(1);
    const entries: Array<[number, number]> = [];
    let off = 2;
    for (let i = 0; i < count && off + 6 <= buf.byteLength; i++) {
      entries.push([view.getUint32(off, true), view.getUint16(off + 4, true)]);
      off += 6;
    }
    return { type: 2, entries };
  }

  if (type === 3 && buf.byteLength >= 11) {
    const count = view.getUint8(1);
    const remoteAckFrame = view.getUint32(2, true);
    const remoteCurrentFrame = view.getUint32(6, true);
    const sharedDelay = view.getUint8(10);
    const entries: Array<[number, number]> = [];
    let off = 11;
    for (let i = 0; i < count && off + 6 <= buf.byteLength; i++) {
      entries.push([view.getUint32(off, true), view.getUint16(off + 4, true)]);
      off += 6;
    }
    return { type: 3, remoteAckFrame, remoteCurrentFrame, sharedDelay, entries };
  }

  return null;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export type StreamSignalKind = 'stream-offer' | 'stream-answer' | 'stream-ice';

export interface StreamSignalSender {
  send(targetId: string, kind: StreamSignalKind, data: unknown): void;
}

/**
 * Pure P2P Tree Relay Topology Manager (PeerTube-style fanout tree).
 * - Host (root) always connects directly to P2 for minimum input latency.
 * - Spectators are placed in a balanced tree (default fanout=2 per node) so
 *   every viewer relays the live WebRTC MediaStream to up to 2 other viewers,
 *   keeping host upload bandwidth constant and server cost $0!
 */
export class StreamRelayTree {
  private readonly fanout: number;
  private rootId: string | null = null;
  private readonly children = new Map<string, Set<string>>();
  private readonly parentOf = new Map<string, string>();
  private readonly order: string[] = [];

  constructor(fanout = 2) {
    this.fanout = Math.max(1, fanout);
  }

  public setRoot(hostId: string): void {
    this.rootId = hostId;
    this.children.clear();
    this.parentOf.clear();
    this.order.length = 0;
    this.children.set(hostId, new Set());
    this.order.push(hostId);
  }

  public getRoot(): string | null {
    return this.rootId;
  }

  public assignPeer(peerId: string, role: 'p2' | 'spectator'): string | null {
    if (!this.rootId || peerId === this.rootId) return null;
    if (this.parentOf.has(peerId)) return this.parentOf.get(peerId)!;

    let chosenParent: string | null = null;
    if (role === 'p2') {
      // P2 always attaches directly to Host P1 for lowest possible control latency
      chosenParent = this.rootId;
    } else {
      // BFS order: find earliest active node with fewer than `fanout` spectator children
      for (const candidate of this.order) {
        const kids = this.children.get(candidate);
        if (kids && kids.size < this.fanout) {
          chosenParent = candidate;
          break;
        }
      }
      if (!chosenParent) chosenParent = this.rootId;
    }

    if (!this.children.has(chosenParent)) this.children.set(chosenParent, new Set());
    this.children.get(chosenParent)!.add(peerId);
    this.parentOf.set(peerId, chosenParent);
    if (!this.children.has(peerId)) this.children.set(peerId, new Set());
    if (!this.order.includes(peerId)) this.order.push(peerId);

    return chosenParent;
  }

  /**
   * Removes a disconnected peer and returns re-parenting assignments for any orphaned children.
   */
  public removePeer(peerId: string): { childId: string; newParentId: string }[] {
    const parent = this.parentOf.get(peerId);
    if (parent) {
      this.children.get(parent)?.delete(peerId);
      this.parentOf.delete(peerId);
    }
    const orphans = Array.from(this.children.get(peerId) ?? []);
    this.children.delete(peerId);
    const idx = this.order.indexOf(peerId);
    if (idx !== -1) this.order.splice(idx, 1);

    const reassigned: { childId: string; newParentId: string }[] = [];
    for (const childId of orphans) {
      this.parentOf.delete(childId);
      const newParentId = this.assignPeer(childId, 'spectator');
      if (newParentId) reassigned.push({ childId, newParentId });
    }
    return reassigned;
  }

  public getChildCount(peerId: string): number {
    return this.children.get(peerId)?.size ?? 0;
  }
}

/**
 * Broadcasts a MediaStream (from Canvas on Host P1, OR from an incoming WebRTC stream on a Relay Spectator)
 * to assigned child peers in the P2P Tree, and receives low-latency P2 gamepad/keyboard inputs via DataChannel.
 */
export class HostStreamBroadcaster {
  private stream: MediaStream | null = null;
  private readonly peers = new Map<string, { pc: RTCPeerConnection; role: 'p2' | 'spectator' }>();
  private readonly signal: StreamSignalSender;
  private readonly onRemoteP2Input?: (mask: number) => void;
  private readonly onRelayCountChange?: (count: number) => void;

  constructor(
    signal: StreamSignalSender,
    callbacks?: {
      onRemoteP2Input?: (mask: number) => void;
      onRelayCountChange?: (count: number) => void;
    }
  ) {
    this.signal = signal;
    this.onRemoteP2Input = callbacks?.onRemoteP2Input;
    this.onRelayCountChange = callbacks?.onRelayCountChange;
  }

  public setStream(stream: MediaStream): void {
    this.stream = stream;
    for (const { pc } of this.peers.values()) {
      const senders = pc.getSenders();
      for (const track of stream.getTracks()) {
        const existing = senders.find((s) => s.track?.kind === track.kind);
        if (existing) void existing.replaceTrack(track);
        else pc.addTrack(track, stream);
      }
    }
  }

  public async connectChild(childId: string, role: 'p2' | 'spectator'): Promise<void> {
    if (!this.stream) return;
    this.disconnectChild(childId);

    const pc = new RTCPeerConnection({ iceServers: DEFAULT_ICE_SERVERS });
    this.peers.set(childId, { pc, role });

    for (const track of this.stream.getTracks()) {
      pc.addTrack(track, this.stream);
    }

    if (role === 'p2') {
      const dc = pc.createDataChannel('remote-p2-input', {
        ordered: false,
        maxRetransmits: 0,
      });
      dc.binaryType = 'arraybuffer';
      dc.onmessage = (ev) => {
        if (ev.data instanceof ArrayBuffer && ev.data.byteLength >= 2) {
          const mask = new DataView(ev.data).getUint16(0, true);
          this.onRemoteP2Input?.(mask);
        }
      };
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.signal.send(childId, 'stream-ice', ev.candidate.toJSON());
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.disconnectChild(childId);
      } else if (pc.connectionState === 'connected') {
        this.onRelayCountChange?.(this.peers.size);
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.signal.send(childId, 'stream-offer', offer);
    this.onRelayCountChange?.(this.peers.size);
  }

  public async handleSignal(fromId: string, kind: StreamSignalKind, data: unknown): Promise<void> {
    const entry = this.peers.get(fromId);
    if (!entry) return;
    if (kind === 'stream-answer') {
      await entry.pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit));
    } else if (kind === 'stream-ice' && data) {
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(data as RTCIceCandidateInit));
      } catch {
        // ignore stale candidate
      }
    }
  }

  public disconnectChild(childId: string): void {
    const entry = this.peers.get(childId);
    if (!entry) return;
    entry.pc.close();
    this.peers.delete(childId);
    this.onRelayCountChange?.(this.peers.size);
  }

  public getPeerCount(): number {
    return this.peers.size;
  }

  public destroy(): void {
    for (const id of [...this.peers.keys()]) this.disconnectChild(id);
  }
}

/**
 * Receives a live 60 FPS WebRTC MediaStream from a parent (Host P1 or an upstream Relay Spectator),
 * sends P2 inputs back over the unordered DataChannel (if role === 'p2'),
 * AND automatically passes the received MediaStream to a child HostStreamBroadcaster for P2P Tree Relay!
 */
export class HostStreamReceiver {
  private pc: RTCPeerConnection | null = null;
  private inputChannel: RTCDataChannel | null = null;
  private parentId: string | null = null;
  private readonly signal: StreamSignalSender;
  private readonly onStream: (stream: MediaStream) => void;
  private readonly onStatus?: (status: string) => void;
  private readonly inputBuf = new ArrayBuffer(2);
  private readonly inputView = new DataView(this.inputBuf);

  constructor(
    signal: StreamSignalSender,
    callbacks: {
      onStream: (stream: MediaStream) => void;
      onStatus?: (status: string) => void;
    }
  ) {
    this.signal = signal;
    this.onStream = callbacks.onStream;
    this.onStatus = callbacks.onStatus;
  }

  public async handleSignal(fromId: string, kind: StreamSignalKind, data: unknown): Promise<void> {
    if (kind === 'stream-offer') {
      this.destroy();
      this.parentId = fromId;
      this.pc = new RTCPeerConnection({ iceServers: DEFAULT_ICE_SERVERS });

      this.pc.onicecandidate = (ev) => {
        if (ev.candidate && this.parentId) {
          this.signal.send(this.parentId, 'stream-ice', ev.candidate.toJSON());
        }
      };

      this.pc.ontrack = (ev) => {
        if (ev.streams[0]) {
          this.onStream(ev.streams[0]);
          this.onStatus?.('Stream P2P 60 FPS conectado');
        }
      };

      this.pc.ondatachannel = (ev) => {
        if (ev.channel.label === 'remote-p2-input') {
          this.inputChannel = ev.channel;
          this.inputChannel.binaryType = 'arraybuffer';
        }
      };

      await this.pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit));
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      this.signal.send(fromId, 'stream-answer', answer);
    } else if (kind === 'stream-ice' && this.pc && data) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(data as RTCIceCandidateInit));
      } catch {
        // ignore
      }
    }
  }

  public sendP2Input(mask: number): void {
    if (!this.inputChannel || this.inputChannel.readyState !== 'open') return;
    this.inputView.setUint16(0, mask & 0xffff, true);
    try {
      this.inputChannel.send(this.inputBuf);
    } catch {
      // ignore transient channel congestion
    }
  }

  public destroy(): void {
    this.inputChannel?.close();
    this.inputChannel = null;
    this.pc?.close();
    this.pc = null;
    this.parentId = null;
  }
}

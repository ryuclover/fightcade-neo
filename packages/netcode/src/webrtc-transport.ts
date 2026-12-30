import { decodePacket, encodePacket, PacketType, type NetPacket } from './protocol.js';

export interface WebRtcSignalSender {
  sendSignal(kind: 'offer' | 'answer' | 'ice' | 'voice-offer' | 'voice-answer' | 'voice-ice', data: unknown): void;
}

export interface WebRtcTransportCallbacks {
  onOpen?: () => void;
  onClose?: () => void;
  onPacket?: (packet: NetPacket) => void;
  onStats?: (stats: { rttMs: number; jitterMs: number; packetLossPct: number }) => void;
  onRemoteVoiceStream?: (stream: MediaStream) => void;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

/**
 * Unordered, unreliable WebRTC DataChannel transport (UDP-like P2P for rollback netcode).
 * Zero server bandwidth for gameplay traffic.
 */
export class WebRtcP2PTransport {
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private voiceStream: MediaStream | null = null;
  private readonly signalSender: WebRtcSignalSender;
  private readonly callbacks: WebRtcTransportCallbacks;
  private readonly iceServers: RTCIceServer[];

  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private rttMs = 0;
  private jitterMs = 0;
  private pingsSent = 0;
  private pongsReceived = 0;

  constructor(
    signalSender: WebRtcSignalSender,
    callbacks: WebRtcTransportCallbacks,
    iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS
  ) {
    this.signalSender = signalSender;
    this.callbacks = callbacks;
    this.iceServers = iceServers;
  }

  public async connectAsInitiator(): Promise<void> {
    this.createPeerConnection();
    const dc = this.pc!.createDataChannel('fightcade-neo-inputs', {
      ordered: false,
      maxRetransmits: 0,
    });
    this.attachDataChannel(dc);

    const offer = await this.pc!.createOffer();
    await this.pc!.setLocalDescription(offer);
    this.signalSender.sendSignal('offer', offer);
  }

  public async handleSignal(
    kind: 'offer' | 'answer' | 'ice' | 'voice-offer' | 'voice-answer' | 'voice-ice',
    data: unknown
  ): Promise<void> {
    if (kind === 'offer') {
      if (!this.pc) this.createPeerConnection();
      await this.pc!.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit));
      const answer = await this.pc!.createAnswer();
      await this.pc!.setLocalDescription(answer);
      this.signalSender.sendSignal('answer', answer);
    } else if (kind === 'answer') {
      if (this.pc) {
        await this.pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit));
      }
    } else if (kind === 'ice') {
      if (this.pc && data) {
        try {
          await this.pc.addIceCandidate(new RTCIceCandidate(data as RTCIceCandidateInit));
        } catch {
          // Ignore stale ICE candidates during renegotiation
        }
      }
    }
  }

  /**
   * Optional WebRTC Audio track for Stage 7 King of the Hill Voice Chat.
   */
  public async toggleVoice(enable: boolean): Promise<boolean> {
    if (!this.pc) return false;
    if (enable) {
      if (!this.voiceStream) {
        this.voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        for (const track of this.voiceStream.getAudioTracks()) {
          this.pc.addTrack(track, this.voiceStream);
        }
        const offer = await this.pc.createOffer();
        await this.pc.setLocalDescription(offer);
        this.signalSender.sendSignal('offer', offer);
      } else {
        this.voiceStream.getAudioTracks().forEach((t) => (t.enabled = true));
      }
      return true;
    } else {
      this.voiceStream?.getAudioTracks().forEach((t) => (t.enabled = false));
      return false;
    }
  }

  public send(packet: NetPacket): boolean {
    if (!this.channel || this.channel.readyState !== 'open') return false;
    try {
      this.channel.send(encodePacket(packet));
      return true;
    } catch {
      return false;
    }
  }

  public isOpen(): boolean {
    return this.channel?.readyState === 'open';
  }

  public destroy(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.voiceStream?.getTracks().forEach((t) => t.stop());
    this.voiceStream = null;
    this.channel?.close();
    this.channel = null;
    this.pc?.close();
    this.pc = null;
  }

  private createPeerConnection(): void {
    this.pc = new RTCPeerConnection({ iceServers: this.iceServers });

    this.pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.signalSender.sendSignal('ice', ev.candidate.toJSON());
      }
    };

    this.pc.ondatachannel = (ev) => {
      this.attachDataChannel(ev.channel);
    };

    this.pc.ontrack = (ev) => {
      if (ev.streams[0]) {
        this.callbacks.onRemoteVoiceStream?.(ev.streams[0]);
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (this.pc?.connectionState === 'disconnected' || this.pc?.connectionState === 'failed') {
        this.callbacks.onClose?.();
      }
    };
  }

  private attachDataChannel(dc: RTCDataChannel): void {
    this.channel = dc;
    dc.binaryType = 'arraybuffer';

    dc.onopen = () => {
      this.startPingLoop();
      this.callbacks.onOpen?.();
    };

    dc.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.callbacks.onClose?.();
    };

    dc.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      const packet = decodePacket(ev.data);
      if (!packet) return;

      if (packet.type === PacketType.PING) {
        this.send({ type: PacketType.PONG, timestamp: packet.timestamp });
        return;
      }
      if (packet.type === PacketType.PONG) {
        this.pongsReceived++;
        const sampleRtt = Math.max(0, performance.now() - packet.timestamp);
        const diff = Math.abs(sampleRtt - this.rttMs);
        this.jitterMs = this.jitterMs === 0 ? diff : this.jitterMs * 0.8 + diff * 0.2;
        this.rttMs = this.rttMs === 0 ? sampleRtt : this.rttMs * 0.75 + sampleRtt * 0.25;
        const loss =
          this.pingsSent > 2
            ? Math.max(0, ((this.pingsSent - this.pongsReceived) / this.pingsSent) * 100)
            : 0;
        this.callbacks.onStats?.({
          rttMs: Math.round(this.rttMs),
          jitterMs: Number(this.jitterMs.toFixed(1)),
          packetLossPct: Number(loss.toFixed(1)),
        });
        return;
      }

      this.callbacks.onPacket?.(packet);
    };
  }

  private startPingLoop(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.isOpen()) {
        this.pingsSent++;
        this.send({ type: PacketType.PING, timestamp: performance.now() });
      }
    }, 1000);
  }
}

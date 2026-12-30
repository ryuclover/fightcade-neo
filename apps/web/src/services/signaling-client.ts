import type { ClientSignalMessage, ServerSignalMessage } from '@fightcade-neo/shared';

type SignalListener = (msg: ServerSignalMessage) => void;

export class SignalingClient {
  private ws: WebSocket | null = null;
  private url: string;
  private readonly listeners = new Set<SignalListener>();
  private readonly statusListeners = new Set<(connected: boolean) => void>();
  private connected = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: ClientSignalMessage[] = [];

  constructor(url?: string) {
    this.url =
      url ??
      import.meta.env.VITE_SIGNALING_URL ??
      (typeof window !== 'undefined' && window.location.protocol === 'https:'
        ? `wss://${window.location.host}/ws`
        : 'ws://localhost:8787');
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      this.ws = new WebSocket(this.url);
    } catch {
      this.setConnected(false);
      return;
    }

    this.ws.onopen = () => {
      this.setConnected(true);
      const pending = this.queue.splice(0, this.queue.length);
      for (const msg of pending) this.send(msg);
    };

    this.ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerSignalMessage;
        for (const fn of this.listeners) fn(msg);
      } catch {
        // ignore invalid messages
      }
    };

    this.ws.onclose = () => {
      this.setConnected(false);
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.connect(), 3500);
    };

    this.ws.onerror = () => {
      this.setConnected(false);
    };
  }

  public send(msg: ClientSignalMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      if (this.queue.length < 30) this.queue.push(msg);
    }
  }

  public subscribe(fn: SignalListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public onStatus(fn: (connected: boolean) => void): () => void {
    this.statusListeners.add(fn);
    fn(this.connected);
    return () => this.statusListeners.delete(fn);
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public destroy(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }

  private setConnected(val: boolean): void {
    if (this.connected === val) return;
    this.connected = val;
    for (const fn of this.statusListeners) fn(val);
  }
}

/**
 * Zero-Cost Production Signaling Adapter for Cloudflare Workers + Durable Objects.
 * Deploy with `wrangler deploy` on the Cloudflare Workers Free Tier to host
 * WebRTC signaling, lobbies, and chat at $0/month alongside the Vercel frontend.
 */

export interface Env {
  SIGNALING_HUB: DurableObjectNamespace;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Fightcade Neo Signaling Hub (WebSocket endpoint)', { status: 200 });
    }
    const hubId = env.SIGNALING_HUB.idFromName(url.searchParams.get('region') ?? 'global');
    const stub = env.SIGNALING_HUB.get(hubId);
    return stub.fetch(request);
  },
};

export class SignalingHub {
  private readonly sockets = new Map<string, WebSocket>();

  async fetch(_request: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const id = crypto.randomUUID();
    server.accept();
    this.sockets.set(id, server);

    server.send(JSON.stringify({ type: 'welcome', clientId: id, serverTime: Date.now() }));

    server.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (msg.type === 'rtc_signal' && msg.targetId) {
          const target = this.sockets.get(msg.targetId);
          target?.send(JSON.stringify({ ...msg, fromId: id }));
        } else {
          // Broadcast room/lobby events to peers
          for (const [peerId, sock] of this.sockets.entries()) {
            if (peerId !== id) sock.send(String(event.data));
          }
        }
      } catch {
        // ignore malformed packets
      }
    });

    server.addEventListener('close', () => {
      this.sockets.delete(id);
    });

    return new Response(null, { status: 101, webSocket: client });
  }
}

declare global {
  interface DurableObjectNamespace {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(req: Request): Promise<Response> };
  }
  class WebSocketPair {
    0: WebSocket;
    1: WebSocket;
  }
  interface ResponseInit {
    webSocket?: WebSocket;
  }
}

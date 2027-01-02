import { joinRoom, type MessageAction, type Room } from 'trystero';
import {
  decodeUdpPacket,
  encodeGgpoBatchPacket,
  encodeLockstepBatchPacket,
  encodeP2InputPacket,
} from './p2p-protocol.js';
import type {
  ActiveMatchInfo,
  ChallengeOffer,
  ChatMessage,
  LobbyPlayer,
  MatchFormat,
  PlayerStatus,
  RankTier,
  RoomMember,
  RoomState,
} from '@fightcade-neo/shared';

const APP_ID = 'fightcade-neo-p2p-v1';

/**
 * Low-latency WebRTC ICE config: Cloudflare + Google STUN servers + optional Cloudflare Calls TURN
 * (1 TB/month free with São Paulo / Rio / Fortaleza edge relays via VITE_TURN_URL / USER / CREDENTIAL).
 */
function buildRtcConfig(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  if (env.VITE_TURN_URL && env.VITE_TURN_USER && env.VITE_TURN_CREDENTIAL) {
    iceServers.push({
      urls: env.VITE_TURN_URL.split(',').map((s) => s.trim()).filter(Boolean),
      username: env.VITE_TURN_USER,
      credential: env.VITE_TURN_CREDENTIAL,
    });
  }
  return { iceServers, iceCandidatePoolSize: 4 };
}

const RTC_CONFIG = buildRtcConfig();

export interface SelfPresencePayload {
  id: string;
  nickname: string;
  country: string;
  avatarSrc: string;
  rating: number;
  rankTier: RankTier;
  status: PlayerStatus;
  romReady: boolean;
  searchingQuickMatch: boolean;
  searchingRanked?: boolean;
  currentRoomCode?: string;
  activeMatch?: ActiveMatchInfo;
}

export interface ExtendedLobbyPlayer extends LobbyPlayer {
  peerId: string;
  avatarSrc: string;
  romReady: boolean;
  searchingQuickMatch: boolean;
  searchingRanked: boolean;
}

export interface GlobalOnlinePlayer {
  id: string;
  peerId: string;
  username: string;
  nickname: string;
  country: string;
  avatarSrc: string;
  bio: string;
  favoriteChar: string;
  wins: number;
  losses: number;
  rating: number;
  rankTier: RankTier;
  status: PlayerStatus;
  currentGameId: string;
  currentRoomCode?: string;
  readyGameIds: string[];
  pingMs: number;
}

export interface PublicRoomListing {
  code: string;
  gameId: string;
  gameTitle: string;
  hostName: string;
  p1Name: string;
  p1AvatarSrc?: string;
  p2Name: string | null;
  p2AvatarSrc?: string | null;
  format: MatchFormat;
  mode: 'versus' | 'koth' | 'tournament';
  status: 'waiting' | 'in-match';
  playerCount: number;
  spectatorCount: number;
  /** Live 16:9 JPEG gameplay screenshot captured periodically by the Host */
  thumbnailDataUrl?: string;
  /** Rolling highlight frames of real gameplay moments used as an animated GIF preview when waiting */
  highlightFrames?: string[];
  updatedAt: number;
}

/**
 * Zero-cost serverless global directory of open rooms, online players, and cross-lobby direct challenges.
 */
export class P2PGlobalRoomsClient {
  private room: Room | null = null;
  private localPeerId = `g_${Math.random().toString(36).slice(2, 10)}`;
  private pubAction: MessageAction<PublicRoomListing | null> | null = null;
  private presAction: MessageAction<Omit<GlobalOnlinePlayer, 'peerId' | 'pingMs'>> | null = null;
  private chalAction: MessageAction<{
    kind: 'offer' | 'accept' | 'decline';
    challenge: ChallengeOffer;
    roomCode?: string;
    fromHasRom?: boolean;
    challengerIsHost?: boolean;
  }> | null = null;
  private socialAction: MessageAction<{
    kind: 'friend_req' | 'friend_acc' | 'dm';
    id: string;
    fromId: string;
    fromUsername: string;
    fromNickname: string;
    fromCountry: string;
    fromAvatarSrc: string;
    toId?: string;
    text?: string;
    timestamp: number;
  }> | null = null;

  private selfListing: PublicRoomListing | null = null;
  private selfPresence: Omit<GlobalOnlinePlayer, 'peerId' | 'pingMs'> | null = null;
  private readonly remoteListings = new Map<string, PublicRoomListing>();
  private readonly remotePlayers = new Map<string, GlobalOnlinePlayer>();
  private readonly peerRtt = new Map<string, number>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingsPaused = false;

  public onRoomsChange?: (rooms: PublicRoomListing[]) => void;
  public onPlayersChange?: (players: GlobalOnlinePlayer[]) => void;
  public onChallengeOffer?: (offer: ChallengeOffer, fromPeerId: string, fromHasRom: boolean) => void;
  public onChallengeAccepted?: (roomCode: string, gameId: string, format: MatchFormat, isHost: boolean) => void;
  public onChallengeDeclined?: (byNickname: string) => void;
  public onFriendRequest?: (req: { id: string; fromId: string; fromPeerId: string; fromUsername: string; fromNickname: string; fromCountry: string; fromAvatarSrc: string; createdAt: number }) => void;
  public onFriendAccepted?: (friend: { id: string; username: string; nickname: string; country: string; avatarSrc: string }) => void;
  public onDirectMessage?: (dm: { id: string; fromId: string; toId: string; senderName: string; text: string; timestamp: number }) => void;

  public connect(initialPresence?: Omit<GlobalOnlinePlayer, 'peerId' | 'pingMs'>): void {
    if (initialPresence) this.selfPresence = initialPresence;
    if (this.room) {
      if (this.selfPresence) void this.presAction?.send(this.selfPresence).catch(() => {});
      return;
    }
    const room = joinRoom({ appId: APP_ID, rtcConfig: RTC_CONFIG }, 'global:open-rooms');
    this.room = room;

    void room.getSelf().then((info) => {
      this.localPeerId = info.peerId;
      emitPlayers();
    }).catch(() => {});

    const pubAction = room.makeAction<PublicRoomListing | null>('grooms');
    const presAction = room.makeAction<Omit<GlobalOnlinePlayer, 'peerId' | 'pingMs'>>('gpres');
    const chalAction = room.makeAction<{
      kind: 'offer' | 'accept' | 'decline';
      challenge: ChallengeOffer;
      roomCode?: string;
      fromHasRom?: boolean;
      challengerIsHost?: boolean;
    }>('gchal');
    const socialAction = room.makeAction<{
      kind: 'friend_req' | 'friend_acc' | 'dm';
      id: string;
      fromId: string;
      fromUsername: string;
      fromNickname: string;
      fromCountry: string;
      fromAvatarSrc: string;
      toId?: string;
      text?: string;
      timestamp: number;
    }>('gsoc');
    this.pubAction = pubAction;
    this.presAction = presAction;
    this.chalAction = chalAction;
    this.socialAction = socialAction;

    const emitRooms = () => {
      const map = new Map<string, PublicRoomListing>();
      if (this.selfListing) map.set(this.selfListing.code, this.selfListing);
      for (const listing of this.remoteListings.values()) {
        map.set(listing.code, listing);
      }
      const list = Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      this.onRoomsChange?.(list);
    };

    const emitPlayers = () => {
      const byId = new Map<string, GlobalOnlinePlayer>();
      if (this.selfPresence) {
        byId.set(this.selfPresence.id, { ...this.selfPresence, peerId: this.localPeerId, pingMs: 0 });
      }
      for (const p of this.remotePlayers.values()) {
        if (this.selfPresence && p.id === this.selfPresence.id) continue;
        const nextPing = this.peerRtt.get(p.peerId) ?? p.pingMs;
        const existing = byId.get(p.id);
        if (!existing || nextPing < existing.pingMs) {
          byId.set(p.id, { ...p, pingMs: nextPing });
        }
      }
      this.onPlayersChange?.(Array.from(byId.values()));
    };

    pubAction.onMessage((listing, { peerId }) => {
      if (listing) this.remoteListings.set(peerId, listing);
      else this.remoteListings.delete(peerId);
      emitRooms();
    });

    presAction.onMessage((data, { peerId }) => {
      this.remotePlayers.set(peerId, {
        ...data,
        peerId,
        pingMs: this.peerRtt.get(peerId) ?? 20,
      });
      emitPlayers();
    });

    chalAction.onMessage((payload, { peerId }) => {
      if (payload.kind === 'offer') {
        this.onChallengeOffer?.(payload.challenge, peerId, Boolean(payload.fromHasRom));
      } else if (payload.kind === 'accept' && payload.roomCode) {
        this.onChallengeAccepted?.(
          payload.roomCode,
          payload.challenge.gameId,
          payload.challenge.format,
          payload.challengerIsHost !== false
        );
      } else if (payload.kind === 'decline') {
        this.onChallengeDeclined?.(payload.challenge.toNickname);
      }
    });

    socialAction.onMessage((payload, { peerId }) => {
      if (payload.kind === 'friend_req') {
        this.onFriendRequest?.({
          id: payload.id,
          fromId: payload.fromId,
          fromPeerId: peerId,
          fromUsername: payload.fromUsername,
          fromNickname: payload.fromNickname,
          fromCountry: payload.fromCountry,
          fromAvatarSrc: payload.fromAvatarSrc,
          createdAt: payload.timestamp,
        });
      } else if (payload.kind === 'friend_acc') {
        this.onFriendAccepted?.({
          id: payload.fromId,
          username: payload.fromUsername,
          nickname: payload.fromNickname,
          country: payload.fromCountry,
          avatarSrc: payload.fromAvatarSrc,
        });
      } else if (payload.kind === 'dm' && payload.text) {
        this.onDirectMessage?.({
          id: payload.id,
          fromId: payload.fromId,
          toId: payload.toId ?? '',
          senderName: payload.fromNickname,
          text: payload.text,
          timestamp: payload.timestamp,
        });
      }
    });

    const measurePeer = (peerId: string) => {
      void room.ping(peerId).then((ms) => {
        this.peerRtt.set(peerId, Math.max(1, Math.round(ms)));
        emitPlayers();
      }).catch(() => {});
    };

    room.onPeerJoin(({ peerId }) => {
      if (this.selfListing) {
        void pubAction.send(this.selfListing, { target: peerId }).catch(() => {});
      }
      if (this.selfPresence) {
        void presAction.send(this.selfPresence, { target: peerId }).catch(() => {});
      }
      measurePeer(peerId);
    });

    room.onPeerLeave(({ peerId }) => {
      const removedRoom = this.remoteListings.delete(peerId);
      const removedPlayer = this.remotePlayers.delete(peerId);
      this.peerRtt.delete(peerId);
      if (removedRoom) emitRooms();
      if (removedPlayer) emitPlayers();
    });

    emitRooms();
    emitPlayers();

    this.pingTimer = setInterval(() => {
      if (this.pingsPaused) return;
      for (const peerId of this.remotePlayers.keys()) {
        measurePeer(peerId);
      }
    }, 6000);
  }

  public setPingsPaused(paused: boolean): void {
    this.pingsPaused = paused;
  }

  public updatePresence(presence: Omit<GlobalOnlinePlayer, 'peerId' | 'pingMs'>): void {
    this.selfPresence = presence;
    void this.presAction?.send(presence).catch(() => {});
    const byId = new Map<string, GlobalOnlinePlayer>();
    byId.set(presence.id, { ...presence, peerId: this.localPeerId, pingMs: 0 });
    for (const p of this.remotePlayers.values()) {
      if (p.id === presence.id) continue;
      const nextPing = this.peerRtt.get(p.peerId) ?? p.pingMs;
      const existing = byId.get(p.id);
      if (!existing || nextPing < existing.pingMs) {
        byId.set(p.id, { ...p, pingMs: nextPing });
      }
    }
    this.onPlayersChange?.(Array.from(byId.values()));
  }

  public publishRoom(listing: PublicRoomListing | null): void {
    this.selfListing = listing;
    void this.pubAction?.send(listing).catch(() => {});
    const map = new Map<string, PublicRoomListing>();
    if (this.selfListing) map.set(this.selfListing.code, this.selfListing);
    for (const r of this.remoteListings.values()) map.set(r.code, r);
    this.onRoomsChange?.(Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt));
  }

  public sendChallenge(targetPeerId: string, offer: ChallengeOffer, fromHasRom = true): void {
    void this.chalAction?.send({ kind: 'offer', challenge: offer, fromHasRom }, { target: targetPeerId }).catch(() => {});
  }

  public respondChallenge(
    targetPeerId: string,
    offer: ChallengeOffer,
    accept: boolean,
    roomCode?: string,
    challengerIsHost = true
  ): void {
    void this.chalAction?.send(
      { kind: accept ? 'accept' : 'decline', challenge: offer, roomCode, challengerIsHost },
      { target: targetPeerId }
    ).catch(() => {});
  }

  public sendFriendRequest(targetPeerId: string): void {
    if (!this.selfPresence) return;
    void this.socialAction?.send(
      {
        kind: 'friend_req',
        id: `fr_${Date.now().toString(36)}`,
        fromId: this.selfPresence.id,
        fromUsername: this.selfPresence.username,
        fromNickname: this.selfPresence.nickname,
        fromCountry: this.selfPresence.country,
        fromAvatarSrc: this.selfPresence.avatarSrc,
        timestamp: Date.now(),
      },
      { target: targetPeerId }
    ).catch(() => {});
  }

  public acceptFriendRequest(targetPeerId: string): void {
    if (!this.selfPresence) return;
    void this.socialAction?.send(
      {
        kind: 'friend_acc',
        id: `fa_${Date.now().toString(36)}`,
        fromId: this.selfPresence.id,
        fromUsername: this.selfPresence.username,
        fromNickname: this.selfPresence.nickname,
        fromCountry: this.selfPresence.country,
        fromAvatarSrc: this.selfPresence.avatarSrc,
        timestamp: Date.now(),
      },
      { target: targetPeerId }
    ).catch(() => {});
  }

  public sendDirectMessage(targetPeerId: string, toId: string, text: string): { id: string; fromId: string; toId: string; senderName: string; text: string; timestamp: number } | null {
    if (!this.selfPresence || !text.trim()) return null;
    const dm = {
      id: `dm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      fromId: this.selfPresence.id,
      toId,
      senderName: this.selfPresence.nickname,
      text: text.trim().slice(0, 400),
      timestamp: Date.now(),
    };
    void this.socialAction?.send(
      {
        kind: 'dm',
        id: dm.id,
        fromId: this.selfPresence.id,
        fromUsername: this.selfPresence.username,
        fromNickname: this.selfPresence.nickname,
        fromCountry: this.selfPresence.country,
        fromAvatarSrc: this.selfPresence.avatarSrc,
        toId,
        text: dm.text,
        timestamp: dm.timestamp,
      },
      { target: targetPeerId }
    ).catch(() => {});
    return dm;
  }

  public disconnect(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    void this.room?.leave().catch(() => {});
    this.room = null;
    this.pubAction = null;
    this.presAction = null;
    this.chalAction = null;
    this.remoteListings.clear();
    this.remotePlayers.clear();
    this.peerRtt.clear();
  }
}

export function generateRoomCode(prefix = ''): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = prefix;
  while (out.length < 6) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Zero-cost serverless P2P Lobby manager (Trystero v0.27 over public Nostr relays + direct WebRTC).
 * Handles real presence, live RTT ping, real chat, direct challenges, active matches, and Quick Match pairing.
 */
export class P2PLobbyClient {
  private room: Room | null = null;
  private gameId = '';
  private localPeerId = `local_${Math.random().toString(36).slice(2, 10)}`;
  private selfPresence: SelfPresencePayload | null = null;
  private readonly peers = new Map<string, ExtendedLobbyPlayer>();
  private readonly peerRtt = new Map<string, number>();

  private presAction: MessageAction<SelfPresencePayload> | null = null;
  private chatAction: MessageAction<ChatMessage> | null = null;
  private chalAction: MessageAction<{
    kind: 'offer' | 'accept' | 'decline';
    challenge: ChallengeOffer;
    roomCode?: string;
    fromHasRom?: boolean;
    challengerIsHost?: boolean;
  }> | null = null;
  private qmAction: MessageAction<{ roomCode: string; gameId: string; hostPeerId: string; guestPeerId: string; ranked?: boolean }> | null = null;

  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingsPaused = false;
  private qmLock = false;

  public onPeersChange?: (players: ExtendedLobbyPlayer[], activeMatches: ActiveMatchInfo[]) => void;
  public onChatMessage?: (msg: ChatMessage) => void;
  public onChallengeOffer?: (offer: ChallengeOffer, fromPeerId: string, fromHasRom: boolean) => void;
  public onChallengeAccepted?: (roomCode: string, gameId: string, format: MatchFormat, isHost: boolean) => void;
  public onChallengeDeclined?: (byNickname: string) => void;
  public onQuickMatchFound?: (roomCode: string, gameId: string, isHost: boolean, ranked: boolean) => void;

  public getPeerId(): string {
    return this.localPeerId;
  }

  public join(gameId: string, self: SelfPresencePayload): void {
    this.leave();
    this.gameId = gameId;
    this.selfPresence = self;
    this.qmLock = false;

    const room = joinRoom({ appId: APP_ID, rtcConfig: RTC_CONFIG }, `lobby:${gameId}`);
    this.room = room;

    void room.getSelf().then((info) => {
      this.localPeerId = info.peerId;
      emitState();
    }).catch(() => {});

    const presAction = room.makeAction<SelfPresencePayload>('pres');
    const chatAction = room.makeAction<ChatMessage>('chat');
    const chalAction = room.makeAction<{
      kind: 'offer' | 'accept' | 'decline';
      challenge: ChallengeOffer;
      roomCode?: string;
      fromHasRom?: boolean;
      challengerIsHost?: boolean;
    }>('chal');
    const qmAction = room.makeAction<{ roomCode: string; gameId: string; hostPeerId: string; guestPeerId: string; ranked?: boolean }>('qm');

    this.presAction = presAction;
    this.chatAction = chatAction;
    this.chalAction = chalAction;
    this.qmAction = qmAction;

    const activeMatchesByPeer = new Map<string, ActiveMatchInfo>();

    const emitState = () => {
      const byId = new Map<string, ExtendedLobbyPlayer>();
      if (this.selfPresence) {
        byId.set(this.selfPresence.id, {
          id: this.selfPresence.id,
          peerId: this.localPeerId,
          nickname: this.selfPresence.nickname,
          country: this.selfPresence.country,
          avatarColor: '#e11d48',
          avatarSrc: this.selfPresence.avatarSrc,
          status: this.selfPresence.status,
          pingMs: 0,
          rankTier: this.selfPresence.rankTier,
          rating: this.selfPresence.rating,
          currentGameId: this.gameId,
          currentRoomCode: this.selfPresence.currentRoomCode,
          romReady: this.selfPresence.romReady,
          searchingQuickMatch: this.selfPresence.searchingQuickMatch,
          searchingRanked: Boolean(this.selfPresence.searchingRanked),
        });
      }
      for (const p of this.peers.values()) {
        if (this.selfPresence && p.id === this.selfPresence.id) continue;
        const nextPing = this.peerRtt.get(p.peerId) ?? p.pingMs;
        const existing = byId.get(p.id);
        if (!existing || nextPing < existing.pingMs) {
          byId.set(p.id, { ...p, pingMs: nextPing });
        }
      }
      const matchesByCode = new Map<string, ActiveMatchInfo>();
      if (this.selfPresence?.activeMatch) {
        matchesByCode.set(this.selfPresence.activeMatch.roomCode, this.selfPresence.activeMatch);
      }
      for (const m of activeMatchesByPeer.values()) {
        if (!matchesByCode.has(m.roomCode)) matchesByCode.set(m.roomCode, m);
      }
      this.onPeersChange?.(Array.from(byId.values()), Array.from(matchesByCode.values()));
    };

    const tryPairQuickMatch = () => {
      if (this.qmLock || !this.selfPresence) return;
      const wantRanked = Boolean(this.selfPresence.searchingRanked);
      const wantQuick = Boolean(this.selfPresence.searchingQuickMatch);
      if (!wantRanked && !wantQuick) return;

      // Sort candidates by closest ELO rating when searching Ranked!
      const candidates = Array.from(this.peers.values())
        .filter((remote) => remote.id !== this.selfPresence!.id)
        .filter((remote) => (wantRanked ? remote.searchingRanked : remote.searchingQuickMatch))
        .sort(
          (a, b) =>
            Math.abs(a.rating - this.selfPresence!.rating) -
            Math.abs(b.rating - this.selfPresence!.rating)
        );

      for (const remote of candidates) {
        const iCanHost = this.selfPresence.romReady;
        const theyCanHost = remote.romReady;
        if (!iCanHost && !theyCanHost) continue;

        const iAmLeader =
          (iCanHost && !theyCanHost) ||
          (iCanHost && theyCanHost && this.localPeerId < remote.peerId);

        if (iAmLeader) {
          this.qmLock = true;
          const code = generateRoomCode(wantRanked ? 'RK' : 'QM');
          void qmAction.send(
            {
              roomCode: code,
              gameId: this.gameId,
              hostPeerId: this.localPeerId,
              guestPeerId: remote.peerId,
              ranked: wantRanked,
            },
            { target: remote.peerId }
          ).catch(() => {});
          this.onQuickMatchFound?.(code, this.gameId, true, wantRanked);
        }
        break;
      }
    };

    presAction.onMessage((data, { peerId }) => {
      this.peers.set(peerId, {
        id: data.id,
        peerId,
        nickname: data.nickname,
        country: data.country,
        avatarColor: '#e11d48',
        avatarSrc: data.avatarSrc,
        status: data.status,
        pingMs: this.peerRtt.get(peerId) ?? 18,
        rankTier: data.rankTier,
        rating: data.rating,
        currentGameId: this.gameId,
        currentRoomCode: data.currentRoomCode,
        romReady: data.romReady,
        searchingQuickMatch: data.searchingQuickMatch,
        searchingRanked: Boolean(data.searchingRanked),
      });
      if (data.activeMatch) activeMatchesByPeer.set(peerId, data.activeMatch);
      else activeMatchesByPeer.delete(peerId);
      emitState();
      tryPairQuickMatch();
    });

    chatAction.onMessage((msg) => {
      this.onChatMessage?.(msg);
    });

    chalAction.onMessage((payload, { peerId }) => {
      if (payload.kind === 'offer') {
        this.onChallengeOffer?.(payload.challenge, peerId, Boolean(payload.fromHasRom));
      } else if (payload.kind === 'accept' && payload.roomCode) {
        this.onChallengeAccepted?.(
          payload.roomCode,
          payload.challenge.gameId,
          payload.challenge.format,
          payload.challengerIsHost !== false
        );
      } else if (payload.kind === 'decline') {
        this.onChallengeDeclined?.(payload.challenge.toNickname);
      }
    });

    qmAction.onMessage((payload) => {
      if (this.qmLock) return;
      if (payload.guestPeerId === this.localPeerId) {
        this.qmLock = true;
        this.onQuickMatchFound?.(payload.roomCode, payload.gameId, false, Boolean(payload.ranked));
      }
    });

    const measurePeer = (peerId: string) => {
      void room.ping(peerId).then((ms) => {
        this.peerRtt.set(peerId, Math.max(1, Math.round(ms)));
        emitState();
      }).catch(() => {});
    };

    room.onPeerJoin(({ peerId }) => {
      if (this.selfPresence) {
        void presAction.send(this.selfPresence, { target: peerId }).catch(() => {});
      }
      measurePeer(peerId);
    });

    room.onPeerLeave(({ peerId }) => {
      this.peers.delete(peerId);
      this.peerRtt.delete(peerId);
      activeMatchesByPeer.delete(peerId);
      emitState();
    });

    // Emit initial self presence immediately so lobby shows real user count (>= 1)
    emitState();

    this.pingTimer = setInterval(() => {
      if (this.pingsPaused) return;
      for (const peerId of this.peers.keys()) {
        measurePeer(peerId);
      }
    }, 5000);
  }

  public setPingsPaused(paused: boolean): void {
    this.pingsPaused = paused;
  }

  public updatePresence(patch: Partial<SelfPresencePayload>): void {
    if (!this.selfPresence) return;
    this.selfPresence = { ...this.selfPresence, ...patch };
    if (!this.selfPresence.searchingQuickMatch && !this.selfPresence.searchingRanked) {
      this.qmLock = false;
    }
    void this.presAction?.send(this.selfPresence).catch(() => {});
  }

  public sendChat(text: string): ChatMessage | null {
    if (!this.selfPresence) return null;
    const msg: ChatMessage = {
      id: `lc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      channelId: this.gameId,
      senderId: this.selfPresence.id,
      senderName: this.selfPresence.nickname,
      text: text.trim().slice(0, 300),
      timestamp: Date.now(),
      kind: 'user',
    };
    void this.chatAction?.send(msg).catch(() => {});
    return msg;
  }

  public sendChallenge(targetPeerId: string, offer: ChallengeOffer, fromHasRom = true): void {
    void this.chalAction?.send({ kind: 'offer', challenge: offer, fromHasRom }, { target: targetPeerId }).catch(() => {});
  }

  public respondChallenge(
    targetPeerId: string,
    offer: ChallengeOffer,
    accept: boolean,
    roomCode?: string,
    challengerIsHost = true
  ): void {
    void this.chalAction?.send(
      { kind: accept ? 'accept' : 'decline', challenge: offer, roomCode, challengerIsHost },
      { target: targetPeerId }
    ).catch(() => {});
  }

  public leave(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    void this.room?.leave().catch(() => {});
    this.room = null;
    this.peers.clear();
    this.peerRtt.clear();
    this.presAction = null;
    this.chatAction = null;
    this.chalAction = null;
    this.qmAction = null;
  }
}

/**
 * Zero-cost serverless P2P Room Session (handles Invite Links `/?room=CODE`, KOTH, Room Chat,
 * 60 FPS WebRTC MediaStream Host->P2/Spectators, and 60Hz P2 controller inputs!).
 */
export type StreamQualityPreset = 'low-latency' | 'balanced' | 'high';

const QUALITY_BITRATE: Record<StreamQualityPreset, number> = {
  'low-latency': 3_000_000, // 3.0 Mbps — sharp 384x224 pixel-art with low latency
  balanced: 4_500_000,      // 4.5 Mbps
  high: 7_000_000,          // 7.0 Mbps — crisp arcade quality
};

export interface LiveRtcTelemetry {
  codec: string | null;
  jitterMs: number;
  packetLossPct: number;
  bitrateKbps: number;
}

export class P2PRoomSession {
  private room: Room | null = null;
  private state: RoomState | null = null;
  private isHost = false;
  private selfMemberId = '';
  private hostMigrateTimer: number | null = null;
  private publishedStream: MediaStream | null = null;
  private latestRemoteStream: MediaStream | null = null;
  private streamQuality: StreamQualityPreset = 'low-latency';
  private readonly udpChannels = new Map<string, RTCDataChannel>();
  private readonly romChannels = new Map<string, RTCDataChannel>();
  private fastChannelBusy = false;

  private stateAction: MessageAction<RoomState> | null = null;
  private cmdAction: MessageAction<Record<string, unknown>> | null = null;
  private chatAction: MessageAction<ChatMessage> | null = null;
  private startAction: MessageAction<{ seed: number; p1Id: string; p2Id: string; transportMode: 'host-stream' | 'rollback' }> | null = null;
  private p2InAction: MessageAction<number> | null = null;
  private romCtlAction: MessageAction<{ kind: 'req' | 'err'; message?: string }> | null = null;
  private romBinAction: MessageAction<Blob> | null = null;
  private lsInAction: MessageAction<Array<[number, number]>> | null = null;
  private lsReadyAction: MessageAction<{ role: 'p1' | 'p2' }> | null = null;
  private pauseAction: MessageAction<{ paused: boolean; by: string }> | null = null;
  private resetAction: MessageAction<{ by: string }> | null = null;
  private syncStateAction: MessageAction<Blob> | null = null;
  private screenSigAction: MessageAction<{ sig: number[]; ts: number }> | null = null;
  private ggpoChecksumAction: MessageAction<{ frame: number; csum: number }> | null = null;
  private rankedResultAction: MessageAction<{ winnerRole: 'p1' | 'p2'; p1Rating: number; p2Rating: number; gameId: string }> | null = null;

  public onStateChange?: (room: RoomState) => void;
  public onChatMessage?: (msg: ChatMessage) => void;
  public onMatchStarted?: (payload: { seed: number; p1Id: string; p2Id: string; transportMode: 'host-stream' | 'rollback' }) => void;
  public onRemoteStream?: (stream: MediaStream, fromPeerId: string) => void;
  public onRemoteP2Input?: (mask: number) => void;
  public onRomRequested?: (fromPeerId: string) => void;
  public onRomReceiveProgress?: (
    percent: number,
    fileName: string,
    totalBytes: number,
    speedMBps?: number,
    etaSec?: number
  ) => void;
  public onRomReceived?: (fileName: string, blob: Blob) => void;
  public onRomError?: (message: string) => void;
  public onLockstepInput?: (frame: number, mask: number) => void;
  public onGgpoPacket?: (
    remoteAckFrame: number,
    remoteCurrentFrame: number,
    entries: Array<[number, number]>,
    sharedDelay: number
  ) => void;
  public onLockstepReady?: (role: 'p1' | 'p2') => void;
  public onUdpChannelState?: (active: boolean) => void;
  public onRemotePauseState?: (paused: boolean, byNickname: string) => void;
  public onRemoteRestartMatch?: (byNickname: string) => void;
  public onSyncStateReceived?: (stateBytes: Uint8Array, frame: number) => void;
  public onRemoteGgpoChecksum?: (frame: number, csum: number) => void;
  public onRemoteScreenSig?: (sig: number[], ts: number) => void;
  public onRankedResult?: (payload: { winnerRole: 'p1' | 'p2'; p1Rating: number; p2Rating: number; gameId: string }) => void;

  public open(opts: {
    code: string;
    gameId: string;
    format: MatchFormat;
    mode: 'versus' | 'koth' | 'tournament';
    isHost: boolean;
    preferredRole?: 'p1' | 'p2' | 'spectator';
    member: Omit<RoomMember, 'role'>;
  }): void {
    this.close();
    const code = opts.code.toUpperCase();
    this.isHost = opts.isHost;
    this.selfMemberId = opts.member.id;

    const room = joinRoom({ appId: APP_ID, rtcConfig: RTC_CONFIG }, `room:${code}`);
    this.room = room;

    const stateAction = room.makeAction<RoomState>('rstate');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cmdAction = room.makeAction<any>('rcmd');
    const chatAction = room.makeAction<ChatMessage>('rchat');
    const startAction = room.makeAction<{ seed: number; p1Id: string; p2Id: string; transportMode: 'host-stream' | 'rollback' }>('rstart');
    const p2InAction = room.makeAction<number>('p2in');
    const romCtlAction = room.makeAction<{ kind: 'req' | 'err'; message?: string }>('romctl');
    const romBinAction = room.makeAction<Blob>('rombin');
    const lsInAction = room.makeAction<Array<[number, number]>>('lsin');
    const lsReadyAction = room.makeAction<{ role: 'p1' | 'p2' }>('lsrdy');
    const pauseAction = room.makeAction<{ paused: boolean; by: string }>('rpause');
    const resetAction = room.makeAction<{ by: string }>('rreset');
    const syncStateAction = room.makeAction<Blob>('rsync');
    const screenSigAction = room.makeAction<{ sig: number[]; ts: number }>('rsig');
    const ggpoChecksumAction = room.makeAction<{ frame: number; csum: number }>('gchk');
    const rankedResultAction = room.makeAction<{ winnerRole: 'p1' | 'p2'; p1Rating: number; p2Rating: number; gameId: string }>('rkres');

    this.stateAction = stateAction;
    this.cmdAction = cmdAction;
    this.chatAction = chatAction;
    this.startAction = startAction;
    this.p2InAction = p2InAction;
    this.romCtlAction = romCtlAction;
    this.romBinAction = romBinAction;
    this.lsInAction = lsInAction;
    this.lsReadyAction = lsReadyAction;
    this.pauseAction = pauseAction;
    this.resetAction = resetAction;
    this.syncStateAction = syncStateAction;
    this.screenSigAction = screenSigAction;
    this.ggpoChecksumAction = ggpoChecksumAction;
    this.rankedResultAction = rankedResultAction;

    const peerIdToMemberId = new Map<string, string>();

    if (opts.isHost) {
      this.state = {
        code,
        gameId: opts.gameId,
        format: opts.format,
        mode: opts.mode,
        transportMode: 'rollback',
        kothRule: 'winner-stays',
        hostId: opts.member.id,
        members: [{ ...opts.member, role: 'p1' }],
        queue: [],
        score: { p1: 0, p2: 0 },
        streak: 0,
        status: 'waiting',
        createdAt: Date.now(),
      };
      this.onStateChange?.(this.state);
    } else {
      this.state = {
        code,
        gameId: opts.gameId,
        format: opts.format,
        mode: opts.mode,
        transportMode: 'rollback',
        kothRule: 'winner-stays',
        hostId: '',
        members: [{ ...opts.member, role: opts.preferredRole ?? 'p2' }],
        queue: [],
        score: { p1: 0, p2: 0 },
        streak: 0,
        status: 'waiting',
        createdAt: Date.now(),
      };
      this.onStateChange?.(this.state);

      // If no host responds within 3s (e.g. original host left), promote self to host
      this.hostMigrateTimer = window.setTimeout(() => {
        this.hostMigrateTimer = null;
        this.ensureHostIfAlone();
      }, 3000);
    }

    const broadcastState = () => {
      if (!this.state) return;
      void stateAction.send(this.state).catch(() => {});
      this.onStateChange?.({ ...this.state, members: [...this.state.members] });
    };

    stateAction.onMessage((incoming) => {
      if (!this.isHost) {
        this.state = incoming;
        this.onStateChange?.(incoming);
      } else if (
        this.state &&
        incoming.hostId &&
        incoming.hostId !== this.selfMemberId &&
        incoming.members.length > this.state.members.length
      ) {
        // Yield host if an existing room with more players responds
        this.isHost = false;
        this.state = incoming;
        this.onStateChange?.(incoming);
      }
    });

    chatAction.onMessage((msg) => this.onChatMessage?.(msg));

    startAction.onMessage((payload) => {
      if (this.state) {
        this.state = { ...this.state, status: 'in-match' };
        this.onStateChange?.(this.state);
      }
      this.onMatchStarted?.(payload);
    });

    p2InAction.onMessage((mask) => {
      this.onRemoteP2Input?.(mask);
    });

    romCtlAction.onMessage((msg, { peerId }) => {
      if (msg.kind === 'req') {
        this.onRomRequested?.(peerId);
      } else if (msg.kind === 'err') {
        this.onRomError?.(msg.message ?? 'Erro ao transferir ROM temporária');
      }
    });

    romBinAction.onReceiveProgress((progress, { metadata }) => {
      const meta = (metadata ?? {}) as { fileName?: string; size?: number };
      this.onRomReceiveProgress?.(
        Math.min(100, Math.round(progress * 100)),
        String(meta.fileName ?? 'rom.zip'),
        Number(meta.size ?? 0)
      );
    });

    romBinAction.onMessage((data, { metadata }) => {
      const meta = (metadata ?? {}) as { fileName?: string };
      const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type: 'application/octet-stream' });
      this.onRomReceived?.(String(meta.fileName ?? 'rom.zip'), blob);
    });

    lsInAction.onMessage((batch) => {
      if (!Array.isArray(batch)) return;
      for (const entry of batch) {
        if (Array.isArray(entry) && entry.length >= 2) {
          this.onLockstepInput?.(entry[0], entry[1]);
        }
      }
    });

    lsReadyAction.onMessage(({ role }) => {
      this.onLockstepReady?.(role);
    });

    pauseAction.onMessage(({ paused, by }) => {
      this.onRemotePauseState?.(paused, by);
    });

    resetAction.onMessage(({ by }) => {
      this.onRemoteRestartMatch?.(by);
    });

    syncStateAction.onMessage((data, { metadata }) => {
      const meta = (metadata ?? {}) as { frame?: number };
      const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
      void blob.arrayBuffer().then((ab) => {
        this.onSyncStateReceived?.(new Uint8Array(ab), Number(meta.frame ?? 0));
      });
    });

    screenSigAction.onMessage(({ sig, ts }) => {
      if (Array.isArray(sig)) this.onRemoteScreenSig?.(sig, ts);
    });

    ggpoChecksumAction.onMessage(({ frame, csum }) => {
      if (typeof frame === 'number' && typeof csum === 'number') {
        this.onRemoteGgpoChecksum?.(frame, csum >>> 0);
      }
    });

    rankedResultAction.onMessage((payload) => {
      this.onRankedResult?.(payload);
    });

    cmdAction.onMessage((cmd, { peerId }) => {
      if (!this.isHost || !this.state) return;
      const action = String(cmd.action ?? '');

      if (action === 'join') {
        const m = cmd.member as Omit<RoomMember, 'role'>;
        const pref = cmd.preferredRole as RoomMember['role'] | undefined;
        peerIdToMemberId.set(peerId, m.id);
        const existing = this.state.members.find((x) => x.id === m.id);
        if (!existing) {
          const hasP1 = this.state.members.some((x) => x.role === 'p1');
          const hasP2 = this.state.members.some((x) => x.role === 'p2');
          const role: RoomMember['role'] =
            pref === 'spectator' ? 'spectator' : !hasP1 ? 'p1' : !hasP2 ? 'p2' : 'spectator';
          this.state.members.push({ ...m, role });
          if (role === 'spectator' && this.state.mode === 'koth') {
            this.state.queue.push(m.id);
          }
        }
        broadcastState();
        if (this.state.status === 'in-match' && this.publishedStream) {
          void room.addStream(this.publishedStream, { target: peerId }).catch(() => {});
          const p1 = this.state.members.find((x) => x.role === 'p1');
          const p2 = this.state.members.find((x) => x.role === 'p2');
          if (p1 && p2) {
            void startAction.send(
              { seed: 1, p1Id: p1.id, p2Id: p2.id, transportMode: this.state.transportMode },
              { target: peerId }
            ).catch(() => {});
          }
        }
      } else if (action === 'set_role') {
        const senderId = peerIdToMemberId.get(peerId);
        const memberId = String(cmd.memberId);
        if (!senderId || senderId !== memberId) return;
        const role = cmd.role as RoomMember['role'];
        if (role !== 'p1' && role !== 'p2' && role !== 'spectator') return;
        this.applyRoleChange(memberId, role);
        broadcastState();
      } else if (action === 'set_ready') {
        const senderId = peerIdToMemberId.get(peerId);
        const memberId = String(cmd.memberId);
        if (!senderId || senderId !== memberId) return;
        const m = this.state.members.find((x) => x.id === memberId);
        if (m) {
          m.ready = Boolean(cmd.ready);
          if (cmd.romHash !== undefined) m.romHash = (cmd.romHash as string | null) ?? null;
          broadcastState();
        }
      } else if (action === 'swap_sides') {
        const senderId = peerIdToMemberId.get(peerId);
        const sender = this.state.members.find((x) => x.id === senderId);
        if (!sender || (sender.role !== 'p1' && sender.role !== 'p2')) return;
        this.swapSides();
      }
    });

    room.onPeerStream((stream, { peerId }) => {
      this.latestRemoteStream = stream;
      this.tuneLowLatencyReceiver();
      this.onRemoteStream?.(stream, peerId);
    }, { replay: true });

    room.onPeerJoin(({ peerId }) => {
      this.attachUdpDataChannel(peerId);
      this.attachFastRomChannel(peerId);
      if (this.isHost && this.state) {
        void stateAction.send(this.state, { target: peerId }).catch(() => {});
        if (this.publishedStream) {
          void room.addStream(this.publishedStream, { target: peerId }).then(() => {
            this.boostVideoEncoding();
          }).catch(() => {});
        }
      } else {
        void cmdAction.send(
          { action: 'join', member: opts.member, preferredRole: opts.preferredRole },
          { target: peerId }
        ).catch(() => {});
      }
    });

    room.onPeerLeave(({ peerId }) => {
      const dc = this.udpChannels.get(peerId);
      if (dc) {
        try { dc.close(); } catch { /* ignore */ }
        this.udpChannels.delete(peerId);
        this.onUdpChannelState?.(this.hasOpenUdpChannel());
      }
      const rdc = this.romChannels.get(peerId);
      if (rdc) {
        try { rdc.close(); } catch { /* ignore */ }
        this.romChannels.delete(peerId);
      }
      if (!this.state) return;
      if (!this.isHost) {
        // Host Migration: if the host left and we are alone, take over as host
        if (Object.keys(room.getPeers()).length === 0) {
          this.ensureHostIfAlone();
        }
        return;
      }
      const memberId = peerIdToMemberId.get(peerId);
      peerIdToMemberId.delete(peerId);
      if (memberId) {
        this.state.members = this.state.members.filter((m) => m.id !== memberId);
        this.state.queue = this.state.queue.filter((id) => id !== memberId);
        broadcastState();
      }
    });
  }

  private ensureHostIfAlone(): boolean {
    if (this.isHost || !this.state || !this.room) return this.isHost;
    const connectedPeers = Object.keys(this.room.getPeers()).length;
    if (connectedPeers === 0 || !this.state.hostId) {
      this.isHost = true;
      const selfMember = this.state.members.find((m) => m.id === this.selfMemberId);
      this.state = {
        ...this.state,
        hostId: this.selfMemberId,
        members: selfMember ? [{ ...selfMember }] : this.state.members.map((m) => ({ ...m })),
      };
      void this.stateAction?.send(this.state).catch(() => {});
      this.onStateChange?.(this.state);
      return true;
    }
    return false;
  }

  private applyRoleChange(memberId: string, role: RoomMember['role']): void {
    if (!this.state) return;
    const member = this.state.members.find((m) => m.id === memberId);
    if (!member) return;
    if (role !== 'spectator') {
      const occupied = this.state.members.find((m) => m.role === role && m.id !== memberId);
      if (occupied) occupied.role = 'spectator';
    }
    member.role = role;
  }

  public setRole(memberId: string, role: RoomMember['role']): void {
    this.ensureHostIfAlone();
    if (this.isHost && this.state) {
      this.applyRoleChange(memberId, role);
      this.state = {
        ...this.state,
        members: this.state.members.map((m) => ({ ...m })),
      };
      void this.stateAction?.send(this.state).catch(() => {});
      this.onStateChange?.(this.state);
    } else {
      void this.cmdAction?.send({ action: 'set_role', memberId, role }).catch(() => {});
    }
  }

  public setTransport(transportMode: 'host-stream' | 'rollback'): void {
    this.ensureHostIfAlone();
    if (!this.isHost || !this.state) return;
    this.state = { ...this.state, transportMode };
    void this.stateAction?.send(this.state).catch(() => {});
    this.onStateChange?.(this.state);
  }

  public setReady(memberId: string, ready: boolean, romHash: string | null): void {
    this.ensureHostIfAlone();
    if (this.isHost && this.state) {
      const m = this.state.members.find((x) => x.id === memberId);
      if (m) {
        this.state = {
          ...this.state,
          members: this.state.members.map((x) =>
            x.id === memberId ? { ...x, ready, romHash } : { ...x }
          ),
        };
        void this.stateAction?.send(this.state).catch(() => {});
        this.onStateChange?.(this.state);
      }
    } else {
      void this.cmdAction?.send({ action: 'set_ready', memberId, ready, romHash }).catch(() => {});
    }
  }

  public updateScore(p1Delta: number, p2Delta: number, reset = false): void {
    this.ensureHostIfAlone();
    if (!this.isHost || !this.state) return;
    this.state = {
      ...this.state,
      score: reset
        ? { p1: 0, p2: 0 }
        : {
            p1: Math.max(0, this.state.score.p1 + p1Delta),
            p2: Math.max(0, this.state.score.p2 + p2Delta),
          },
    };
    void this.stateAction?.send(this.state).catch(() => {});
    this.onStateChange?.(this.state);
  }

  public swapSides(): void {
    this.ensureHostIfAlone();
    if (!this.state) return;
    if (!this.isHost) {
      void this.cmdAction?.send({ action: 'swap_sides' }).catch(() => {});
      return;
    }
    this.state = {
      ...this.state,
      members: this.state.members.map((m) => {
        if (m.role === 'p1') return { ...m, role: 'p2' as const };
        if (m.role === 'p2') return { ...m, role: 'p1' as const };
        return { ...m };
      }),
      score: { p1: this.state.score.p2, p2: this.state.score.p1 },
    };
    void this.stateAction?.send(this.state).catch(() => {});
    this.onStateChange?.(this.state);
  }

  public kothRotate(winner: 'p1' | 'p2'): void {
    if (!this.isHost || !this.state || this.state.queue.length === 0) return;
    const loserRole = winner === 'p1' ? 'p2' : 'p1';
    const loser = this.state.members.find((m) => m.role === loserRole);
    const nextId = this.state.queue.shift();
    const nextMember = this.state.members.find((m) => m.id === nextId);
    if (loser && nextMember) {
      loser.role = 'spectator';
      this.state.queue.push(loser.id);
      nextMember.role = loserRole;
      this.state.score = { p1: 0, p2: 0 };
      this.state.streak = winner === 'p1' ? this.state.streak + 1 : 1;
      void this.stateAction?.send(this.state).catch(() => {});
      this.onStateChange?.({ ...this.state, members: [...this.state.members] });
    }
  }

  public startMatch(): void {
    if (!this.isHost || !this.state) return;
    const p1 = this.state.members.find((m) => m.role === 'p1');
    const p2 = this.state.members.find((m) => m.role === 'p2');
    if (!p1 || !p2) return;
    this.state = { ...this.state, status: 'in-match' };
    void this.stateAction?.send(this.state).catch(() => {});
    this.onStateChange?.(this.state);
    const payload = {
      seed: Math.floor(Math.random() * 0xffffffff),
      p1Id: p1.id,
      p2Id: p2.id,
      transportMode: this.state.transportMode,
    };
    void this.startAction?.send(payload).catch(() => {});
    this.onMatchStarted?.(payload);
  }

  public sendChat(senderId: string, senderName: string, text: string): ChatMessage | null {
    if (!this.state) return null;
    const msg: ChatMessage = {
      id: `rc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      channelId: this.state.code,
      senderId,
      senderName,
      text: text.trim().slice(0, 300),
      timestamp: Date.now(),
      kind: 'user',
    };
    void this.chatAction?.send(msg).catch(() => {});
    return msg;
  }

  private tuneLowLatencyReceiver(): void {
    if (!this.room) return;
    const apply = () => {
      if (!this.room) return;
      for (const peer of Object.values(this.room.getPeers())) {
        const pc = peer.connection;
        if (!pc) continue;
        for (const receiver of pc.getReceivers()) {
          try {
            const r = receiver as RTCRtpReceiver & {
              playoutDelayHint?: number;
              jitterBufferTarget?: number;
            };
            if ('playoutDelayHint' in r) r.playoutDelayHint = 0;
            if ('jitterBufferTarget' in r) r.jitterBufferTarget = 0;
          } catch {
            // ignore unsupported browser property
          }
        }
      }
    };
    apply();
    setTimeout(apply, 500);
    setTimeout(apply, 2000);
  }

  private boostVideoEncoding(): void {
    if (!this.room) return;
    const targetBitrate = QUALITY_BITRATE[this.streamQuality];
    const apply = () => {
      if (!this.room) return;
      const peers = this.room.getPeers();
      for (const peer of Object.values(peers)) {
        const pc = peer.connection;
        if (!pc) continue;
        // Prefer GPU hardware-accelerated H.264 codec when available to cut CPU & encoding latency
        try {
          const caps = RTCRtpSender.getCapabilities?.('video');
          if (caps?.codecs?.length) {
            const h264 = caps.codecs.filter((c) => c.mimeType.toLowerCase() === 'video/h264');
            const others = caps.codecs.filter((c) => c.mimeType.toLowerCase() !== 'video/h264');
            if (h264.length > 0) {
              for (const tr of pc.getTransceivers()) {
                if (tr.sender.track?.kind === 'video' && typeof tr.setCodecPreferences === 'function') {
                  tr.setCodecPreferences([...h264, ...others]);
                }
              }
            }
          }
        } catch {
          // ignore if browser disallows changing codec prefs post-negotiation
        }
        for (const sender of pc.getSenders()) {
          if (sender.track?.kind !== 'video') continue;
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            const enc = params.encodings[0] as RTCRtpEncodingParameters & {
              priority?: string;
              networkPriority?: string;
            };
            enc.maxBitrate = targetBitrate;
            enc.maxFramerate = 60;
            enc.scaleResolutionDownBy = 1.0;
            enc.priority = 'high';
            enc.networkPriority = 'high';
            // Always maintain-resolution so packet loss never crushes pixel art into 108kbps blocks
            (params as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference =
              'maintain-resolution';
            void sender.setParameters(params).catch(() => {});
          } catch {
            // ignore unsupported browser parameter
          }
        }
      }
    };
    apply();
    setTimeout(apply, 600);
    setTimeout(apply, 2000);
    setTimeout(apply, 5000);
  }

  public setStreamQuality(preset: StreamQualityPreset): void {
    this.streamQuality = preset;
    if (this.publishedStream) {
      for (const track of this.publishedStream.getVideoTracks()) {
        try {
          if ('contentHint' in track) {
            track.contentHint = 'detail';
          }
        } catch {
          // ignore
        }
      }
    }
    this.boostVideoEncoding();
  }

  public publishVideoStream(stream: MediaStream): void {
    for (const track of stream.getVideoTracks()) {
      try {
        if ('contentHint' in track) {
          // 'detail' keeps crisp 2D arcade pixel art sharp instead of crushing into 108kbps H.264 blocks
          track.contentHint = 'detail';
        }
      } catch {
        // ignore
      }
    }
    this.publishedStream = stream;
    void this.room?.addStream(stream).then(() => {
      this.boostVideoEncoding();
    }).catch(() => {});
  }

  /**
   * Opens a pre-negotiated pure-UDP DataChannel (ordered: false, maxRetransmits: 0) on the existing
   * WebRTC RTCPeerConnection — eliminates TCP-like head-of-line blocking on Wi-Fi packet loss!
   */
  private attachUdpDataChannel(peerId: string): void {
    if (!this.room || this.udpChannels.has(peerId)) return;
    const peer = this.room.getPeers()[peerId];
    const pc = peer?.connection;
    if (!pc) return;
    try {
      const dc = pc.createDataChannel('fc-udp-inputs', {
        negotiated: true,
        id: 77,
        ordered: false,
        maxRetransmits: 0,
      });
      dc.binaryType = 'arraybuffer';
      dc.onopen = () => this.onUdpChannelState?.(this.hasOpenUdpChannel());
      dc.onclose = () => {
        this.udpChannels.delete(peerId);
        this.onUdpChannelState?.(this.hasOpenUdpChannel());
      };
      dc.onmessage = (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return;
        const decoded = decodeUdpPacket(ev.data);
        if (!decoded) return;
        if (decoded.type === 1) {
          this.onRemoteP2Input?.(decoded.mask);
        } else if (decoded.type === 2) {
          for (const [frame, mask] of decoded.entries) {
            this.onLockstepInput?.(frame, mask);
          }
        } else if (decoded.type === 3) {
          for (const [frame, mask] of decoded.entries) {
            this.onLockstepInput?.(frame, mask);
          }
          this.onGgpoPacket?.(
            decoded.remoteAckFrame,
            decoded.remoteCurrentFrame,
            decoded.entries,
            decoded.sharedDelay
          );
        }
      };
      this.udpChannels.set(peerId, dc);
    } catch {
      // fallback silently to Trystero reliable DataChannel
    }
  }

  /**
   * Opens a dedicated high-throughput binary DataChannel (id: 78) for 64KB chunked
   * ephemeral ROM transfers with backpressure (2-3x faster than default Trystero Blob).
   */
  private attachFastRomChannel(peerId: string): void {
    if (!this.room || this.romChannels.has(peerId)) return;
    const peer = this.room.getPeers()[peerId];
    const pc = peer?.connection;
    if (!pc) return;
    try {
      const dc = pc.createDataChannel('fc-rom-fast', {
        negotiated: true,
        id: 78,
        ordered: true,
      });
      dc.binaryType = 'arraybuffer';
      dc.bufferedAmountLowThreshold = 256 * 1024;

      let rxKind: 'rom' | 'state' = 'rom';
      let rxFileName = 'rom.zip';
      let rxFrame = 0;
      let rxTotal = 0;
      let rxReceived = 0;
      let rxStartTs = 0;
      let rxLastEmit = 0;
      let rxChunks: ArrayBuffer[] = [];

      dc.onclose = () => {
        this.romChannels.delete(peerId);
      };

      dc.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          try {
            const meta = JSON.parse(ev.data) as {
              type?: string;
              fileName?: string;
              size?: number;
              frame?: number;
            };
            if (meta.type === 'start') {
              rxKind = 'rom';
              rxFileName = String(meta.fileName ?? 'rom.zip');
              rxTotal = Number(meta.size ?? 0);
              rxReceived = 0;
              rxStartTs = performance.now();
              rxLastEmit = 0;
              rxChunks = [];
              this.onRomReceiveProgress?.(0, rxFileName, rxTotal, 0, undefined);
            } else if (meta.type === 'end') {
              const blob = new Blob(rxChunks, { type: 'application/octet-stream' });
              rxChunks = [];
              this.onRomReceiveProgress?.(100, rxFileName, rxTotal, undefined, 0);
              this.onRomReceived?.(rxFileName, blob);
            } else if (meta.type === 'state_start') {
              rxKind = 'state';
              rxFrame = Number(meta.frame ?? 0);
              rxTotal = Number(meta.size ?? 0);
              rxReceived = 0;
              rxChunks = [];
            } else if (meta.type === 'state_end') {
              const blob = new Blob(rxChunks, { type: 'application/octet-stream' });
              rxChunks = [];
              void blob.arrayBuffer().then((ab) => {
                this.onSyncStateReceived?.(new Uint8Array(ab), rxFrame);
              });
            }
          } catch {
            // ignore malformed control frame
          }
          return;
        }
        if (ev.data instanceof ArrayBuffer) {
          rxChunks.push(ev.data);
          rxReceived += ev.data.byteLength;
          if (rxKind === 'rom') {
            const now = performance.now();
            if (now - rxLastEmit >= 120 || (rxTotal > 0 && rxReceived >= rxTotal)) {
              rxLastEmit = now;
              const elapsedSec = Math.max(0.05, (now - rxStartTs) / 1000);
              const speedMBps = rxReceived / (1024 * 1024) / elapsedSec;
              const pct = rxTotal > 0 ? Math.min(99, Math.round((rxReceived / rxTotal) * 100)) : 50;
              const remainingBytes = Math.max(0, rxTotal - rxReceived);
              const etaSec = speedMBps > 0.05 ? Math.ceil(remainingBytes / (1024 * 1024) / speedMBps) : undefined;
              this.onRomReceiveProgress?.(pct, rxFileName, rxTotal, speedMBps, etaSec);
            }
          }
        }
      };

      this.romChannels.set(peerId, dc);
    } catch {
      // fallback to romBinAction
    }
  }

  public hasOpenUdpChannel(): boolean {
    for (const dc of this.udpChannels.values()) {
      if (dc.readyState === 'open') return true;
    }
    return false;
  }

  private broadcastUdpBinary(buf: ArrayBuffer): boolean {
    let sentAny = false;
    for (const dc of this.udpChannels.values()) {
      if (dc.readyState === 'open') {
        try {
          dc.send(buf);
          sentAny = true;
        } catch {
          // ignore
        }
      }
    }
    return sentAny;
  }

  public sendP2Input(mask: number): void {
    const clean = mask & 0xffff;
    if (!this.broadcastUdpBinary(encodeP2InputPacket(clean))) {
      void this.p2InAction?.send(clean).catch(() => {});
    }
  }

  public requestEphemeralRom(): void {
    void this.romCtlAction?.send({ kind: 'req' }).catch(() => {});
  }

  public sendRomError(targetPeerId: string, message: string): void {
    void this.romCtlAction?.send({ kind: 'err', message }, { target: targetPeerId }).catch(() => {});
  }

  public async sendEphemeralRom(
    targetPeerId: string,
    fileName: string,
    blob: Blob,
    onProgress?: (percent: number, speedMBps?: number, etaSec?: number) => void
  ): Promise<void> {
    const fastDc = this.romChannels.get(targetPeerId);
    if (fastDc && fastDc.readyState === 'open' && !this.fastChannelBusy) {
      this.fastChannelBusy = true;
      try {
        const buf = await blob.arrayBuffer();
        const total = buf.byteLength;
        const CHUNK = 64 * 1024;
        const HIGH_WATER = 1024 * 1024;
        const startTs = performance.now();
        let lastEmit = 0;

        fastDc.send(JSON.stringify({ type: 'start', fileName, size: total }));
        for (let offset = 0; offset < total; offset += CHUNK) {
          if (fastDc.readyState !== 'open') {
            throw new Error('Conexão P2P fechada durante envio da ROM.');
          }
          if (fastDc.bufferedAmount > HIGH_WATER) {
            await new Promise<void>((resolve) => {
              const onLow = () => {
                fastDc.removeEventListener('bufferedamountlow', onLow);
                resolve();
              };
              fastDc.addEventListener('bufferedamountlow', onLow);
              setTimeout(() => {
                fastDc.removeEventListener('bufferedamountlow', onLow);
                resolve();
              }, 200);
            });
          }
          fastDc.send(buf.slice(offset, Math.min(total, offset + CHUNK)));
          const sent = Math.min(total, offset + CHUNK);
          const now = performance.now();
          if (now - lastEmit >= 120 || sent >= total) {
            lastEmit = now;
            const elapsedSec = Math.max(0.05, (now - startTs) / 1000);
            const speedMBps = sent / (1024 * 1024) / elapsedSec;
            const pct = Math.min(100, Math.round((sent / total) * 100));
            const etaSec = speedMBps > 0.05 ? Math.ceil((total - sent) / (1024 * 1024) / speedMBps) : undefined;
            onProgress?.(pct, speedMBps, etaSec);
          }
        }
        fastDc.send(JSON.stringify({ type: 'end' }));
        return;
      } finally {
        this.fastChannelBusy = false;
      }
    }

    if (!this.romBinAction) return;
    const startTs = performance.now();
    await this.romBinAction.send(blob, {
      target: targetPeerId,
      metadata: { fileName, size: blob.size },
      onProgress: (p) => {
        const elapsedSec = Math.max(0.05, (performance.now() - startTs) / 1000);
        const sent = p * blob.size;
        const speedMBps = sent / (1024 * 1024) / elapsedSec;
        const etaSec = speedMBps > 0.05 ? Math.ceil((blob.size - sent) / (1024 * 1024) / speedMBps) : undefined;
        onProgress?.(Math.min(100, Math.round(p * 100)), speedMBps, etaSec);
      },
    });
  }

  public sendLockstepReady(role: 'p1' | 'p2'): void {
    void this.lsReadyAction?.send({ role }).catch(() => {});
  }

  public sendPauseState(paused: boolean, byNickname: string): void {
    void this.pauseAction?.send({ paused, by: byNickname }).catch(() => {});
  }

  public sendScreenSignature(sig: number[]): void {
    void this.screenSigAction?.send({ sig, ts: Date.now() }).catch(() => {});
  }

  public sendRestartMatch(byNickname: string): void {
    void this.resetAction?.send({ by: byNickname }).catch(() => {});
  }

  /**
   * Streams an emulator Save State snapshot over the 64KB fast WebRTC channel so P2 stays
   * bit-exact with P1 (eliminating desync / "fighting a bot" drift during Netplay P2P).
   */
  public async sendSyncState(stateBytes: Uint8Array, frame: number): Promise<boolean> {
    if (this.fastChannelBusy) return false;
    const openChannels = Array.from(this.romChannels.values()).filter((dc) => dc.readyState === 'open');
    if (openChannels.length > 0) {
      this.fastChannelBusy = true;
      try {
        const total = stateBytes.byteLength;
        const CHUNK = 64 * 1024;
        const HIGH_WATER = 1024 * 1024;
        const header = JSON.stringify({ type: 'state_start', frame, size: total });
        const footer = JSON.stringify({ type: 'state_end' });
        for (const dc of openChannels) {
          dc.send(header);
          for (let offset = 0; offset < total; offset += CHUNK) {
            if (dc.readyState !== 'open') break;
            if (dc.bufferedAmount > HIGH_WATER) {
              await new Promise<void>((resolve) => {
                const onLow = () => {
                  dc.removeEventListener('bufferedamountlow', onLow);
                  resolve();
                };
                dc.addEventListener('bufferedamountlow', onLow);
                setTimeout(() => {
                  dc.removeEventListener('bufferedamountlow', onLow);
                  resolve();
                }, 150);
              });
            }
            const slice = stateBytes.subarray(offset, Math.min(total, offset + CHUNK));
            const copy = new Uint8Array(slice.byteLength);
            copy.set(slice);
            dc.send(copy.buffer);
          }
          if (dc.readyState === 'open') dc.send(footer);
        }
        return true;
      } finally {
        this.fastChannelBusy = false;
      }
    }

    if (this.syncStateAction) {
      const copy = new Uint8Array(stateBytes.byteLength);
      copy.set(stateBytes);
      await this.syncStateAction
        .send(new Blob([copy.buffer], { type: 'application/octet-stream' }), { metadata: { frame } })
        .catch(() => {});
      return true;
    }
    return false;
  }

  public sendGgpoChecksum(frame: number, csum: number): void {
    void this.ggpoChecksumAction?.send({ frame, csum: csum >>> 0 }).catch(() => {});
  }

  public broadcastRankedResult(payload: {
    winnerRole: 'p1' | 'p2';
    p1Rating: number;
    p2Rating: number;
    gameId: string;
  }): void {
    void this.rankedResultAction?.send(payload).catch(() => {});
    this.onRankedResult?.(payload);
  }

  private lastVideoBytes = 0;
  private lastStatsTs = 0;

  public async getLiveTelemetry(): Promise<LiveRtcTelemetry | null> {
    if (!this.room) return null;
    const peers = Object.values(this.room.getPeers());
    const pc = peers[0]?.connection;
    if (!pc) return null;
    try {
      const report = await pc.getStats();
      const codecs = new Map<string, string>();
      let codec: string | null = null;
      let jitterMs = 0;
      let packetLossPct = 0;
      let bitrateKbps = 0;

      report.forEach((stat) => {
        if (stat.type === 'codec' && typeof stat.mimeType === 'string') {
          codecs.set(stat.id, stat.mimeType.replace(/^video\//i, '').toUpperCase());
        }
      });

      report.forEach((stat) => {
        if ((stat.type === 'inbound-rtp' || stat.type === 'outbound-rtp') && stat.kind === 'video') {
          if (stat.codecId && codecs.has(stat.codecId)) {
            codec = codecs.get(stat.codecId) ?? null;
          }
          if (typeof stat.jitter === 'number') {
            jitterMs = Math.round(stat.jitter * 1000);
          }
          if (typeof stat.packetsLost === 'number' && typeof stat.packetsReceived === 'number') {
            const total = stat.packetsLost + stat.packetsReceived;
            if (total > 0) packetLossPct = Number(((stat.packetsLost / total) * 100).toFixed(1));
          }
          const bytes = Number(stat.bytesReceived ?? stat.bytesSent ?? 0);
          const now = Number(stat.timestamp ?? performance.now());
          if (this.lastStatsTs > 0 && now > this.lastStatsTs && bytes >= this.lastVideoBytes) {
            const sec = (now - this.lastStatsTs) / 1000;
            bitrateKbps = Math.round(((bytes - this.lastVideoBytes) * 8) / 1000 / sec);
          }
          this.lastVideoBytes = bytes;
          this.lastStatsTs = now;
        }
      });

      return { codec, jitterMs, packetLossPct, bitrateKbps };
    } catch {
      return null;
    }
  }

  /**
   * Sends a GGPO-style sliding-window binary UDP packet carrying:
   * - ackFrame: highest contiguous frame received from opponent (eliminates lost button edges!)
   * - senderCurrentFrame: sender's live frame counter (enables Fightcade-style Time Sync!)
   * - entries: all unacknowledged local frames (up to 24 frames)
   */
  public sendGgpoInputBatch(
    ackFrame: number,
    senderCurrentFrame: number,
    entries: Array<[number, number]>,
    sharedDelay = 4
  ): void {
    const count = Math.min(24, entries.length);
    const startIdx = Math.max(0, entries.length - count);
    const buf = encodeGgpoBatchPacket(ackFrame, senderCurrentFrame, entries, sharedDelay);
    if (!this.broadcastUdpBinary(buf) && count > 0) {
      void this.lsInAction?.send(entries.slice(startIdx)).catch(() => {});
    }
  }

  public sendLockstepBatch(entries: Array<[number, number]>, forceReliable = false): void {
    if (entries.length === 0) return;
    if (forceReliable) {
      void this.lsInAction?.send(entries).catch(() => {});
      return;
    }
    if (!this.broadcastUdpBinary(encodeLockstepBatchPacket(entries))) {
      void this.lsInAction?.send(entries).catch(() => {});
    }
  }

  public async measurePeerRtt(): Promise<number | null> {
    if (!this.room) return null;
    const peerIds = Object.keys(this.room.getPeers());
    if (peerIds.length === 0) return null;
    try {
      const ms = await this.room.ping(peerIds[0]);
      return Math.max(1, Math.round(ms));
    } catch {
      return null;
    }
  }

  public getRemoteStream(): MediaStream | null {
    return this.latestRemoteStream;
  }

  public getState(): RoomState | null {
    return this.state;
  }

  public close(): void {
    if (this.hostMigrateTimer !== null) {
      window.clearTimeout(this.hostMigrateTimer);
      this.hostMigrateTimer = null;
    }
    if (this.publishedStream && this.room) {
      try {
        this.room.removeStream(this.publishedStream);
      } catch {
        // ignore
      }
    }
    for (const dc of this.udpChannels.values()) {
      try { dc.close(); } catch { /* ignore */ }
    }
    this.udpChannels.clear();
    for (const rdc of this.romChannels.values()) {
      try { rdc.close(); } catch { /* ignore */ }
    }
    this.romChannels.clear();
    this.publishedStream = null;
    this.latestRemoteStream = null;
    void this.room?.leave().catch(() => {});
    this.room = null;
    this.state = null;
  }
}

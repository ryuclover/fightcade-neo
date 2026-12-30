export type EmulatorCoreId = 'fbneo' | 'snes9x' | 'genesis_plus_gx' | 'flycast' | 'neofighter';

export type SystemId = 'cps3' | 'cps2' | 'cps1' | 'neogeo' | 'snes' | 'megadrive' | 'dreamcast' | 'sandbox';

export type SocdMode = 'neutral' | 'up-priority' | 'last-input';

export type ShaderPreset = 'pixel-perfect' | 'sharp-bilinear' | 'scanlines' | 'crt-classic';

export type MatchFormat = 'casual' | 'ft2' | 'ft3' | 'ft5' | 'ft10';

export type PlayerStatus = 'available' | 'playing' | 'in-match' | 'in-queue' | 'training' | 'spectating' | 'away';

export type RankTier = 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'S+';

/**
 * 16-bit arcade input bitmask shared across engine, netcode, replays, and training mode.
 */
export const InputBit = {
  UP: 1 << 0,
  DOWN: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  LP: 1 << 4,      // Light Punch / Y / A
  MP: 1 << 5,      // Medium Punch / X / B
  HP: 1 << 6,      // Heavy Punch / L1 / C
  LK: 1 << 7,      // Light Kick / B / X
  MK: 1 << 8,      // Medium Kick / A / Y
  HK: 1 << 9,      // Heavy Kick / R1 / Z
  START: 1 << 10,
  COIN: 1 << 11,
} as const;

export type InputButtonName = keyof typeof InputBit;

export interface GameCatalogEntry {
  id: string;
  romName: string;
  title: string;
  shortTitle: string;
  year: number;
  publisher: string;
  system: SystemId;
  core: EmulatorCoreId;
  requiredBios?: string[];
  accentColor: string;
  genre: 'fighting' | 'action' | 'sports' | 'puzzle';
  maxPlayers: number;
  hasTrainingPlugin?: boolean;
  builtIn?: boolean;
  description: string;
}

export interface StoredRomEntry {
  romName: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  crc32: string;
  addedAt: number;
  matchedGameId?: string;
  detectedTitle?: string;
  detectedSystem?: SystemId;
  detectedCore?: EmulatorCoreId;
  isBios?: boolean;
  /** Binary format validation (e.g. detects .7z/.rar disguised as .zip, or Dreamcast .gdi inside zip) */
  formatStatus?: 'valid' | 'invalid-archive' | 'wrong-system';
  formatWarning?: string;
}

export interface PlayerProfile {
  id: string;
  nickname: string;
  country: string;
  avatarColor: string;
  isGuest: boolean;
  bio?: string;
  ratings: Record<string, GlickoRating>;
}

export interface GlickoRating {
  rating: number;      // Default 1500
  rd: number;          // Rating deviation, default 350
  volatility: number;  // Default 0.06
  wins: number;
  losses: number;
  tier: RankTier;
}

export interface LobbyPlayer {
  id: string;
  nickname: string;
  country: string;
  avatarColor: string;
  status: PlayerStatus;
  pingMs: number;
  rankTier: RankTier;
  rating: number;
  currentGameId?: string;
  currentRoomCode?: string;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  kind: 'user' | 'system' | 'match';
}

export interface ChallengeOffer {
  id: string;
  gameId: string;
  fromPlayerId: string;
  fromNickname: string;
  toPlayerId: string;
  toNickname: string;
  format: MatchFormat;
  ranked: boolean;
  createdAt: number;
}

export interface ActiveMatchInfo {
  roomCode: string;
  gameId: string;
  p1Name: string;
  p2Name: string;
  p1Score: number;
  p2Score: number;
  format: MatchFormat;
  spectatorCount: number;
  startedAt: number;
}

export interface RoomMember {
  id: string;
  nickname: string;
  country: string;
  avatarColor: string;
  role: 'p1' | 'p2' | 'spectator';
  romHash: string | null;
  ready: boolean;
  pingMs: number;
  voiceActive?: boolean;
}

export interface RoomState {
  code: string;
  gameId: string;
  format: MatchFormat;
  mode: 'versus' | 'koth' | 'tournament';
  transportMode: 'host-stream' | 'rollback';
  kothRule: 'winner-stays' | 'loser-stays' | 'rotate';
  hostId: string;
  members: RoomMember[];
  queue: string[]; // member IDs in KOTH queue
  score: { p1: number; p2: number };
  streak: number;
  status: 'waiting' | 'in-match';
  createdAt: number;
}

export interface NetworkStats {
  rttMs: number;
  jitterMs: number;
  packetLossPct: number;
  fps: number;
  inputDelay: number;
  rollbackFrames: number;
  maxRollbackSeen: number;
  frameAdvantage: number;
  desyncDetected: boolean;
  transportMode: 'p2p-webrtc' | 'local-loopback' | 'spectator-relay';
}

export interface ReplayHeader {
  version: 1;
  id: string;
  gameId: string;
  romName: string;
  romHash: string;
  core: EmulatorCoreId;
  p1Name: string;
  p2Name: string;
  score: { p1: number; p2: number };
  recordedAt: number;
  fps: number;
  totalFrames: number;
  avgPingMs: number;
  roundMarkers: number[];
}

export interface ReplayFile {
  header: ReplayHeader;
  /** Packed Uint16 pairs: [p1Frame0, p2Frame0, p1Frame1, p2Frame1, ...] */
  inputs: number[];
  /** Periodic base64 state snapshots keyed by frame index for instant seek & Replay Takeover */
  checkpoints: Record<number, string>;
}

/**
 * Signaling WebSocket messages (Client <-> Server)
 */
export type ClientSignalMessage =
  | { type: 'hello'; profile: { id: string; nickname: string; country: string; avatarColor: string; rating: number; rankTier: RankTier } }
  | { type: 'join_lobby'; gameId: string }
  | { type: 'leave_lobby'; gameId: string }
  | { type: 'set_status'; status: PlayerStatus }
  | { type: 'lobby_chat'; gameId: string; text: string }
  | { type: 'send_challenge'; gameId: string; toPlayerId: string; format: MatchFormat; ranked: boolean }
  | { type: 'respond_challenge'; challengeId: string; accept: boolean }
  | { type: 'create_room'; gameId: string; format: MatchFormat; mode?: 'versus' | 'koth' | 'tournament'; code?: string }
  | { type: 'join_room'; code: string; preferredRole?: 'p1' | 'p2' | 'spectator' }
  | { type: 'leave_room'; code: string }
  | { type: 'room_chat'; code: string; text: string }
  | { type: 'room_set_role'; code: string; role: 'p1' | 'p2' | 'spectator' }
  | { type: 'room_set_rom_hash'; code: string; romHash: string | null }
  | { type: 'room_set_ready'; code: string; ready: boolean }
  | { type: 'room_set_transport'; code: string; transportMode: 'host-stream' | 'rollback' }
  | { type: 'room_request_stream'; code: string }
  | { type: 'room_start_match'; code: string }
  | { type: 'room_report_round'; code: string; winner: 'p1' | 'p2' }
  | { type: 'room_koth_rotate'; code: string; winner: 'p1' | 'p2' }
  | { type: 'room_voice_state'; code: string; active: boolean }
  | { type: 'rtc_signal'; code: string; targetId: string; payload: { kind: 'offer' | 'answer' | 'ice' | 'voice-offer' | 'voice-answer' | 'voice-ice' | 'stream-offer' | 'stream-answer' | 'stream-ice'; data: unknown } }
  | { type: 'spectator_frame_batch'; code: string; startFrame: number; inputs: number[] };

export type ServerSignalMessage =
  | { type: 'welcome'; clientId: string; serverTime: number }
  | { type: 'lobby_snapshot'; gameId: string; players: LobbyPlayer[]; chat: ChatMessage[]; activeMatches: ActiveMatchInfo[] }
  | { type: 'lobby_chat'; message: ChatMessage }
  | { type: 'challenge_received'; challenge: ChallengeOffer }
  | { type: 'challenge_declined'; challengeId: string; byNickname: string }
  | { type: 'challenge_accepted'; challengeId: string; roomCode: string; gameId: string; format: MatchFormat }
  | { type: 'room_state'; room: RoomState }
  | { type: 'room_chat'; code: string; message: ChatMessage }
  | { type: 'room_match_started'; code: string; seed: number; p1Id: string; p2Id: string; transportMode: 'host-stream' | 'rollback' }
  | { type: 'stream_tree_assign'; code: string; parentId: string; childId: string; childRole: 'p2' | 'spectator' }
  | { type: 'rtc_signal'; code: string; fromId: string; payload: { kind: 'offer' | 'answer' | 'ice' | 'voice-offer' | 'voice-answer' | 'voice-ice' | 'stream-offer' | 'stream-answer' | 'stream-ice'; data: unknown } }
  | { type: 'spectator_frame_batch'; code: string; startFrame: number; inputs: number[] }
  | { type: 'error'; message: string };

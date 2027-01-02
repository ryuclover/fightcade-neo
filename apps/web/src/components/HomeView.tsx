import React, { useEffect, useMemo, useState } from 'react';
import { GAME_CATALOG, getGameById, type GameCatalogEntry, type MatchFormat } from '@fightcade-neo/shared';
import type { GlobalOnlinePlayer, PublicRoomListing } from '../services/p2p-network.js';
import {
  getHighlightFrames,
  type DirectMessageItem,
  type FriendRequestItem,
} from '../services/account-service.js';
import {
  Check,
  Crown,
  Eye,
  Gamepad2,
  Heart,
  Link2,
  MessageSquare,
  Play,
  Plus,
  Radio,
  Search,
  Send,
  Swords,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

export interface SavedFriend {
  id: string;
  username?: string;
  nickname: string;
  country: string;
  avatarSrc: string;
  addedAt: number;
}

interface HomeViewProps {
  selfId: string;
  selectedGame?: GameCatalogEntry;
  selfRating?: { rating: number; tier: string };
  livePingMs?: number | null;
  openRooms: PublicRoomListing[];
  onlinePlayers: GlobalOnlinePlayer[];
  friends: SavedFriend[];
  friendRequests: FriendRequestItem[];
  directMessages: DirectMessageItem[];
  cabinetAssets: Record<string, string>;
  readyGames: GameCatalogEntry[];
  onJoinRoom: (code: string, gameId: string, role: 'p2' | 'spectator') => void;
  onSelectGame?: (gameId: string) => void;
  onSelectGameLobby: (gameId: string) => void;
  onQuickCreateRoom: (gameId: string) => void;
  onStartQuickMatch?: (gameId: string) => void;
  onStartRanked?: (gameId: string) => void;
  onStartSolo?: (gameId: string) => void;
  onChallengePlayer: (target: GlobalOnlinePlayer, gameId: string, format: MatchFormat) => void;
  onSendFriendRequest: (target: GlobalOnlinePlayer) => void;
  onRespondFriendRequest: (req: FriendRequestItem, accept: boolean) => void;
  onRemoveFriend: (friendId: string) => void;
  onSendDirectMessage: (target: GlobalOnlinePlayer, text: string) => void;
  onOpenVault: () => void;
  onOpenSupport?: () => void;
}

/**
 * Animated Room Thumbnail:
 * 1. Live in-match screenshot if the match is currently running
 * 2. Animated GIF-like cycling highlight reel of random moments from previously played matches
 * 3. Live 60fps animated arcade attract-mode canvas if no highlights have been recorded yet
 */
const GAME_PREVIEW_GIFS: Record<string, string> = {
  sfiii3n: '/assets/previews/sfiii3n.gif',
  sfiii2n: '/assets/previews/sfiii3n.gif',
};

const RoomAnimatedThumbnail: React.FC<{ room: PublicRoomListing }> = ({ room }) => {
  const frames = useMemo(() => {
    const remote = room.highlightFrames ?? [];
    if (remote.length > 0) return remote;
    return getHighlightFrames(room.gameId);
  }, [room.highlightFrames, room.gameId]);

  const [frameIdx, setFrameIdx] = useState(0);

  useEffect(() => {
    if (room.thumbnailDataUrl || frames.length <= 1) return;
    const t = setInterval(() => {
      setFrameIdx((i) => (i + 1) % frames.length);
    }, 650);
    return () => clearInterval(t);
  }, [room.thumbnailDataUrl, frames.length]);

  if (room.thumbnailDataUrl) {
    return (
      <img
        src={room.thumbnailDataUrl}
        alt={`Preview ao vivo — ${room.gameTitle}`}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block',
          imageRendering: 'pixelated',
        }}
      />
    );
  }

  if (frames.length > 0) {
    const src = frames[frameIdx % frames.length];
    return (
      <img
        src={src}
        alt={`Momentos gravados — ${room.gameTitle}`}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block',
          imageRendering: 'pixelated',
        }}
      />
    );
  }

  const previewSrc = GAME_PREVIEW_GIFS[room.gameId] ?? `/assets/og/${room.gameId}.png`;
  return (
    <img
      src={previewSrc}
      alt={`Gameplay preview — ${room.gameTitle}`}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        display: 'block',
      }}
    />
  );
};

export const HomeView: React.FC<HomeViewProps> = ({
  selfId,
  selectedGame,
  selfRating,
  livePingMs,
  openRooms,
  onlinePlayers,
  friends,
  friendRequests,
  directMessages,
  cabinetAssets,
  readyGames,
  onJoinRoom,
  onSelectGame,
  onSelectGameLobby,
  onQuickCreateRoom,
  onStartQuickMatch,
  onStartRanked,
  onStartSolo,
  onChallengePlayer,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onSendDirectMessage,
  onOpenVault,
  onOpenSupport,
}) => {
  const [filterGameId, setFilterGameId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [socialTab, setSocialTab] = useState<'online' | 'friends'>('online');
  const [challengeTarget, setChallengeTarget] = useState<GlobalOnlinePlayer | null>(null);
  const [challengeGameId, setChallengeGameId] = useState<string>(() => readyGames[0]?.id ?? 'sfiii3n');
  const [challengeFormat, setChallengeFormat] = useState<MatchFormat>('ft3');
  const [inspectPlayer, setInspectPlayer] = useState<GlobalOnlinePlayer | null>(null);
  const [activeDmPlayerId, setActiveDmPlayerId] = useState<string | null>(null);
  const [dmInput, setDmInput] = useState('');

  const friendIdSet = useMemo(() => new Set(friends.map((f) => f.id)), [friends]);
  const onlineById = useMemo(() => new Map(onlinePlayers.map((p) => [p.id, p])), [onlinePlayers]);

  const activeGames = useMemo(() => {
    const counts = new Map<string, { gameId: string; title: string; rooms: number; inMatch: number; players: number }>();
    for (const r of openRooms) {
      const curr = counts.get(r.gameId) ?? {
        gameId: r.gameId,
        title: getGameById(r.gameId)?.title ?? r.gameTitle,
        rooms: 0,
        inMatch: 0,
        players: 0,
      };
      curr.rooms += 1;
      if (r.status === 'in-match') curr.inMatch += 1;
      curr.players += r.playerCount + r.spectatorCount;
      counts.set(r.gameId, curr);
    }
    return Array.from(counts.values()).sort((a, b) => b.rooms - a.rooms);
  }, [openRooms]);

  const filteredRooms = useMemo(() => {
    return openRooms.filter((r) => {
      if (filterGameId !== 'all' && r.gameId !== filterGameId) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          r.code.toLowerCase().includes(q) ||
          r.gameTitle.toLowerCase().includes(q) ||
          r.p1Name.toLowerCase().includes(q) ||
          (r.p2Name?.toLowerCase().includes(q) ?? false)
        );
      }
      return true;
    });
  }, [openRooms, filterGameId, search]);

  const sortedFriends = useMemo(() => {
    return [...friends].sort((a, b) => {
      const aOn = onlineById.has(a.id) ? 1 : 0;
      const bOn = onlineById.has(b.id) ? 1 : 0;
      return bOn - aOn;
    });
  }, [friends, onlineById]);

  const activeDmTarget = activeDmPlayerId ? onlineById.get(activeDmPlayerId) ?? null : null;
  const activeDmThread = useMemo(() => {
    if (!activeDmPlayerId) return [];
    return directMessages.filter(
      (m) =>
        (m.fromId === selfId && m.toId === activeDmPlayerId) ||
        (m.fromId === activeDmPlayerId && m.toId === selfId)
    );
  }, [directMessages, selfId, activeDmPlayerId]);

  const openChallengeModal = (target: GlobalOnlinePlayer) => {
    setChallengeTarget(target);
    const preferred =
      readyGames[0]?.id ??
      target.readyGameIds?.[0] ??
      'sfiii3n';
    setChallengeGameId(preferred);
  };

  const readyIds = useMemo(() => new Set(readyGames.map((g) => g.id)), [readyGames]);
  const heroGame = selectedGame ?? readyGames[0] ?? GAME_CATALOG.find((g) => g.id === 'sfiii3n') ?? GAME_CATALOG[0];
  const heroReady = heroGame ? readyIds.has(heroGame.id) || Boolean(heroGame.builtIn) : false;
  const heroOgImg = `/assets/og/${heroGame?.id === 'snes-sf2t' ? 'ssf2t' : heroGame?.id ?? 'sfiii3n'}.png`;

  return (
    <div className="col" style={{ gap: 0 }}>
      {/* V1 BATTLE HUB — FULL-BLEED CINEMATIC HERO */}
      {heroGame && (
        <div className="bh-hero">
          <img
            className="bh-hero-bg"
            src={heroOgImg}
            alt={heroGame.title}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = '/assets/og/sfiii3n.png';
            }}
          />
          <div className="bh-hero-grad" />
          <div className="bh-hero-content">
            <span className="bh-kicker">
              {heroGame.system} · GGPO ROLLBACK DETERMINÍSTICO
            </span>
            <h1 className="bh-hero-title">{heroGame.title}</h1>
            <p className="bh-hero-desc">
              {heroReady
                ? 'ROM verificada no Vault local. Crie uma sala privada em 1 clique ou entre direto em uma luta aberta a 60 FPS.'
                : 'Importe a ROM no Vault para jogar ou entre em qualquer sala aberta para assistir ou baixar temporariamente na RAM via P2P.'}
            </p>
            <div className="bh-hero-actions">
              {heroReady ? (
                <>
                  <button className="btn btn-primary" onClick={() => onQuickCreateRoom(heroGame.id)}>
                    <Play size={14} /> Criar Sala com Link
                  </button>
                  {onStartQuickMatch && (
                    <button className="btn" onClick={() => onStartQuickMatch(heroGame.id)}>
                      <Swords size={14} /> Quick Match
                    </button>
                  )}
                  {onStartRanked && (
                    <button
                      className="btn bh-btn-ranked"
                      onClick={() => onStartRanked(heroGame.id)}
                    >
                      <Trophy size={14} /> Jogar Ranked
                    </button>
                  )}
                  {onStartSolo && (
                    <button className="btn" onClick={() => onStartSolo(heroGame.id)}>
                      <Gamepad2 size={14} /> Treino / Solo
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button className="btn btn-primary" onClick={onOpenVault}>
                    <Gamepad2 size={14} /> Importar ROM no Vault
                  </button>
                  <button className="btn" onClick={() => onSelectGameLobby(heroGame.id)}>
                    Abrir Lobby do Jogo
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="bh-hero-meta mono">
            <div className="bh-stat">
              <strong>{selfRating?.rating ?? 1500}</strong>
              <span>Seu ELO ({selfRating?.tier ?? 'C'})</span>
            </div>
            <div className="bh-stat">
              <strong style={{ color: '#4ade80' }}>{openRooms.length}</strong>
              <span>Salas Ativas</span>
            </div>
            <div className="bh-stat">
              <strong>{livePingMs ? `${livePingMs}ms` : 'P2P'}</strong>
              <span>Latência</span>
            </div>
          </div>
        </div>
      )}

      {/* HORIZONTAL GAME STRIP (replaces bulky left sidebar on Home) */}
      <div className="bh-game-strip">
        {GAME_CATALOG.filter((g) => !g.builtIn).map((g) => {
          const isReady = readyIds.has(g.id);
          const isActive = heroGame?.id === g.id;
          return (
            <button
              key={g.id}
              type="button"
              className={`bh-game-chip ${isActive ? 'active' : ''}`}
              onClick={() => {
                onSelectGame?.(g.id);
                setFilterGameId(filterGameId === g.id ? 'all' : 'all');
              }}
              onDoubleClick={() => onSelectGameLobby(g.id)}
              title={`${g.title} — clique para selecionar, duplo clique para abrir Lobby`}
            >
              <img
                src={cabinetAssets[g.id] ?? '/assets/cabinets/sfiii3n.png'}
                alt={g.shortTitle}
              />
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {g.title.replace('Street Fighter III: ', 'SFIII: ')}
                </div>
                <div style={{ fontSize: 11, color: isReady ? '#4ade80' : '#94a3b8' }}>
                  {isReady ? '● Pronto' : g.system}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* LOWER DECK: Open Rooms (Left) + Current Online / Amigos Panel (Right) */}
      <div className="bh-lower">
        {/* LEFT COLUMN: Open Rooms + Code Join Bar */}
        <div className="col" style={{ gap: 12 }}>
          <div className="bh-sec-title">
            <div className="row" style={{ gap: 10 }}>
              <span>SALAS ABERTAS AGORA ({filteredRooms.length})</span>
              {activeGames.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ height: 26, fontSize: 11 }}
                  onClick={() => setFilterGameId(filterGameId === 'all' && heroGame ? heroGame.id : 'all')}
                >
                  {filterGameId === 'all' ? 'Filtrar jogo atual' : 'Mostrar todos'}
                </button>
              )}
            </div>

            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <div style={{ position: 'relative' }}>
                <Search size={12} color="#64748b" style={{ position: 'absolute', left: 9, top: 8 }} />
                <input
                  className="input"
                  style={{ width: 170, height: 30, paddingLeft: 27, fontSize: 12 }}
                  placeholder="Filtrar salas..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <input
                className="input mono"
                style={{ width: 124, height: 30, fontSize: 11.5 }}
                placeholder="CÓDIGO DA SALA"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
              />
              <button
                className="btn btn-primary btn-sm"
                style={{ height: 30 }}
                disabled={!roomCodeInput.trim()}
                onClick={() => onJoinRoom(roomCodeInput.trim(), heroGame?.id ?? 'sfiii3n', 'p2')}
              >
                <Link2 size={12} /> Entrar
              </button>
              <button
                className="btn btn-sm"
                style={{ height: 30 }}
                disabled={!roomCodeInput.trim()}
                onClick={() => onJoinRoom(roomCodeInput.trim(), heroGame?.id ?? 'sfiii3n', 'spectator')}
              >
                <Eye size={12} /> Assistir
              </button>
            </div>
          </div>

          <div className="col" style={{ gap: 12 }}>
            {filteredRooms.length === 0 ? (
              <div
                className="col"
                style={{
                  padding: '34px 20px',
                  borderRadius: 10,
                  background: '#111520',
                  border: '1px dashed var(--border)',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  textAlign: 'center',
                }}
              >
                <Users size={26} color="#475569" />
                <strong style={{ fontSize: 14, color: '#e2e8f0' }}>
                  Nenhuma sala aberta no momento
                </strong>
                <span className="muted" style={{ fontSize: 12.5, maxWidth: 460 }}>
                  Quando você ou outros jogadores criarem uma sala P2P ou iniciarem uma partida, ela aparecerá automaticamente aqui com o jogo e o botão para entrar ou assistir.
                </span>
              </div>
            ) : (
              <div className="grid-2">
                {filteredRooms.map((r) => {
                  const isWaitingForP2 = r.status === 'waiting' && !r.p2Name;
                  return (
                    <div
                      key={r.code}
                      className="card col"
                      style={{
                        gap: 0,
                        padding: 0,
                        overflow: 'hidden',
                        background: 'var(--bg-0)',
                        borderColor: r.status === 'in-match' ? 'rgba(225, 29, 72, 0.45)' : 'var(--border)',
                      }}
                    >
                      {/* YouTube-style 16:9 Live Screenshot OR Animated Highlight GIF Preview */}
                      <div
                        onClick={() => onJoinRoom(r.code, r.gameId, isWaitingForP2 ? 'p2' : 'spectator')}
                        style={{
                          position: 'relative',
                          width: '100%',
                          aspectRatio: '16 / 9',
                          background: '#090a0f',
                          overflow: 'hidden',
                          cursor: 'pointer',
                          borderBottom: '1px solid var(--border-subtle)',
                        }}
                      >
                        <RoomAnimatedThumbnail room={r} />

                        {/* Top-left LIVE / OPEN badge */}
                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            top: 8,
                            left: 8,
                            padding: '2px 7px',
                            borderRadius: 4,
                            fontSize: 10,
                            fontWeight: 800,
                            letterSpacing: '0.05em',
                            color: '#ffffff',
                            background: r.status === 'in-match' ? '#e11d48' : 'rgba(16, 185, 129, 0.92)',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
                          }}
                        >
                          {r.status === 'in-match' ? '● AO VIVO' : 'ABERTA'}
                        </span>

                        {/* Top-right Room Code + Format badge */}
                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            top: 8,
                            right: 8,
                            padding: '2px 7px',
                            borderRadius: 4,
                            fontSize: 10,
                            fontWeight: 700,
                            color: '#e2e8f0',
                            background: 'rgba(9, 10, 15, 0.82)',
                            border: '1px solid rgba(255,255,255,0.12)',
                          }}
                        >
                          {r.code} • {r.format.toUpperCase()}
                        </span>

                        {/* Bottom-right Players & Spectators count */}
                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            bottom: 8,
                            right: 8,
                            padding: '2px 7px',
                            borderRadius: 4,
                            fontSize: 10,
                            color: '#f8fafc',
                            background: 'rgba(9, 10, 15, 0.84)',
                          }}
                        >
                          {r.playerCount} jogando • {r.spectatorCount} assistindo
                        </span>
                      </div>

                      {/* Card Body below thumbnail */}
                      <div className="col" style={{ padding: '12px 14px', gap: 10 }}>
                        <div className="between" style={{ gap: 8 }}>
                          <div className="row" style={{ gap: 8, minWidth: 0 }}>
                            <img
                              src={cabinetAssets[r.gameId] ?? '/assets/cabinets/sfiii3n.png'}
                              alt={r.gameTitle}
                              style={{ width: 24, height: 24, objectFit: 'contain', flexShrink: 0 }}
                            />
                            <button
                              type="button"
                              onClick={() => onSelectGameLobby(r.gameId)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: 0,
                                color: '#ffffff',
                                fontWeight: 800,
                                fontSize: 13.5,
                                cursor: 'pointer',
                                textAlign: 'left',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {r.gameTitle}
                            </button>
                          </div>
                          {r.mode === 'koth' && (
                            <span className="pill" style={{ color: '#f59e0b', flexShrink: 0 }}>
                              <Crown size={10} /> KOTH
                            </span>
                          )}
                        </div>

                        {/* P1 Avatar + P2 Avatar (or "Vago" Empty Slot Icon!) */}
                        <div
                          className="between"
                          style={{
                            fontSize: 12.5,
                            padding: '7px 10px',
                            borderRadius: 8,
                            background: 'rgba(255,255,255,0.03)',
                            border: '1px solid var(--border-subtle)',
                            gap: 8,
                          }}
                        >
                          {/* P1 Slot */}
                          <div className="row" style={{ gap: 7, minWidth: 0 }}>
                            <img
                              src={r.p1AvatarSrc || '/assets/avatars/avatar_0.png'}
                              alt={r.p1Name}
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: 6,
                                objectFit: 'cover',
                                border: '1.5px solid #f97316',
                                flexShrink: 0,
                              }}
                            />
                            <div className="col" style={{ gap: 0, minWidth: 0 }}>
                              <span className="mono" style={{ fontSize: 9.5, color: '#f97316', fontWeight: 800 }}>P1</span>
                              <span style={{ color: '#f8fafc', fontWeight: 700, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {r.p1Name}
                              </span>
                            </div>
                          </div>

                          <span className="muted mono" style={{ fontSize: 11, fontWeight: 800 }}>VS</span>

                          {/* P2 Slot (Player Avatar OR Empty "Vago" Icon) */}
                          <div className="row" style={{ gap: 7, minWidth: 0, justifyContent: 'flex-end' }}>
                            <div className="col" style={{ gap: 0, textAlign: 'right', minWidth: 0 }}>
                              <span className="mono" style={{ fontSize: 9.5, color: '#22d3ee', fontWeight: 800 }}>P2</span>
                              <span style={{ color: r.p2Name ? '#f8fafc' : '#64748b', fontWeight: r.p2Name ? 700 : 500, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {r.p2Name ?? 'Vaga livre'}
                              </span>
                            </div>
                            {r.p2Name ? (
                              <img
                                src={r.p2AvatarSrc || '/assets/avatars/avatar_1.png'}
                                alt={r.p2Name}
                                style={{
                                  width: 26,
                                  height: 26,
                                  borderRadius: 6,
                                  objectFit: 'cover',
                                  border: '1.5px solid #22d3ee',
                                  flexShrink: 0,
                                }}
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => onJoinRoom(r.code, r.gameId, 'p2')}
                                title="Vaga livre — clique para entrar como P2"
                                style={{
                                  width: 26,
                                  height: 26,
                                  borderRadius: 6,
                                  border: '1.5px dashed #475569',
                                  background: 'rgba(34, 211, 238, 0.06)',
                                  color: '#22d3ee',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                }}
                              >
                                <Plus size={14} />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                          {isWaitingForP2 && (
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => onJoinRoom(r.code, r.gameId, 'p2')}
                            >
                              <Play size={12} /> Entrar (P2)
                            </button>
                          )}
                          <button
                            className="btn btn-sm"
                            onClick={() => onJoinRoom(r.code, r.gameId, 'spectator')}
                          >
                            <Eye size={12} /> Assistir
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Online Players & Friends Social Hub (2 Tabs: "ONLINES" | "AMIGOS") */}
        <div className="col" style={{ gap: 12, alignSelf: 'start' }}>
          <div className="card col" style={{ padding: 0, overflow: 'hidden' }}>
            {/* 2-Tab Header */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                borderBottom: '1px solid var(--border)',
                background: 'var(--bg-0)',
              }}
            >
              <button
                type="button"
                onClick={() => setSocialTab('online')}
                style={{
                  padding: '12px 10px',
                  background: socialTab === 'online' ? 'rgba(225, 29, 72, 0.14)' : 'transparent',
                  border: 'none',
                  borderBottom: socialTab === 'online' ? '2px solid var(--crimson)' : '2px solid transparent',
                  color: socialTab === 'online' ? '#ffffff' : '#94a3b8',
                  fontWeight: 700,
                  fontSize: 12,
                  letterSpacing: '0.06em',
                  cursor: 'pointer',
                }}
              >
                ONLINES ({onlinePlayers.length})
              </button>
              <button
                type="button"
                onClick={() => setSocialTab('friends')}
                style={{
                  padding: '12px 10px',
                  background: socialTab === 'friends' ? 'rgba(225, 29, 72, 0.14)' : 'transparent',
                  border: 'none',
                  borderBottom: socialTab === 'friends' ? '2px solid var(--crimson)' : '2px solid transparent',
                  color: socialTab === 'friends' ? '#ffffff' : '#94a3b8',
                  fontWeight: 700,
                  fontSize: 12,
                  letterSpacing: '0.06em',
                  cursor: 'pointer',
                }}
              >
                AMIGOS ({friends.length})
                {friendRequests.length > 0 && (
                  <span
                    style={{
                      marginLeft: 6,
                      padding: '1px 6px',
                      borderRadius: 99,
                      background: '#e11d48',
                      color: '#fff',
                      fontSize: 10,
                    }}
                  >
                    +{friendRequests.length}
                  </span>
                )}
              </button>
            </div>

            {/* Tab Content */}
            <div className="col" style={{ padding: '12px', gap: 8, maxHeight: 460, overflowY: 'auto' }}>
              {socialTab === 'online' ? (
                onlinePlayers.length === 0 ? (
                  <span className="muted" style={{ fontSize: 12, textAlign: 'center', padding: 16 }}>
                    Conectando à rede P2P...
                  </span>
                ) : (
                  onlinePlayers.map((p) => {
                    const isSelf = p.id === selfId;
                    const isFriend = friendIdSet.has(p.id);
                    return (
                      <div
                        key={p.peerId || p.id}
                        className="between"
                        style={{
                          padding: '9px 10px',
                          borderRadius: 8,
                          background: 'var(--bg-0)',
                          border: '1px solid var(--border-subtle)',
                          gap: 8,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => !isSelf && setInspectPlayer(p)}
                          className="row"
                          style={{
                            gap: 9,
                            minWidth: 0,
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            cursor: isSelf ? 'default' : 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <img
                            src={p.avatarSrc || '/assets/avatars/avatar_0.png'}
                            alt={p.nickname}
                            style={{ width: 30, height: 30, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}
                          />
                          <div className="col" style={{ gap: 2, minWidth: 0 }}>
                            <div className="row" style={{ gap: 5 }}>
                              <strong style={{ fontSize: 12.5, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {p.nickname}
                              </strong>
                              <span className="pill mono" style={{ fontSize: 9.5, padding: '1px 5px' }}>
                                {p.country}
                              </span>
                            </div>
                            <span className="muted mono" style={{ fontSize: 10.5 }}>
                              {isSelf ? `@${p.username} • VOCÊ` : `${p.pingMs}ms • ${p.status === 'in-match' ? 'Em partida' : 'Disponível'}`}
                            </span>
                          </div>
                        </button>

                        <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                          {isSelf ? (
                            <span className="pill">YOU</span>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="icon-btn"
                                title={isFriend ? 'Já é seu amigo (clique para remover)' : 'Enviar pedido de amizade'}
                                onClick={() =>
                                  isFriend ? onRemoveFriend(p.id) : onSendFriendRequest(p)
                                }
                              >
                                {isFriend ? <UserCheck size={14} color="#4ade80" /> : <UserPlus size={14} />}
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                title="Enviar Mensagem Direta (DM)"
                                onClick={() => setActiveDmPlayerId(p.id)}
                              >
                                <MessageSquare size={13} />
                              </button>
                              {p.status === 'in-match' && p.currentRoomCode ? (
                                <button
                                  className="btn btn-sm"
                                  onClick={() => onJoinRoom(p.currentRoomCode!, p.currentGameId, 'spectator')}
                                >
                                  <Eye size={11} /> Ver
                                </button>
                              ) : (
                                <button
                                  className="btn-challenge"
                                  style={{ padding: '5px 8px', fontSize: 10.5 }}
                                  onClick={() => openChallengeModal(p)}
                                >
                                  DESAFIAR
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )
              ) : (
                <>
                  {/* Incoming Friend Requests */}
                  {friendRequests.length > 0 && (
                    <div className="col" style={{ gap: 6, paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                      <span className="card-title-sm" style={{ color: '#fda4af' }}>
                        PEDIDOS DE AMIZADE ({friendRequests.length})
                      </span>
                      {friendRequests.map((req) => (
                        <div
                          key={req.id}
                          className="between"
                          style={{
                            padding: '8px 10px',
                            borderRadius: 8,
                            background: 'rgba(225, 29, 72, 0.1)',
                            border: '1px solid rgba(225, 29, 72, 0.35)',
                            gap: 8,
                          }}
                        >
                          <div className="row" style={{ gap: 8, minWidth: 0 }}>
                            <img
                              src={req.fromAvatarSrc}
                              alt={req.fromNickname}
                              style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover' }}
                            />
                            <div className="col" style={{ gap: 1 }}>
                              <strong style={{ fontSize: 12, color: '#fff' }}>{req.fromNickname}</strong>
                              <span className="muted mono" style={{ fontSize: 10 }}>@{req.fromUsername}</span>
                            </div>
                          </div>
                          <div className="row" style={{ gap: 4 }}>
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => onRespondFriendRequest(req, true)}
                              title="Aceitar"
                            >
                              <Check size={12} />
                            </button>
                            <button
                              className="btn btn-sm"
                              onClick={() => onRespondFriendRequest(req, false)}
                              title="Recusar"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {sortedFriends.length === 0 ? (
                    <div className="col" style={{ padding: '22px 12px', alignItems: 'center', textAlign: 'center', gap: 6 }}>
                      <UserPlus size={22} color="#475569" />
                      <strong style={{ fontSize: 13, color: '#e2e8f0' }}>Nenhum amigo adicionado</strong>
                      <span className="muted" style={{ fontSize: 11.5 }}>
                        Envie um pedido de amizade clicando no ícone + ao lado de qualquer jogador na aba ONLINES.
                      </span>
                    </div>
                  ) : (
                    sortedFriends.map((f) => {
                      const live = onlineById.get(f.id);
                      return (
                        <div
                          key={f.id}
                          className="between"
                          style={{
                            padding: '9px 10px',
                            borderRadius: 8,
                            background: 'var(--bg-0)',
                            border: '1px solid var(--border-subtle)',
                            gap: 8,
                            opacity: live ? 1 : 0.65,
                          }}
                        >
                          <div className="row" style={{ gap: 9, minWidth: 0 }}>
                            <img
                              src={f.avatarSrc || '/assets/avatars/avatar_0.png'}
                              alt={f.nickname}
                              style={{ width: 30, height: 30, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}
                            />
                            <div className="col" style={{ gap: 2, minWidth: 0 }}>
                              <strong style={{ fontSize: 12.5, color: '#f8fafc' }}>{f.nickname}</strong>
                              <span className="mono" style={{ fontSize: 10.5, color: live ? '#4ade80' : '#64748b' }}>
                                {live ? `ONLINE • ${live.pingMs}ms` : 'OFFLINE'}
                              </span>
                            </div>
                          </div>

                          <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                            {live && (
                              <button
                                type="button"
                                className="icon-btn"
                                title="Mensagem Direta (DM)"
                                onClick={() => setActiveDmPlayerId(f.id)}
                              >
                                <MessageSquare size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="icon-btn"
                              title="Remover amigo"
                              onClick={() => onRemoveFriend(f.id)}
                            >
                              <UserCheck size={14} color="#4ade80" />
                            </button>
                            {live && (
                              <button
                                className="btn-challenge"
                                style={{ padding: '5px 8px', fontSize: 10.5 }}
                                onClick={() => openChallengeModal(live)}
                              >
                                DESAFIAR
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>
          </div>

          {/* Direct Message (DM) P2P Box */}
          {activeDmTarget && (
            <div className="card col" style={{ padding: '12px', gap: 8 }}>
              <div className="between">
                <div className="row" style={{ gap: 8 }}>
                  <MessageSquare size={14} color="#38bdf8" />
                  <strong style={{ fontSize: 12.5 }}>DM — {activeDmTarget.nickname}</strong>
                </div>
                <button className="icon-btn" onClick={() => setActiveDmPlayerId(null)}>
                  <X size={13} />
                </button>
              </div>
              <div className="chat-box" style={{ height: 150 }}>
                {activeDmThread.length === 0 ? (
                  <span className="muted" style={{ fontSize: 11.5 }}>
                    Nenhuma mensagem ainda. Mande um salve para {activeDmTarget.nickname}!
                  </span>
                ) : (
                  activeDmThread.map((m) => (
                    <div key={m.id} style={{ lineHeight: 1.4 }}>
                      <strong style={{ color: m.fromId === selfId ? '#f43f5e' : '#38bdf8', marginRight: 5 }}>
                        {m.senderName}:
                      </strong>
                      <span style={{ color: '#e2e8f0' }}>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form
                className="chat-input-wrap"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!dmInput.trim()) return;
                  onSendDirectMessage(activeDmTarget, dmInput.trim());
                  setDmInput('');
                }}
              >
                <input
                  placeholder={`Mensagem privada para ${activeDmTarget.nickname}...`}
                  value={dmInput}
                  onChange={(e) => setDmInput(e.target.value)}
                />
                <button className="icon-btn" type="submit">
                  <Send size={13} />
                </button>
              </form>
            </div>
          )}

          {onOpenSupport && (
            <button type="button" className="bh-support-card" onClick={onOpenSupport}>
              <div className="bh-support-top">
                <div className="bh-support-icon">
                  <Heart size={16} fill="#e11d48" />
                </div>
                <span className="bh-support-badge">Voluntário</span>
              </div>
              <div className="bh-support-copy">
                <strong>Apoie o NEOARCADE</strong>
                <span>100% gratuito e sem anúncios. Ajude a manter o projeto online.</span>
              </div>
              <div className="bh-support-tiers">
                <span>R$ 1</span>
                <span>R$ 5</span>
                <span>R$ 25</span>
              </div>
              <span className="bh-support-cta">♥ Apoiar o Projeto</span>
            </button>
          )}
        </div>
      </div>

      {/* Public Social Profile Modal */}
      {inspectPlayer && (
        <div className="modal-backdrop" onClick={() => setInspectPlayer(null)}>
          <div className="modal-card col" style={{ maxWidth: 400, gap: 12 }} onClick={(e) => e.stopPropagation()}>
            <div className="between">
              <div className="row" style={{ gap: 12 }}>
                <img
                  src={inspectPlayer.avatarSrc}
                  alt={inspectPlayer.nickname}
                  style={{ width: 52, height: 52, borderRadius: 10, objectFit: 'cover', border: '2px solid #e11d48' }}
                />
                <div className="col" style={{ gap: 2 }}>
                  <strong style={{ fontSize: 16 }}>{inspectPlayer.nickname}</strong>
                  <span className="muted mono" style={{ fontSize: 11.5 }}>
                    @{inspectPlayer.username} • {inspectPlayer.country} • RANK {inspectPlayer.rankTier} ({inspectPlayer.rating})
                  </span>
                </div>
              </div>
              <button className="btn btn-sm" onClick={() => setInspectPlayer(null)}><X size={14} /></button>
            </div>

            <div className="card col" style={{ background: 'var(--bg-0)', padding: '10px 12px', gap: 6 }}>
              <span style={{ fontSize: 13, color: '#e2e8f0' }}>{inspectPlayer.bio || 'Sem bio.'}</span>
              <div className="row" style={{ gap: 8 }}>
                <span className="pill mono">{inspectPlayer.wins}V / {inspectPlayer.losses}D</span>
                <span className="pill mono" style={{ color: '#4ade80' }}>{inspectPlayer.pingMs}ms</span>
              </div>
            </div>

            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              {!friendIdSet.has(inspectPlayer.id) && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    onSendFriendRequest(inspectPlayer);
                    setInspectPlayer(null);
                  }}
                >
                  <UserPlus size={13} /> Add Amigo
                </button>
              )}
              <button
                className="btn btn-sm"
                onClick={() => {
                  setActiveDmPlayerId(inspectPlayer.id);
                  setInspectPlayer(null);
                }}
              >
                <MessageSquare size={13} /> Mensagem
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  openChallengeModal(inspectPlayer);
                  setInspectPlayer(null);
                }}
              >
                <Swords size={13} /> Desafiar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Direct Challenge Modal */}
      {challengeTarget && (() => {
        const myReadySet = new Set(readyGames.map((g) => g.id));
        const oppReadySet = new Set(challengeTarget.readyGameIds ?? []);
        const playableGames = GAME_CATALOG.filter(
          (g) => !g.builtIn && (myReadySet.has(g.id) || oppReadySet.has(g.id))
        );
        const list = playableGames.length > 0 ? playableGames : GAME_CATALOG.filter((g) => !g.builtIn);
        const effectiveGameId = list.some((g) => g.id === challengeGameId) ? challengeGameId : list[0].id;
        return (
          <div className="modal-backdrop" onClick={() => setChallengeTarget(null)}>
            <div className="modal-card col" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
              <strong style={{ fontSize: 16 }}>Desafiar {challengeTarget.nickname}</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                Quem tiver a ROM vira o Host automaticamente (Host-Stream / Netplay P2P).
              </span>
              <div className="col" style={{ gap: 8 }}>
                <label className="muted">Jogo</label>
                <select
                  className="select"
                  value={effectiveGameId}
                  onChange={(e) => setChallengeGameId(e.target.value)}
                >
                  {list.map((g) => {
                    const who = myReadySet.has(g.id)
                      ? 'Você tem a ROM'
                      : oppReadySet.has(g.id)
                        ? `${challengeTarget.nickname} tem a ROM`
                        : 'Sem ROM';
                    return (
                      <option key={g.id} value={g.id}>
                        {g.title} ({who})
                      </option>
                    );
                  })}
                </select>
                <label className="muted">Formato</label>
                <select
                  className="select"
                  value={challengeFormat}
                  onChange={(e) => setChallengeFormat(e.target.value as MatchFormat)}
                >
                  <option value="casual">Casual</option>
                  <option value="ft2">FT2 (Melhor de 3)</option>
                  <option value="ft3">FT3 (Melhor de 5)</option>
                  <option value="ft5">FT5</option>
                  <option value="ft10">FT10</option>
                </select>
              </div>
              <div className="between" style={{ marginTop: 10 }}>
                <button className="btn" onClick={() => setChallengeTarget(null)}>Cancelar</button>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    onChallengePlayer(challengeTarget, effectiveGameId, challengeFormat);
                    setChallengeTarget(null);
                  }}
                >
                  <Swords size={14} /> Enviar Desafio
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

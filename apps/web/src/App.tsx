import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  createInitialRating,
  GAME_CATALOG,
  getGameById,
  updateGlicko2,
  type ActiveMatchInfo,
  type ChallengeOffer,
  type ChatMessage,
  type GameCatalogEntry,
  type GlickoRating,
  type MatchFormat,
  type ReplayFile,
  type RoomState,
  type StoredRomEntry,
} from '@fightcade-neo/shared';
import {
  ArcadeAudioEngine,
  listReplaysFromLibrary,
  loadInputProfile,
  RomVault,
  type InputProfile,
} from '@fightcade-neo/engine';
import {
  generateRoomCode,
  P2PGlobalRoomsClient,
  P2PLobbyClient,
  P2PRoomSession,
  type ExtendedLobbyPlayer,
  type GlobalOnlinePlayer,
  type PublicRoomListing,
} from './services/p2p-network.js';
import {
  appendHighlightFrame,
  getHighlightFrames,
  loadCurrentAccount,
  loadDirectMessages,
  saveCurrentAccount,
  saveDirectMessages,
  type DirectMessageItem,
  type FriendRequestItem,
  type UserAccount,
} from './services/account-service.js';
import {
  acceptCloudFriendRequest,
  deleteCloudFriendship,
  fetchCloudSocialState,
  fetchCurrentSupabaseProfile,
  sendCloudDirectMessage,
  isUuid,
  sendCloudFriendRequest,
  submitRankedResultCloud,
  updateSupabaseProfile,
} from './services/supabase-client.js';
import { HomeView, type SavedFriend } from './components/HomeView.js';
import { LobbyView } from './components/LobbyView.js';
import { QuickMatchView } from './components/QuickMatchView.js';
import { RoomView } from './components/RoomView.js';
import type { ArenaSession } from './components/ArenaView.js';
import { ControlsModal } from './components/ControlsModal.js';
import { AuthModal } from './components/AuthModal.js';
import { LegalModal, type LegalTab } from './components/LegalModal.js';
import { SupportModal } from './components/SupportModal.js';

const ArenaView = lazy(() => import('./components/ArenaView.js').then((m) => ({ default: m.ArenaView })));
const HomeViewClassic = lazy(() => import('./components/HomeViewClassic.js').then((m) => ({ default: m.HomeViewClassic })));
const RomVaultView = lazy(() => import('./components/RomVaultView.js').then((m) => ({ default: m.RomVaultView })));
const ReplaysView = lazy(() => import('./components/ReplaysView.js').then((m) => ({ default: m.ReplaysView })));
const CompetitiveView = lazy(() => import('./components/CompetitiveView.js').then((m) => ({ default: m.CompetitiveView })));
import { Bell, Check, Crown, Eye, Heart, Lock, RefreshCw, Search, Swords, Users, X } from 'lucide-react';

type ActiveTab = 'home' | 'lobby' | 'vault' | 'replays' | 'competitive' | 'room' | 'arena' | 'quickmatch';

const CABINET_ASSETS: Record<string, string> = {
  sfiii3n: '/assets/cabinets/sfiii3n.png',
  sfiii2n: '/assets/cabinets/sfiii3n.png',
  kof98: '/assets/cabinets/kof98.png',
  kof2002: '/assets/cabinets/neogeo_hd.png',
  ssf2t: '/assets/cabinets/ssf2t.png',
  mvsc: '/assets/cabinets/mvsc.png',
  'dc-mvc2': '/assets/cabinets/mvsc.png',
  garou: '/assets/cabinets/garou.png',
  sfa3: '/assets/cabinets/sfa3.png',
  vsav: '/assets/cabinets/vsav.png',
  jojobanr1: '/assets/cabinets/ggxx.png',
  wjammers: '/assets/cabinets/neogeo_hd.png',
  neofighter: '/assets/cabinets/neogeo_hd.png',
  'snes-sf2t': '/assets/cabinets/ssf2t.png',
  'md-umk3': '/assets/cabinets/vsav.png',
};

const loadOrCreateProfile = loadCurrentAccount;

/** Isometric Crimson Arcade Joystick Logo */
function BrandJoystickIcon() {
  return (
    <img
      src="/logo.svg"
      alt="NEOARCADE Logo"
      width={34}
      height={34}
      style={{ display: 'block', flexShrink: 0 }}
    />
  );
}

export const App: React.FC = () => {
  const initialParams = new URLSearchParams(window.location.search);
  const obsMode = initialParams.get('obs');
  const obsTitle = initialParams.get('name') ?? 'NEOARCADE Tournament';
  const initialRoomParam = initialParams.get('room');
  const initialGameParam = initialParams.get('game');

  const vaultRef = useRef<RomVault>(new RomVault());
  const p2pLobbyRef = useRef<P2PLobbyClient>(new P2PLobbyClient());
  const p2pRoomRef = useRef<P2PRoomSession>(new P2PRoomSession());
  const p2pGlobalRef = useRef<P2PGlobalRoomsClient>(new P2PGlobalRoomsClient());
  const audioRef = useRef<ArcadeAudioEngine>(new ArcadeAudioEngine());
  const handledUrlRoomRef = useRef(false);
  const measuredRoomRttRef = useRef<number | undefined>(undefined);

  const [profile, setProfile] = useState<UserAccount>(loadOrCreateProfile);
  const [selectedGameId, setSelectedGameId] = useState<string>(() =>
    initialGameParam && getGameById(initialGameParam) ? initialGameParam : 'sfiii3n'
  );
  const [tab, setTab] = useState<ActiveTab>(() => (initialGameParam ? 'lobby' : 'home'));
  const [openRooms, setOpenRooms] = useState<PublicRoomListing[]>([]);
  const [globalPlayers, setGlobalPlayers] = useState<GlobalOnlinePlayer[]>([]);
  const [friends, setFriends] = useState<SavedFriend[]>(() => {
    try {
      const raw = localStorage.getItem('fightcade-neo-friends');
      return raw ? (JSON.parse(raw) as SavedFriend[]) : [];
    } catch {
      return [];
    }
  });
  const [friendRequests, setFriendRequests] = useState<FriendRequestItem[]>([]);
  const [directMessages, setDirectMessages] = useState<DirectMessageItem[]>(loadDirectMessages);

  const [roms, setRoms] = useState<StoredRomEntry[]>([]);
  const [replays, setReplays] = useState<ReplayFile[]>([]);
  const [lobbyPlayers, setLobbyPlayers] = useState<ExtendedLobbyPlayer[]>([]);
  const [lobbyChat, setLobbyChat] = useState<ChatMessage[]>([]);
  const [activeMatches, setActiveMatches] = useState<ActiveMatchInfo[]>([]);

  const [quickMatchActive, setQuickMatchActive] = useState(false);
  const [quickMatchSeconds, setQuickMatchSeconds] = useState(0);
  const [rankedMatchActive, setRankedMatchActive] = useState(false);
  const [rankedMatchSeconds, setRankedMatchSeconds] = useState(0);

  const [room, setRoom] = useState<RoomState | null>(null);
  const [roomThumbnail, setRoomThumbnail] = useState<string | null>(null);
  const [roomChat, setRoomChat] = useState<ChatMessage[]>([]);
  const [incomingChallenge, setIncomingChallenge] = useState<{
    offer: ChallengeOffer;
    fromPeerId: string;
    fromHasRom: boolean;
    source: 'lobby' | 'global';
  } | null>(null);
  const [arenaSession, setArenaSession] = useState<ArenaSession | null>(null);
  const [showControls, setShowControls] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showFriendsDrawer, setShowFriendsDrawer] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);
  const [showSupport, setShowSupport] = useState(false);
  const [inputProfile, setInputProfile] = useState<InputProfile>(() => loadInputProfile('sfiii3n'));
  const [toast, setToast] = useState<string | null>(null);

  const selectedGame: GameCatalogEntry = useMemo(
    () => getGameById(selectedGameId) ?? GAME_CATALOG[0],
    [selectedGameId]
  );

  const currentRating = profile.ratings[selectedGame.id] ?? createInitialRating();

  const romsRef = useRef<StoredRomEntry[]>(roms);
  romsRef.current = roms;

  const romMap = useMemo(
    () => new Map(roms.map((r) => [r.romName.toLowerCase(), r])),
    [roms]
  );

  const findStoredRomForGame = (g: GameCatalogEntry, list: StoredRomEntry[] = romsRef.current) => {
    const lower = g.romName.toLowerCase();
    return list.find((r) => r.romName.toLowerCase() === lower) ?? list.find((r) => r.matchedGameId === g.id);
  };

  const isGameRomReady = (g: GameCatalogEntry) => {
    if (g.builtIn) return true;
    const stored = findStoredRomForGame(g, roms);
    if (!stored) return false;
    return (g.requiredBios ?? []).every((b) => romMap.has(b.toLowerCase()));
  };

  const selectedRom = findStoredRomForGame(selectedGame, roms);
  const selectedRomReady = isGameRomReady(selectedGame);

  const refreshVault = async () => {
    try {
      setRoms(await vaultRef.current.listRoms());
    } catch {
      // ignore
    }
  };

  const refreshReplays = async () => {
    try {
      setReplays(await listReplaysFromLibrary());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshVault();
    void refreshReplays();
    // Hydrate authenticated Supabase session + cloud social state (friends, requests, DMs)
    void fetchCurrentSupabaseProfile().then(async (cloudAcc) => {
      if (!cloudAcc) return;
      saveCurrentAccount(cloudAcc);
      setProfile(cloudAcc);
      const social = await fetchCloudSocialState(cloudAcc.id);
      if (social) {
        setFriends(social.friends);
        localStorage.setItem('fightcade-neo-friends', JSON.stringify(social.friends));
        setFriendRequests(social.friendRequests);
        if (social.directMessages.length > 0) {
          setDirectMessages(social.directMessages);
          saveDirectMessages(social.directMessages);
        }
      }
    });
  }, []);

  // Connect to global P2P open-rooms + online players directory for the Home screen
  useEffect(() => {
    const globalDir = p2pGlobalRef.current;
    globalDir.onRoomsChange = (list) => setOpenRooms(list);
    globalDir.onPlayersChange = (list) => setGlobalPlayers(list);
    globalDir.onChallengeOffer = (offer, fromPeerId, fromHasRom) => {
      setIncomingChallenge({ offer, fromPeerId, fromHasRom, source: 'global' });
      audioRef.current.play('challenge');
    };
    globalDir.onChallengeAccepted = (roomCode, gameId, format, isHost) => {
      setToast(`Desafio aceito! Entrando na sala ${roomCode}...`);
      openP2PRoom({
        code: roomCode,
        gameId,
        format,
        mode: 'versus',
        isHost,
        preferredRole: isHost ? 'p1' : 'p2',
      });
    };
    globalDir.onChallengeDeclined = (byNickname) => {
      setToast(`${byNickname} recusou o desafio.`);
    };
    globalDir.onFriendRequest = (req) => {
      setFriendRequests((prev) => (prev.some((r) => r.fromId === req.fromId) ? prev : [req, ...prev]));
      setToast(`${req.fromNickname} (@${req.fromUsername}) enviou um pedido de amizade!`);
      audioRef.current.play('challenge');
    };
    globalDir.onFriendAccepted = (friend) => {
      setFriends((prev) => {
        if (prev.some((f) => f.id === friend.id)) return prev;
        const next = [...prev, { ...friend, addedAt: Date.now() }];
        localStorage.setItem('fightcade-neo-friends', JSON.stringify(next));
        return next;
      });
      setToast(`${friend.nickname} aceitou seu pedido de amizade!`);
    };
    globalDir.onDirectMessage = (dm) => {
      setDirectMessages((prev) => {
        const next = [...prev, dm];
        saveDirectMessages(next);
        return next;
      });
      setToast(`Nova mensagem de ${dm.senderName}: "${dm.text.slice(0, 48)}"`);
    };
    globalDir.connect({
      id: profile.id,
      username: profile.username,
      nickname: profile.nickname,
      country: profile.country,
      avatarSrc: profile.avatarSrc,
      bio: profile.bio,
      favoriteChar: profile.favoriteChar,
      wins: profile.wins,
      losses: profile.losses,
      rating: currentRating.rating,
      rankTier: currentRating.tier,
      status: room?.status === 'in-match' ? 'in-match' : 'available',
      currentGameId: selectedGameId,
      currentRoomCode: room?.code,
      readyGameIds: GAME_CATALOG.filter((g) => !g.builtIn && isGameRomReady(g)).map((g) => g.id),
    });
    return () => {
      globalDir.disconnect();
    };
  }, []);

  // Sync profile / status / room / readyGames updates to global online players list
  useEffect(() => {
    p2pGlobalRef.current.updatePresence({
      id: profile.id,
      username: profile.username,
      nickname: profile.nickname,
      country: profile.country,
      avatarSrc: profile.avatarSrc,
      bio: profile.bio,
      favoriteChar: profile.favoriteChar,
      wins: profile.wins,
      losses: profile.losses,
      rating: currentRating.rating,
      rankTier: currentRating.tier,
      status: room?.status === 'in-match' ? 'in-match' : 'available',
      currentGameId: selectedGameId,
      currentRoomCode: room?.code,
      readyGameIds: GAME_CATALOG.filter((g) => !g.builtIn && isGameRomReady(g)).map((g) => g.id),
    });
  }, [profile.id, profile.username, profile.nickname, profile.country, profile.avatarSrc, profile.bio, profile.favoriteChar, profile.wins, profile.losses, currentRating.rating, currentRating.tier, selectedGameId, room?.code, room?.status, roms]);

  // Publish our active hosted room to the global Home screen directory automatically
  useEffect(() => {
    const globalDir = p2pGlobalRef.current;
    if (!room || room.hostId !== profile.id) {
      globalDir.publishRoom(null);
      return;
    }
    const g = getGameById(room.gameId);
    const p1 = room.members.find((m) => m.role === 'p1');
    const p2 = room.members.find((m) => m.role === 'p2');
    const spectators = room.members.filter((m) => m.role === 'spectator');
    const p1Online = globalPlayers.find((gp) => gp.id === p1?.id);
    const p2Online = globalPlayers.find((gp) => gp.id === p2?.id);
    globalDir.publishRoom({
      code: room.code,
      gameId: room.gameId,
      gameTitle: g?.title ?? room.gameId,
      hostName: profile.nickname,
      p1Name: p1?.nickname ?? profile.nickname,
      p1AvatarSrc: p1?.id === profile.id ? profile.avatarSrc : p1Online?.avatarSrc,
      p2Name: p2?.nickname ?? null,
      p2AvatarSrc: p2 ? (p2.id === profile.id ? profile.avatarSrc : p2Online?.avatarSrc) : null,
      format: room.format,
      mode: room.mode,
      status: room.status === 'in-match' ? 'in-match' : 'waiting',
      playerCount: (p1 ? 1 : 0) + (p2 ? 1 : 0),
      spectatorCount: spectators.length,
      thumbnailDataUrl: roomThumbnail ?? undefined,
      highlightFrames: getHighlightFrames(room.gameId),
      updatedAt: Date.now(),
    });
  }, [room, roomThumbnail, profile.id, profile.nickname, profile.avatarSrc, globalPlayers]);

  // Helper to open or join a serverless P2P Room
  const openP2PRoom = (opts: {
    code: string;
    gameId: string;
    format: MatchFormat;
    mode: 'versus' | 'koth';
    isHost: boolean;
    preferredRole?: 'p1' | 'p2' | 'spectator';
  }) => {
    const roomSession = p2pRoomRef.current;
    const targetGame = getGameById(opts.gameId) ?? selectedGame;
    const stored = findStoredRomForGame(targetGame);

    setRoomChat([]);
    setQuickMatchActive(false);
    setQuickMatchSeconds(0);
    setRankedMatchActive(false);
    setRankedMatchSeconds(0);
    setSelectedGameId(targetGame.id);

    roomSession.onStateChange = (nextRoom) => {
      setRoom(nextRoom);
      setSelectedGameId(nextRoom.gameId);
      setTab((prev) => (prev === 'arena' ? prev : 'room'));
    };

    roomSession.onChatMessage = (msg) => {
      setRoomChat((prev) => [...prev.slice(-79), msg]);
    };

    roomSession.onRankedResult = ({ winnerRole, p1Rating, p2Rating, gameId }) => {
      const curr = roomSession.getState();
      if (!curr) return;
      const myMember = curr.members.find((m) => m.id === profile.id);
      if (!myMember || myMember.role === 'spectator') return;
      const p1 = curr.members.find((m) => m.role === 'p1');
      const p2 = curr.members.find((m) => m.role === 'p2');
      const winnerId = winnerRole === 'p1' ? p1?.id : p2?.id;

      // Server-authoritative anti-cheat Ranked flow when both players have verified Supabase accounts
      if (!profile.isGuest && p1 && p2 && winnerId && isUuid(p1.id) && isUuid(p2.id)) {
        void submitRankedResultCloud({
          roomCode: curr.code,
          gameId,
          p1Id: p1.id,
          p2Id: p2.id,
          winnerId,
        }).then((res) => {
          if (!res.ok) {
            setToast(`Ranked: ${res.error}`);
            return;
          }
          if (res.data.status === 'applied') {
            void fetchCurrentSupabaseProfile().then((fresh) => {
              if (fresh) {
                setProfile(fresh);
                saveCurrentAccount(fresh);
              }
            });
            setToast('🏆 Resultado Ranked validado no servidor (Glicko-2 atualizado)!');
          } else if (res.data.status === 'pending_opponent') {
            setToast('Voto Ranked registrado — aguardando confirmação do oponente.');
          } else if (res.data.status === 'disputed') {
            setToast('⚠️ Divergência no resultado Ranked — ELO não alterado.');
          }
        });
        return;
      }

      // Local / Guest fallback (offline or unverified accounts)
      const iWon = myMember.role === winnerRole;
      const myCurrent = profile.ratings[gameId] ?? createInitialRating();
      const oppRating = myMember.role === 'p1' ? p2Rating : p1Rating;
      const oppGlicko: GlickoRating = { ...createInitialRating(), rating: oppRating, rd: 80 };
      const nextRating = updateGlicko2(myCurrent, oppGlicko, iWon ? 1 : 0);
      const delta = nextRating.rating - myCurrent.rating;
      const updatedAccount: UserAccount = {
        ...profile,
        wins: profile.wins + (iWon ? 1 : 0),
        losses: profile.losses + (iWon ? 0 : 1),
        ratings: { ...profile.ratings, [gameId]: nextRating },
      };
      setProfile(updatedAccount);
      saveCurrentAccount(updatedAccount);
      setToast(
        iWon
          ? `🏆 Vitória Ranked! +${Math.max(1, delta)} ELO → ${nextRating.rating} (Rank ${nextRating.tier})`
          : `Derrota Ranked: ${delta} ELO → ${nextRating.rating} (Rank ${nextRating.tier})`
      );
    };

    roomSession.onMatchStarted = (payload) => {
      const curr = roomSession.getState();
      const g = getGameById(curr?.gameId ?? targetGame.id) ?? targetGame;
      const localStored = findStoredRomForGame(g);
      const resolvedGame = localStored ? { ...g, romName: localStored.romName } : g;
      const isP1 = payload.p1Id === profile.id;
      const isP2 = payload.p2Id === profile.id;

      if (curr && isP1) {
        const p1 = curr.members.find((m) => m.role === 'p1');
        const p2 = curr.members.find((m) => m.role === 'p2');
        p2pLobbyRef.current.updatePresence({
          status: 'in-match',
          searchingQuickMatch: false,
          currentRoomCode: curr.code,
          activeMatch: {
            roomCode: curr.code,
            gameId: g.id,
            p1Name: p1?.nickname ?? profile.nickname,
            p2Name: p2?.nickname ?? 'Opponent',
            p1Score: curr.score.p1,
            p2Score: curr.score.p2,
            format: curr.format,
            spectatorCount: curr.members.filter((m) => m.role === 'spectator').length,
            startedAt: Date.now(),
          },
        });
      }

      setArenaSession({
        game: resolvedGame,
        mode: isP1 || isP2 ? 'online' : 'spectator',
        transportMode: payload.transportMode ?? curr?.transportMode ?? 'rollback',
        selfId: profile.id,
        room: curr ?? undefined,
        p2pRoom: roomSession,
        localRole: isP1 ? 'p1' : isP2 ? 'p2' : 'spectator',
        localHasRom: Boolean(localStored) || Boolean(g.builtIn),
        initialRttMs: measuredRoomRttRef.current,
        peerId: isP1 ? payload.p2Id : payload.p1Id,
        isInitiator: isP1,
      });
      setTab('arena');
    };

    roomSession.open({
      code: opts.code,
      gameId: targetGame.id,
      format: opts.format,
      mode: opts.mode,
      isHost: opts.isHost,
      preferredRole: opts.preferredRole,
      member: {
        id: profile.id,
        nickname: profile.nickname,
        country: profile.country,
        avatarColor: '#e11d48',
        pingMs: 0,
        ready: opts.isHost,
        romHash: stored?.sha256 ?? (targetGame.builtIn ? 'builtin-neofighter-v1' : null),
        voiceActive: false,
      },
    });

    p2pLobbyRef.current.updatePresence({
      status: 'available',
      searchingQuickMatch: false,
      currentRoomCode: opts.code.toUpperCase(),
    });

    const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(opts.code.toUpperCase())}&game=${encodeURIComponent(targetGame.id)}`;
    window.history.replaceState({}, '', nextUrl);
    setTab('room');
  };

  // Auto-join room from Invite Link (`/?room=CODE`)
  useEffect(() => {
    if (handledUrlRoomRef.current || !initialRoomParam) return;
    handledUrlRoomRef.current = true;
    const code = initialRoomParam.trim().toUpperCase();
    if (!code) return;
    openP2PRoom({
      code,
      gameId: initialGameParam && getGameById(initialGameParam) ? initialGameParam : selectedGameId,
      format: 'ft3',
      mode: 'versus',
      isHost: false,
      preferredRole: 'p2',
    });
    setToast(`Entrando na sala de convite ${code} via P2P...`);
  }, []);

  // Real Serverless P2P Lobby (Trystero/MQTT WebRTC)
  useEffect(() => {
    const lobby = p2pLobbyRef.current;
    setLobbyChat([]);

    lobby.onPeersChange = (players, matches) => {
      setLobbyPlayers(players);
      setActiveMatches(matches);
    };

    lobby.onChatMessage = (msg) => {
      setLobbyChat((prev) => [...prev.slice(-79), msg]);
    };

    lobby.onChallengeOffer = (offer, fromPeerId, fromHasRom) => {
      setIncomingChallenge({ offer, fromPeerId, fromHasRom, source: 'lobby' });
      audioRef.current.play('challenge');
    };

    lobby.onChallengeAccepted = (roomCode, gameId, format, isHost) => {
      setToast(`Desafio aceito! Entrando na sala ${roomCode}...`);
      openP2PRoom({
        code: roomCode,
        gameId,
        format,
        mode: 'versus',
        isHost,
        preferredRole: isHost ? 'p1' : 'p2',
      });
    };

    lobby.onChallengeDeclined = (byNickname) => {
      setToast(`${byNickname} recusou o desafio.`);
    };

    lobby.onQuickMatchFound = (roomCode, gameId, isHost, ranked) => {
      audioRef.current.play('challenge');
      setToast(
        ranked
          ? `🏆 Oponente RANKED encontrado! Sala ${roomCode} (FT3 — Valendo ELO)`
          : `Oponente encontrado no Quick Match! Sala ${roomCode}`
      );
      openP2PRoom({
        code: roomCode,
        gameId,
        format: 'ft3',
        mode: 'versus',
        isHost,
        preferredRole: isHost ? 'p1' : 'p2',
      });
    };

    lobby.join(selectedGameId, {
      id: profile.id,
      nickname: profile.nickname,
      country: profile.country,
      avatarSrc: profile.avatarSrc,
      rating: currentRating.rating,
      rankTier: currentRating.tier,
      status: quickMatchActive || rankedMatchActive ? 'in-queue' : 'available',
      romReady: selectedRomReady,
      searchingQuickMatch: quickMatchActive,
      searchingRanked: rankedMatchActive,
      currentRoomCode: room?.code,
    });

    return () => {
      lobby.leave();
    };
  }, [selectedGameId, profile.id, profile.nickname, profile.country, profile.avatarSrc]);

  // Sync ROM ready status & Quick Match / Ranked status to live P2P lobby presence
  useEffect(() => {
    p2pLobbyRef.current.updatePresence({
      romReady: selectedRomReady,
      searchingQuickMatch: quickMatchActive,
      searchingRanked: rankedMatchActive,
      rating: currentRating.rating,
      rankTier: currentRating.tier,
      status: quickMatchActive || rankedMatchActive ? 'in-queue' : 'available',
    });
  }, [selectedRomReady, quickMatchActive, rankedMatchActive, currentRating.rating, currentRating.tier]);

  // Pause background lobby/global P2P pings while actively fighting in the Arena (cuts jitter & CPU!)
  useEffect(() => {
    const inArena = tab === 'arena';
    p2pLobbyRef.current.setPingsPaused(inArena);
    p2pGlobalRef.current.setPingsPaused(inArena);
  }, [tab]);

  // Quick Match & Ranked waiting timers
  useEffect(() => {
    if (!quickMatchActive) {
      setQuickMatchSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setQuickMatchSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [quickMatchActive]);

  useEffect(() => {
    if (!rankedMatchActive) {
      setRankedMatchSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setRankedMatchSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [rankedMatchActive]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  if (obsMode === 'tournament') {
    return (
      <div style={{ padding: 20, background: 'transparent', color: '#fff', fontFamily: 'monospace' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 14,
            background: 'rgba(9,10,14,0.92)',
            border: '2px solid #e11d48',
            borderRadius: 10,
            padding: '10px 18px',
          }}
        >
          <span style={{ color: '#e11d48', fontWeight: 900 }}>NEOARCADE</span>
          <span>|</span>
          <strong>{obsTitle}</strong>
          <span style={{ color: '#38bdf8' }}>LIVE</span>
        </div>
      </div>
    );
  }

  const launchLocalGame = (game: GameCatalogEntry, training: boolean) => {
    const stored = findStoredRomForGame(game, roms);
    const resolvedGame = stored ? { ...game, romName: stored.romName } : game;
    setSelectedGameId(game.id);
    setArenaSession({ game: resolvedGame, mode: training ? 'training' : 'local' });
    setTab('arena');
  };

  const handleQuickCreateAndCopyRoom = async () => {
    const code = generateRoomCode();
    openP2PRoom({
      code,
      gameId: selectedGame.id,
      format: 'ft3',
      mode: 'versus',
      isHost: true,
    });
    const inviteUrl = `${window.location.origin}/r/${code}?game=${selectedGame.id}&host=${encodeURIComponent(profile.nickname)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setToast(`Sala ${code} criada e link de convite copiado! Envie para seu amigo.`);
    } catch {
      setToast(`Sala ${code} criada! Copie o link na tela da sala.`);
    }
  };

  const handleClearCache = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } finally {
      window.location.href = `${window.location.origin}${window.location.pathname}?v=${Date.now()}`;
    }
  };

  const remotePeers = lobbyPlayers.filter((p) => p.id !== profile.id);
  const avgPing =
    remotePeers.length > 0
      ? Math.round(remotePeers.reduce((acc, p) => acc + p.pingMs, 0) / remotePeers.length)
      : null;

  const isClassicUi =
    window.location.pathname === '/classic' ||
    new URLSearchParams(window.location.search).get('ui') === 'classic';
  const showSidebarInBh = tab === 'lobby' || tab === 'vault' || tab === 'competitive' || tab === 'replays';

  const sidebarContent = (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-title">GAMES & CHANNELS</span>
        <button className="add-btn" onClick={() => setTab('vault')}>+ ADD</button>
      </div>

      {GAME_CATALOG.filter((g) => !g.builtIn).map((g) => {
        const ready = isGameRomReady(g);
        return (
          <button
            key={g.id}
            className={`channel-item ${selectedGameId === g.id ? 'active' : ''}`}
            onClick={() => {
              setSelectedGameId(g.id);
              setQuickMatchActive(false);
              setRankedMatchActive(false);
              setTab('lobby');
            }}
          >
            <div className="cab-thumb" style={{ padding: 2, background: 'transparent', border: 'none' }}>
              <img
                src={CABINET_ASSETS[g.id] ?? '/assets/cabinets/sfiii3n.png'}
                alt={g.shortTitle}
                style={{ width: 34, height: 34, objectFit: 'contain', display: 'block' }}
              />
            </div>
            <div className="channel-meta">
              <span className="channel-name">{g.title.replace('Street Fighter III: ', 'SFIII: ')}</span>
              {ready ? (
                <span className="channel-badge">Pronto p/ jogar</span>
              ) : (
                <span className="channel-badge watch-only">
                  <Eye size={10} /> Assistir
                </span>
              )}
            </div>
          </button>
        );
      })}

      <div style={{ padding: '12px 10px 6px', marginTop: 'auto' }}>
        <button
          type="button"
          className="bh-support-card bh-support-card-compact"
          onClick={() => setShowSupport(true)}
        >
          <div className="bh-support-icon">
            <Heart size={13} fill="#e11d48" />
          </div>
          <div className="bh-support-copy">
            <strong>Apoie o projeto</strong>
            <span>A partir de R$ 1/mês</span>
          </div>
        </button>
      </div>
    </aside>
  );

  return (
    <div className={isClassicUi ? 'app-shell' : 'app-shell-bh'}>
      {isClassicUi ? (
        <>
          {/* CLASSIC ROUTE (/classic or ?ui=classic): 2-row header + fixed sidebar */}
          <header className="marquee-bar">
            <button
              type="button"
              className="brand-lockup"
              onClick={() => setTab('home')}
              title="Voltar para a Tela Inicial (Salas Abertas)"
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
            >
              <BrandJoystickIcon />
              <div className="brand-title">NEOARCADE</div>
            </button>

            <div className="telemetry-strip">
              <span className="stat-pill">
                <span className="dot-live" />
                P2P ONLINE
              </span>
              <span className="stat-pill mono">
                {avgPing !== null ? `${avgPing}ms PING` : 'P2P READY'}
              </span>
              <span className="stat-pill mono">
                {lobbyPlayers.length} {lobbyPlayers.length === 1 ? 'PLAYER' : 'PLAYERS'}
              </span>

              <button
                type="button"
                className="stat-pill"
                onClick={() => setShowFriendsDrawer((v) => !v)}
                title="Lista de Amigos"
                style={{
                  cursor: 'pointer',
                  position: 'relative',
                  borderColor: showFriendsDrawer ? 'var(--crimson)' : undefined,
                  background: showFriendsDrawer ? 'rgba(225, 29, 72, 0.14)' : undefined,
                }}
              >
                <Users size={14} color={friendRequests.length > 0 ? '#fb7185' : '#94a3b8'} />
                <span>AMIGOS</span>
                {friendRequests.length > 0 && (
                  <span
                    className="mono"
                    style={{
                      background: '#e11d48',
                      color: '#fff',
                      borderRadius: 99,
                      padding: '0 5px',
                      fontSize: 10,
                      fontWeight: 800,
                    }}
                  >
                    +{friendRequests.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                className="profile-chip"
                onClick={() => setShowProfile(true)}
                title={profile.isGuest ? 'Criar Conta ou Entrar' : 'Gerenciar Conta e Perfil Social'}
                style={{ cursor: 'pointer', textAlign: 'left' }}
              >
                <div className="profile-avatar" style={{ padding: 0, overflow: 'visible' }}>
                  <img
                    src={profile.avatarSrc}
                    alt={profile.nickname}
                    style={{ width: 30, height: 30, borderRadius: 6, objectFit: 'cover', display: 'block' }}
                  />
                </div>
                <div className="col" style={{ gap: 1 }}>
                  <span style={{ color: '#fff', fontWeight: 800, fontSize: 12, letterSpacing: '0.02em' }}>
                    {profile.nickname}
                  </span>
                  <span className="muted mono" style={{ fontSize: 9.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Crown size={9} color={profile.isGuest ? '#f59e0b' : '#4ade80'} />{' '}
                    {profile.isGuest ? 'CRIAR CONTA' : `@${profile.username}`}
                  </span>
                </div>
              </button>
            </div>
          </header>

          <nav className="subnav-bar">
            <div className="subnav-tabs">
              <button className={`subnav-tab ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}>
                PLAY
              </button>
              <button className={`subnav-tab ${tab === 'vault' ? 'active' : ''}`} onClick={() => setTab('vault')}>
                ROM VAULT
              </button>
              <button className={`subnav-tab ${tab === 'competitive' ? 'active' : ''}`} onClick={() => setTab('competitive')}>
                TOURNAMENTS
              </button>
              <button className={`subnav-tab ${tab === 'replays' ? 'active' : ''}`} onClick={() => setTab('replays')}>
                REPLAYS
              </button>
              <button className="subnav-tab" onClick={() => setShowControls(true)}>
                SETTINGS
              </button>
              {room && (
                <button className={`subnav-tab ${tab === 'room' ? 'active' : ''}`} onClick={() => setTab('room')}>
                  ROOM {room.code}
                </button>
              )}
            </div>

            <div className="row" style={{ gap: 6 }}>
              <button
                className="btn btn-sm"
                onClick={() => void handleClearCache()}
                title="Limpar cache e Service Worker do navegador (mantém suas ROMs no ROM Vault)"
              >
                <RefreshCw size={12} /> Limpar Cache
              </button>
              <button className="icon-btn" onClick={() => setTab('vault')} title="Buscar ROMs">
                <Search size={16} />
              </button>
              <button className="icon-btn" title="Notificações">
                <Bell size={16} color={incomingChallenge ? '#e11d48' : undefined} />
              </button>
            </div>
          </nav>

          {sidebarContent}
        </>
      ) : (
        /* V1 BATTLE HUB — UNIFIED 56px SINGLE TOPBAR */
        <header className="bh-topbar">
          <button
            type="button"
            className="bh-brand"
            onClick={() => setTab('home')}
            title="Voltar para a Tela Inicial"
          >
            <BrandJoystickIcon />
            <span>NEOARCADE</span>
          </button>

          <nav className="bh-nav">
            <button className={`bh-nav-btn ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}>
              PLAY
            </button>
            <button className={`bh-nav-btn ${tab === 'lobby' ? 'active' : ''}`} onClick={() => setTab('lobby')}>
              LOBBY
            </button>
            <button className={`bh-nav-btn ${tab === 'vault' ? 'active' : ''}`} onClick={() => setTab('vault')}>
              ROM VAULT
            </button>
            <button className={`bh-nav-btn ${tab === 'competitive' ? 'active' : ''}`} onClick={() => setTab('competitive')}>
              TOURNAMENTS
            </button>
            <button className={`bh-nav-btn ${tab === 'replays' ? 'active' : ''}`} onClick={() => setTab('replays')}>
              REPLAYS
            </button>
            <button className="bh-nav-btn" onClick={() => setShowControls(true)}>
              SETTINGS
            </button>
            {room && (
              <button className={`bh-nav-btn ${tab === 'room' ? 'active' : ''}`} onClick={() => setTab('room')}>
                ROOM {room.code}
              </button>
            )}
          </nav>

          <div className="bh-right">
            <span className="bh-ping-pill mono">
              <span className="dot-live" />
              {avgPing !== null ? `${avgPing}ms P2P` : 'P2P Online'}
            </span>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowFriendsDrawer((v) => !v)}
              title="Lista de Amigos"
              style={{
                borderColor: showFriendsDrawer ? 'var(--crimson)' : undefined,
                background: showFriendsDrawer ? 'rgba(225, 29, 72, 0.14)' : undefined,
              }}
            >
              <Users size={13} color={friendRequests.length > 0 ? '#fb7185' : '#94a3b8'} />
              AMIGOS
              {friendRequests.length > 0 && (
                <span
                  className="mono"
                  style={{
                    background: '#e11d48',
                    color: '#fff',
                    borderRadius: 99,
                    padding: '0 5px',
                    fontSize: 10,
                    fontWeight: 800,
                  }}
                >
                  +{friendRequests.length}
                </span>
              )}
            </button>

            <button
              type="button"
              className="profile-chip"
              onClick={() => setShowProfile(true)}
              title={profile.isGuest ? 'Criar Conta ou Entrar' : 'Gerenciar Conta e Perfil Social'}
              style={{ cursor: 'pointer', textAlign: 'left', padding: '4px 10px 4px 5px', borderRadius: 999 }}
            >
              <img
                src={profile.avatarSrc}
                alt={profile.nickname}
                style={{ width: 26, height: 26, borderRadius: '50%', objectFit: 'cover', display: 'block' }}
              />
              <span style={{ color: '#fff', fontWeight: 700, fontSize: 12.5 }}>
                {profile.nickname}
              </span>
            </button>
          </div>
        </header>
      )}

      {/* 4. MAIN WORKSPACE */}
      <div className={isClassicUi ? undefined : 'bh-body'} style={isClassicUi ? { display: 'contents' } : undefined}>
      {!isClassicUi && showSidebarInBh && sidebarContent}
      <main
        className={isClassicUi ? 'main-area' : 'bh-body-main'}
        style={
          tab === 'room' || (!isClassicUi && (tab === 'home' || tab === 'arena'))
            ? { padding: 0 }
            : !isClassicUi
              ? { padding: '20px 24px', gap: 16 }
              : undefined
        }
      >
        {toast && (
          <div className="card between" style={{ borderColor: 'var(--crimson)', background: 'var(--crimson-soft)' }}>
            <span>{toast}</span>
            <button className="btn btn-sm" onClick={() => setToast(null)}>OK</button>
          </div>
        )}

        {tab === 'home' && isClassicUi && (
          <Suspense fallback={<div className="card muted" style={{ padding: 24 }}>Carregando...</div>}>
            <HomeViewClassic
              selfId={profile.id}
              openRooms={openRooms}
              onlinePlayers={globalPlayers}
              friends={friends}
              friendRequests={friendRequests}
              directMessages={directMessages}
              cabinetAssets={CABINET_ASSETS}
              readyGames={GAME_CATALOG.filter((g) => !g.builtIn && isGameRomReady(g))}
              onJoinRoom={(code, gameId, role) => {
                openP2PRoom({
                  code: code.trim().toUpperCase(),
                  gameId,
                  format: 'ft3',
                  mode: 'versus',
                  isHost: false,
                  preferredRole: role,
                });
              }}
              onSelectGameLobby={(gameId) => {
                setSelectedGameId(gameId);
                setTab('lobby');
              }}
              onQuickCreateRoom={(gameId) => {
                const code = generateRoomCode();
                openP2PRoom({ code, gameId, format: 'ft3', mode: 'versus', isHost: true });
              }}
              onChallengePlayer={(target, gameId, format) => {
                const targetGame = getGameById(gameId);
                const fromHasRom = targetGame ? isGameRomReady(targetGame) : false;
                const offer: ChallengeOffer = {
                  id: `gch_${Date.now().toString(36)}`,
                  gameId,
                  fromPlayerId: profile.id,
                  fromNickname: profile.nickname,
                  toPlayerId: target.id,
                  toNickname: target.nickname,
                  format,
                  ranked: false,
                  createdAt: Date.now(),
                };
                p2pGlobalRef.current.sendChallenge(target.peerId, offer, fromHasRom);
                setToast(`Desafio ${format.toUpperCase()} enviado para ${target.nickname}!`);
              }}
              onSendFriendRequest={(target) => {
                p2pGlobalRef.current.sendFriendRequest(target.peerId);
                void sendCloudFriendRequest(profile.id, target.id);
                setToast(`Pedido de amizade enviado para ${target.nickname}!`);
              }}
              onRespondFriendRequest={(req, accept) => {
                setFriendRequests((prev) => prev.filter((r) => r.id !== req.id));
                if (accept) {
                  if (req.fromPeerId) p2pGlobalRef.current.acceptFriendRequest(req.fromPeerId);
                  void acceptCloudFriendRequest(req.fromId, profile.id);
                  setFriends((prev) => {
                    if (prev.some((f) => f.id === req.fromId)) return prev;
                    const next = [
                      ...prev,
                      {
                        id: req.fromId,
                        username: req.fromUsername,
                        nickname: req.fromNickname,
                        country: req.fromCountry,
                        avatarSrc: req.fromAvatarSrc,
                        addedAt: Date.now(),
                      },
                    ];
                    localStorage.setItem('fightcade-neo-friends', JSON.stringify(next));
                    return next;
                  });
                  setToast(`${req.fromNickname} agora é seu amigo!`);
                } else {
                  void deleteCloudFriendship(profile.id, req.fromId);
                }
              }}
              onRemoveFriend={(friendId) => {
                void deleteCloudFriendship(profile.id, friendId);
                setFriends((prev) => {
                  const next = prev.filter((f) => f.id !== friendId);
                  localStorage.setItem('fightcade-neo-friends', JSON.stringify(next));
                  return next;
                });
                setToast('Amigo removido da sua lista.');
              }}
              onSendDirectMessage={(target, text) => {
                const sent = p2pGlobalRef.current.sendDirectMessage(target.peerId, target.id, text);
                void sendCloudDirectMessage(profile.id, target.id, text);
                if (sent) {
                  setDirectMessages((prev) => {
                    const next = [...prev, sent];
                    saveDirectMessages(next);
                    return next;
                  });
                }
              }}
              onOpenVault={() => setTab('vault')}
            />
          </Suspense>
        )}

        {tab === 'home' && !isClassicUi && (
          <HomeView
            selfId={profile.id}
            selectedGame={selectedGame}
            selfRating={currentRating}
            livePingMs={avgPing}
            openRooms={openRooms}
            onlinePlayers={globalPlayers}
            friends={friends}
            friendRequests={friendRequests}
            directMessages={directMessages}
            cabinetAssets={CABINET_ASSETS}
            readyGames={GAME_CATALOG.filter((g) => !g.builtIn && isGameRomReady(g))}
            onSelectGame={(gameId) => setSelectedGameId(gameId)}
            onStartQuickMatch={(gameId) => {
              setSelectedGameId(gameId);
              setRankedMatchActive(false);
              setQuickMatchActive(true);
              setTab('quickmatch');
            }}
            onStartRanked={(gameId) => {
              setSelectedGameId(gameId);
              setQuickMatchActive(false);
              setRankedMatchActive(true);
              setTab('quickmatch');
            }}
            onStartSolo={(gameId) => {
              const g = getGameById(gameId) ?? selectedGame;
              const stored = findStoredRomForGame(g);
              setArenaSession({
                game: stored ? { ...g, romName: stored.romName } : g,
                mode: 'training',
                selfId: profile.id,
              });
              setTab('arena');
            }}
            onJoinRoom={(code, gameId, role) => {
              openP2PRoom({
                code: code.trim().toUpperCase(),
                gameId,
                format: 'ft3',
                mode: 'versus',
                isHost: false,
                preferredRole: role,
              });
            }}
            onSelectGameLobby={(gameId) => {
              setSelectedGameId(gameId);
              setTab('lobby');
            }}
            onQuickCreateRoom={(gameId) => {
              const code = generateRoomCode();
              openP2PRoom({ code, gameId, format: 'ft3', mode: 'versus', isHost: true });
            }}
            onChallengePlayer={(target, gameId, format) => {
              const targetGame = getGameById(gameId);
              const fromHasRom = targetGame ? isGameRomReady(targetGame) : false;
              const offer: ChallengeOffer = {
                id: `gch_${Date.now().toString(36)}`,
                gameId,
                fromPlayerId: profile.id,
                fromNickname: profile.nickname,
                toPlayerId: target.id,
                toNickname: target.nickname,
                format,
                ranked: false,
                createdAt: Date.now(),
              };
              p2pGlobalRef.current.sendChallenge(target.peerId, offer, fromHasRom);
              setToast(`Desafio ${format.toUpperCase()} enviado para ${target.nickname}!`);
            }}
            onSendFriendRequest={(target) => {
              p2pGlobalRef.current.sendFriendRequest(target.peerId);
              void sendCloudFriendRequest(profile.id, target.id);
              setToast(`Pedido de amizade enviado para ${target.nickname}!`);
            }}
            onRespondFriendRequest={(req, accept) => {
              setFriendRequests((prev) => prev.filter((r) => r.id !== req.id));
              if (accept) {
                if (req.fromPeerId) p2pGlobalRef.current.acceptFriendRequest(req.fromPeerId);
                void acceptCloudFriendRequest(req.fromId, profile.id);
                setFriends((prev) => {
                  if (prev.some((f) => f.id === req.fromId)) return prev;
                  const next = [
                    ...prev,
                    {
                      id: req.fromId,
                      username: req.fromUsername,
                      nickname: req.fromNickname,
                      country: req.fromCountry,
                      avatarSrc: req.fromAvatarSrc,
                      addedAt: Date.now(),
                    },
                  ];
                  localStorage.setItem('fightcade-neo-friends', JSON.stringify(next));
                  return next;
                });
                setToast(`${req.fromNickname} agora é seu amigo!`);
              } else {
                void deleteCloudFriendship(profile.id, req.fromId);
              }
            }}
            onRemoveFriend={(friendId) => {
              void deleteCloudFriendship(profile.id, friendId);
              setFriends((prev) => {
                const next = prev.filter((f) => f.id !== friendId);
                localStorage.setItem('fightcade-neo-friends', JSON.stringify(next));
                return next;
              });
              setToast('Amigo removido da sua lista.');
            }}
            onSendDirectMessage={(target, text) => {
              const sent = p2pGlobalRef.current.sendDirectMessage(target.peerId, target.id, text);
              void sendCloudDirectMessage(profile.id, target.id, text);
              if (sent) {
                setDirectMessages((prev) => {
                  const next = [...prev, sent];
                  saveDirectMessages(next);
                  return next;
                });
              }
            }}
            onOpenVault={() => setTab('vault')}
            onOpenSupport={() => setShowSupport(true)}
          />
        )}

        {tab === 'quickmatch' && (
          <QuickMatchView
            game={selectedGame}
            mode={rankedMatchActive ? 'ranked' : 'quick'}
            seconds={rankedMatchActive ? rankedMatchSeconds : quickMatchSeconds}
            selfId={profile.id}
            selfNickname={profile.nickname}
            selfAvatarSrc={profile.avatarSrc}
            selfRankTier={currentRating.tier}
            selfRating={currentRating.rating}
            romReady={selectedRomReady}
            lobbyPlayers={lobbyPlayers}
            onSwitchMode={(next) => {
              if (next === 'ranked') {
                setQuickMatchActive(false);
                setRankedMatchActive(true);
              } else {
                setRankedMatchActive(false);
                setQuickMatchActive(true);
              }
            }}
            onCancel={() => {
              setQuickMatchActive(false);
              setRankedMatchActive(false);
              setTab('home');
            }}
            onOpenLobby={() => setTab('lobby')}
            onCreatePrivateRoom={() => {
              setQuickMatchActive(false);
              setRankedMatchActive(false);
              const code = generateRoomCode();
              openP2PRoom({ code, gameId: selectedGame.id, format: 'ft3', mode: 'versus', isHost: true });
            }}
            onOpenTraining={() => {
              setQuickMatchActive(false);
              setRankedMatchActive(false);
              launchLocalGame(selectedGame, true);
            }}
          />
        )}

        {tab === 'lobby' && (
          <LobbyView
            game={selectedGame}
            selfId={profile.id}
            selfRating={currentRating.rating}
            players={lobbyPlayers}
            chat={lobbyChat}
            activeMatches={activeMatches}
            romReady={selectedRomReady}
            quickMatchActive={quickMatchActive}
            quickMatchSeconds={quickMatchSeconds}
            rankedMatchActive={rankedMatchActive}
            rankedMatchSeconds={rankedMatchSeconds}
            onToggleQuickMatch={() => {
              setRankedMatchActive(false);
              setQuickMatchActive((prev) => {
                const next = !prev;
                if (next) {
                  setTab('quickmatch');
                }
                return next;
              });
            }}
            onToggleRankedMatch={() => {
              setQuickMatchActive(false);
              setRankedMatchActive((prev) => {
                const next = !prev;
                if (next) {
                  setTab('quickmatch');
                }
                return next;
              });
            }}
            onQuickCreateAndCopyRoom={() => void handleQuickCreateAndCopyRoom()}
            onSendChat={(text) => {
              const sent = p2pLobbyRef.current.sendChat(text);
              if (sent) setLobbyChat((prev) => [...prev.slice(-79), sent]);
            }}
            onChallenge={(target, format, ranked) => {
              const offer: ChallengeOffer = {
                id: `ch_${Date.now().toString(36)}`,
                gameId: selectedGame.id,
                fromPlayerId: profile.id,
                fromNickname: profile.nickname,
                toPlayerId: target.id,
                toNickname: target.nickname,
                format,
                ranked,
                createdAt: Date.now(),
              };
              p2pLobbyRef.current.sendChallenge(target.peerId, offer, selectedRomReady);
              setToast(`Desafio ${format.toUpperCase()} enviado para ${target.nickname}!`);
            }}
            onCreateRoom={(mode, format) => {
              const code = generateRoomCode();
              openP2PRoom({ code, gameId: selectedGame.id, format, mode, isHost: true });
            }}
            onJoinRoomCode={(code, preferredRole) => {
              openP2PRoom({
                code: code.trim().toUpperCase(),
                gameId: selectedGame.id,
                format: 'ft3',
                mode: 'versus',
                isHost: false,
                preferredRole: preferredRole ?? 'p2',
              });
            }}
            onPlayLocal={(training) => launchLocalGame(selectedGame, training)}
            onOpenVault={() => setTab('vault')}
          />
        )}

        <Suspense
          fallback={
            <div className="card" style={{ padding: 24, textAlign: 'center' }}>
              <span className="muted mono">Carregando módulo...</span>
            </div>
          }
        >
        {tab === 'vault' && (
          <RomVaultView
            vault={vaultRef.current}
            roms={roms}
            onRefresh={refreshVault}
            onLaunchGame={launchLocalGame}
          />
        )}

        {tab === 'room' && room && (
          <RoomView
            room={room}
            game={getGameById(room.gameId) ?? selectedGame}
            selfId={profile.id}
            selfAvatarSrc={profile.avatarSrc}
            selfRankTier={currentRating.tier}
            playerMetaById={Object.fromEntries(
              [...lobbyPlayers, ...globalPlayers].map((p) => [
                p.id,
                {
                  avatarSrc: (p as { avatarSrc?: string }).avatarSrc,
                  rankTier: (p as { rankTier?: string }).rankTier,
                  rating: (p as { rating?: number }).rating,
                },
              ])
            )}
            chat={roomChat}
            localRomHash={selectedRom?.sha256 ?? null}
            localRomName={selectedRom?.romName ?? null}
            vault={vaultRef.current}
            p2pRoom={p2pRoomRef.current}
            onMeasuredRtt={(ms) => { measuredRoomRttRef.current = ms; }}
            onLeave={() => {
              measuredRoomRttRef.current = undefined;
              p2pRoomRef.current.close();
              setRoom(null);
              setRoomThumbnail(null);
              p2pLobbyRef.current.updatePresence({
                status: 'available',
                currentRoomCode: undefined,
                activeMatch: undefined,
              });
              window.history.replaceState({}, '', window.location.pathname);
              setTab('lobby');
            }}
            onSetRole={(role) => p2pRoomRef.current.setRole(profile.id, role)}
            onSetTransport={(transportMode) => p2pRoomRef.current.setTransport(transportMode)}
            onToggleReady={(ready) => {
              p2pRoomRef.current.setReady(
                profile.id,
                ready,
                selectedRom?.sha256 ?? (selectedGame.builtIn ? 'builtin-neofighter-v1' : null)
              );
            }}
            onStartMatch={() => p2pRoomRef.current.startMatch()}
            onSendChat={(text) => {
              const sent = p2pRoomRef.current.sendChat(profile.id, profile.nickname, text);
              if (sent) setRoomChat((prev) => [...prev.slice(-79), sent]);
            }}
            onToggleVoice={() => setToast('Chat de voz P2P disponível em salas com microfone liberado.')}
            onKothRotate={(winner) => p2pRoomRef.current.kothRotate(winner)}
            onUpdateScore={(p1d, p2d, reset) => p2pRoomRef.current.updateScore(p1d, p2d, reset)}
            onSwapSides={() => p2pRoomRef.current.swapSides()}
            onReportRankedWinner={(winnerRole) => {
              const p1 = room.members.find((m) => m.role === 'p1');
              const p2 = room.members.find((m) => m.role === 'p2');
              const p1Rating = lobbyPlayers.find((p) => p.id === p1?.id)?.rating ?? currentRating.rating;
              const p2Rating = lobbyPlayers.find((p) => p.id === p2?.id)?.rating ?? 1500;
              p2pRoomRef.current.broadcastRankedResult({
                winnerRole,
                p1Rating,
                p2Rating,
                gameId: room.gameId,
              });
            }}
          />
        )}

        {tab === 'arena' && arenaSession && (
          <ArenaView
            session={arenaSession}
            vault={vaultRef.current}
            inputProfile={inputProfile}
            selfName={profile.nickname}
            onExit={() => {
              setArenaSession(null);
              p2pLobbyRef.current.updatePresence({
                status: 'available',
                activeMatch: undefined,
              });
              setTab(room ? 'room' : 'lobby');
            }}
            onOpenControls={() => setShowControls(true)}
            onReplaySaved={() => void refreshReplays()}
            onThumbnailCapture={(url) => {
              appendHighlightFrame(arenaSession.game.id, url);
              if (room && room.hostId === profile.id) {
                setRoomThumbnail(url);
              }
            }}
          />
        )}

        {tab === 'replays' && (
          <ReplaysView
            replays={replays}
            onRefresh={refreshReplays}
            onOpenReplay={(rep) => {
              const g = getGameById(rep.header.gameId) ?? GAME_CATALOG[1];
              setArenaSession({ game: g, mode: 'replay', replay: rep });
              setTab('arena');
            }}
          />
        )}

        {tab === 'competitive' && (
          <CompetitiveView
            game={selectedGame}
            playerName={profile.nickname}
            rating={currentRating}
            onEnterRankedQueue={() => {
              setQuickMatchActive(false);
              setRankedMatchActive(true);
              setTab('quickmatch');
            }}
            onUpdateRating={(next) => {
              const updated = {
                ...profile,
                ratings: { ...profile.ratings, [selectedGame.id]: next },
              };
              setProfile(updated);
              saveCurrentAccount(updated);
              void updateSupabaseProfile(updated);
            }}
          />
        )}
        </Suspense>

        {tab !== 'arena' && (
          <footer className="bh-legal-footer">
            <span>
              NEOARCADE • Emulação open-source &amp; rede P2P não-comercial. Nenhuma ROM ou BIOS é hospedada neste site.
            </span>
            <div className="bh-legal-links">
              <button type="button" onClick={() => setLegalTab('terms')}>
                Termos de Uso
              </button>
              <button type="button" onClick={() => setLegalTab('privacy')}>
                Privacidade (LGPD)
              </button>
              <button type="button" onClick={() => setLegalTab('dmca')}>
                DMCA / Remoção
              </button>
              <button type="button" onClick={() => setLegalTab('licenses')}>
                Licenças Open Source
              </button>
              <button
                type="button"
                onClick={() => setShowSupport(true)}
                style={{ color: '#fb7185', fontWeight: 700 }}
              >
                ♥ Apoiar o Projeto
              </button>
            </div>
          </footer>
        )}
      </main>
      </div>

      {/* Incoming Challenge Modal */}
      {incomingChallenge && (
        <div className="modal-backdrop">
          <div className="modal-card col" style={{ maxWidth: 420 }}>
            <strong style={{ fontSize: 16 }}>
              Desafio de {incomingChallenge.offer.fromNickname}!
            </strong>
            <span className="muted">
              Jogo: <strong>{getGameById(incomingChallenge.offer.gameId)?.title ?? incomingChallenge.offer.gameId}</strong> •{' '}
              {incomingChallenge.offer.format.toUpperCase()} {incomingChallenge.offer.ranked ? '(RANKED)' : '(Casual)'}
            </span>
            <div className="between" style={{ marginTop: 8 }}>
              <button
                className="btn btn-danger"
                onClick={() => {
                  if (incomingChallenge.source === 'global') {
                    p2pGlobalRef.current.respondChallenge(
                      incomingChallenge.fromPeerId,
                      incomingChallenge.offer,
                      false
                    );
                  } else {
                    p2pLobbyRef.current.respondChallenge(
                      incomingChallenge.fromPeerId,
                      incomingChallenge.offer,
                      false
                    );
                  }
                  setIncomingChallenge(null);
                }}
              >
                Recusar
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const code = generateRoomCode();
                  const { offer, fromPeerId, fromHasRom, source } = incomingChallenge;
                  const offerGame = getGameById(offer.gameId);
                  const iHaveRom = offerGame ? isGameRomReady(offerGame) : false;

                  if (!fromHasRom && !iHaveRom) {
                    setToast('Nenhum dos dois possui a ROM deste jogo no ROM Vault!');
                    if (source === 'global') {
                      p2pGlobalRef.current.respondChallenge(fromPeerId, offer, false);
                    } else {
                      p2pLobbyRef.current.respondChallenge(fromPeerId, offer, false);
                    }
                    setIncomingChallenge(null);
                    return;
                  }

                  // Whoever HAS the ROM becomes Host (P1) automatically!
                  const iAmHost = !fromHasRom && iHaveRom;
                  const challengerIsHost = !iAmHost;

                  if (source === 'global') {
                    p2pGlobalRef.current.respondChallenge(fromPeerId, offer, true, code, challengerIsHost);
                  } else {
                    p2pLobbyRef.current.respondChallenge(fromPeerId, offer, true, code, challengerIsHost);
                  }
                  openP2PRoom({
                    code,
                    gameId: offer.gameId,
                    format: offer.format,
                    mode: 'versus',
                    isHost: iAmHost,
                    preferredRole: iAmHost ? 'p1' : 'p2',
                  });
                  setIncomingChallenge(null);
                }}
              >
                Aceitar Desafio
              </button>
            </div>
          </div>
        </div>
      )}

      {showControls && (
        <ControlsModal
          gameId={selectedGame.id}
          onClose={() => setShowControls(false)}
          onSave={(p) => setInputProfile(p)}
          onClearCache={() => void handleClearCache()}
        />
      )}

      {showFriendsDrawer && (() => {
        const isVerifiedEmail = !profile.isGuest && Boolean(profile.email);
        const onlineById = new Map(globalPlayers.map((p) => [p.id, p]));
        return (
          <div className="modal-backdrop" onClick={() => setShowFriendsDrawer(false)}>
            <div
              className="modal-card col"
              style={{ maxWidth: 420, width: '92vw', gap: 12 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="between">
                <div className="row" style={{ gap: 8 }}>
                  <Users size={17} color="#fb7185" />
                  <strong style={{ fontSize: 15 }}>Meus Amigos ({isVerifiedEmail ? friends.length : 0})</strong>
                </div>
                <button className="icon-btn" onClick={() => setShowFriendsDrawer(false)}>
                  <X size={15} />
                </button>
              </div>

              {!isVerifiedEmail ? (
                <div
                  className="col"
                  style={{
                    padding: '22px 16px',
                    borderRadius: 10,
                    background: 'var(--bg-0)',
                    border: '1px dashed var(--border)',
                    alignItems: 'center',
                    textAlign: 'center',
                    gap: 10,
                  }}
                >
                  <Lock size={24} color="#f59e0b" />
                  <strong style={{ fontSize: 14, color: '#ffffff' }}>
                    Conta com e-mail necessária
                  </strong>
                  <span className="muted" style={{ fontSize: 12.5 }}>
                    Entre ou crie uma conta verificada com e-mail para salvar e acessar sua lista de amigos em qualquer dispositivo.
                  </span>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setShowFriendsDrawer(false);
                      setShowProfile(true);
                    }}
                  >
                    Criar Conta / Entrar
                  </button>
                </div>
              ) : (
                <div className="col" style={{ gap: 8, maxHeight: 380, overflowY: 'auto' }}>
                  {friendRequests.length > 0 && (
                    <div className="col" style={{ gap: 6, paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                      <span className="card-title-sm" style={{ color: '#fda4af' }}>
                        PEDIDOS PENDENTES ({friendRequests.length})
                      </span>
                      {friendRequests.map((req) => (
                        <div key={req.id} className="between" style={{ padding: '8px 10px', borderRadius: 8, background: 'rgba(225,29,72,0.1)', border: '1px solid rgba(225,29,72,0.35)' }}>
                          <div className="row" style={{ gap: 8 }}>
                            <img src={req.fromAvatarSrc} alt={req.fromNickname} style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover' }} />
                            <div className="col" style={{ gap: 1 }}>
                              <strong style={{ fontSize: 12.5 }}>{req.fromNickname}</strong>
                              <span className="muted mono" style={{ fontSize: 10 }}>@{req.fromUsername}</span>
                            </div>
                          </div>
                          <div className="row" style={{ gap: 4 }}>
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                setFriendRequests((prev) => prev.filter((r) => r.id !== req.id));
                                if (req.fromPeerId) p2pGlobalRef.current.acceptFriendRequest(req.fromPeerId);
                                void acceptCloudFriendRequest(req.fromId, profile.id);
                                setFriends((prev) => {
                                  if (prev.some((f) => f.id === req.fromId)) return prev;
                                  const next = [...prev, { id: req.fromId, username: req.fromUsername, nickname: req.fromNickname, country: req.fromCountry, avatarSrc: req.fromAvatarSrc, addedAt: Date.now() }];
                                  localStorage.setItem('fightcade-neo-friends', JSON.stringify(next));
                                  return next;
                                });
                              }}
                            >
                              <Check size={12} />
                            </button>
                            <button
                              className="btn btn-sm"
                              onClick={() => {
                                setFriendRequests((prev) => prev.filter((r) => r.id !== req.id));
                                void deleteCloudFriendship(profile.id, req.fromId);
                              }}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {friends.length === 0 ? (
                    <span className="muted" style={{ fontSize: 12.5, textAlign: 'center', padding: 18 }}>
                      Você ainda não adicionou nenhum amigo. Clique no ícone + ao lado dos jogadores online na Tela Inicial!
                    </span>
                  ) : (
                    friends.map((f) => {
                      const live = onlineById.get(f.id);
                      return (
                        <div key={f.id} className="between" style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg-0)', border: '1px solid var(--border-subtle)', opacity: live ? 1 : 0.65 }}>
                          <div className="row" style={{ gap: 8 }}>
                            <img src={f.avatarSrc || '/assets/avatars/neo_0.svg'} alt={f.nickname} style={{ width: 30, height: 30, borderRadius: 6, objectFit: 'cover' }} />
                            <div className="col" style={{ gap: 1 }}>
                              <strong style={{ fontSize: 12.5 }}>{f.nickname}</strong>
                              <span className="mono" style={{ fontSize: 10.5, color: live ? '#4ade80' : '#64748b' }}>
                                {live ? `ONLINE • ${live.pingMs}ms` : 'OFFLINE'}
                              </span>
                            </div>
                          </div>
                          {live && (
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                const offer: ChallengeOffer = {
                                  id: `fch_${Date.now().toString(36)}`,
                                  gameId: selectedGame.id,
                                  fromPlayerId: profile.id,
                                  fromNickname: profile.nickname,
                                  toPlayerId: live.id,
                                  toNickname: live.nickname,
                                  format: 'ft3',
                                  ranked: false,
                                  createdAt: Date.now(),
                                };
                                p2pGlobalRef.current.sendChallenge(live.peerId, offer, selectedRomReady);
                                setToast(`Desafio FT3 enviado para ${live.nickname}!`);
                                setShowFriendsDrawer(false);
                              }}
                            >
                              <Swords size={12} /> Desafiar
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {showProfile && (
        <AuthModal
          currentAccount={profile}
          onClose={() => setShowProfile(false)}
          onOpenLegal={(t) => {
            setShowProfile(false);
            setLegalTab(t);
          }}
          onAccountChange={(next) => {
            saveCurrentAccount(next);
            setProfile(next);
            if (!next.isGuest) {
              void fetchCloudSocialState(next.id).then((social) => {
                if (!social) return;
                setFriends(social.friends);
                localStorage.setItem('fightcade-neo-friends', JSON.stringify(social.friends));
                setFriendRequests(social.friendRequests);
                if (social.directMessages.length > 0) {
                  setDirectMessages(social.directMessages);
                  saveDirectMessages(social.directMessages);
                }
              });
            }
            setToast(next.isGuest ? 'Você saiu da conta.' : `Logado como @${next.username}!`);
          }}
        />
      )}

      {legalTab && <LegalModal initialTab={legalTab} onClose={() => setLegalTab(null)} />}
      {showSupport && <SupportModal onClose={() => setShowSupport(false)} />}
    </div>
  );
};

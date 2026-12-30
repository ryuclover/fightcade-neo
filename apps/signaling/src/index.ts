import { WebSocketServer, WebSocket } from 'ws';
import type {
  ActiveMatchInfo,
  ChallengeOffer,
  ChatMessage,
  ClientSignalMessage,
  LobbyPlayer,
  RoomMember,
  RoomState,
  ServerSignalMessage,
} from '@fightcade-neo/shared';

const PORT = Number(process.env.PORT ?? 8787);

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  profile: LobbyPlayer;
  lobbies: Set<string>;
  roomCode: string | null;
}

const clients = new Map<string, ConnectedClient>();
const lobbyChats = new Map<string, ChatMessage[]>();
const rooms = new Map<string, RoomState>();
const challenges = new Map<string, ChallengeOffer>();

// P2P Tree Relay topology per room (fanout=2 so spectators relay streams to each other like a swarm)
interface RoomStreamTree {
  rootId: string;
  children: Map<string, Set<string>>;
  parentOf: Map<string, string>;
  order: string[];
}
const roomTrees = new Map<string, RoomStreamTree>();

function assignToStreamTree(code: string, peerId: string, role: 'p2' | 'spectator'): string | null {
  const tree = roomTrees.get(code);
  if (!tree || peerId === tree.rootId) return null;
  if (tree.parentOf.has(peerId)) return tree.parentOf.get(peerId)!;

  let parentId: string = tree.rootId;
  if (role === 'spectator') {
    for (const candidate of tree.order) {
      const kids = tree.children.get(candidate);
      if (kids && kids.size < 2) {
        parentId = candidate;
        break;
      }
    }
  }
  if (!tree.children.has(parentId)) tree.children.set(parentId, new Set());
  tree.children.get(parentId)!.add(peerId);
  tree.parentOf.set(peerId, parentId);
  if (!tree.children.has(peerId)) tree.children.set(peerId, new Set());
  if (!tree.order.includes(peerId)) tree.order.push(peerId);

  const parentClient = clients.get(parentId);
  const childClient = clients.get(peerId);
  const msg: ServerSignalMessage = {
    type: 'stream_tree_assign',
    code,
    parentId,
    childId: peerId,
    childRole: role,
  };
  if (parentClient) send(parentClient.ws, msg);
  if (childClient) send(childClient.ws, msg);
  return parentId;
}

function removeFromStreamTree(code: string, peerId: string): void {
  const tree = roomTrees.get(code);
  if (!tree) return;
  const parent = tree.parentOf.get(peerId);
  if (parent) {
    tree.children.get(parent)?.delete(peerId);
    tree.parentOf.delete(peerId);
  }
  const orphans = Array.from(tree.children.get(peerId) ?? []);
  tree.children.delete(peerId);
  const idx = tree.order.indexOf(peerId);
  if (idx !== -1) tree.order.splice(idx, 1);

  for (const childId of orphans) {
    tree.parentOf.delete(childId);
    assignToStreamTree(code, childId, 'spectator');
  }
}

function send(ws: WebSocket, msg: ServerSignalMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function getLobbyPlayers(gameId: string): LobbyPlayer[] {
  const list: LobbyPlayer[] = [];
  for (const c of clients.values()) {
    if (c.lobbies.has(gameId)) list.push(c.profile);
  }
  return list;
}

function getActiveMatches(gameId: string): ActiveMatchInfo[] {
  const list: ActiveMatchInfo[] = [];
  for (const r of rooms.values()) {
    if (r.gameId !== gameId || r.status !== 'in-match') continue;
    const p1 = r.members.find((m) => m.role === 'p1');
    const p2 = r.members.find((m) => m.role === 'p2');
    list.push({
      roomCode: r.code,
      gameId: r.gameId,
      p1Name: p1?.nickname ?? 'P1',
      p2Name: p2?.nickname ?? 'P2',
      p1Score: r.score.p1,
      p2Score: r.score.p2,
      format: r.format,
      spectatorCount: r.members.filter((m) => m.role === 'spectator').length,
      startedAt: r.createdAt,
    });
  }
  return list;
}

function broadcastLobbySnapshot(gameId: string): void {
  const snapshot: ServerSignalMessage = {
    type: 'lobby_snapshot',
    gameId,
    players: getLobbyPlayers(gameId),
    chat: lobbyChats.get(gameId) ?? [],
    activeMatches: getActiveMatches(gameId),
  };
  for (const c of clients.values()) {
    if (c.lobbies.has(gameId)) send(c.ws, snapshot);
  }
}

function broadcastRoomState(room: RoomState): void {
  const msg: ServerSignalMessage = { type: 'room_state', room };
  for (const m of room.members) {
    const c = clients.get(m.id);
    if (c) send(c.ws, msg);
  }
  broadcastLobbySnapshot(room.gameId);
}

function pushLobbyMessage(gameId: string, msg: ChatMessage): void {
  const list = lobbyChats.get(gameId) ?? [];
  list.push(msg);
  if (list.length > 80) list.shift();
  lobbyChats.set(gameId, list);
  for (const c of clients.values()) {
    if (c.lobbies.has(gameId)) send(c.ws, { type: 'lobby_chat', message: msg });
  }
}

function removeClientFromRoom(client: ConnectedClient): void {
  if (!client.roomCode) return;
  const code = client.roomCode;
  const room = rooms.get(code);
  client.roomCode = null;
  client.profile.currentRoomCode = undefined;
  client.profile.status = 'available';
  removeFromStreamTree(code, client.id);
  if (!room) return;

  room.members = room.members.filter((m) => m.id !== client.id);
  room.queue = room.queue.filter((id) => id !== client.id);
  if (room.members.length === 0) {
    rooms.delete(room.code);
    roomTrees.delete(room.code);
    broadcastLobbySnapshot(room.gameId);
    return;
  }
  if (room.hostId === client.id) {
    room.hostId = room.members[0].id;
  }
  broadcastRoomState(room);
}

const wss = new WebSocketServer({ port: PORT });

wss.on('connection', (ws) => {
  const tempId = `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const client: ConnectedClient = {
    id: tempId,
    ws,
    profile: {
      id: tempId,
      nickname: `Player_${tempId.slice(-4)}`,
      country: 'BR',
      avatarColor: '#f97316',
      status: 'available',
      pingMs: 12,
      rankTier: 'C',
      rating: 1500,
    },
    lobbies: new Set(),
    roomCode: null,
  };
  clients.set(client.id, client);
  send(ws, { type: 'welcome', clientId: client.id, serverTime: Date.now() });

  ws.on('message', (raw) => {
    let msg: ClientSignalMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientSignalMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'hello': {
        // Re-key client if profile has stable ID
        if (msg.profile.id && msg.profile.id !== client.id && !clients.has(msg.profile.id)) {
          clients.delete(client.id);
          client.id = msg.profile.id;
          clients.set(client.id, client);
        }
        client.profile = {
          ...client.profile,
          id: client.id,
          nickname: msg.profile.nickname,
          country: msg.profile.country,
          avatarColor: msg.profile.avatarColor,
          rating: msg.profile.rating,
          rankTier: msg.profile.rankTier,
        };
        send(ws, { type: 'welcome', clientId: client.id, serverTime: Date.now() });
        for (const g of client.lobbies) broadcastLobbySnapshot(g);
        break;
      }

      case 'join_lobby': {
        client.lobbies.add(msg.gameId);
        client.profile.currentGameId = msg.gameId;
        broadcastLobbySnapshot(msg.gameId);
        break;
      }

      case 'leave_lobby': {
        client.lobbies.delete(msg.gameId);
        broadcastLobbySnapshot(msg.gameId);
        break;
      }

      case 'set_status': {
        client.profile.status = msg.status;
        for (const g of client.lobbies) broadcastLobbySnapshot(g);
        break;
      }

      case 'lobby_chat': {
        const text = msg.text.trim().slice(0, 300);
        if (!text) break;
        pushLobbyMessage(msg.gameId, {
          id: `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          channelId: msg.gameId,
          senderId: client.id,
          senderName: client.profile.nickname,
          text,
          timestamp: Date.now(),
          kind: 'user',
        });
        break;
      }

      case 'send_challenge': {
        const target = clients.get(msg.toPlayerId);
        if (!target) {
          send(ws, { type: 'error', message: 'Jogador não está mais online.' });
          break;
        }
        const offer: ChallengeOffer = {
          id: `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          gameId: msg.gameId,
          fromPlayerId: client.id,
          fromNickname: client.profile.nickname,
          toPlayerId: target.id,
          toNickname: target.profile.nickname,
          format: msg.format,
          ranked: msg.ranked,
          createdAt: Date.now(),
        };
        challenges.set(offer.id, offer);
        send(target.ws, { type: 'challenge_received', challenge: offer });
        break;
      }

      case 'respond_challenge': {
        const offer = challenges.get(msg.challengeId);
        if (!offer) break;
        challenges.delete(offer.id);
        const challenger = clients.get(offer.fromPlayerId);
        if (!msg.accept) {
          if (challenger) {
            send(challenger.ws, {
              type: 'challenge_declined',
              challengeId: offer.id,
              byNickname: client.profile.nickname,
            });
          }
          break;
        }

        const code = makeRoomCode();
        const room: RoomState = {
          code,
          gameId: offer.gameId,
          format: offer.format,
          mode: 'versus',
          transportMode: 'host-stream',
          kothRule: 'winner-stays',
          hostId: offer.fromPlayerId,
          members: [],
          queue: [],
          score: { p1: 0, p2: 0 },
          streak: 0,
          status: 'waiting',
          createdAt: Date.now(),
        };
        rooms.set(code, room);

        if (challenger) {
          send(challenger.ws, {
            type: 'challenge_accepted',
            challengeId: offer.id,
            roomCode: code,
            gameId: offer.gameId,
            format: offer.format,
          });
        }
        send(ws, {
          type: 'challenge_accepted',
          challengeId: offer.id,
          roomCode: code,
          gameId: offer.gameId,
          format: offer.format,
        });
        pushLobbyMessage(offer.gameId, {
          id: `sys_${Date.now()}`,
          channelId: offer.gameId,
          senderId: 'system',
          senderName: 'Fightcade Neo',
          text: `${offer.fromNickname} vs ${offer.toNickname} (${offer.format.toUpperCase()}) — Sala ${code}`,
          timestamp: Date.now(),
          kind: 'match',
        });
        break;
      }

      case 'create_room': {
        removeClientFromRoom(client);
        const code = msg.code?.toUpperCase() || makeRoomCode();
        const member: RoomMember = {
          id: client.id,
          nickname: client.profile.nickname,
          country: client.profile.country,
          avatarColor: client.profile.avatarColor,
          role: 'p1',
          romHash: null,
          ready: false,
          pingMs: client.profile.pingMs,
        };
        const room: RoomState = {
          code,
          gameId: msg.gameId,
          format: msg.format,
          mode: msg.mode ?? 'versus',
          transportMode: 'host-stream',
          kothRule: 'winner-stays',
          hostId: client.id,
          members: [member],
          queue: [],
          score: { p1: 0, p2: 0 },
          streak: 0,
          status: 'waiting',
          createdAt: Date.now(),
        };
        rooms.set(code, room);
        client.roomCode = code;
        client.profile.currentRoomCode = code;
        broadcastRoomState(room);
        break;
      }

      case 'join_room': {
        const code = msg.code.toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: 'error', message: `Sala ${code} não encontrada.` });
          break;
        }
        removeClientFromRoom(client);
        const hasP1 = room.members.some((m) => m.role === 'p1');
        const hasP2 = room.members.some((m) => m.role === 'p2');
        const role: RoomMember['role'] =
          msg.preferredRole === 'spectator'
            ? 'spectator'
            : !hasP1
              ? 'p1'
              : !hasP2
                ? 'p2'
                : 'spectator';

        room.members.push({
          id: client.id,
          nickname: client.profile.nickname,
          country: client.profile.country,
          avatarColor: client.profile.avatarColor,
          role,
          romHash: null,
          ready: false,
          pingMs: client.profile.pingMs,
        });
        if (role === 'spectator' && room.mode === 'koth') {
          room.queue.push(client.id);
        }
        client.roomCode = code;
        client.profile.currentRoomCode = code;
        client.profile.status = role === 'spectator' ? 'spectating' : 'playing';
        broadcastRoomState(room);
        break;
      }

      case 'leave_room': {
        removeClientFromRoom(client);
        break;
      }

      case 'room_chat': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) break;
        const message: ChatMessage = {
          id: `rm_${Date.now().toString(36)}`,
          channelId: room.code,
          senderId: client.id,
          senderName: client.profile.nickname,
          text: msg.text.trim().slice(0, 300),
          timestamp: Date.now(),
          kind: 'user',
        };
        for (const m of room.members) {
          const c = clients.get(m.id);
          if (c) send(c.ws, { type: 'room_chat', code: room.code, message });
        }
        break;
      }

      case 'room_set_role': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) break;
        const member = room.members.find((m) => m.id === client.id);
        if (!member) break;
        if (msg.role !== 'spectator') {
          const occupied = room.members.find((m) => m.role === msg.role && m.id !== client.id);
          if (occupied) occupied.role = 'spectator';
        }
        member.role = msg.role;
        broadcastRoomState(room);
        break;
      }

      case 'room_set_rom_hash': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) break;
        const member = room.members.find((m) => m.id === client.id);
        if (member) {
          member.romHash = msg.romHash;
          broadcastRoomState(room);
        }
        break;
      }

      case 'room_set_ready': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) break;
        const member = room.members.find((m) => m.id === client.id);
        if (member) {
          member.ready = msg.ready;
          broadcastRoomState(room);
        }
        break;
      }

      case 'room_set_transport': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) break;
        room.transportMode = msg.transportMode;
        broadcastRoomState(room);
        break;
      }

      case 'room_request_stream': {
        const code = msg.code.toUpperCase();
        const room = rooms.get(code);
        if (!room || room.transportMode !== 'host-stream') break;
        const member = room.members.find((m) => m.id === client.id);
        if (member && member.role !== 'p1') {
          assignToStreamTree(code, client.id, member.role);
        }
        break;
      }

      case 'room_start_match': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) break;
        const p1 = room.members.find((m) => m.role === 'p1');
        const p2 = room.members.find((m) => m.role === 'p2');
        if (!p1 || !p2) {
          send(ws, { type: 'error', message: 'É necessário ter P1 e P2 na sala.' });
          break;
        }
        if (room.transportMode === 'rollback' && p1.romHash && p2.romHash && p1.romHash !== p2.romHash) {
          send(ws, { type: 'error', message: 'ROM Hash incompatível entre P1 e P2! Use modo Host-Stream P2P ou a mesma ROM.' });
          break;
        }
        room.status = 'in-match';
        const seed = Math.floor(Math.random() * 0xffffffff);
        broadcastRoomState(room);
        for (const m of room.members) {
          const c = clients.get(m.id);
          if (c) {
            send(c.ws, {
              type: 'room_match_started',
              code: room.code,
              seed,
              p1Id: p1.id,
              p2Id: p2.id,
              transportMode: room.transportMode,
            });
          }
        }
        if (room.transportMode === 'host-stream') {
          roomTrees.set(room.code, {
            rootId: p1.id,
            children: new Map([[p1.id, new Set()]]),
            parentOf: new Map(),
            order: [p1.id],
          });
          // Connect P2 directly to Host P1, then cascade spectators through P2P Tree Relay
          assignToStreamTree(room.code, p2.id, 'p2');
          for (const m of room.members) {
            if (m.role === 'spectator') assignToStreamTree(room.code, m.id, 'spectator');
          }
        }
        break;
      }

      case 'room_report_round': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) break;
        if (msg.winner === 'p1') room.score.p1++;
        else room.score.p2++;
        broadcastRoomState(room);
        break;
      }

      case 'room_koth_rotate': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room || room.queue.length === 0) break;
        const loserRole = msg.winner === 'p1' ? 'p2' : 'p1';
        const loser = room.members.find((m) => m.role === loserRole);
        const nextId = room.queue.shift();
        const nextMember = room.members.find((m) => m.id === nextId);
        if (loser && nextMember) {
          loser.role = 'spectator';
          room.queue.push(loser.id);
          nextMember.role = loserRole;
          room.score = { p1: 0, p2: 0 };
          room.streak = msg.winner === 'p1' ? room.streak + 1 : 1;
          broadcastRoomState(room);
        }
        break;
      }

      case 'room_voice_state': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) break;
        const member = room.members.find((m) => m.id === client.id);
        if (member) {
          member.voiceActive = msg.active;
          broadcastRoomState(room);
        }
        break;
      }

      case 'rtc_signal': {
        const target = clients.get(msg.targetId);
        if (target) {
          send(target.ws, {
            type: 'rtc_signal',
            code: msg.code,
            fromId: client.id,
            payload: msg.payload,
          });
        }
        break;
      }

      case 'spectator_frame_batch': {
        const room = rooms.get(msg.code.toUpperCase());
        if (!room) break;
        for (const m of room.members) {
          if (m.role !== 'spectator') continue;
          const c = clients.get(m.id);
          if (c) {
            send(c.ws, {
              type: 'spectator_frame_batch',
              code: room.code,
              startFrame: msg.startFrame,
              inputs: msg.inputs,
            });
          }
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    removeClientFromRoom(client);
    const affectedLobbies = [...client.lobbies];
    clients.delete(client.id);
    for (const g of affectedLobbies) broadcastLobbySnapshot(g);
  });
});

console.log(`[Fightcade Neo Signaling] WebSocket server listening on ws://localhost:${PORT}`);

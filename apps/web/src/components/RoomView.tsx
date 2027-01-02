import React, { useEffect, useRef, useState } from 'react';
import { matchGameByFileName, type ChatMessage, type GameCatalogEntry, type RoomState } from '@fightcade-neo/shared';
import {
  flattenMergedArcadeZip,
  getSessionEphemeralRom,
  getSessionEphemeralRomAsync,
  preloadGgpoCore,
  preloadWasmCore,
  setSessionEphemeralRom,
  zipBlobHasSubfolder,
  type RomVault,
} from '@fightcade-neo/engine';
import type { P2PRoomSession } from '../services/p2p-network.js';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  Mic,
  MicOff,
  Network,
  Play,
  Plus,
  RotateCcw,
  Send,
  User,
} from 'lucide-react';

interface RoomViewProps {
  room: RoomState;
  game: GameCatalogEntry;
  selfId: string;
  selfAvatarSrc?: string;
  selfRankTier?: string;
  playerMetaById?: Record<string, { avatarSrc?: string; rankTier?: string; rating?: number }>;
  chat: ChatMessage[];
  localRomHash: string | null;
  localRomName?: string | null;
  vault?: RomVault;
  p2pRoom?: P2PRoomSession;
  onMeasuredRtt?: (rttMs: number) => void;
  onLeave: () => void;
  onSetRole: (role: 'p1' | 'p2' | 'spectator') => void;
  onSetTransport: (mode: 'host-stream' | 'rollback') => void;
  onToggleReady: (ready: boolean) => void;
  onStartMatch: () => void;
  onSendChat: (text: string) => void;
  onToggleVoice: (active: boolean) => void;
  onKothRotate: (winner: 'p1' | 'p2') => void;
  onUpdateScore?: (p1Delta: number, p2Delta: number, reset?: boolean) => void;
  onSwapSides?: () => void;
  onReportRankedWinner?: (winnerRole: 'p1' | 'p2') => void;
}

function getAvatarSrc(
  memberId: string,
  selfId: string,
  selfAvatarSrc?: string,
  playerMetaById?: Record<string, { avatarSrc?: string; rankTier?: string; rating?: number }>
): string {
  if (memberId === selfId && selfAvatarSrc) {
    return selfAvatarSrc;
  }
  const meta = playerMetaById?.[memberId];
  if (meta?.avatarSrc) {
    return meta.avatarSrc;
  }
  let hash = 0;
  for (let i = 0; i < memberId.length; i++) {
    hash = (hash * 31 + memberId.charCodeAt(i)) | 0;
  }
  return `/assets/avatars/neo_${Math.abs(hash) % 8}.svg`;
}

export const RoomView: React.FC<RoomViewProps> = ({
  room,
  game,
  selfId,
  selfAvatarSrc,
  selfRankTier = 'B',
  playerMetaById,
  chat,
  localRomHash,
  localRomName,
  vault,
  p2pRoom,
  onMeasuredRtt,
  onLeave,
  onSetRole,
  onSetTransport,
  onToggleReady,
  onStartMatch,
  onSendChat,
  onToggleVoice,
  onKothRotate,
  onUpdateScore,
  onSwapSides,
  onReportRankedWinner,
}) => {
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [livePeerRtt, setLivePeerRtt] = useState<number | null>(null);
  const [preSyncStatus, setPreSyncStatus] = useState<{
    state: 'idle' | 'sending' | 'receiving' | 'ready';
    pct: number;
    speedMBps?: number;
    etaSec?: number;
  }>(() =>
    getSessionEphemeralRom(game.id) ? { state: 'ready', pct: 100 } : { state: 'idle', pct: 0 }
  );
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const me = room.members.find((m) => m.id === selfId);
  const p1 = room.members.find((m) => m.role === 'p1');
  const p2 = room.members.find((m) => m.role === 'p2');
  const spectators = room.members.filter((m) => m.role === 'spectator');

  const isHostStream = room.transportMode !== 'rollback';
  const isLocalHost = room.hostId === selfId;
  const isRankedRoom = room.code.startsWith('RK');
  const hasLocalRom = Boolean(localRomHash) || Boolean(game.builtIn);
  const romHashMismatch = Boolean(p1?.romHash && p2?.romHash && p1.romHash !== p2.romHash);
  const mustDownloadAuthoritativeRom = !hasLocalRom || (romHashMismatch && me?.role === 'p2');
  const romCacheKey =
    romHashMismatch && p1?.romHash ? `${game.id}:${p1.romHash.slice(0, 12)}` : game.id;
  const hostMember = p1 ?? p2;
  const hostQuery = hostMember?.nickname ? `&host=${encodeURIComponent(hostMember.nickname)}` : '';
  const inviteUrl = `${window.location.origin}/r/${room.code}?game=${room.gameId}${hostQuery}`;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.length, p1?.id, p2?.id]);

  // Preload & cache the game's WASM core in the background while players get ready in the room
  useEffect(() => {
    if (game.core === 'fbneo') {
      void preloadGgpoCore();
    } else if (game.core && game.core !== 'neofighter') {
      void preloadWasmCore(game.core);
    }
  }, [game.core]);

  // Measure real P1 <-> P2 RTT while waiting in the room so ping & optimal delay are known upfront
  useEffect(() => {
    if (!p2pRoom || !p1 || !p2) {
      setLivePeerRtt(null);
      return;
    }
    let stopped = false;
    const measure = async () => {
      const ms = await p2pRoom.measurePeerRtt();
      if (!stopped && ms !== null) {
        setLivePeerRtt(ms);
        onMeasuredRtt?.(ms);
      }
    };
    void measure();
    const timer = window.setInterval(() => void measure(), 3000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [p2pRoom, p1?.id, p2?.id]);

  // Pre-transfer ephemeral ROM into opponent's RAM while still in the Room (0s wait when clicking Start!)
  // Also auto-syncs P1's authoritative ROM if both players uploaded different ROM revisions (SHA-256 mismatch)!
  useEffect(() => {
    if (!p2pRoom || !p1 || !p2 || isHostStream || game.builtIn) return;
    let cancelled = false;

    if (!mustDownloadAuthoritativeRom && hasLocalRom && vault) {
      let sending = false;
      p2pRoom.onRomRequested = (fromPeerId) => {
        if (sending || cancelled) return;
        sending = true;
        setPreSyncStatus({ state: 'sending', pct: 0 });
        void (async () => {
          try {
            const targetRomName = localRomName || game.romName;
            let blob = await vault.getRomBlob(targetRomName);
            if (!blob && targetRomName !== game.romName) {
              blob = await vault.getRomBlob(game.romName);
            }
            if (!blob) {
              sending = false;
              return;
            }
            const matchedCatalog = matchGameByFileName(targetRomName);
            let effectiveFileName =
              game.core === 'fbneo' && matchedCatalog ? matchedCatalog.romName : targetRomName;
            let effectiveBlob = blob;
            if (game.core === 'fbneo' && targetRomName.toLowerCase().endsWith('.zip')) {
              const needsFlatten = await zipBlobHasSubfolder(blob);
              if (needsFlatten) {
                const rawBytes = new Uint8Array(await blob.arrayBuffer());
                const flattened = flattenMergedArcadeZip(rawBytes, matchedCatalog?.id);
                if (flattened) {
                  const copy = new Uint8Array(flattened.bytes.byteLength);
                  copy.set(flattened.bytes);
                  effectiveBlob = new Blob([copy.buffer], { type: 'application/octet-stream' });
                  effectiveFileName = flattened.outputFileName;
                }
              }
            }
            await p2pRoom.sendEphemeralRom(fromPeerId, effectiveFileName, effectiveBlob, (pct, speedMBps, etaSec) => {
              if (!cancelled) {
                setPreSyncStatus({
                  state: pct >= 100 ? 'ready' : 'sending',
                  pct,
                  speedMBps,
                  etaSec,
                });
              }
            });
          } catch {
            sending = false;
          }
        })();
      };
      return () => {
        cancelled = true;
        p2pRoom.onRomRequested = undefined;
      };
    }

    if (mustDownloadAuthoritativeRom) {
      let stopped = false;
      let retry: number | null = null;
      setPreSyncStatus({ state: 'idle', pct: 0 });
      void getSessionEphemeralRomAsync(romCacheKey).then((cached) => {
        if (stopped || cancelled) return;
        if (cached) {
          setPreSyncStatus({ state: 'ready', pct: 100 });
          return;
        }
        p2pRoom.onRomReceiveProgress = (pct, _fName, _total, speedMBps, etaSec) => {
          if (!cancelled) {
            setPreSyncStatus({ state: pct >= 100 ? 'ready' : 'receiving', pct, speedMBps, etaSec });
          }
        };
        p2pRoom.onRomReceived = (fName, blob) => {
          setSessionEphemeralRom(romCacheKey, fName, blob);
          if (romCacheKey !== game.id) {
            setSessionEphemeralRom(game.id, fName, blob);
          }
          if (!cancelled) {
            setPreSyncStatus({ state: 'ready', pct: 100 });
          }
        };
        p2pRoom.requestEphemeralRom();
        retry = window.setInterval(() => {
          if (!cancelled && !getSessionEphemeralRom(romCacheKey)) {
            p2pRoom.requestEphemeralRom();
          }
        }, 3000);
      });
      return () => {
        stopped = true;
        cancelled = true;
        if (retry !== null) window.clearInterval(retry);
        p2pRoom.onRomReceiveProgress = undefined;
        p2pRoom.onRomReceived = undefined;
      };
    }
  }, [p2pRoom, p1?.id, p2?.id, p1?.romHash, p2?.romHash, isHostStream, hasLocalRom, mustDownloadAuthoritativeRom, romCacheKey, game.id, game.romName, game.core, game.builtIn, localRomName, vault]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const getRankLabel = (memberId: string) => {
    if (memberId === selfId) return `Rank ${selfRankTier}`;
    const meta = playerMetaById?.[memberId];
    return `Rank ${meta?.rankTier ?? 'B'}`;
  };

  const formatSubLabel = isRankedRoom
    ? `${room.format.toUpperCase()} · RANKED ELO`
    : room.mode === 'koth'
      ? `${room.format.toUpperCase()} · KING OF THE HILL`
      : `${room.format.toUpperCase()} · ${game.shortTitle.toUpperCase()}`;

  const handleSwapSides = () => {
    if (onSwapSides) {
      onSwapSides();
      return;
    }
    if (me?.role === 'p1') onSetRole('p2');
    else if (me?.role === 'p2') onSetRole('p1');
  };

  const renderEmptySeat = (seat: 'p1' | 'p2') => {
    const label = seat === 'p1' ? 'P1' : 'P2';
    const isSpectator = me?.role === 'spectator';
    return (
      <div className="room-stage-empty-card">
        <div className="room-stage-empty-icon">
          <User size={28} />
        </div>
        <strong style={{ fontSize: 17, color: '#e2e8f0' }}>Assento {label} Aberto</strong>
        <button className="room-stage-invite-btn" onClick={() => void copyLink()}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Link Copiado!' : 'Copiar Link de Convite'}
        </button>
        <button
          type="button"
          className="room-stage-ctrl-btn"
          style={{ padding: '6px 14px', fontSize: 12 }}
          onClick={() => onSetRole(seat)}
        >
          {isSpectator ? `Entrar como ${label}` : `Mudar para ${label}`}
        </button>
      </div>
    );
  };

  const renderPlayerCard = (seat: 'p1' | 'p2', member: NonNullable<typeof p1>) => {
    const isMe = member.id === selfId;
    const displayPing = isMe ? null : (livePeerRtt ?? (member.pingMs > 0 ? member.pingMs : null));
    const pingColor =
      displayPing === null
        ? '#8c96ad'
        : displayPing <= 65
          ? '#4ade80'
          : displayPing <= 125
            ? '#fbbf24'
            : '#f87171';
    return (
      <div className={`room-stage-player-card ${seat === 'p2' ? 'p2' : ''}`}>
        <img
          src={getAvatarSrc(member.id, selfId, selfAvatarSrc, playerMetaById)}
          alt={member.nickname}
          className="room-stage-avatar"
        />
        <strong style={{ fontSize: 20, color: '#ffffff', lineHeight: 1.2 }}>
          {member.nickname}
        </strong>
        <span style={{ fontSize: 12.5, color: '#8c96ad', marginTop: 4, marginBottom: 14 }}>
          {getRankLabel(member.id)} ·{' '}
          {isMe ? (
            'Local'
          ) : (
            <span style={{ color: pingColor, fontWeight: 700 }}>
              {displayPing !== null ? `${displayPing} ms` : 'Conectando...'}
            </span>
          )}
        </span>
        <button
          type="button"
          className={`room-stage-ready-pill ${member.ready ? 'is-ready' : ''} ${isMe ? 'clickable' : ''}`}
          onClick={() => {
            if (isMe) onToggleReady(!member.ready);
          }}
          title={isMe ? 'Clique para alternar seu status de pronto' : undefined}
        >
          <CheckCircle2 size={13} />
          {member.ready ? 'PRONTO' : isMe ? 'MARCAR PRONTO' : 'AGUARDANDO'}
        </button>
      </div>
    );
  };

  return (
    <div className="room-stage">
      {/* 1. Top Header Bar */}
      <div className="room-stage-topbar">
        <button className="room-stage-back-btn" onClick={onLeave}>
          <ArrowLeft size={15} />
          Voltar ao Lobby
        </button>

        <div className="room-stage-brand" style={{ gap: 8 }}>
          <span style={{ fontSize: 13.5, fontWeight: 800, color: '#f8fafc', letterSpacing: '0.02em' }}>
            {game.title}
          </span>
          <span className="pill mono" style={{ fontSize: 10.5, padding: '2px 8px' }}>
            {game.system}
          </span>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <button
            className="room-stage-ctrl-btn"
            style={{ padding: '7px 12px', fontSize: 12 }}
            onClick={() => void copyLink()}
            title="Copiar link de convite com preview para Discord/WhatsApp"
          >
            {copied ? <Check size={13} color="#4ade80" /> : <Copy size={13} />}
            {copied ? 'Copiado!' : 'Convidar'}
          </button>
          <button
            className="room-stage-live-pill"
            onClick={() => void copyLink()}
            title="Clique para copiar o link da sala"
          >
            <span className="room-stage-live-dot" />
            <span>AO VIVO · SALA #{room.code}</span>
          </button>
        </div>
      </div>

      {/* 2. Center Tournament Stage */}
      <div className="room-stage-center">
        {/* Hero Scoreboard Banner */}
        <div className="room-stage-banner">
          <div
            className="room-stage-banner-art"
            style={{ backgroundImage: `url(/assets/og/${game.id}.png)` }}
          />
          <div className="room-stage-banner-content">
            {/* P1 Side */}
            <div className="room-stage-side-left">
              <div className="row" style={{ gap: 8 }}>
                <span style={{ color: '#e11d48', fontWeight: 800, fontSize: 13 }}>P1</span>
                <span
                  style={{
                    color: p1 ? '#ffffff' : '#64748b',
                    fontWeight: 700,
                    fontSize: 16,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {p1 ? p1.nickname : 'Aguardando P1'}
                </span>
              </div>
              <div className="col" style={{ alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  className={`room-stage-score-box ${isLocalHost && onUpdateScore ? 'clickable' : ''}`}
                  disabled={!isLocalHost || !onUpdateScore}
                  title={isLocalHost ? 'Clique para adicionar +1 ponto ao P1' : 'Placar P1'}
                  onClick={() => onUpdateScore?.(1, 0, false)}
                >
                  {room.score.p1}
                </button>
                {isLocalHost && onUpdateScore && (
                  <button
                    type="button"
                    onClick={() => onUpdateScore(1, 0, false)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#64748b',
                      fontSize: 10.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 2,
                      padding: 0,
                    }}
                  >
                    <Plus size={10} />1
                  </button>
                )}
              </div>
            </div>

            {/* Center Format Shield */}
            <div className="room-stage-trapezoid-wrap">
              <div className="room-stage-trapezoid">
                <div className="room-stage-format-title">{room.format.toUpperCase()}</div>
                <div className="room-stage-format-sub">{formatSubLabel}</div>
              </div>
            </div>

            {/* P2 Side */}
            <div className="room-stage-side-right">
              <div className="col" style={{ alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  className={`room-stage-score-box p2 ${isLocalHost && onUpdateScore ? 'clickable' : ''}`}
                  disabled={!isLocalHost || !onUpdateScore}
                  title={isLocalHost ? 'Clique para adicionar +1 ponto ao P2' : 'Placar P2'}
                  onClick={() => onUpdateScore?.(0, 1, false)}
                >
                  {room.score.p2}
                </button>
                {isLocalHost && onUpdateScore && (
                  <button
                    type="button"
                    onClick={() => onUpdateScore(0, 1, false)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#64748b',
                      fontSize: 10.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 2,
                      padding: 0,
                    }}
                  >
                    <Plus size={10} />1
                  </button>
                )}
              </div>
              <div className="row" style={{ gap: 8 }}>
                <span
                  style={{
                    color: p2 ? '#ffffff' : '#f59e0b',
                    fontWeight: 700,
                    fontSize: 16,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {p2 ? p2.nickname : 'Aguardando P2'}
                </span>
                {p2 && <span style={{ color: '#f59e0b', fontWeight: 800, fontSize: 13 }}>P2</span>}
              </div>
            </div>
          </div>
        </div>

        {/* P1 & P2 Player Cards */}
        <div className="room-stage-cards">
          {p1 ? renderPlayerCard('p1', p1) : renderEmptySeat('p1')}
          {p2 ? renderPlayerCard('p2', p2) : renderEmptySeat('p2')}
        </div>

        {/* Pre-Sync ROM Progress Badge in Netplay P2P mode */}
        {!isHostStream && p1 && p2 && preSyncStatus.state !== 'idle' && (
          <div
            className="pill mono"
            style={{
              padding: '6px 14px',
              fontSize: 11.5,
              borderColor:
                preSyncStatus.state === 'ready'
                  ? 'rgba(34, 197, 94, 0.45)'
                  : 'rgba(56, 189, 248, 0.4)',
              background:
                preSyncStatus.state === 'ready'
                  ? 'rgba(34, 197, 94, 0.1)'
                  : 'rgba(56, 189, 248, 0.08)',
              color: preSyncStatus.state === 'ready' ? '#4ade80' : '#7dd3fc',
            }}
          >
            {preSyncStatus.state === 'ready'
              ? romHashMismatch
                ? '⚡ ROMs diferentes detectadas — cópia exata do P1 sincronizada na RAM (0% Desync)!'
                : '⚡ ROM sincronizada na RAM — início instantâneo!'
              : preSyncStatus.state === 'sending'
                ? `${romHashMismatch ? '⚠️ ROMs diferentes — enviando cópia do P1' : '⚡ Pré-enviando ROM p/ RAM do oponente'}: ${preSyncStatus.pct}%${preSyncStatus.speedMBps ? ` (${preSyncStatus.speedMBps.toFixed(1)} MB/s)` : ''}${preSyncStatus.etaSec ? ` · ~${preSyncStatus.etaSec}s` : ''}`
                : `${romHashMismatch ? '⚠️ ROMs diferentes — sincronizando cópia do P1 na RAM' : '⚡ Pré-carregando ROM na RAM'}: ${preSyncStatus.pct}%${preSyncStatus.speedMBps ? ` (${preSyncStatus.speedMBps.toFixed(1)} MB/s)` : ''}${preSyncStatus.etaSec ? ` · ~${preSyncStatus.etaSec}s` : ''}`}
          </div>
        )}

        {/* Primary Match Action Strip (Always clear whether waiting or ready to start) */}
        <div className="row" style={{ gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          {p1 && p2 ? (
            isLocalHost ? (
              <button
                className="room-stage-invite-btn"
                style={{ padding: '12px 30px', fontSize: 14.5 }}
                onClick={onStartMatch}
              >
                <Play size={16} fill="#ffffff" />
                {isHostStream ? 'Iniciar Luta (Host-Stream P2P)' : 'Iniciar Luta (GGPO Rollback)'}
              </button>
            ) : (
              <span
                className="pill mono"
                style={{
                  padding: '8px 16px',
                  color: '#7dd3fc',
                  borderColor: 'rgba(56, 189, 248, 0.35)',
                  background: 'rgba(56, 189, 248, 0.08)',
                }}
              >
                Aguardando {hostMember?.nickname ?? 'Host'} iniciar a partida...
              </span>
            )
          ) : (
            <span style={{ fontSize: 12.5, color: '#8c96ad' }}>
              Envie o link de convite para um amigo entrar na sala —{' '}
              <strong style={{ color: '#cbd5e1' }}>
                {isHostStream
                  ? 'Host-Stream P2P (entra instantâneo sem ROM)'
                  : 'GGPO Rollback P2P (Padrão — 0% Desync • estilo Fightcade 2)'}
              </strong>
            </span>
          )}
        </div>

        {/* Ranked ELO Confirmation (only in Ranked rooms with both players) */}
        {isRankedRoom && isLocalHost && p1 && p2 && onReportRankedWinner && (
          <div
            className="room-stage-controls"
            style={{ borderColor: 'rgba(245, 158, 11, 0.35)', background: 'rgba(245, 158, 11, 0.07)' }}
          >
            <span style={{ fontSize: 12, color: '#fde68a', padding: '0 8px' }}>
              🏆 Confirmar vencedor Ranked ({room.format.toUpperCase()}):
            </span>
            <button className="room-stage-ctrl-btn" onClick={() => onReportRankedWinner('p1')}>
              Vitória {p1.nickname} (+ELO)
            </button>
            <button className="room-stage-ctrl-btn" onClick={() => onReportRankedWinner('p2')}>
              Vitória {p2.nickname} (+ELO)
            </button>
          </div>
        )}

        {/* KOTH Controls (only in KOTH rooms) */}
        {room.mode === 'koth' && isLocalHost && (
          <div className="room-stage-controls">
            <span className="pill pill-orange" style={{ marginRight: 4 }}>
              <Crown size={12} /> Streak: {room.streak}
            </span>
            <button className="room-stage-ctrl-btn" onClick={() => onKothRotate('p1')}>
              P1 Venceu (Rotacionar)
            </button>
            <button className="room-stage-ctrl-btn" onClick={() => onKothRotate('p2')}>
              P2 Venceu (Rotacionar)
            </button>
          </div>
        )}

        {/* Floating Controls Pill Bar */}
        <div className="room-stage-controls">
          <button
            className={`room-stage-ctrl-btn ${!isHostStream ? 'active' : ''}`}
            disabled={!isLocalHost}
            onClick={() => onSetTransport(isHostStream ? 'rollback' : 'host-stream')}
            title={
              isLocalHost
                ? isHostStream
                  ? 'Modo atual: Host-Stream P2P (entra instantâneo). Clique para alternar para GGPO Rollback (Padrão • 0% Desync).'
                  : 'Modo padrão: GGPO Rollback P2P (0% Desync • estilo Fightcade 2). Clique para alternar para Host-Stream P2P.'
                : 'Apenas o host pode alternar o modo de transporte'
            }
          >
            <Network size={14} color="#38bdf8" />
            Transporte: {isHostStream ? 'P2P Stream' : 'GGPO Rollback'}
          </button>

          <button
            className={`room-stage-ctrl-btn ${me?.voiceActive ? 'active' : ''}`}
            onClick={() => onToggleVoice(!me?.voiceActive)}
          >
            {me?.voiceActive ? <Mic size={14} color="#4ade80" /> : <MicOff size={14} color="#f43f5e" />}
            Voz: {me?.voiceActive ? 'Ativo' : 'Mutado'}
          </button>

          <button
            className="room-stage-ctrl-btn"
            onClick={handleSwapSides}
            title="Trocar lados (P1 ↔ P2)"
          >
            <ArrowLeftRight size={14} color="#94a3b8" />
            Trocar Lados
          </button>

          <button
            className={`room-stage-ctrl-btn ${me?.role === 'spectator' ? 'active' : ''}`}
            onClick={() => onSetRole(me?.role === 'spectator' ? (!p1 ? 'p1' : !p2 ? 'p2' : 'spectator') : 'spectator')}
            title="Alternar entre jogador e espectador"
          >
            <Eye size={14} color="#94a3b8" />
            {me?.role === 'spectator' ? 'Assistindo' : 'Espectador'}
          </button>

          <button
            className="room-stage-ctrl-btn"
            disabled={!isLocalHost || !onUpdateScore || (room.score.p1 === 0 && room.score.p2 === 0)}
            onClick={() => onUpdateScore?.(0, 0, true)}
            title="Zerar o placar da série"
          >
            <RotateCcw size={14} color="#94a3b8" />
            Zerar Placar
          </button>
        </div>
      </div>

      {/* 3. Bottom Bar: Spectators + Live Room Chat */}
      <div className="room-stage-footer">
        {/* Spectators */}
        <div className="col" style={{ gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8' }}>
            Espectadores ({spectators.length})
          </span>
          <div className="row" style={{ gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              {spectators.slice(0, 4).map((s, idx) => (
                <img
                  key={s.id}
                  src={getAvatarSrc(s.id, selfId, selfAvatarSrc, playerMetaById)}
                  alt={s.nickname}
                  title={s.nickname}
                  width={26}
                  height={26}
                  style={{
                    borderRadius: '50%',
                    border: '2px solid #0d1018',
                    marginLeft: idx === 0 ? 0 : -8,
                    background: '#181c2b',
                    objectFit: 'cover',
                  }}
                />
              ))}
              {spectators.length === 0 && (
                <span style={{ fontSize: 11.5, color: '#475569' }}>Nenhum</span>
              )}
            </div>
            <span className="row" style={{ gap: 4, fontSize: 12, color: '#64748b' }} title="Total de pessoas na sala">
              <Eye size={13} /> {room.members.length}
            </span>
          </div>
        </div>

        {/* Chat Feed */}
        <div className="room-stage-chat-feed">
          <div style={{ color: '#64748b' }}>
            Sistema: Sala criada por <strong style={{ color: '#e2e8f0' }}>{hostMember?.nickname ?? 'Host'}</strong>.
          </div>
          {(!p1 || !p2) && chat.length === 0 && (
            <div style={{ color: '#64748b' }}>Sistema: Aguardando oponente...</div>
          )}
          {chat.map((m) => (
            <div key={m.id}>
              <strong style={{ color: '#fb7185', marginRight: 6 }}>{m.senderName}:</strong>
              <span style={{ color: '#cbd5e1' }}>{m.text}</span>
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>

        {/* Chat Input */}
        <form
          className="room-stage-chat-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!msg.trim()) return;
            onSendChat(msg.trim());
            setMsg('');
          }}
        >
          <input
            placeholder="Escreva uma mensagem..."
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
          />
          <button type="submit" className="room-stage-chat-send" title="Enviar mensagem">
            <Send size={15} />
          </button>
        </form>
      </div>
    </div>
  );
};

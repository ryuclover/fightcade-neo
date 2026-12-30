import React, { useEffect, useRef, useState } from 'react';
import type { ChatMessage, GameCatalogEntry, RoomState } from '@fightcade-neo/shared';
import {
  ArrowLeft,
  ArrowLeftRight,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  Mic,
  MicOff,
  Network,
  Play,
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
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const me = room.members.find((m) => m.id === selfId);
  const p1 = room.members.find((m) => m.role === 'p1');
  const p2 = room.members.find((m) => m.role === 'p2');
  const spectators = room.members.filter((m) => m.role === 'spectator');

  const isHostStream = room.transportMode !== 'rollback';
  const isLocalHost = room.hostId === selfId;
  const isRankedRoom = room.code.startsWith('RK');
  const hostQuery = p1?.nickname ? `&host=${encodeURIComponent(p1.nickname)}` : '';
  const inviteUrl = `${window.location.origin}/r/${room.code}?game=${room.gameId}${hostQuery}`;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.length, p2?.id]);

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

  const handleSwapOrRole = () => {
    if (isLocalHost && onSwapSides && p1 && p2) {
      onSwapSides();
      return;
    }
    if (me?.role === 'p1' && !p2) {
      onSetRole('p2');
    } else if (me?.role === 'p2' && !p1) {
      onSetRole('p1');
    } else if (me?.role === 'spectator') {
      if (!p2) onSetRole('p2');
      else if (!p1) onSetRole('p1');
    }
  };

  return (
    <div className="room-stage">
      {/* 1. Top Header Bar */}
      <div className="room-stage-topbar">
        <button className="room-stage-back-btn" onClick={onLeave}>
          <ArrowLeft size={15} />
          Voltar ao Lobby
        </button>

        <div className="room-stage-brand">
          <img
            src="/logo.svg"
            alt="Fightcade Neo"
            width={24}
            height={24}
            style={{ display: 'block' }}
          />
          <span>
            FIGHTCADE <span style={{ color: '#e11d48' }}>NEO</span>
          </span>
        </div>

        <button
          className="room-stage-live-pill"
          onClick={() => void copyLink()}
          title="Clique para copiar o link de convite da sala"
        >
          <span className="room-stage-live-dot" />
          <span>
            {copied ? 'LINK COPIADO!' : `AO VIVO · SALA #${room.code}`}
          </span>
        </button>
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
              <button
                type="button"
                className={`room-stage-score-box ${isLocalHost && onUpdateScore ? 'clickable' : ''}`}
                disabled={!isLocalHost || !onUpdateScore}
                title={isLocalHost ? 'Clique para adicionar +1 ponto ao P1' : 'Placar P1'}
                onClick={() => onUpdateScore?.(1, 0, false)}
              >
                {room.score.p1}
              </button>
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
              <button
                type="button"
                className={`room-stage-score-box p2 ${isLocalHost && onUpdateScore ? 'clickable' : ''}`}
                disabled={!isLocalHost || !onUpdateScore}
                title={isLocalHost ? 'Clique para adicionar +1 ponto ao P2' : 'Placar P2'}
                onClick={() => onUpdateScore?.(0, 1, false)}
              >
                {room.score.p2}
              </button>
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
          {/* P1 Card */}
          {p1 ? (
            <div className="room-stage-player-card">
              <img
                src={getAvatarSrc(p1.id, selfId, selfAvatarSrc, playerMetaById)}
                alt={p1.nickname}
                className="room-stage-avatar"
              />
              <strong style={{ fontSize: 20, color: '#ffffff', lineHeight: 1.2 }}>
                {p1.nickname}
              </strong>
              <span style={{ fontSize: 12.5, color: '#8c96ad', marginTop: 4, marginBottom: 14 }}>
                {getRankLabel(p1.id)} · {p1.id === selfId ? 'Local' : `${p1.pingMs || 18} ms`}
              </span>
              <button
                type="button"
                className={`room-stage-ready-pill ${p1.ready ? 'is-ready' : ''} ${p1.id === selfId ? 'clickable' : ''}`}
                onClick={() => {
                  if (p1.id === selfId) onToggleReady(!p1.ready);
                }}
                title={p1.id === selfId ? 'Clique para alternar seu status de pronto' : undefined}
              >
                <CheckCircle2 size={13} />
                {p1.ready ? 'PRONTO' : p1.id === selfId ? 'MARCAR PRONTO' : 'AGUARDANDO'}
              </button>
            </div>
          ) : (
            <div className="room-stage-empty-card">
              <div className="room-stage-empty-icon">
                <User size={28} />
              </div>
              <strong style={{ fontSize: 17, color: '#e2e8f0' }}>Assento P1 Aberto</strong>
              <button className="room-stage-invite-btn" onClick={() => onSetRole('p1')}>
                Assumir Assento P1
              </button>
            </div>
          )}

          {/* P2 Card */}
          {p2 ? (
            <div className="room-stage-player-card p2">
              <img
                src={getAvatarSrc(p2.id, selfId, selfAvatarSrc, playerMetaById)}
                alt={p2.nickname}
                className="room-stage-avatar"
              />
              <strong style={{ fontSize: 20, color: '#ffffff', lineHeight: 1.2 }}>
                {p2.nickname}
              </strong>
              <span style={{ fontSize: 12.5, color: '#8c96ad', marginTop: 4, marginBottom: 14 }}>
                {getRankLabel(p2.id)} · {p2.id === selfId ? 'Local' : `${p2.pingMs || 22} ms`}
              </span>
              <button
                type="button"
                className={`room-stage-ready-pill ${p2.ready ? 'is-ready' : ''} ${p2.id === selfId ? 'clickable' : ''}`}
                onClick={() => {
                  if (p2.id === selfId) onToggleReady(!p2.ready);
                }}
                title={p2.id === selfId ? 'Clique para alternar seu status de pronto' : undefined}
              >
                <CheckCircle2 size={13} />
                {p2.ready ? 'PRONTO' : p2.id === selfId ? 'MARCAR PRONTO' : 'AGUARDANDO'}
              </button>
            </div>
          ) : (
            <div className="room-stage-empty-card">
              <div className="room-stage-empty-icon">
                <User size={28} />
              </div>
              <strong style={{ fontSize: 17, color: '#e2e8f0' }}>Assento P2 Aberto</strong>
              {me?.role === 'spectator' ? (
                <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button className="room-stage-invite-btn" onClick={() => onSetRole('p2')}>
                    Entrar como P2
                  </button>
                  <button className="room-stage-ctrl-btn" onClick={() => void copyLink()}>
                    <Copy size={14} /> {copied ? 'Copiado!' : 'Link'}
                  </button>
                </div>
              ) : (
                <button className="room-stage-invite-btn" onClick={() => void copyLink()}>
                  <Copy size={15} />
                  {copied ? 'Link Copiado!' : 'Copiar Link de Convite'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Start Match CTA when both P1 & P2 are seated */}
        {p1 && p2 && (
          <div className="row" style={{ gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            {isLocalHost ? (
              <button
                className="room-stage-invite-btn"
                style={{ padding: '12px 30px', fontSize: 14.5 }}
                onClick={onStartMatch}
              >
                <Play size={16} fill="#ffffff" />
                {isHostStream ? 'Iniciar Luta (Host-Stream P2P)' : 'Iniciar Netplay P2P (Zero-Lag)'}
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
                Aguardando {p1.nickname} iniciar a partida...
              </span>
            )}
          </div>
        )}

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
            onClick={() => onSetTransport(isHostStream ? 'rollback' : 'host-stream')}
            title={
              isHostStream
                ? 'Modo atual: Host-Stream P2P (entra instantâneo). Clique para alternar para Netplay P2P (Zero-Lag com ROM temporária na RAM).'
                : 'Modo atual: Netplay P2P (Zero-Lag). Clique para alternar para Host-Stream P2P.'
            }
          >
            <Network size={14} color="#38bdf8" />
            Transporte: {isHostStream ? 'P2P Stream' : 'Netplay P2P'}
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
            onClick={handleSwapOrRole}
            title="Trocar lados (P1 ↔ P2)"
          >
            <ArrowLeftRight size={14} color="#94a3b8" />
            Trocar Lados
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
                <button
                  type="button"
                  onClick={() => me?.role !== 'spectator' && onSetRole('spectator')}
                  title={me?.role !== 'spectator' ? 'Ir para a arquibancada (Espectador)' : 'Você está assistindo'}
                  style={{
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px dashed rgba(148,163,184,0.25)',
                    color: '#64748b',
                    borderRadius: 999,
                    padding: '2px 9px',
                    fontSize: 11,
                    cursor: me?.role !== 'spectator' ? 'pointer' : 'default',
                  }}
                >
                  Assistir
                </button>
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
            Sistema: Sala criada por <strong style={{ color: '#e2e8f0' }}>{p1?.nickname ?? 'Host'}</strong>.
          </div>
          {!p2 && chat.length === 0 && (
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

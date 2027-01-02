import React from 'react';
import type { GameCatalogEntry } from '@fightcade-neo/shared';
import type { ExtendedLobbyPlayer } from '../services/p2p-network.js';
import {
  ArrowLeft,
  Gamepad2,
  Link2,
  Radio,
  Swords,
  Trophy,
  Users,
  X,
} from 'lucide-react';

interface QuickMatchViewProps {
  game: GameCatalogEntry;
  mode: 'quick' | 'ranked';
  seconds: number;
  selfId: string;
  selfNickname: string;
  selfAvatarSrc: string;
  selfRankTier: string;
  selfRating: number;
  romReady: boolean;
  lobbyPlayers: ExtendedLobbyPlayer[];
  onSwitchMode: (next: 'quick' | 'ranked') => void;
  onCancel: () => void;
  onOpenLobby: () => void;
  onCreatePrivateRoom: () => void;
  onOpenTraining: () => void;
}

function formatTimer(sec: number): string {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export const QuickMatchView: React.FC<QuickMatchViewProps> = ({
  game,
  mode,
  seconds,
  selfId,
  selfNickname,
  selfAvatarSrc,
  selfRankTier,
  selfRating,
  romReady,
  lobbyPlayers,
  onSwitchMode,
  onCancel,
  onOpenLobby,
  onCreatePrivateRoom,
  onOpenTraining,
}) => {
  const isRanked = mode === 'ranked';
  const onlineCount = Math.max(1, lobbyPlayers.length);
  const queueCount = lobbyPlayers.filter(
    (p) => p.id !== selfId && (isRanked ? p.searchingRanked : p.searchingQuickMatch)
  ).length;

  const timerText = formatTimer(seconds);

  return (
    <div className="room-stage">
      {/* 1. Top Header Bar — identical structure to RoomView */}
      <div className="room-stage-topbar">
        <button className="room-stage-back-btn" onClick={onCancel}>
          <ArrowLeft size={15} />
          Cancelar e Voltar
        </button>

        <div className="room-stage-brand" style={{ gap: 8 }}>
          <span style={{ fontSize: 13.5, fontWeight: 800, color: '#f8fafc', letterSpacing: '0.02em' }}>
            {game.title}
          </span>
          <span className="pill mono" style={{ fontSize: 10.5, padding: '2px 8px' }}>
            {game.system}
          </span>
        </div>

        <div
          className="room-stage-live-pill"
          style={
            isRanked
              ? {
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                  background: 'rgba(245, 158, 11, 0.12)',
                  color: '#fde68a',
                }
              : undefined
          }
        >
          <span
            className="room-stage-live-dot"
            style={isRanked ? { background: '#f59e0b', boxShadow: '0 0 10px #f59e0b' } : undefined}
          />
          <span>
            {isRanked ? 'RANKED' : 'QUICK MATCH'} · {timerText}
          </span>
        </div>
      </div>

      {/* 2. Center Versus Matchmaking Stage */}
      <div className="room-stage-center">
        {/* Hero Broadcast Banner */}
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
                <span style={{ color: '#ffffff', fontWeight: 700, fontSize: 16, whiteSpace: 'nowrap' }}>
                  {selfNickname}
                </span>
              </div>
              <div className="room-stage-score-box">0</div>
            </div>

            {/* Center Format Shield */}
            <div className="room-stage-trapezoid-wrap">
              <div className="room-stage-trapezoid">
                <div className="room-stage-format-title" style={isRanked ? { color: '#fbbf24' } : undefined}>
                  {isRanked ? 'RANKED' : 'QUICK'}
                </div>
                <div className="room-stage-format-sub">
                  FT3 · {game.shortTitle.toUpperCase()}
                </div>
              </div>
            </div>

            {/* P2 Side */}
            <div className="room-stage-side-right">
              <div className="room-stage-score-box p2">?</div>
              <div className="row" style={{ gap: 8 }}>
                <span style={{ color: '#f59e0b', fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap' }}>
                  Buscando P2...
                </span>
                <span style={{ color: '#f59e0b', fontWeight: 800, fontSize: 13 }}>P2</span>
              </div>
            </div>
          </div>
        </div>

        {/* 2 Versus Cards Side by Side */}
        <div className="room-stage-cards">
          {/* P1 Card (You) */}
          <div className="room-stage-card p1">
            <div className="room-stage-avatar-wrap">
              <img src={selfAvatarSrc} alt={selfNickname} />
            </div>
            <strong className="room-stage-player-name">{selfNickname}</strong>
            <span className="room-stage-player-sub">
              Rank {selfRankTier} · {selfRating} ELO · {romReady ? 'ROM Pronta' : 'Host-Stream'}
            </span>
            <div className="room-stage-ready-pill is-ready">
              <Radio size={13} />
              NA FILA · {timerText}
            </div>
          </div>

          {/* P2 Card (Searching Radar) */}
          <div className="room-stage-card empty qm-radar-card">
            <div className="qm-radar-ring">
              <div className={`qm-radar-pulse ${isRanked ? 'ranked' : ''}`} />
              <div className="qm-radar-core">
                {isRanked ? <Trophy size={26} color="#fbbf24" /> : <Swords size={26} color="#fb7185" />}
              </div>
            </div>
            <strong className="room-stage-player-name" style={{ fontSize: 17 }}>
              {isRanked ? 'Procurando rival Ranked...' : 'Procurando oponente...'}
            </strong>
            <span className="room-stage-player-sub" style={{ maxWidth: 260, textAlign: 'center', lineHeight: 1.5 }}>
              {onlineCount} {onlineCount === 1 ? 'jogador online' : 'jogadores online'} no canal ·{' '}
              <strong style={{ color: '#e2e8f0' }}>{queueCount}</strong> na fila agora
            </span>
            {!romReady && (
              <span
                style={{
                  fontSize: 11.5,
                  color: '#fbbf24',
                  background: 'rgba(245, 158, 11, 0.1)',
                  border: '1px solid rgba(245, 158, 11, 0.25)',
                  padding: '4px 10px',
                  borderRadius: 999,
                }}
              >
                Sem ROM local — buscando oponente com ROM (Host)
              </span>
            )}
          </div>
        </div>

        {/* Subtitle hint */}
        <span style={{ fontSize: 12.5, color: '#8c96ad', textAlign: 'center' }}>
          Assim que encontrar um oponente, a sala abre automaticamente —{' '}
          <strong style={{ color: '#cbd5e1' }}>
            {isRanked ? 'FT3 Ranked • ELO validado via servidor' : 'GGPO Rollback P2P • 60 FPS Nativo'}
          </strong>
        </span>

        {/* Floating Controls Pill Bar — identical style to RoomView */}
        <div className="room-stage-controls">
          <button
            className={`room-stage-ctrl-btn ${!isRanked ? 'active' : ''}`}
            onClick={() => onSwitchMode('quick')}
          >
            <Swords size={14} color="#fb7185" />
            Quick Match
          </button>

          <button
            className={`room-stage-ctrl-btn ${isRanked ? 'active' : ''}`}
            onClick={() => onSwitchMode('ranked')}
          >
            <Trophy size={14} color="#fbbf24" />
            Ranked (ELO)
          </button>

          <button className="room-stage-ctrl-btn" onClick={onCreatePrivateRoom}>
            <Link2 size={14} color="#38bdf8" />
            Criar Sala c/ Link
          </button>

          <button className="room-stage-ctrl-btn" onClick={onOpenTraining}>
            <Gamepad2 size={14} color="#4ade80" />
            Treino Solo
          </button>

          <button className="room-stage-ctrl-btn" onClick={onOpenLobby}>
            <Users size={14} color="#94a3b8" />
            Ver Lobby
          </button>

          <button
            className="room-stage-ctrl-btn"
            style={{ color: '#fda4af', borderColor: 'rgba(244, 63, 94, 0.35)' }}
            onClick={onCancel}
          >
            <X size={14} color="#fb7185" />
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
};

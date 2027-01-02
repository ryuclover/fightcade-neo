import React from 'react';
import type { GameCatalogEntry } from '@fightcade-neo/shared';
import type { ExtendedLobbyPlayer } from '../services/p2p-network.js';
import {
  ArrowLeft,
  Gamepad2,
  Link2,
  Radio,
  ShieldCheck,
  Swords,
  Trophy,
  User,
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
    <div className={`qm-stage ${isRanked ? 'is-ranked' : ''}`}>
      {/* Cinematic subtle blurred backdrop */}
      <div
        className="qm-backdrop-art"
        style={{ backgroundImage: `url(/assets/og/${game.id}.png)` }}
      />
      <div className="qm-backdrop-vignette" />

      {/* Top Bar */}
      <div className="qm-topbar">
        <button type="button" className="room-stage-back-btn" onClick={onCancel}>
          <ArrowLeft size={15} />
          Voltar
        </button>

        <div className="qm-game-pill">
          <strong>{game.title}</strong>
          <span>{game.system.toUpperCase()} · FT3</span>
        </div>

        <button type="button" className="room-stage-back-btn" onClick={onOpenLobby}>
          <Users size={14} />
          Lobby ({onlineCount})
        </button>
      </div>

      {/* Main Centered Matchmaking Arena */}
      <div className="qm-center">
        {/* Mode Segmented Switch */}
        <div className="qm-mode-switch" role="tablist" aria-label="Modo de fila">
          <button
            type="button"
            role="tab"
            aria-selected={!isRanked}
            className={`qm-mode-btn ${!isRanked ? 'active' : ''}`}
            onClick={() => onSwitchMode('quick')}
          >
            <Swords size={14} />
            Quick Match
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRanked}
            className={`qm-mode-btn ranked ${isRanked ? 'active' : ''}`}
            onClick={() => onSwitchMode('ranked')}
          >
            <Trophy size={14} />
            Ranked (ELO)
          </button>
        </div>

        {/* Face-Off Grid: P1 | VS + Timer | P2 */}
        <div className="qm-faceoff">
          {/* P1 Card (You) */}
          <div className={`qm-fighter-card p1 ${isRanked ? 'ranked' : ''}`}>
            <div className="qm-card-slot-label">PLAYER 1 · VOCÊ</div>
            <div className="qm-avatar-frame">
              <img src={selfAvatarSrc} alt={selfNickname} />
            </div>
            <strong className="qm-fighter-name">{selfNickname}</strong>
            <div className="qm-fighter-meta">
              <span className="qm-rank-chip">
                Rank {selfRankTier} · {selfRating} ELO
              </span>
            </div>
            <div className="qm-ready-tag">
              <ShieldCheck size={13} />
              {romReady ? 'GGPO 60 FPS Pronto' : 'Pronto (Host-Stream)'}
            </div>
          </div>

          {/* Center VS + Live Searching Clock */}
          <div className="qm-vs-column">
            <div className={`qm-vs-orb ${isRanked ? 'ranked' : ''}`}>
              <div className="qm-vs-ring" />
              <span>VS</span>
            </div>
            <div className="qm-clock mono">{timerText}</div>
            <div className="qm-status-line">
              <Radio size={13} color={isRanked ? '#fbbf24' : '#fb7185'} />
              <span>{isRanked ? 'Buscando rival Ranked' : 'Procurando oponente'}</span>
            </div>
            <div className="qm-queue-meta">
              <span>{onlineCount} online</span>
              <span>•</span>
              <span>{queueCount} na fila</span>
            </div>
          </div>

          {/* P2 Card (Mystery Opponent) */}
          <div className={`qm-fighter-card p2 ${isRanked ? 'ranked' : ''}`}>
            <div className="qm-card-slot-label">PLAYER 2 · OPONENTE</div>
            <div className="qm-radar-wrap">
              <div className={`qm-radar-wave ${isRanked ? 'ranked' : ''}`} />
              <div className={`qm-radar-wave delay ${isRanked ? 'ranked' : ''}`} />
              <div className="qm-mystery-avatar">
                <User size={30} color="#64748b" />
              </div>
            </div>
            <strong className="qm-fighter-name muted">Aguardando...</strong>
            <div className="qm-fighter-meta">
              <span className="qm-rank-chip muted">
                {isRanked ? 'Pareamento por ELO' : 'Qualquer nível'}
              </span>
            </div>
            <div className="qm-ready-tag waiting">
              {romReady ? 'Entra automático ao parear' : 'Buscando Host com ROM'}
            </div>
          </div>
        </div>

        {/* Clean 3-Action Dock */}
        <div className="qm-dock">
          <button type="button" className="qm-dock-btn" onClick={onOpenTraining}>
            <Gamepad2 size={14} color="#4ade80" />
            Treinar Solo
          </button>
          <button type="button" className="qm-dock-btn" onClick={onCreatePrivateRoom}>
            <Link2 size={14} color="#38bdf8" />
            Criar Sala c/ Link
          </button>
          <button type="button" className="qm-dock-btn cancel" onClick={onCancel}>
            <X size={14} />
            Cancelar Busca
          </button>
        </div>
      </div>
    </div>
  );
};

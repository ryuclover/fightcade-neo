import React, { useState } from 'react';
import type {
  ActiveMatchInfo,
  ChatMessage,
  GameCatalogEntry,
  MatchFormat,
} from '@fightcade-neo/shared';
import type { ExtendedLobbyPlayer } from '../services/p2p-network.js';
import { getEloTierMeta } from '../services/elo-system.js';
import {
  Crown,
  Dumbbell,
  Eye,
  Filter,
  HardDrive,
  Link2,
  Loader2,
  Radio,
  Search,
  Send,
  Share2,
  Swords,
  Trophy,
  X,
  Zap,
} from 'lucide-react';

interface LobbyViewProps {
  game: GameCatalogEntry;
  selfId: string;
  selfRating: number;
  players: ExtendedLobbyPlayer[];
  chat: ChatMessage[];
  activeMatches: ActiveMatchInfo[];
  romReady: boolean;
  quickMatchActive: boolean;
  quickMatchSeconds: number;
  rankedMatchActive: boolean;
  rankedMatchSeconds: number;
  onToggleQuickMatch: () => void;
  onToggleRankedMatch: () => void;
  onQuickCreateAndCopyRoom: () => void;
  onSendChat: (text: string) => void;
  onChallenge: (target: ExtendedLobbyPlayer, format: MatchFormat, ranked: boolean) => void;
  onCreateRoom: (mode: 'versus' | 'koth', format: MatchFormat) => void;
  onJoinRoomCode: (code: string, role?: 'p1' | 'p2' | 'spectator') => void;
  onPlayLocal: (training: boolean) => void;
  onOpenVault: () => void;
}

function PingIndicator({ ms, isSelf }: { ms: number; isSelf: boolean }) {
  if (isSelf) {
    return (
      <span className="mono" style={{ color: '#4ade80', fontSize: 12 }}>
        LOCAL
      </span>
    );
  }
  const level = ms <= 35 ? 'good' : ms <= 80 ? 'mid' : 'bad';
  const bars = level === 'good' ? 3 : level === 'mid' ? 2 : 1;
  const color = level === 'good' ? '#4ade80' : level === 'mid' ? '#f59e0b' : '#ef4444';
  return (
    <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', color, fontSize: 12 }}>
      <span className="signal-bars">
        <span style={{ height: 4 }} className={bars >= 1 ? `on-${level}` : ''} />
        <span style={{ height: 7 }} className={bars >= 2 ? `on-${level}` : ''} />
        <span style={{ height: 11 }} className={bars >= 3 ? `on-${level}` : ''} />
      </span>
      {ms}ms
    </span>
  );
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  game,
  selfId,
  selfRating,
  players,
  chat,
  activeMatches,
  romReady,
  quickMatchActive,
  quickMatchSeconds,
  rankedMatchActive,
  rankedMatchSeconds,
  onToggleQuickMatch,
  onToggleRankedMatch,
  onQuickCreateAndCopyRoom,
  onSendChat,
  onChallenge,
  onCreateRoom,
  onJoinRoomCode,
  onPlayLocal,
  onOpenVault,
}) => {
  const [chatInput, setChatInput] = useState('');
  const [search, setSearch] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [showRoomPopover, setShowRoomPopover] = useState(false);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [challengeTarget, setChallengeTarget] = useState<ExtendedLobbyPlayer | null>(null);
  const [challengeFormat, setChallengeFormat] = useState<MatchFormat>('ft3');
  const [challengeRanked, setChallengeRanked] = useState(false);

  const visiblePlayers = players.filter((p) => {
    if (onlyAvailable && p.status !== 'available' && p.status !== 'in-queue') return false;
    if (search && !p.nickname.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const qmWaitingCount = players.filter((p) => p.searchingQuickMatch).length;
  const rkWaitingCount = players.filter((p) => p.searchingRanked).length;
  const selfTier = getEloTierMeta(selfRating);
  const featuredMatch = activeMatches[0] ?? null;

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    onSendChat(text);
    setChatInput('');
  };

  return (
    <div className="v5-lobby-grid">
      {/* LEFT MAIN COLUMN: Clean Header Card + Real P2P Lobby Players Table */}
      <div className="col" style={{ gap: 16 }}>
        {/* Main Lobby Header Card */}
        <div className="card col" style={{ gap: 12, padding: '18px 20px' }}>
          <div className="between" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div className="col" style={{ gap: 7 }}>
              <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#ffffff' }}>
                {game.title} — Main Lobby
              </h2>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="pill">P2P GLOBAL</span>
                <span className="pill mono" style={{ color: '#4ade80' }}>
                  {players.length} ONLINE
                </span>
                <span
                  className="pill mono"
                  style={{
                    color: selfTier.color,
                    background: selfTier.bg,
                    borderColor: selfTier.border,
                    fontWeight: 800,
                  }}
                >
                  <Trophy size={10} /> RANK {selfTier.tier} ({selfTier.label}) • {selfRating} ELO
                </span>
                {!romReady && (
                  <span className="pill pill-orange">
                    SEM ROM NO VAULT — PODE ENTRAR POR CONVITE (P2/ASSISTIR)
                  </span>
                )}
              </div>
            </div>

            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {romReady ? (
                <>
                  <button className="btn btn-primary btn-sm" onClick={onQuickCreateAndCopyRoom}>
                    <Share2 size={12} /> CONVIDAR AMIGO (LINK)
                  </button>
                  <button className="btn btn-sm" onClick={() => onPlayLocal(true)}>
                    <Dumbbell size={12} /> TRAINING / SOLO
                  </button>
                  <button
                    className={`btn btn-sm ${showRoomPopover ? 'btn-active' : ''}`}
                    onClick={() => setShowRoomPopover((v) => !v)}
                  >
                    <Link2 size={12} /> SALAS / KOTH
                  </button>
                </>
              ) : (
                <>
                  <button className="btn btn-primary btn-sm" onClick={onOpenVault}>
                    <HardDrive size={12} /> ADICIONAR {game.romName}
                  </button>
                  <button
                    className={`btn btn-sm ${showRoomPopover ? 'btn-active' : ''}`}
                    onClick={() => setShowRoomPopover((v) => !v)}
                  >
                    <Link2 size={12} /> ENTRAR COM CÓDIGO
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Primary Action Strip: [⚡ QUICK MATCH] [🏆 RANKED] [FILTER] [SEARCH PLAYERS] */}
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {romReady && (
              <>
                <button
                  className={`btn ${quickMatchActive ? 'btn-primary' : ''}`}
                  onClick={onToggleQuickMatch}
                >
                  {quickMatchActive ? (
                    <>
                      <Loader2 size={13} className="spin" /> QUICK ({formatTimer(quickMatchSeconds)})
                    </>
                  ) : (
                    <>
                      <Zap size={13} color="#f59e0b" /> QUICK MATCH
                    </>
                  )}
                </button>
                <button
                  className={`btn ${rankedMatchActive ? 'btn-primary' : ''}`}
                  onClick={onToggleRankedMatch}
                  style={
                    rankedMatchActive
                      ? undefined
                      : {
                          borderColor: 'rgba(245, 158, 11, 0.45)',
                          background: 'rgba(245, 158, 11, 0.1)',
                          color: '#fde68a',
                        }
                  }
                  title="Partida competitiva FT3 valendo pontos ELO (Glicko-2)"
                >
                  {rankedMatchActive ? (
                    <>
                      <Loader2 size={13} className="spin" /> RANKED ({formatTimer(rankedMatchSeconds)})
                    </>
                  ) : (
                    <>
                      <Trophy size={13} color="#fbbf24" /> RANKED
                    </>
                  )}
                </button>
              </>
            )}
            <button
              className={`btn ${onlyAvailable ? 'btn-active' : ''}`}
              onClick={() => setOnlyAvailable((v) => !v)}
            >
              <Filter size={13} /> FILTER
            </button>
            <div style={{ position: 'relative', flex: 1, minWidth: 180 }}>
              <Search size={13} color="#64748b" style={{ position: 'absolute', left: 11, top: 9 }} />
              <input
                className="input"
                style={{ width: '100%', paddingLeft: 32 }}
                placeholder="SEARCH PLAYERS"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {/* Live Ranked Queue Banner */}
          {rankedMatchActive && (
            <div
              className="between"
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                background: 'rgba(245, 158, 11, 0.14)',
                border: '1px solid rgba(245, 158, 11, 0.5)',
                gap: 10,
              }}
            >
              <div className="row" style={{ gap: 8 }}>
                <Trophy size={15} color="#fbbf24" />
                <span style={{ fontSize: 13, color: '#fef3c7' }}>
                  <strong>Buscando partida RANKED (FT3)</strong> em {game.shortTitle}...{' '}
                  <span className="mono" style={{ color: '#fde047' }}>
                    {formatTimer(rankedMatchSeconds)}
                  </span>{' '}
                  <span className="muted">
                    • Seu ELO: {selfRating} ({selfTier.label}) • {rkWaitingCount} na fila
                  </span>
                </span>
              </div>
              <button className="btn btn-sm btn-danger" onClick={onToggleRankedMatch}>
                <X size={12} /> Cancelar
              </button>
            </div>
          )}

          {/* Live Quick Match Queue Banner */}
          {quickMatchActive && (
            <div
              className="between"
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                background: 'rgba(225, 29, 72, 0.14)',
                border: '1px solid rgba(225, 29, 72, 0.45)',
                gap: 10,
              }}
            >
              <div className="row" style={{ gap: 8 }}>
                <Radio size={15} color="#f43f5e" />
                <span style={{ fontSize: 13, color: '#f8fafc' }}>
                  <strong>Procurando oponente</strong> em {game.shortTitle}...{' '}
                  <span className="mono" style={{ color: '#fda4af' }}>
                    {formatTimer(quickMatchSeconds)}
                  </span>{' '}
                  <span className="muted">({qmWaitingCount} na fila P2P)</span>
                </span>
              </div>
              <button className="btn btn-sm btn-danger" onClick={onToggleQuickMatch}>
                <X size={12} /> Cancelar
              </button>
            </div>
          )}

          {/* Expandable Room / KOTH Bar */}
          {showRoomPopover && (
            <div
              className="between"
              style={{
                paddingTop: 10,
                borderTop: '1px solid var(--border-subtle)',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              {romReady ? (
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn btn-primary btn-sm" onClick={() => onCreateRoom('versus', 'ft3')}>
                    <Link2 size={12} /> Criar Sala Versus (FT3)
                  </button>
                  <button className="btn btn-sm" onClick={() => onCreateRoom('koth', 'ft2')}>
                    <Crown size={12} color="#f59e0b" /> Criar King of the Hill
                  </button>
                </div>
              ) : (
                <span className="muted" style={{ fontSize: 12 }}>
                  Cole o código da sala do seu amigo para jogar como P2 ou assistir:
                </span>
              )}
              <div className="row" style={{ gap: 6 }}>
                <input
                  className="input mono"
                  style={{ width: 130, padding: '5px 8px' }}
                  placeholder="CÓDIGO SALA"
                  value={roomCodeInput}
                  onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                />
                <button
                  className="btn btn-primary btn-sm"
                  disabled={!roomCodeInput.trim()}
                  onClick={() => onJoinRoomCode(roomCodeInput.trim(), 'p2')}
                >
                  Entrar (P2)
                </button>
                <button
                  className="btn btn-sm"
                  disabled={!roomCodeInput.trim()}
                  onClick={() => onJoinRoomCode(roomCodeInput.trim(), 'spectator')}
                >
                  <Eye size={12} /> Assistir
                </button>
              </div>
            </div>
          )}
        </div>

        {/* LOBBY PLAYERS Table Card — 100% Real P2P Players */}
        <div className="card col" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="between" style={{ padding: '13px 16px', borderBottom: '1px solid var(--border)' }}>
            <span className="card-title-sm">LOBBY PLAYERS ({visiblePlayers.length})</span>
            <span className="muted" style={{ fontSize: 11.5 }}>
              Rede P2P WebRTC em tempo real
            </span>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="esports-table">
              <thead>
                <tr>
                  <th>PLAYER</th>
                  <th>REGION</th>
                  <th>ELO / RANK</th>
                  <th>PING</th>
                  <th style={{ textAlign: 'right' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {visiblePlayers.map((p) => {
                  const isSelf = p.id === selfId;
                  return (
                    <tr key={p.peerId || p.id}>
                      <td>
                        <div className="player-cell">
                          <img
                            src={p.avatarSrc || '/assets/avatars/avatar_0.png'}
                            alt={p.nickname}
                            className="player-dot-avatar"
                            style={{ objectFit: 'cover', background: '#1e222e' }}
                          />
                          <span>{p.nickname}</span>
                          {p.searchingRanked && (
                            <span className="pill" style={{ color: '#fbbf24', borderColor: 'rgba(251,191,36,0.45)', fontSize: 10 }}>
                              RANKED
                            </span>
                          )}
                          {p.searchingQuickMatch && (
                            <span className="pill" style={{ color: '#38bdf8', fontSize: 10 }}>
                              QUICK MATCH
                            </span>
                          )}
                          {p.status === 'in-match' && (
                            <span className="pill" style={{ color: '#38bdf8', fontSize: 10 }}>
                              EM PARTIDA
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="pill mono" style={{ fontSize: 11 }}>
                          {p.country}
                        </span>
                      </td>
                      <td>
                        {(() => {
                          const t = getEloTierMeta(p.rating);
                          return (
                            <div className="row" style={{ gap: 6 }}>
                              <span
                                className="pill mono"
                                style={{
                                  color: t.color,
                                  background: t.bg,
                                  borderColor: t.border,
                                  fontWeight: 800,
                                  fontSize: 10.5,
                                }}
                              >
                                {t.tier} • {t.label}
                              </span>
                              <span className="mono" style={{ fontWeight: 700, color: '#f1f5f9', fontSize: 12.5 }}>
                                {p.rating}
                              </span>
                            </div>
                          );
                        })()}
                      </td>
                      <td>
                        <PingIndicator ms={p.pingMs} isSelf={isSelf} />
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {isSelf ? (
                          <span className="pill">YOU</span>
                        ) : p.status === 'in-match' && p.currentRoomCode ? (
                          <button
                            className="btn btn-sm"
                            onClick={() => onJoinRoomCode(p.currentRoomCode!, 'spectator')}
                          >
                            <Eye size={12} /> SPECTATE
                          </button>
                        ) : romReady || p.romReady ? (
                          <button
                            className="btn-challenge"
                            onClick={() => setChallengeTarget(p)}
                          >
                            CHALLENGE
                          </button>
                        ) : (
                          <span className="muted" style={{ fontSize: 11.5 }}>
                            Sem ROM
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="between" style={{ padding: '12px 16px', flexWrap: 'wrap', gap: 8 }}>
            <span className="muted" style={{ fontSize: 12 }}>
              {players.length <= 1
                ? 'Apenas você neste canal agora — clique em "CONVIDAR AMIGO (LINK)" ou ative "QUICK MATCH".'
                : `Mostrando ${visiblePlayers.length} de ${players.length} jogadores online neste canal.`}
            </span>
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: Real Live Featured Match + Real Active Matches + Real Lobby Chat */}
      <div className="col" style={{ gap: 16 }}>
        {/* LIVE FEATURED MATCH */}
        <div className="card col" style={{ padding: '14px 16px', gap: 10 }}>
          <span className="card-title-sm">LIVE FEATURED MATCH</span>
          {featuredMatch ? (
            <div className="col" style={{ gap: 10 }}>
              <div
                style={{
                  padding: '14px',
                  borderRadius: 8,
                  background: 'var(--bg-0)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="between" style={{ marginBottom: 6 }}>
                  <span className="pill" style={{ color: '#f43f5e' }}>AO VIVO</span>
                  <span className="muted mono" style={{ fontSize: 11 }}>
                    SALA {featuredMatch.roomCode} • {featuredMatch.format.toUpperCase()}
                  </span>
                </div>
                <div style={{ fontSize: 14, color: '#f8fafc', fontWeight: 700 }}>
                  {featuredMatch.p1Name} <span style={{ color: '#e11d48' }}>{featuredMatch.p1Score} - {featuredMatch.p2Score}</span> {featuredMatch.p2Name}
                </div>
              </div>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => onJoinRoomCode(featuredMatch.roomCode, 'spectator')}
              >
                <Eye size={13} /> ASSISTIR PARTIDA AO VIVO
              </button>
            </div>
          ) : (
            <div
              style={{
                padding: '18px 14px',
                borderRadius: 8,
                background: 'var(--bg-0)',
                border: '1px dashed var(--border)',
                textAlign: 'center',
              }}
            >
              <span className="muted" style={{ fontSize: 12.5 }}>
                Nenhuma partida ao vivo em {game.shortTitle} no momento.
              </span>
            </div>
          )}
        </div>

        {/* ACTIVE MATCHES */}
        <div className="card col" style={{ gap: 8, padding: '14px 16px' }}>
          <span className="card-title-sm">ACTIVE MATCHES ({activeMatches.length})</span>
          {activeMatches.length === 0 ? (
            <span className="muted" style={{ fontSize: 12 }}>
              Nenhuma luta ativa agora. Crie uma sala e convide um amigo!
            </span>
          ) : (
            <div className="col" style={{ gap: 4 }}>
              {activeMatches.map((m) => (
                <div
                  key={m.roomCode}
                  className="active-match-row"
                  onClick={() => onJoinRoomCode(m.roomCode, 'spectator')}
                  title="Clique para assistir"
                >
                  <span>
                    <strong style={{ color: '#f1f5f9' }}>{m.p1Name}</strong> vs{' '}
                    <strong style={{ color: '#f1f5f9' }}>{m.p2Name}</strong>{' '}
                    <span className="muted">
                      • {m.format.toUpperCase()} [{m.p1Score} - {m.p2Score}]
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* LOBBY CHAT */}
        <div className="card col" style={{ gap: 10, padding: '14px 16px' }}>
          <span className="card-title-sm">LOBBY CHAT</span>
          <div className="chat-box">
            {chat.length === 0 ? (
              <span className="muted" style={{ fontSize: 12 }}>
                Chat do canal #{game.id} aberto. Envie uma mensagem para os jogadores online!
              </span>
            ) : (
              chat.map((m) => (
                <div key={m.id} style={{ lineHeight: 1.45 }}>
                  <span className="muted mono" style={{ fontSize: 11, marginRight: 6 }}>
                    [{new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}]
                  </span>
                  <strong style={{ color: m.kind === 'match' ? '#f43f5e' : '#f8fafc', marginRight: 5 }}>
                    {m.senderName}:
                  </strong>
                  <span style={{ color: '#cbd5e1' }}>{m.text}</span>
                </div>
              ))
            )}
          </div>
          <form className="chat-input-wrap" onSubmit={handleChatSubmit}>
            <input
              placeholder={`Message #${game.id}-lobby...`}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <button className="icon-btn" type="submit" title="Enviar">
              <Send size={13} />
            </button>
          </form>
        </div>
      </div>

      {/* Direct Challenge Modal */}
      {challengeTarget && (
        <div className="modal-backdrop" onClick={() => setChallengeTarget(null)}>
          <div className="modal-card col" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <strong style={{ fontSize: 16 }}>Desafiar {challengeTarget.nickname}</strong>
            <div className="col">
              <label className="muted">Formato da Série</label>
              <select
                className="select"
                value={challengeFormat}
                onChange={(e) => setChallengeFormat(e.target.value as MatchFormat)}
              >
                <option value="casual">Casual (Livre)</option>
                <option value="ft2">FT2 (Melhor de 3)</option>
                <option value="ft3">FT3 (Melhor de 5)</option>
                <option value="ft5">FT5 (First to 5)</option>
                <option value="ft10">FT10 (Deathmatch)</option>
              </select>
              <label className="row" style={{ fontSize: 12.5, cursor: 'pointer', marginTop: 6 }}>
                <input
                  type="checkbox"
                  checked={challengeRanked}
                  onChange={(e) => setChallengeRanked(e.target.checked)}
                />
                Valendo pontos Ranked (Glicko-2)
              </label>
            </div>
            <div className="between" style={{ marginTop: 8 }}>
              <button className="btn" onClick={() => setChallengeTarget(null)}>Cancelar</button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  onChallenge(challengeTarget, challengeFormat, challengeRanked);
                  setChallengeTarget(null);
                }}
              >
                <Swords size={14} /> Enviar Desafio
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import {
  createInitialRating,
  createTournament,
  generateBracket,
  reportTournamentMatch,
  updateGlicko2,
  type GameCatalogEntry,
  type GlickoRating,
  type MatchFormat,
  type TournamentFormat,
  type TournamentState,
} from '@fightcade-neo/shared';
import { Award, CheckCircle2, ExternalLink, Plus, Trophy, Users } from 'lucide-react';

interface CompetitiveViewProps {
  game: GameCatalogEntry;
  playerName: string;
  rating: GlickoRating;
  onUpdateRating: (next: GlickoRating) => void;
}

export const CompetitiveView: React.FC<CompetitiveViewProps> = ({
  game,
  playerName,
  rating,
  onUpdateRating,
}) => {
  const [trnName, setTrnName] = useState(`${game.shortTitle} Weekly Cup`);
  const [trnFormat, setTrnFormat] = useState<TournamentFormat>('double-elimination');
  const [matchFormat, setMatchFormat] = useState<MatchFormat>('ft2');
  const [newPlayer, setNewPlayer] = useState('');
  const [tournament, setTournament] = useState<TournamentState>(() => {
    const t = createTournament(`${game.shortTitle} Weekly Cup`, game.id, 'double-elimination', 'ft2', 'ft3');
    t.participants = [
      { id: 'self', nickname: playerName, seed: 1, checkedIn: true },
      { id: 'p2', nickname: 'Kuroda_BR', seed: 2, checkedIn: true },
      { id: 'p3', nickname: 'ChunMain99', seed: 3, checkedIn: true },
      { id: 'p4', nickname: 'KenParryGod', seed: 4, checkedIn: true },
    ];
    return t;
  });

  const handleSimulateRanked = (won: boolean) => {
    const opp = { ...createInitialRating(), rating: 1520, rd: 90 };
    onUpdateRating(updateGlicko2(rating, opp, won ? 1 : 0));
  };

  const nameOf = (id: string | null) =>
    tournament.participants.find((p) => p.id === id)?.nickname ?? 'TBD';

  const obsUrl = `${window.location.origin}/?obs=tournament&name=${encodeURIComponent(tournament.name)}`;

  return (
    <div className="col" style={{ gap: 14 }}>
      {/* Glicko-2 Ranked Panel */}
      <div className="card between">
        <div className="row" style={{ gap: 14 }}>
          <div
            className="mono"
            style={{
              width: 54,
              height: 54,
              borderRadius: 12,
              background: 'linear-gradient(135deg, var(--orange), var(--cyan))',
              color: '#080b12',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 28,
              fontWeight: 900,
            }}
          >
            {rating.tier}
          </div>
          <div className="col" style={{ gap: 2 }}>
            <strong style={{ fontSize: 16 }}>Ranked Glicko-2 — {game.title}</strong>
            <span className="mono muted">
              Rating: <strong style={{ color: 'var(--text)' }}>{rating.rating}</strong> (±{rating.rd}) • {rating.wins}V / {rating.losses}D
            </span>
          </div>
        </div>
        <div className="row">
          <button className="btn btn-primary btn-sm" onClick={() => handleSimulateRanked(true)}>
            <Award size={13} /> Registrar Vitória Ranked
          </button>
          <button className="btn btn-sm" onClick={() => handleSimulateRanked(false)}>
            Registrar Derrota Ranked
          </button>
        </div>
      </div>

      {/* Tournament Manager */}
      <div className="card col" style={{ gap: 12 }}>
        <div className="between">
          <div className="row">
            <Trophy size={18} color="#eab308" />
            <strong style={{ fontSize: 15 }}>Torneios Integrados & OBS Browser Source</strong>
          </div>
          <a className="btn btn-sm" href={obsUrl} target="_blank" rel="noreferrer">
            <ExternalLink size={12} /> Abrir OBS Overlay
          </a>
        </div>

        {tournament.status === 'registration' && (
          <div className="col" style={{ gap: 10 }}>
            <div className="row">
              <input
                className="input"
                style={{ flex: 1 }}
                value={trnName}
                onChange={(e) => setTrnName(e.target.value)}
                placeholder="Nome do torneio"
              />
              <select
                className="select"
                value={trnFormat}
                onChange={(e) => setTrnFormat(e.target.value as TournamentFormat)}
              >
                <option value="single-elimination">Eliminação Simples</option>
                <option value="double-elimination">Double Elimination</option>
                <option value="round-robin">Round Robin (Todos contra Todos)</option>
              </select>
              <select
                className="select"
                value={matchFormat}
                onChange={(e) => setMatchFormat(e.target.value as MatchFormat)}
              >
                <option value="ft2">FT2</option>
                <option value="ft3">FT3</option>
                <option value="ft5">FT5</option>
              </select>
            </div>

            <div className="row">
              <input
                className="input"
                placeholder="Adicionar participante..."
                value={newPlayer}
                onChange={(e) => setNewPlayer(e.target.value)}
              />
              <button
                className="btn btn-sm"
                onClick={() => {
                  if (!newPlayer.trim()) return;
                  setTournament((prev) => ({
                    ...prev,
                    participants: [
                      ...prev.participants,
                      {
                        id: `p_${Date.now().toString(36)}`,
                        nickname: newPlayer.trim(),
                        seed: prev.participants.length + 1,
                        checkedIn: true,
                      },
                    ],
                  }));
                  setNewPlayer('');
                }}
              >
                <Plus size={13} /> Adicionar
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const base = {
                    ...tournament,
                    name: trnName,
                    format: trnFormat,
                    matchFormat,
                  };
                  setTournament(generateBracket(base));
                }}
              >
                Gerar Chave ({tournament.participants.filter((p) => p.checkedIn).length} inscritos)
              </button>
            </div>

            <div className="row">
              {tournament.participants.map((p) => (
                <span key={p.id} className="pill pill-cyan">
                  <Users size={11} /> #{p.seed} {p.nickname}
                </span>
              ))}
            </div>
          </div>
        )}

        {tournament.status !== 'registration' && (
          <div className="col" style={{ gap: 10 }}>
            <div className="between">
              <div className="row">
                <span className="pill pill-orange">{tournament.name}</span>
                <span className="pill">{tournament.format}</span>
                {tournament.championId && (
                  <span className="pill pill-green">
                    <Trophy size={12} /> Campeão: {nameOf(tournament.championId)}
                  </span>
                )}
              </div>
              <button
                className="btn btn-sm"
                onClick={() => setTournament({ ...tournament, status: 'registration', matches: [], championId: null })}
              >
                Novo Torneio
              </button>
            </div>

            <div className="grid-2">
              {tournament.matches.map((m) => (
                <div key={m.id} className="card col" style={{ background: 'var(--bg-0)', gap: 8 }}>
                  <div className="between">
                    <span className="pill mono">{m.bracket.toUpperCase()} • R{m.round}</span>
                    {m.winnerId && (
                      <span className="pill pill-green">
                        <CheckCircle2 size={11} /> {nameOf(m.winnerId)}
                      </span>
                    )}
                  </div>
                  <div className="between">
                    <strong>{nameOf(m.p1Id)}</strong>
                    <span className="mono">{m.p1Score} — {m.p2Score}</span>
                    <strong>{nameOf(m.p2Id)}</strong>
                  </div>
                  {!m.winnerId && m.p1Id && m.p2Id && (
                    <div className="row">
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => setTournament((prev) => reportTournamentMatch(prev, m.id, 2, 0, m.p1Id!))}
                      >
                        {nameOf(m.p1Id)} Venceu
                      </button>
                      <button
                        className="btn btn-cyan btn-sm"
                        onClick={() => setTournament((prev) => reportTournamentMatch(prev, m.id, 0, 2, m.p2Id!))}
                      >
                        {nameOf(m.p2Id)} Venceu
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

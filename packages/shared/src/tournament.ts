import type { MatchFormat } from './types.js';

export type TournamentFormat = 'single-elimination' | 'double-elimination' | 'round-robin';

export interface TournamentParticipant {
  id: string;
  nickname: string;
  seed: number;
  checkedIn: boolean;
}

export interface TournamentMatch {
  id: string;
  bracket: 'winners' | 'losers' | 'grand-finals' | 'round-robin';
  round: number;
  slot: number;
  p1Id: string | null;
  p2Id: string | null;
  p1Score: number;
  p2Score: number;
  winnerId: string | null;
  roomCode?: string;
  nextWinnerMatchId?: string;
  nextLoserMatchId?: string;
}

export interface TournamentState {
  id: string;
  name: string;
  gameId: string;
  format: TournamentFormat;
  matchFormat: MatchFormat;
  finalsFormat: MatchFormat;
  status: 'registration' | 'in-progress' | 'completed';
  participants: TournamentParticipant[];
  matches: TournamentMatch[];
  championId: string | null;
  createdAt: number;
}

export function formatWinsRequired(format: MatchFormat): number {
  switch (format) {
    case 'ft2': return 2;
    case 'ft3': return 3;
    case 'ft5': return 5;
    case 'ft10': return 10;
    default: return 999;
  }
}

function nextPowerOf2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

export function createTournament(
  name: string,
  gameId: string,
  format: TournamentFormat,
  matchFormat: MatchFormat = 'ft2',
  finalsFormat: MatchFormat = 'ft3'
): TournamentState {
  return {
    id: `trn_${Date.now().toString(36)}`,
    name,
    gameId,
    format,
    matchFormat,
    finalsFormat,
    status: 'registration',
    participants: [],
    matches: [],
    championId: null,
    createdAt: Date.now(),
  };
}

export function generateBracket(tournament: TournamentState): TournamentState {
  const checkedIn = tournament.participants.filter((p) => p.checkedIn);
  if (checkedIn.length < 2) {
    throw new Error('Pelo menos 2 jogadores com check-in são necessários para gerar a chave.');
  }

  const seeded = [...checkedIn].sort((a, b) => a.seed - b.seed);
  const matches: TournamentMatch[] = [];

  if (tournament.format === 'round-robin') {
    let slot = 0;
    for (let i = 0; i < seeded.length; i++) {
      for (let j = i + 1; j < seeded.length; j++) {
        matches.push({
          id: `rr_${i}_${j}`,
          bracket: 'round-robin',
          round: 1,
          slot: slot++,
          p1Id: seeded[i].id,
          p2Id: seeded[j].id,
          p1Score: 0,
          p2Score: 0,
          winnerId: null,
        });
      }
    }
    return { ...tournament, status: 'in-progress', matches };
  }

  // Single or Double Elimination winners bracket
  const size = nextPowerOf2(seeded.length);
  const rounds = Math.log2(size);

  const roundMatchIds: string[][] = [];
  for (let r = 1; r <= rounds; r++) {
    const count = size / Math.pow(2, r);
    const ids: string[] = [];
    for (let s = 0; s < count; s++) {
      const id = `w_r${r}_s${s}`;
      ids.push(id);
      matches.push({
        id,
        bracket: 'winners',
        round: r,
        slot: s,
        p1Id: null,
        p2Id: null,
        p1Score: 0,
        p2Score: 0,
        winnerId: null,
      });
    }
    roundMatchIds.push(ids);
  }

  // Link winners progression
  for (let r = 0; r < roundMatchIds.length - 1; r++) {
    for (let s = 0; s < roundMatchIds[r].length; s++) {
      const current = matches.find((m) => m.id === roundMatchIds[r][s])!;
      current.nextWinnerMatchId = roundMatchIds[r + 1][Math.floor(s / 2)];
    }
  }

  // If double elimination, create simplified Losers Bracket + Grand Finals
  if (tournament.format === 'double-elimination' && size >= 4) {
    const losersFinalId = 'l_r1_s0';
    const grandFinalsId = 'gf_0';
    const winnersFinal = matches.find((m) => m.id === roundMatchIds[rounds - 1][0])!;
    winnersFinal.nextWinnerMatchId = grandFinalsId;
    winnersFinal.nextLoserMatchId = losersFinalId;

    // Route Round 1 losers into losers bracket
    for (let s = 0; s < roundMatchIds[0].length; s++) {
      const m = matches.find((x) => x.id === roundMatchIds[0][s])!;
      m.nextLoserMatchId = losersFinalId;
    }

    matches.push({
      id: losersFinalId,
      bracket: 'losers',
      round: 1,
      slot: 0,
      p1Id: null,
      p2Id: null,
      p1Score: 0,
      p2Score: 0,
      winnerId: null,
      nextWinnerMatchId: grandFinalsId,
    });
    matches.push({
      id: grandFinalsId,
      bracket: 'grand-finals',
      round: rounds + 1,
      slot: 0,
      p1Id: null,
      p2Id: null,
      p1Score: 0,
      p2Score: 0,
      winnerId: null,
    });
  }

  // Seed Round 1 (1 vs N, 2 vs N-1, ...)
  for (let s = 0; s < roundMatchIds[0].length; s++) {
    const m = matches.find((x) => x.id === roundMatchIds[0][s])!;
    m.p1Id = seeded[s]?.id ?? null;
    m.p2Id = seeded[size - 1 - s]?.id ?? null;
  }

  // Auto-advance byes
  let state: TournamentState = { ...tournament, status: 'in-progress', matches };
  for (const m of [...state.matches]) {
    if (m.round === 1 && m.bracket === 'winners' && m.p1Id && !m.p2Id) {
      state = reportTournamentMatch(state, m.id, 1, 0, m.p1Id);
    } else if (m.round === 1 && m.bracket === 'winners' && !m.p1Id && m.p2Id) {
      state = reportTournamentMatch(state, m.id, 0, 1, m.p2Id);
    }
  }
  return state;
}

export function reportTournamentMatch(
  tournament: TournamentState,
  matchId: string,
  p1Score: number,
  p2Score: number,
  explicitWinnerId?: string
): TournamentState {
  const matches = tournament.matches.map((m) => ({ ...m }));
  const target = matches.find((m) => m.id === matchId);
  if (!target) return tournament;

  const winnerId =
    explicitWinnerId ?? (p1Score >= p2Score ? target.p1Id : target.p2Id);
  const loserId = winnerId === target.p1Id ? target.p2Id : target.p1Id;

  target.p1Score = p1Score;
  target.p2Score = p2Score;
  target.winnerId = winnerId;

  if (target.nextWinnerMatchId && winnerId) {
    const next = matches.find((m) => m.id === target.nextWinnerMatchId);
    if (next) {
      if (!next.p1Id) next.p1Id = winnerId;
      else if (!next.p2Id && next.p1Id !== winnerId) next.p2Id = winnerId;
    }
  }

  if (target.nextLoserMatchId && loserId) {
    const nextL = matches.find((m) => m.id === target.nextLoserMatchId);
    if (nextL) {
      if (!nextL.p1Id) nextL.p1Id = loserId;
      else if (!nextL.p2Id && nextL.p1Id !== loserId) nextL.p2Id = loserId;
    }
  }

  // Check tournament completion
  let championId = tournament.championId;
  let status = tournament.status;

  if (tournament.format === 'round-robin') {
    if (matches.every((m) => m.winnerId !== null)) {
      const wins = new Map<string, number>();
      for (const m of matches) {
        if (m.winnerId) wins.set(m.winnerId, (wins.get(m.winnerId) ?? 0) + 1);
      }
      let bestId: string | null = null;
      let bestWins = -1;
      for (const [id, w] of wins.entries()) {
        if (w > bestWins) {
          bestWins = w;
          bestId = id;
        }
      }
      championId = bestId;
      status = 'completed';
    }
  } else {
    const finalMatch =
      matches.find((m) => m.bracket === 'grand-finals') ??
      matches
        .filter((m) => m.bracket === 'winners')
        .sort((a, b) => b.round - a.round)[0];
    if (finalMatch?.winnerId) {
      championId = finalMatch.winnerId;
      status = 'completed';
    }
  }

  return { ...tournament, matches, championId, status };
}

import { describe, expect, it } from 'vitest';
import {
  createInitialRating,
  updateGlicko2,
  createTournament,
  generateBracket,
  reportTournamentMatch,
  GAME_CATALOG,
} from './index.js';

describe('Shared Competitive Systems (Glicko-2, Tournaments, Catalog)', () => {
  it('updates Glicko-2 ratings accurately on wins and losses', () => {
    const p1 = createInitialRating();
    const p2 = createInitialRating();

    const p1After = updateGlicko2(p1, p2, 1);
    const p2After = updateGlicko2(p2, p1, 0);

    expect(p1After.rating).toBeGreaterThan(1500);
    expect(p2After.rating).toBeLessThan(1500);
    expect(p1After.wins).toBe(1);
    expect(p2After.losses).toBe(1);
    expect(p1After.rd).toBeLessThan(p1.rd);
  });

  it('generates and resolves a 4-player Single Elimination tournament to a champion', () => {
    let trn = createTournament('3rd Strike Friday Night', 'sfiii3n', 'single-elimination', 'ft2', 'ft3');
    trn.participants = [
      { id: 'u1', nickname: 'Daigo', seed: 1, checkedIn: true },
      { id: 'u2', nickname: 'Justin', seed: 2, checkedIn: true },
      { id: 'u3', nickname: 'Kuroda', seed: 3, checkedIn: true },
      { id: 'u4', nickname: 'Mov', seed: 4, checkedIn: true },
    ];

    trn = generateBracket(trn);
    expect(trn.status).toBe('in-progress');
    expect(trn.matches.length).toBe(3);

    trn = reportTournamentMatch(trn, 'w_r1_s0', 2, 1); // Daigo beats Mov
    trn = reportTournamentMatch(trn, 'w_r1_s1', 2, 0); // Justin beats Kuroda
    trn = reportTournamentMatch(trn, 'w_r2_s0', 3, 2); // Daigo wins Finals

    expect(trn.status).toBe('completed');
    expect(trn.championId).toBe('u1');
  });

  it('includes Street Fighter III: 3rd Strike and multi-emulator cores in catalog', () => {
    const sf3 = GAME_CATALOG.find((g) => g.id === 'sfiii3n');
    expect(sf3?.core).toBe('fbneo');
    expect(sf3?.system).toBe('cps3');
    expect(GAME_CATALOG.some((g) => g.core === 'snes9x')).toBe(true);
    expect(GAME_CATALOG.some((g) => g.core === 'genesis_plus_gx')).toBe(true);
  });
});

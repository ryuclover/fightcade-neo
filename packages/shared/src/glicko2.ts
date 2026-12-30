import type { GlickoRating, RankTier } from './types.js';

const GLICKO2_SCALE = 173.7178;
const TAU = 0.5;
const EPSILON = 0.000001;

export function createInitialRating(): GlickoRating {
  return {
    rating: 1500,
    rd: 350,
    volatility: 0.06,
    wins: 0,
    losses: 0,
    tier: ratingToTier(1500),
  };
}

export function ratingToTier(rating: number): RankTier {
  if (rating >= 1950) return 'S';
  if (rating >= 1750) return 'A';
  if (rating >= 1580) return 'B';
  if (rating >= 1420) return 'C';
  if (rating >= 1250) return 'D';
  return 'E';
}

function g(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function E(mu: number, muJ: number, phiJ: number): number {
  return 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));
}

/**
 * Full Glicko-2 single-match rating update.
 * score: 1 = win, 0.5 = draw, 0 = loss
 */
export function updateGlicko2(
  player: GlickoRating,
  opponent: GlickoRating,
  score: 0 | 0.5 | 1
): GlickoRating {
  const mu = (player.rating - 1500) / GLICKO2_SCALE;
  const phi = player.rd / GLICKO2_SCALE;
  const sigma = player.volatility;

  const muJ = (opponent.rating - 1500) / GLICKO2_SCALE;
  const phiJ = opponent.rd / GLICKO2_SCALE;

  const gPhiJ = g(phiJ);
  const eVal = E(mu, muJ, phiJ);

  const v = 1 / (gPhiJ * gPhiJ * eVal * (1 - eVal));
  const delta = v * gPhiJ * (score - eVal);

  const a = Math.log(sigma * sigma);
  const f = (x: number): number => {
    const expX = Math.exp(x);
    const d2 = delta * delta;
    const p2 = phi * phi;
    const num1 = expX * (d2 - p2 - v - expX);
    const den1 = 2 * Math.pow(p2 + v + expX, 2);
    return num1 / den1 - (x - a) / (TAU * TAU);
  };

  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }

  let fA = f(A);
  let fB = f(B);
  let iter = 0;
  while (Math.abs(B - A) > EPSILON && iter++ < 50) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA = fA / 2;
    }
    B = C;
    fB = fC;
  }

  const sigmaPrime = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + sigmaPrime * sigmaPrime);
  const phiPrime = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muPrime = mu + phiPrime * phiPrime * gPhiJ * (score - eVal);

  const nextRating = Math.round(1500 + GLICKO2_SCALE * muPrime);
  const nextRd = Math.max(30, Math.min(350, Math.round(GLICKO2_SCALE * phiPrime)));

  return {
    rating: nextRating,
    rd: nextRd,
    volatility: Number(sigmaPrime.toFixed(6)),
    wins: player.wins + (score === 1 ? 1 : 0),
    losses: player.losses + (score === 0 ? 1 : 0),
    tier: ratingToTier(nextRating),
  };
}

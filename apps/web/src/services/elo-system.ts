import type { RankTier } from '@fightcade-neo/shared';

export interface EloTierMeta {
  tier: RankTier;
  label: string;
  color: string;
  bg: string;
  border: string;
  minRating: number;
  nextRating: number | null;
}

export const ELO_TIERS: EloTierMeta[] = [
  { tier: 'E', label: 'Bronze', color: '#cd7f32', bg: 'rgba(205, 127, 50, 0.14)', border: 'rgba(205, 127, 50, 0.4)', minRating: 0, nextRating: 1150 },
  { tier: 'D', label: 'Prata', color: '#cbd5e1', bg: 'rgba(203, 213, 225, 0.12)', border: 'rgba(203, 213, 225, 0.35)', minRating: 1150, nextRating: 1350 },
  { tier: 'C', label: 'Ouro', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.42)', minRating: 1350, nextRating: 1550 },
  { tier: 'B', label: 'Platina', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.14)', border: 'rgba(56, 189, 248, 0.42)', minRating: 1550, nextRating: 1750 },
  { tier: 'A', label: 'Diamante', color: '#c084fc', bg: 'rgba(192, 132, 252, 0.14)', border: 'rgba(192, 132, 252, 0.42)', minRating: 1750, nextRating: 1950 },
  { tier: 'S', label: 'Mestre', color: '#fb7185', bg: 'rgba(225, 29, 72, 0.16)', border: 'rgba(225, 29, 72, 0.48)', minRating: 1950, nextRating: 2150 },
  { tier: 'S+', label: 'Grão-Mestre', color: '#fde047', bg: 'rgba(253, 224, 71, 0.16)', border: 'rgba(253, 224, 71, 0.5)', minRating: 2150, nextRating: null },
];

export function getEloTierMeta(rating: number): EloTierMeta {
  for (let i = ELO_TIERS.length - 1; i >= 0; i--) {
    if (rating >= ELO_TIERS[i].minRating) return ELO_TIERS[i];
  }
  return ELO_TIERS[0];
}

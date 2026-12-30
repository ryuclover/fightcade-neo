import type { GameCatalogEntry } from './types.js';

export const GAME_CATALOG: GameCatalogEntry[] = [
  {
    id: 'sfiii3n',
    romName: 'sfiii3n.zip',
    title: 'Street Fighter III: 3rd Strike',
    shortTitle: '3rd Strike',
    year: 1999,
    publisher: 'Capcom',
    system: 'cps3',
    core: 'fbneo',
    accentColor: '#f97316',
    genre: 'fighting',
    maxPlayers: 2,
    hasTrainingPlugin: true,
    description: 'Fight for the Future — CPS3 (FBNeo WASM). Suporte nativo a Training Mode++ com Hitboxes, Parry Window e Frame Data.',
  },
  {
    id: 'neofighter',
    romName: 'builtin-neofighter',
    title: 'Neo Fighter Sandbox (Built-in)',
    shortTitle: 'Neo Fighter',
    year: 2026,
    publisher: 'Fightcade Neo',
    system: 'sandbox',
    core: 'neofighter',
    accentColor: '#22d3ee',
    genre: 'fighting',
    maxPlayers: 2,
    hasTrainingPlugin: true,
    builtIn: true,
    description: 'Arena determinística 60 FPS embutida (zero ROM necessária) para testar WebRTC P2P, Rollback, Hitboxes, Dummy, Replays e Replay Takeover instantaneamente.',
  },
  {
    id: 'sfiii2n',
    romName: 'sfiii2n.zip',
    title: 'Street Fighter III: 2nd Impact',
    shortTitle: '2nd Impact',
    year: 1997,
    publisher: 'Capcom',
    system: 'cps3',
    core: 'fbneo',
    accentColor: '#fb923c',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Giant Attack — CPS3 (FBNeo WASM).',
  },
  {
    id: 'ssf2t',
    romName: 'ssf2t.zip',
    title: 'Super Street Fighter II Turbo',
    shortTitle: 'Super Turbo',
    year: 1994,
    publisher: 'Capcom',
    system: 'cps2',
    core: 'fbneo',
    accentColor: '#ef4444',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Clássico absoluto de CPS2 — velocidade, footsies e execução pura.',
  },
  {
    id: 'sfa3',
    romName: 'sfa3.zip',
    title: 'Street Fighter Alpha 3',
    shortTitle: 'Alpha 3',
    year: 1998,
    publisher: 'Capcom',
    system: 'cps2',
    core: 'fbneo',
    accentColor: '#3b82f6',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'A-ISM, V-ISM e X-ISM em CPS2 (FBNeo WASM).',
  },
  {
    id: 'mvsc',
    romName: 'mvsc.zip',
    title: 'Marvel vs. Capcom: Clash of Super Heroes',
    shortTitle: 'MvC 1',
    year: 1998,
    publisher: 'Capcom',
    system: 'cps2',
    core: 'fbneo',
    accentColor: '#eab308',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Tag-team frenético CPS2 com assistências e hyper combos.',
  },
  {
    id: 'vsav',
    romName: 'vsav.zip',
    title: 'Vampire Savior: The Lord of Vampire',
    shortTitle: 'Vampire Savior',
    year: 1997,
    publisher: 'Capcom',
    system: 'cps2',
    core: 'fbneo',
    accentColor: '#a855f7',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Darkstalkers 3 — CPS2 de ritmo ultrarrápido.',
  },
  {
    id: 'kof98',
    romName: 'kof98.zip',
    title: 'The King of Fighters \'98',
    shortTitle: 'KOF 98',
    year: 1998,
    publisher: 'SNK',
    system: 'neogeo',
    core: 'fbneo',
    requiredBios: ['neogeo.zip'],
    accentColor: '#f59e0b',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'The Slugfest — Neo Geo (requer neogeo.zip no ROM Vault).',
  },
  {
    id: 'kof2002',
    romName: 'kof2002.zip',
    title: 'The King of Fighters 2002',
    shortTitle: 'KOF 2002',
    year: 2002,
    publisher: 'SNK / Eolith',
    system: 'neogeo',
    core: 'fbneo',
    requiredBios: ['neogeo.zip'],
    accentColor: '#f43f5e',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Challenge to Ultimate Battle — Neo Geo (requer neogeo.zip).',
  },
  {
    id: 'garou',
    romName: 'garou.zip',
    title: 'Garou: Mark of the Wolves',
    shortTitle: 'Garou',
    year: 1999,
    publisher: 'SNK',
    system: 'neogeo',
    core: 'fbneo',
    requiredBios: ['neogeo.zip'],
    accentColor: '#10b981',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Just Defend e T.O.P. System — Neo Geo (requer neogeo.zip).',
  },
  {
    id: 'jojobanr1',
    romName: 'jojobanr1.zip',
    title: 'JoJo\'s Bizarre Adventure: Heritage for the Future',
    shortTitle: 'JoJo HFTF',
    year: 1999,
    publisher: 'Capcom',
    system: 'cps3',
    core: 'fbneo',
    accentColor: '#ec4899',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Stand combos em CPS3 (FBNeo WASM).',
  },
  {
    id: 'wjammers',
    romName: 'wjammers.zip',
    title: 'Windjammers / Flying Power Disc',
    shortTitle: 'Windjammers',
    year: 1994,
    publisher: 'Data East',
    system: 'neogeo',
    core: 'fbneo',
    requiredBios: ['neogeo.zip'],
    accentColor: '#06b6d4',
    genre: 'sports',
    maxPlayers: 2,
    description: 'Frisbee competitivo arcade — Neo Geo (requer neogeo.zip).',
  },
  {
    id: 'snes-sf2t',
    romName: 'sf2turbo.sfc',
    title: 'Street Fighter II Turbo (SNES)',
    shortTitle: 'SF2T SNES',
    year: 1993,
    publisher: 'Capcom',
    system: 'snes',
    core: 'snes9x',
    accentColor: '#8b5cf6',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Core Snes9x WASM carregado sob demanda (Etapa 08 Multi-Emulador).',
  },
  {
    id: 'md-umk3',
    romName: 'umk3.md',
    title: 'Ultimate Mortal Kombat 3 (Mega Drive)',
    shortTitle: 'UMK3 MD',
    year: 1996,
    publisher: 'Midway',
    system: 'megadrive',
    core: 'genesis_plus_gx',
    accentColor: '#6366f1',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Core Genesis Plus GX WASM carregado sob demanda (Etapa 08 Multi-Emulador).',
  },
  {
    id: 'dc-mvc2',
    romName: 'mvc2.chd',
    title: 'Marvel vs. Capcom 2 (Dreamcast / Naomi)',
    shortTitle: 'MvC 2',
    year: 2000,
    publisher: 'Capcom',
    system: 'dreamcast',
    core: 'flycast',
    accentColor: '#0ea5e9',
    genre: 'fighting',
    maxPlayers: 2,
    description: 'Core Flycast WASM (carregamento sob demanda — experimental no browser).',
  },
];

export function getGameById(gameId: string): GameCatalogEntry | undefined {
  return GAME_CATALOG.find((g) => g.id === gameId);
}

const ROM_ALIASES: Record<string, string> = {
  sfiii3: 'sfiii3n',
  sfiii3n: 'sfiii3n',
  sfiii3nr1: 'sfiii3n',
  sfiii3u: 'sfiii3n',
  sfiii3r1: 'sfiii3n',
  sfiii2: 'sfiii2n',
  sfiii2n: 'sfiii2n',
  ssf2t: 'ssf2t',
  ssf2xjr1: 'ssf2t',
  ssf2xj: 'ssf2t',
  sfa3: 'sfa3',
  sfa3u: 'sfa3',
  mvsc: 'mvsc',
  mvscu: 'mvsc',
  vsav: 'vsav',
  vsavu: 'vsav',
  kof98: 'kof98',
  kof98h: 'kof98',
  kof2002: 'kof2002',
  garou: 'garou',
  garouh: 'garou',
  jojoba: 'jojobanr1',
  jojoban: 'jojobanr1',
  jojobanr1: 'jojobanr1',
  wjammers: 'wjammers',
};

export interface IdentifiedRomInfo {
  matchedGame?: GameCatalogEntry;
  title: string;
  system: GameCatalogEntry['system'];
  core: GameCatalogEntry['core'];
  isBios: boolean;
}

const FUZZY_PATTERNS: { pattern: RegExp; gameId: string }[] = [
  { pattern: /3rd\s*strike|third\s*strike|sf\s*(?:iii|3)\s*[-_ ]*3/i, gameId: 'sfiii3n' },
  { pattern: /2nd\s*impact|second\s*impact|sf\s*(?:iii|3)\s*[-_ ]*2/i, gameId: 'sfiii2n' },
  { pattern: /super\s*(?:street\s*fighter\s*2|sf2)\s*turbo|super\s*turbo/i, gameId: 'ssf2t' },
  { pattern: /alpha\s*3|zero\s*3|sfa\s*3/i, gameId: 'sfa3' },
  { pattern: /marvel\s*vs\.?\s*capcom\s*2|mvc\s*2/i, gameId: 'dc-mvc2' },
  { pattern: /marvel\s*vs\.?\s*capcom|mvsc/i, gameId: 'mvsc' },
  { pattern: /vampire\s*savior|darkstalkers\s*3/i, gameId: 'vsav' },
  { pattern: /king\s*of\s*fighters.*98|kof\s*['`]?98/i, gameId: 'kof98' },
  { pattern: /king\s*of\s*fighters.*2002|kof\s*2002/i, gameId: 'kof2002' },
  { pattern: /garou|mark\s*of\s*the\s*wolves/i, gameId: 'garou' },
  { pattern: /jojo|heritage\s*for\s*the\s*future/i, gameId: 'jojobanr1' },
  { pattern: /windjammers|flying\s*power\s*disc/i, gameId: 'wjammers' },
];

export function matchGameByFileName(fileName: string): GameCatalogEntry | undefined {
  const lower = fileName.toLowerCase();
  const base = lower.replace(/\.[^.]+$/, '').trim();
  const compact = base.replace(/[^a-z0-9]/g, '');

  const aliasId = ROM_ALIASES[base] ?? ROM_ALIASES[compact];
  if (aliasId) {
    return getGameById(aliasId);
  }

  const exact = GAME_CATALOG.find(
    (g) => g.romName.toLowerCase() === lower || g.id.toLowerCase() === base
  );
  if (exact) return exact;

  for (const { pattern, gameId } of FUZZY_PATTERNS) {
    if (pattern.test(base)) {
      return getGameById(gameId);
    }
  }
  return undefined;
}

/**
 * Automatically identifies any dropped ROM or BIOS file by name, Fightcade alias, or extension.
 */
export function identifyRomFile(fileName: string): IdentifiedRomInfo {
  const lower = fileName.toLowerCase();
  const base = lower.replace(/\.[^.]+$/, '');
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';

  if (base === 'neogeo' || base === 'pgm' || base === 'skns' || lower.includes('bios')) {
    return {
      title: base === 'neogeo' ? 'Neo Geo System BIOS' : `${fileName} (BIOS)`,
      system: 'neogeo',
      core: 'fbneo',
      isBios: true,
    };
  }

  const matched = matchGameByFileName(fileName);
  if (matched) {
    return {
      matchedGame: matched,
      title: matched.title,
      system: matched.system,
      core: matched.core,
      isBios: false,
    };
  }

  const cleanTitle = base
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

  if (ext === '.sfc' || ext === '.smc') {
    return { title: cleanTitle, system: 'snes', core: 'snes9x', isBios: false };
  }
  if (ext === '.md' || ext === '.gen' || ext === '.smd' || ext === '.bin') {
    return { title: cleanTitle, system: 'megadrive', core: 'genesis_plus_gx', isBios: false };
  }
  if (ext === '.chd' || ext === '.cdi' || ext === '.gdi') {
    return { title: cleanTitle, system: 'dreamcast', core: 'flycast', isBios: false };
  }

  // Default for .zip / .7z arcade ROMs -> FBNeo
  return {
    title: `${cleanTitle} (Arcade)`,
    system: 'cps2',
    core: 'fbneo',
    isBios: false,
  };
}

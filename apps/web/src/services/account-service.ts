import type { GlickoRating } from '@fightcade-neo/shared';

export interface UserAccount {
  id: string;
  username: string;       // unique @handle
  nickname: string;       // display name
  email?: string;
  passwordHash: string;   // SHA-256 hex
  country: string;
  avatarSrc: string;
  bio: string;
  favoriteChar: string;
  createdAt: number;
  wins: number;
  losses: number;
  ratings: Record<string, GlickoRating>;
  isGuest?: boolean;
}

export interface FriendRequestItem {
  id: string;
  fromId: string;
  fromPeerId: string;
  fromNickname: string;
  fromUsername: string;
  fromCountry: string;
  fromAvatarSrc: string;
  createdAt: number;
}

export interface DirectMessageItem {
  id: string;
  fromId: string;
  toId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

const ACCOUNTS_KEY = 'fightcade-neo-accounts-v1';
const SESSION_KEY = 'fightcade-neo-profile';
const HIGHLIGHTS_KEY_PREFIX = 'fightcade-neo-highlights-';
const DM_KEY = 'fightcade-neo-dms-v1';

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return btoa(`${salt}:${password}`);
}

export function loadAllAccounts(): UserAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    return raw ? (JSON.parse(raw) as UserAccount[]) : [];
  } catch {
    return [];
  }
}

function saveAllAccounts(list: UserAccount[]): void {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota
  }
}

export function loadCurrentAccount(): UserAccount {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserAccount>;
      if (parsed.id && parsed.nickname) {
        return {
          id: parsed.id,
          username: parsed.username ?? parsed.nickname.toLowerCase().replace(/[^a-z0-9_]/g, ''),
          nickname: parsed.nickname,
          email: parsed.email,
          passwordHash: parsed.passwordHash ?? '',
          country: parsed.country ?? 'BR',
          avatarSrc: parsed.avatarSrc ?? '/assets/avatars/neo_0.svg',
          bio: parsed.bio ?? 'Jogador de arcade retro no Fightcade Neo.',
          favoriteChar: parsed.favoriteChar ?? 'Ken',
          createdAt: parsed.createdAt ?? Date.now(),
          wins: parsed.wins ?? 0,
          losses: parsed.losses ?? 0,
          ratings: parsed.ratings ?? {},
          isGuest: parsed.isGuest ?? !parsed.passwordHash,
        };
      }
    }
  } catch {
    // ignore
  }
  const suffix = Math.floor(100 + Math.random() * 900);
  const guest: UserAccount = {
    id: `u_${Math.random().toString(36).slice(2, 10)}`,
    username: `fighter_${suffix}`,
    nickname: `Fighter_${suffix}`,
    passwordHash: '',
    country: 'BR',
    avatarSrc: '/assets/avatars/neo_0.svg',
    bio: 'Jogador de arcade retro no Fightcade Neo.',
    favoriteChar: 'Ken',
    createdAt: Date.now(),
    wins: 0,
    losses: 0,
    ratings: {},
    isGuest: true,
  };
  saveCurrentAccount(guest);
  return guest;
}

export function saveCurrentAccount(account: UserAccount): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(account));
    if (!account.isGuest) {
      const all = loadAllAccounts();
      const idx = all.findIndex((a) => a.id === account.id);
      if (idx >= 0) all[idx] = account;
      else all.push(account);
      saveAllAccounts(all);
    }
  } catch {
    // ignore
  }
}

export async function registerAccount(input: {
  username: string;
  nickname: string;
  email?: string;
  password: string;
  country: string;
  avatarSrc: string;
  bio: string;
  favoriteChar: string;
  existingRatings?: Record<string, GlickoRating>;
}): Promise<{ ok: true; account: UserAccount } | { ok: false; error: string }> {
  const cleanUser = input.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (cleanUser.length < 3) {
    return { ok: false, error: 'O @usuário precisa ter pelo menos 3 caracteres (letras, números ou _).' };
  }
  if (input.password.length < 4) {
    return { ok: false, error: 'A senha precisa ter pelo menos 4 caracteres.' };
  }
  const all = loadAllAccounts();
  if (all.some((a) => a.username === cleanUser)) {
    return { ok: false, error: `O usuário @${cleanUser} já existe neste navegador. Faça login!` };
  }
  const id = `acc_${cleanUser}_${Math.random().toString(36).slice(2, 6)}`;
  const passwordHash = await hashPassword(input.password, cleanUser);
  const account: UserAccount = {
    id,
    username: cleanUser,
    nickname: input.nickname.trim() || cleanUser,
    email: input.email?.trim() || undefined,
    passwordHash,
    country: input.country || 'BR',
    avatarSrc: input.avatarSrc || '/assets/avatars/avatar_0.png',
    bio: input.bio.trim() || 'Pronto para FT5!',
    favoriteChar: input.favoriteChar.trim() || 'Ryu',
    createdAt: Date.now(),
    wins: 0,
    losses: 0,
    ratings: input.existingRatings ?? {},
    isGuest: false,
  };
  saveCurrentAccount(account);
  return { ok: true, account };
}

export async function loginAccount(
  usernameOrEmail: string,
  password: string
): Promise<{ ok: true; account: UserAccount } | { ok: false; error: string }> {
  const q = usernameOrEmail.trim().toLowerCase().replace(/^@/, '');
  const all = loadAllAccounts();
  const found = all.find(
    (a) => a.username === q || (a.email && a.email.toLowerCase() === q)
  );
  if (!found) {
    return { ok: false, error: 'Conta não encontrada. Crie uma conta nova na aba "Criar Conta".' };
  }
  const hash = await hashPassword(password, found.username);
  if (hash !== found.passwordHash) {
    return { ok: false, error: 'Senha incorreta.' };
  }
  saveCurrentAccount(found);
  return { ok: true, account: found };
}

export function logoutToGuest(): UserAccount {
  const suffix = Math.floor(100 + Math.random() * 900);
  const guest: UserAccount = {
    id: `u_${Math.random().toString(36).slice(2, 10)}`,
    username: `fighter_${suffix}`,
    nickname: `Fighter_${suffix}`,
    passwordHash: '',
    country: 'BR',
    avatarSrc: '/assets/avatars/neo_0.svg',
    bio: 'Visitante no Fightcade Neo',
    favoriteChar: 'Ken',
    createdAt: Date.now(),
    wins: 0,
    losses: 0,
    ratings: {},
    isGuest: true,
  };
  saveCurrentAccount(guest);
  return guest;
}

/**
 * Rolling gameplay highlight reel per game (up to 6 lightweight JPEG frames stored locally).
 * Used to render animated GIF-style previews on open rooms waiting to start!
 */
export function appendHighlightFrame(gameId: string, dataUrl: string): string[] {
  const key = `${HIGHLIGHTS_KEY_PREFIX}${gameId}`;
  try {
    const raw = localStorage.getItem(key);
    const list: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    const next = [...list.slice(-5), dataUrl];
    localStorage.setItem(key, JSON.stringify(next));
    return next;
  } catch {
    return [dataUrl];
  }
}

export function getHighlightFrames(gameId: string): string[] {
  const key = `${HIGHLIGHTS_KEY_PREFIX}${gameId}`;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function loadDirectMessages(): DirectMessageItem[] {
  try {
    const raw = localStorage.getItem(DM_KEY);
    return raw ? (JSON.parse(raw) as DirectMessageItem[]) : [];
  } catch {
    return [];
  }
}

export function saveDirectMessages(list: DirectMessageItem[]): void {
  try {
    localStorage.setItem(DM_KEY, JSON.stringify(list.slice(-200)));
  } catch {
    // ignore
  }
}

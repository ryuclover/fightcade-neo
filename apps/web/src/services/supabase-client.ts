import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { GlickoRating } from '@fightcade-neo/shared';
import type { DirectMessageItem, FriendRequestItem, UserAccount } from './account-service.js';
import type { SavedFriend } from '../components/HomeView.js';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const SUPABASE_URL = env.VITE_SUPABASE_URL?.trim() ?? '';
const SUPABASE_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';

export const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;

export function isSupabaseConfigured(): boolean {
  return supabase !== null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(id: string): boolean {
  return UUID_RE.test(id);
}

const DEFAULT_AVATAR = '/assets/avatars/avatar_0.png';
export function sanitizeAvatarSrc(src?: string | null): string {
  if (typeof src !== 'string') return DEFAULT_AVATAR;
  const trimmed = src.trim().slice(0, 120);
  if (/^\/assets\/avatars\/[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp)$/.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_AVATAR;
}

interface ProfileRow {
  id: string;
  username: string;
  nickname: string;
  country: string;
  avatar_src: string;
  bio: string;
  favorite_char: string;
  wins: number;
  losses: number;
  ratings: Record<string, GlickoRating> | null;
  created_at: string;
}

function rowToAccount(row: ProfileRow, email?: string): UserAccount {
  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname,
    email,
    passwordHash: 'supabase-auth',
    country: row.country,
    avatarSrc: row.avatar_src,
    bio: row.bio,
    favoriteChar: row.favorite_char,
    wins: row.wins,
    losses: row.losses,
    ratings: row.ratings ?? {},
    createdAt: Date.parse(row.created_at) || Date.now(),
    isGuest: false,
  };
}

export async function fetchCurrentSupabaseProfile(): Promise<UserAccount | null> {
  if (!supabase) return null;
  const { data: userRes, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userRes?.user) return null;

  const user = userRes.user;
  const { data: row, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (error || !row) return null;
  return rowToAccount(row as ProfileRow, user.email ?? undefined);
}

export async function signUpWithSupabase(input: {
  username: string;
  nickname: string;
  email: string;
  password: string;
  country: string;
  avatarSrc: string;
  bio: string;
  favoriteChar: string;
  existingRatings?: Record<string, GlickoRating>;
}): Promise<
  | { ok: true; account: UserAccount; needsEmailConfirm?: boolean }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: 'Supabase não configurado.' };

  const cleanUser = input.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (cleanUser.length < 3 || cleanUser.length > 24) {
    return { ok: false, error: 'O @usuário precisa ter entre 3 e 24 caracteres (letras, números ou _).' };
  }
  if (!input.email.trim() || !input.email.includes('@')) {
    return { ok: false, error: 'Informe um e-mail válido para criar sua conta na nuvem.' };
  }
  if (input.password.length < 6) {
    return { ok: false, error: 'A senha precisa ter pelo menos 6 caracteres.' };
  }

  // Check if username is already taken (public SELECT on profiles)
  const { data: taken } = await supabase
    .from('profiles')
    .select('id')
    .eq('username', cleanUser)
    .maybeSingle();
  if (taken) {
    return { ok: false, error: `O usuário @${cleanUser} já está em uso. Escolha outro!` };
  }

  const cleanNickname = (input.nickname.trim() || cleanUser).slice(0, 32);
  const cleanCountry = input.country || 'BR';
  const cleanAvatar = sanitizeAvatarSrc(input.avatarSrc);
  const cleanBio = (input.bio.trim() || 'Pronto para FT5!').slice(0, 160);
  const cleanFavChar = (input.favoriteChar.trim() || 'Ken').slice(0, 32);

  const { data: authData, error: authErr } = await supabase.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      data: {
        username: cleanUser,
        nickname: cleanNickname,
        country: cleanCountry,
        avatar_src: cleanAvatar,
        bio: cleanBio,
        favorite_char: cleanFavChar,
      },
    },
  });

  if (authErr || !authData.user) {
    return { ok: false, error: authErr?.message || 'Erro ao criar conta no Supabase.' };
  }

  const userId = authData.user.id;
  const profilePayload = {
    id: userId,
    username: cleanUser,
    nickname: cleanNickname,
    country: cleanCountry,
    avatar_src: cleanAvatar,
    bio: cleanBio,
    favorite_char: cleanFavChar,
    ratings: input.existingRatings ?? {},
  };

  // If email confirmation is required, session may be null until confirmed
  if (!authData.session) {
    return {
      ok: true,
      needsEmailConfirm: true,
      account: {
        id: userId,
        username: profilePayload.username,
        nickname: profilePayload.nickname,
        email: input.email.trim(),
        passwordHash: 'supabase-auth',
        country: profilePayload.country,
        avatarSrc: profilePayload.avatar_src,
        bio: profilePayload.bio,
        favoriteChar: profilePayload.favorite_char,
        wins: 0,
        losses: 0,
        ratings: profilePayload.ratings,
        createdAt: Date.now(),
        isGuest: false,
      },
    };
  }

  const { data: inserted, error: profErr } = await supabase
    .from('profiles')
    .insert(profilePayload)
    .select('*')
    .single();

  if (profErr || !inserted) {
    return { ok: false, error: profErr?.message || 'Conta criada, mas falhou ao salvar o perfil.' };
  }

  return { ok: true, account: rowToAccount(inserted as ProfileRow, input.email.trim()) };
}

export async function signInWithSupabase(
  email: string,
  password: string
): Promise<{ ok: true; account: UserAccount } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: 'Supabase não configurado.' };
  if (!email.trim().includes('@')) {
    return { ok: false, error: 'Use seu e-mail cadastrado para fazer login na nuvem.' };
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error || !data.user) {
    return { ok: false, error: error?.message || 'E-mail ou senha inválidos.' };
  }

  const { data: existing } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', data.user.id)
    .maybeSingle();

  if (existing) {
    return { ok: true, account: rowToAccount(existing as ProfileRow, data.user.email ?? undefined) };
  }

  // First login right after email confirmation — restore chosen metadata from signUp
  const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
  const metaUser = typeof meta.username === 'string'
    ? meta.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24)
    : '';
  const baseUser = (data.user.email?.split('@')[0] ?? 'fighter')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 18);
  const username =
    metaUser.length >= 3
      ? metaUser
      : `${baseUser.length >= 3 ? baseUser : 'fighter'}_${Math.floor(100 + Math.random() * 900)}`;
  const { data: created, error: createErr } = await supabase
    .from('profiles')
    .insert({
      id: data.user.id,
      username,
      nickname: typeof meta.nickname === 'string' && meta.nickname.trim() ? meta.nickname.trim().slice(0, 32) : baseUser || username,
      country: typeof meta.country === 'string' && meta.country.trim() ? meta.country.trim().slice(0, 8) : 'BR',
      avatar_src: sanitizeAvatarSrc(typeof meta.avatar_src === 'string' ? meta.avatar_src : null),
      bio: typeof meta.bio === 'string' && meta.bio.trim() ? meta.bio.trim().slice(0, 160) : 'Pronto para FT5!',
      favorite_char: typeof meta.favorite_char === 'string' && meta.favorite_char.trim() ? meta.favorite_char.trim().slice(0, 32) : 'Ken',
    })
    .select('*')
    .single();

  if (createErr || !created) {
    return { ok: false, error: createErr?.message || 'Erro ao inicializar perfil.' };
  }
  return { ok: true, account: rowToAccount(created as ProfileRow, data.user.email ?? undefined) };
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function updateSupabaseProfile(account: UserAccount): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || account.isGuest || !isUuid(account.id)) return { ok: false };
  const { error } = await supabase
    .from('profiles')
    .update({
      nickname: account.nickname.slice(0, 32),
      country: account.country.slice(0, 4),
      avatar_src: sanitizeAvatarSrc(account.avatarSrc),
      bio: account.bio.slice(0, 160),
      favorite_char: account.favoriteChar.slice(0, 32),
    })
    .eq('id', account.id);
  if (error) {
    console.warn('[supabase] Falha ao atualizar perfil:', error.message);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function fetchCloudSocialState(userId: string): Promise<{
  friends: SavedFriend[];
  friendRequests: FriendRequestItem[];
  directMessages: DirectMessageItem[];
} | null> {
  if (!supabase || !isUuid(userId)) return null;

  const [fsRes, dmRes] = await Promise.all([
    supabase
      .from('friendships')
      .select('id, requester_id, addressee_id, status, created_at')
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`),
    supabase
      .from('direct_messages')
      .select('id, sender_id, recipient_id, body, created_at')
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .order('created_at', { ascending: true })
      .limit(150),
  ]);

  const rows = (fsRes.data ?? []) as Array<{
    id: string;
    requester_id: string;
    addressee_id: string;
    status: 'pending' | 'accepted';
    created_at: string;
  }>;

  const otherIds = new Set<string>();
  for (const r of rows) {
    otherIds.add(r.requester_id === userId ? r.addressee_id : r.requester_id);
  }
  const dmRows = (dmRes.data ?? []) as Array<{
    id: string;
    sender_id: string;
    recipient_id: string;
    body: string;
    created_at: string;
  }>;
  for (const m of dmRows) {
    otherIds.add(m.sender_id);
    otherIds.add(m.recipient_id);
  }

  const profileMap = new Map<string, ProfileRow>();
  if (otherIds.size > 0) {
    const { data: profs } = await supabase
      .from('profiles')
      .select('*')
      .in('id', Array.from(otherIds));
    for (const p of (profs ?? []) as ProfileRow[]) {
      profileMap.set(p.id, p);
    }
  }

  const friends: SavedFriend[] = [];
  const friendRequests: FriendRequestItem[] = [];

  for (const r of rows) {
    const otherId = r.requester_id === userId ? r.addressee_id : r.requester_id;
    const p = profileMap.get(otherId);
    if (!p) continue;
    if (r.status === 'accepted') {
      friends.push({
        id: p.id,
        username: p.username,
        nickname: p.nickname,
        country: p.country,
        avatarSrc: p.avatar_src,
        addedAt: Date.parse(r.created_at) || Date.now(),
      });
    } else if (r.status === 'pending' && r.addressee_id === userId) {
      friendRequests.push({
        id: r.id,
        fromId: p.id,
        fromPeerId: '',
        fromUsername: p.username,
        fromNickname: p.nickname,
        fromCountry: p.country,
        fromAvatarSrc: p.avatar_src,
        createdAt: Date.parse(r.created_at) || Date.now(),
      });
    }
  }

  const directMessages: DirectMessageItem[] = dmRows.map((m) => ({
    id: m.id,
    fromId: m.sender_id,
    toId: m.recipient_id,
    senderName: profileMap.get(m.sender_id)?.nickname ?? 'Jogador',
    text: m.body,
    timestamp: Date.parse(m.created_at) || Date.now(),
  }));

  return { friends, friendRequests, directMessages };
}

export async function sendCloudFriendRequest(requesterId: string, addresseeId: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !isUuid(requesterId) || !isUuid(addresseeId)) return { ok: false };
  const { error } = await supabase.from('friendships').insert({
    requester_id: requesterId,
    addressee_id: addresseeId,
    status: 'pending',
  });
  if (error) {
    console.warn('[supabase] Falha ao enviar pedido de amizade:', error.message);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function acceptCloudFriendRequest(requesterId: string, addresseeId: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !isUuid(requesterId) || !isUuid(addresseeId)) return { ok: false };
  const { error } = await supabase
    .from('friendships')
    .update({ status: 'accepted' })
    .eq('requester_id', requesterId)
    .eq('addressee_id', addresseeId)
    .eq('status', 'pending');
  if (error) {
    console.warn('[supabase] Falha ao aceitar amizade:', error.message);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function deleteCloudFriendship(userId: string, otherId: string): Promise<void> {
  if (!supabase || !isUuid(userId) || !isUuid(otherId)) return;
  await supabase
    .from('friendships')
    .delete()
    .or(
      `and(requester_id.eq.${userId},addressee_id.eq.${otherId}),and(requester_id.eq.${otherId},addressee_id.eq.${userId})`
    );
}

export async function sendCloudDirectMessage(
  senderId: string,
  recipientId: string,
  body: string
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !isUuid(senderId) || !isUuid(recipientId) || !body.trim()) return { ok: false };
  const { error } = await supabase.from('direct_messages').insert({
    sender_id: senderId,
    recipient_id: recipientId,
    body: body.trim().slice(0, 400),
  });
  if (error) {
    console.warn('[supabase] Falha ao enviar DM:', error.message);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export interface RankedSubmissionResponse {
  status: 'pending_opponent' | 'applied' | 'already_applied' | 'disputed';
  message?: string;
  winnerId?: string;
  p1Rating?: { rating: number; rd: number; volatility: number };
  p2Rating?: { rating: number; rd: number; volatility: number };
}

/**
 * Submits a signed match vote to the server-authoritative `ranked-result` Edge Function.
 * ELO/Glicko-2 is only applied in Postgres when BOTH P1 and P2 confirm the same winner.
 */
export async function submitRankedResultCloud(payload: {
  roomCode: string;
  gameId: string;
  p1Id: string;
  p2Id: string;
  winnerId: string;
}): Promise<{ ok: true; data: RankedSubmissionResponse } | { ok: false; error: string }> {
  if (!supabase || !isUuid(payload.p1Id) || !isUuid(payload.p2Id) || !isUuid(payload.winnerId)) {
    return { ok: false, error: 'Contas verificadas necessárias para Ranked na nuvem.' };
  }
  const { data, error } = await supabase.functions.invoke<RankedSubmissionResponse>('ranked-result', {
    body: payload,
  });
  if (error || !data) {
    const msg = error?.message || 'Erro ao enviar resultado Ranked ao servidor.';
    console.warn('[supabase] ranked-result:', msg);
    return { ok: false, error: msg };
  }
  return { ok: true, data };
}

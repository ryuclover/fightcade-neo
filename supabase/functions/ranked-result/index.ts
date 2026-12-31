import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';

interface GlickoRating {
  rating: number;
  rd: number;
  volatility: number;
}

const DEFAULT_RATING: GlickoRating = { rating: 1500, rd: 350, volatility: 0.06 };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResp(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function updateGlickoPair(
  a: GlickoRating,
  b: GlickoRating,
  aWon: boolean
): { nextA: GlickoRating; nextB: GlickoRating } {
  const q = Math.log(10) / 400;
  const g = (rd: number) => 1 / Math.sqrt(1 + (3 * q * q * rd * rd) / (Math.PI * Math.PI));
  const expected = (r1: number, r2: number, rd2: number) =>
    1 / (1 + Math.pow(10, (-g(rd2) * (r1 - r2)) / 400));

  const step = (self: GlickoRating, opp: GlickoRating, score: number): GlickoRating => {
    const gOpp = g(opp.rd);
    const e = expected(self.rating, opp.rating, opp.rd);
    const d2 = 1 / (q * q * gOpp * gOpp * e * (1 - e));
    const denom = 1 / (self.rd * self.rd) + 1 / d2;
    const nextRating = Math.round(self.rating + (q / denom) * gOpp * (score - e));
    const nextRd = Math.max(45, Math.min(350, Math.round(Math.sqrt(1 / denom))));
    return {
      rating: Math.max(100, Math.min(3500, nextRating)),
      rd: nextRd,
      volatility: self.volatility ?? 0.06,
    };
  };

  return {
    nextA: step(a, b, aWon ? 1 : 0),
    nextB: step(b, a, aWon ? 0 : 1),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResp(405, { error: 'Method not allowed' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!authHeader.startsWith('Bearer ')) {
    return jsonResp(401, { error: 'Missing bearer token' });
  }

  // Verify caller JWT using user-scoped client
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return jsonResp(401, { error: 'Invalid session' });
  }
  const callerId = userData.user.id;

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResp(400, { error: 'Invalid JSON body' });
  }

  const roomCode = String(payload.roomCode ?? '').trim().toUpperCase().slice(0, 24);
  const gameId = String(payload.gameId ?? '').trim().toLowerCase().slice(0, 32);
  const p1Id = String(payload.p1Id ?? '').trim();
  const p2Id = String(payload.p2Id ?? '').trim();
  const winnerId = String(payload.winnerId ?? '').trim();

  if (
    roomCode.length < 2 ||
    gameId.length < 1 ||
    !UUID_RE.test(p1Id) ||
    !UUID_RE.test(p2Id) ||
    p1Id === p2Id ||
    (winnerId !== p1Id && winnerId !== p2Id)
  ) {
    return jsonResp(400, { error: 'Invalid match parameters' });
  }

  if (callerId !== p1Id && callerId !== p2Id) {
    return jsonResp(403, { error: 'Only match participants can submit a result' });
  }

  const admin = createClient(supabaseUrl, serviceKey);

  // Upsert / load existing match vote record
  const { data: existing } = await admin
    .from('ranked_matches')
    .select('*')
    .eq('room_code', roomCode)
    .eq('game_id', gameId)
    .eq('p1_id', p1Id)
    .eq('p2_id', p2Id)
    .maybeSingle();

  if (existing?.applied) {
    return jsonResp(200, { status: 'already_applied', winnerId: existing.winner_id });
  }

  const voteField = callerId === p1Id ? 'p1_vote_winner' : 'p2_vote_winner';
  let matchRow = existing;

  if (!matchRow) {
    const { data: inserted, error: insErr } = await admin
      .from('ranked_matches')
      .insert({
        room_code: roomCode,
        game_id: gameId,
        p1_id: p1Id,
        p2_id: p2Id,
        [voteField]: winnerId,
      })
      .select('*')
      .single();
    if (insErr || !inserted) {
      return jsonResp(500, { error: 'Failed to record vote' });
    }
    matchRow = inserted;
  } else {
    const { data: updated, error: updErr } = await admin
      .from('ranked_matches')
      .update({ [voteField]: winnerId })
      .eq('id', matchRow.id)
      .eq('applied', false)
      .select('*')
      .single();
    if (updErr || !updated) {
      return jsonResp(409, { error: 'Match already finalized' });
    }
    matchRow = updated;
  }

  if (!matchRow.p1_vote_winner || !matchRow.p2_vote_winner) {
    return jsonResp(200, {
      status: 'pending_opponent',
      message: 'Voto registrado. Aguardando confirmação do oponente.',
    });
  }

  if (matchRow.p1_vote_winner !== matchRow.p2_vote_winner) {
    return jsonResp(200, {
      status: 'disputed',
      message: 'Divergência entre P1 e P2 — nenhum ELO foi alterado.',
    });
  }

  // Mutual confirmation achieved! Atomically claim `applied = true` to prevent double-apply
  const finalWinnerId = matchRow.p1_vote_winner as string;
  const { data: claimed } = await admin
    .from('ranked_matches')
    .update({ applied: true, winner_id: finalWinnerId })
    .eq('id', matchRow.id)
    .eq('applied', false)
    .select('id')
    .maybeSingle();

  if (!claimed) {
    return jsonResp(200, { status: 'already_applied', winnerId: finalWinnerId });
  }

  // Load both profiles and compute authoritative Glicko-2 on server
  const { data: profs, error: profErr } = await admin
    .from('profiles')
    .select('id, ratings, wins, losses')
    .in('id', [p1Id, p2Id]);

  if (profErr || !profs || profs.length !== 2) {
    return jsonResp(500, { error: 'Could not load player profiles' });
  }

  const p1Prof = profs.find((p) => p.id === p1Id)!;
  const p2Prof = profs.find((p) => p.id === p2Id)!;

  const p1Ratings = (p1Prof.ratings ?? {}) as Record<string, GlickoRating>;
  const p2Ratings = (p2Prof.ratings ?? {}) as Record<string, GlickoRating>;
  const p1Won = finalWinnerId === p1Id;

  const { nextA, nextB } = updateGlickoPair(
    p1Ratings[gameId] ?? DEFAULT_RATING,
    p2Ratings[gameId] ?? DEFAULT_RATING,
    p1Won
  );

  await Promise.all([
    admin
      .from('profiles')
      .update({
        ratings: { ...p1Ratings, [gameId]: nextA },
        wins: Number(p1Prof.wins ?? 0) + (p1Won ? 1 : 0),
        losses: Number(p1Prof.losses ?? 0) + (p1Won ? 0 : 1),
      })
      .eq('id', p1Id),
    admin
      .from('profiles')
      .update({
        ratings: { ...p2Ratings, [gameId]: nextB },
        wins: Number(p2Prof.wins ?? 0) + (p1Won ? 0 : 1),
        losses: Number(p2Prof.losses ?? 0) + (p1Won ? 1 : 0),
      })
      .eq('id', p2Id),
  ]);

  return jsonResp(200, {
    status: 'applied',
    winnerId: finalWinnerId,
    p1Rating: nextA,
    p2Rating: nextB,
  });
});

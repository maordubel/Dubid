/**
 * ⚠ נוצר אוטומטית — אל תערכו כאן.
 *
 * נבנה על ידי scripts/bundle-edge.mjs מתוך:
 *   ecosystem/feed/season.ts
 *   supabase/functions/dubid-season-stats/_src/handler.ts
 *
 * ★ קובץ אחד בכוונה. פריסה דרך ה-Dashboard היא הדבקה אחת:
 *   Edge Functions → dubid-season-stats → index.ts → להחליף הכל.
 *   עורך ה-Dashboard לא יוצר תיקיות, וכל קובץ נוסף הוא עוד
 *   נקודת כשל שקטה. כבר היו שלוש.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/* ── ecosystem/feed/season.ts ──────────────────────── */

// ecosystem/feed — byte-identical in every repo of the universe; owned by the contract; no provider field name outside its adapter file
/**
 * ecosystem/feed/season.ts — what a player did this season, in one competition (365scores).
 *
 * One request carries 20 players. The answer is large (about 40KB a player), so it is reduced here
 * to one short row per player and never stored raw.
 */
export interface SeasonRow {
  athlete: string;
  /** matches played in / matches his team had to play */
  apps: number;
  teamGames: number;
  minutes: number | null;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
  cleanSheets: number | null;
  rating: number | null;
}

export const SEASON_BATCH = 20;

const first = (raw: unknown): number | null => {
  const m = String(raw ?? '').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};

/** null = the provider has no season line for him here. That is "unknown", never "zero". */
export function mapSeason(athlete: any, competitionId: number): SeasonRow | null {
  const block = (athlete?.highlightStats ?? []).find((h: any) => Number(h?.competitionId) === competitionId);
  const stats = new Map<string, unknown>((block?.stats ?? []).map((s: any) => [String(s?.name ?? ''), s?.value]));
  const share = String(stats.get('Appearances') ?? '').match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!athlete?.id || !share || Number(share[2]) === 0) return null;
  return {
    athlete: String(athlete.id),
    apps: Number(share[1]),
    teamGames: Number(share[2]),
    minutes: first(stats.get('Minutes Played')),
    goals: first(stats.get('Goals')) ?? 0,
    assists: first(stats.get('Assists')) ?? 0,
    yellow: first(stats.get('Yellow Cards')) ?? 0,
    red: first(stats.get('Red Cards')) ?? 0,
    cleanSheets: first(stats.get('Clean Sheets')),
    rating: first(stats.get('Rating')),
  };
}

export async function fetchSeason(http: (url: string) => Promise<any>, athleteIds: string[], competitionId: number): Promise<SeasonRow[]> {
  const out: SeasonRow[] = [];
  for (let i = 0; i < athleteIds.length; i += SEASON_BATCH) {
    const ids = athleteIds.slice(i, i + SEASON_BATCH).join(',');
    const j: any = await http(`https://webws.365scores.com/web/athletes/?appTypeId=5&langId=1&fullDetails=true&athletes=${ids}`);
    for (const a of j?.athletes ?? []) {
      const row = mapSeason(a, competitionId);
      if (row) out.push(row);
    }
  }
  return out;
}

/* ── supabase/functions/dubid-season-stats/_src/handler.ts ──────────────────────── */

/**
 * supabase/functions/dubid-season-stats — the season line of every player in one league.
 *
 *   POST { "league": "EN_PL" }   header x-ingest-token
 *
 * Called by game.squads_tick (db/74) once a week per league. Reads the provider through
 * ecosystem/feed, writes one short row per player with game.season_stats_apply. It sets no price:
 * prices are the database's decision (game.reprice_from_stats).
 */

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function getJson(url: string): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json' } });
      if (res.ok) return await res.json();
      /* a refusal is an answer: no second try */
      if (res.status === 403 || res.status === 429) throw Object.assign(new Error(`HTTP ${res.status}`), { final: true });
      throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      if ((e as any)?.final || attempt >= 1) throw e;
      await new Promise((r) => setTimeout(r, 800));
    }
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  const expected = Deno.env.get('INGEST_TOKEN');
  if (!expected || req.headers.get('x-ingest-token') !== expected) return reply({ error: 'forbidden' }, 403);

  const { league } = await req.json().catch(() => ({} as any));
  if (typeof league !== 'string') return reply({ error: 'league' }, 400);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { db: { schema: 'game' }, auth: { persistSession: false } });

  const { data: t, error } = await db.rpc('season_stats_targets', { p_league: league });
  if (error || !t?.competition) return reply({ ok: false, error: error?.message ?? 'no such league' }, 500);

  const ids = t.athletes as string[];
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += SEASON_BATCH) batches.push(ids.slice(i, i + SEASON_BATCH));
  const rows: SeasonRow[] = [];
  let failed = 0;
  await Promise.all([0, 1, 2].map(async () => {
    for (let b = batches.shift(); b; b = batches.shift()) {
      try { rows.push(...await fetchSeason(getJson, b, Number(t.competition))); } catch { failed++; }
    }
  }));

  /* a partial read would rank half a league against itself */
  if (failed > 0 || rows.length < ids.length / 2) return reply({ ok: false, asked: ids.length, read: rows.length, failed }, 502);
  const { data, error: e2 } = await db.rpc('season_stats_apply', { p_league: league, p_rows: rows });
  if (e2) return reply({ ok: false, error: e2.message }, 500);
  return reply({ ...data, asked: ids.length });
});

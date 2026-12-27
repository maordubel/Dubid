/**
 * supabase/functions/dubid-season-stats — the season line of every player in one league.
 *
 *   POST { "league": "EN_PL" }   header x-ingest-token
 *
 * Called by game.squads_tick (db/74) once a week per league. Reads the provider through
 * ecosystem/feed, writes one short row per player with game.season_stats_apply. It sets no price:
 * prices are the database's decision (game.reprice_from_stats).
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SEASON_BATCH, fetchSeason, type SeasonRow } from '../../../../ecosystem/feed/season.ts';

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

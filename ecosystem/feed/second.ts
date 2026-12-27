// ecosystem/feed — byte-identical in every repo of the universe; owned by the contract; no provider field name outside its adapter file
/**
 * ecosystem/feed/second.ts — the second opinion.
 *
 * The primary source (365scores) can fall over, and it can be quietly wrong: until 27.12.2026 its
 * half-time payload was read as a final result and nobody noticed for two months. Three free,
 * independent sources that need no key now vote on every finished match:
 *
 *   fifa       api.fifa.com calendar      all our leagues and cups; also line-ups, goals, assists, cards
 *   livescore  prod-public-api.livescore  all our leagues and cups
 *   espn       site.api.espn.com          England, Spain, Greece, UEFA (not Israel)
 *
 * Rules: a source votes only when it says, in its own final status, that regular time is over.
 * A source that is late abstains; it does not disagree. Two equal votes are a result.
 */
import type { Http, PlayerStat, Position, TeamRef } from './types.ts';
import { concededWhileOn, minutesFromWindow, num, toShirt, type OnPitch } from './derive.ts';
import { map365Status } from './scores365.ts';

export type SecondSource = 'fifa' | 'livescore' | 'espn' | 'scores365';

export interface Vote {
  source: SecondSource;
  /** whatever the source needs to be asked about this match again */
  ref: string;
  home: string;
  away: string;
  homeId: string;
  awayId: string;
  kickoff: number;
  final: boolean;
  hg: number | null;
  ag: number | null;
}

/** A match one of the games wants confirmed. `ref` is its 365scores game id. */
export interface Watched { ref: string; home: string; away: string; kickoff: string }

const goalsOf = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/* ── fifa ─────────────────────────────────────────────────────────── */
export const fifaDayUrl = (day: string) => {
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10);
  return `https://api.fifa.com/api/v3/calendar/matches?from=${day}T00:00:00Z&to=${next}T00:00:00Z&language=en&count=500`;
};
export const fifaMatchUrl = (ref: string) => `https://api.fifa.com/api/v3/live/football/${ref}?language=en`;
const fifaName = (t: any) => String(t?.TeamName?.[0]?.Description ?? t?.ShortClubName ?? '');

export function fifaVotes(payload: any): Vote[] {
  const out: Vote[] = [];
  for (const m of payload?.Results ?? []) {
    const kickoff = Date.parse(m?.Date ?? '');
    if (!m?.Home || !m?.Away || !Number.isFinite(kickoff)) continue;
    const hg = goalsOf(m.HomeTeamScore), ag = goalsOf(m.AwayTeamScore);
    out.push({
      source: 'fifa', ref: [m.IdCompetition, m.IdSeason, m.IdStage, m.IdMatch].join('/'),
      home: fifaName(m.Home), away: fifaName(m.Away),
      homeId: String(m.Home.IdTeam ?? ''), awayId: String(m.Away.IdTeam ?? ''), kickoff,
      /* status 0 = played, result type 1 = decided in regular time */
      final: m.MatchStatus === 0 && m.ResultType === 1 && hg !== null && ag !== null, hg, ag,
    });
  }
  return out;
}

/* ── livescore ────────────────────────────────────────────────────── */
export const livescoreDayUrl = (day: string) =>
  `https://prod-public-api.livescore.com/v1/api/app/date/soccer/${day.replaceAll('-', '')}/0?locale=en`;

export function livescoreVotes(payload: any): Vote[] {
  const out: Vote[] = [];
  for (const stage of payload?.Stages ?? []) {
    for (const e of stage?.Events ?? []) {
      const s = String(e?.Esd ?? '');
      const h = e?.T1?.[0], a = e?.T2?.[0];
      if (!/^\d{14}$/.test(s) || !h || !a) continue;
      const kickoff = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12));
      const hg = goalsOf(e.Tr1), ag = goalsOf(e.Tr2);
      out.push({
        source: 'livescore', ref: String(e.Eid), home: String(h.Nm ?? ''), away: String(a.Nm ?? ''),
        homeId: String(h.ID ?? ''), awayId: String(a.ID ?? ''), kickoff,
        final: e.Eps === 'FT' && hg !== null && ag !== null, hg, ag,
      });
    }
  }
  return out;
}

/* ── espn ─────────────────────────────────────────────────────────── */
export const espnDayUrl = (day: string) =>
  `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${day.replaceAll('-', '')}&limit=400`;

export function espnVotes(payload: any): Vote[] {
  const out: Vote[] = [];
  for (const e of payload?.events ?? []) {
    const c = e?.competitions?.[0];
    const h = c?.competitors?.find((x: any) => x?.homeAway === 'home');
    const a = c?.competitors?.find((x: any) => x?.homeAway === 'away');
    const kickoff = Date.parse(e?.date ?? '');
    if (!h || !a || !Number.isFinite(kickoff)) continue;
    const hg = goalsOf(h.score), ag = goalsOf(a.score);
    out.push({
      source: 'espn', ref: String(e.id), home: String(h.team?.displayName ?? ''), away: String(a.team?.displayName ?? ''),
      homeId: String(h.team?.id ?? ''), awayId: String(a.team?.id ?? ''), kickoff,
      final: e?.status?.type?.name === 'STATUS_FULL_TIME' && hg !== null && ag !== null, hg, ag,
    });
  }
  return out;
}

/* ── which of their matches is ours ───────────────────────────────── */
const DROP = new Set(['fc', 'afc', 'cf', 'sc', 'ac', 'as', 'cd', 'ud', 'rc', 'rcd', 'ca', 'fk', 'the', 'and', 'of', 'club', 'de', 'f', 'c', '1908']);
const tokens = (s: string) => {
  const all = s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const kept = all.filter((t) => !DROP.has(t));
  return new Set(kept.length ? kept : all);
};
/** share of the shorter name found in the other; a five-letter stem counts (Olympiacos / Olympiakos) */
function likeness(a: string, b: string): number {
  const x = tokens(a), y = tokens(b);
  if (!x.size || !y.size) return 0;
  const [s, l] = x.size <= y.size ? [x, y] : [y, x];
  let n = 0;
  for (const t of s) {
    if (l.has(t) || (t.length >= 5 && [...l].some((u) => u.length >= 5 && u.slice(0, 5) === t.slice(0, 5)))) n += 1;
  }
  return n / s.size;
}

/**
 * Same kick-off (20 minutes of tolerance) and the names agree: one side in full and more of the
 * other than any rival candidate. Not sure means no vote.
 */
export function findVote(w: Watched, votes: Vote[]): Vote | null {
  const at = Date.parse(w.kickoff);
  const ranked = votes
    .filter((v) => Math.abs(v.kickoff - at) <= 20 * 60e3)
    .map((v) => {
      const h = likeness(w.home, v.home), a = likeness(w.away, v.away);
      return { v, sum: h + a, top: Math.max(h, a) };
    })
    .filter((r) => r.top >= 0.99)
    .sort((p, q) => q.sum - p.sum);
  if (!ranked.length) return null;
  if (ranked[0]!.sum >= 1.3) return ranked.length === 1 || ranked[0]!.sum - ranked[1]!.sum >= 0.2 ? ranked[0]!.v : null;
  return ranked.length === 1 ? ranked[0]!.v : null;
}

/* ── the primary, re-read in its light form (3 KB), so it votes too ── */
export const s365LightUrl = (ref: string) =>
  `https://webws.365scores.com/web/games/?appTypeId=5&langId=1&timezoneName=UTC&games=${encodeURIComponent(ref)}`;

export function s365Vote(payload: any, ref: string): Vote | null {
  const g = (payload?.games ?? []).find((x: any) => String(x?.id) === ref);
  if (!g?.homeCompetitor || !g?.awayCompetitor) return null;
  const hg = goalsOf(g.homeCompetitor.score), ag = goalsOf(g.awayCompetitor.score);
  return {
    source: 'scores365', ref, home: String(g.homeCompetitor.name ?? ''), away: String(g.awayCompetitor.name ?? ''),
    homeId: String(g.homeCompetitor.id ?? ''), awayId: String(g.awayCompetitor.id ?? ''),
    kickoff: Date.parse(g.startTime ?? ''),
    final: map365Status(g) === 'finished' && hg !== null && ag !== null, hg, ag,
  };
}

/** Fetch only the days that are needed; a source that fails simply does not vote. */
export async function collectVotes(http: Http, watched: Watched[]): Promise<{
  votes: Array<{ watch: Watched; vote: Vote }>; down: string[];
}> {
  const days = [...new Set(watched.map((w) => new Date(w.kickoff).toISOString().slice(0, 10)))];
  const down: string[] = [];
  const out: Array<{ watch: Watched; vote: Vote }> = [];
  const sources: Array<[SecondSource, (d: string) => string, (p: any) => Vote[]]> = [
    ['fifa', fifaDayUrl, fifaVotes], ['livescore', livescoreDayUrl, livescoreVotes], ['espn', espnDayUrl, espnVotes],
  ];
  for (const w of watched) {
    try {
      const vote = s365Vote(await http(s365LightUrl(w.ref)), w.ref);
      if (vote) out.push({ watch: w, vote });
    } catch (err) { down.push(`scores365 ${w.ref}: ${String(err).slice(0, 80)}`); }
  }
  await Promise.all(sources.map(async ([name, url, parse]) => {
    for (const day of days) {
      try {
        const all = parse(await http(url(day)));
        for (const w of watched) {
          if (new Date(w.kickoff).toISOString().slice(0, 10) !== day) continue;
          const vote = findVote(w, all);
          if (vote) out.push({ watch: w, vote });
        }
      } catch (err) { down.push(`${name} ${day}: ${String(err).slice(0, 80)}`); }
    }
  }));
  return { votes: out, down };
}

/* ── line-ups and player rows, when the primary has none ──────────── */
const FIFA_POS: Record<number, Position> = { 0: 'GK', 1: 'DEF', 2: 'MID', 3: 'FWD' };
const fifaMinute = (v: unknown) => num(parseInt(String(v ?? ''), 10));

/**
 * One finished match → the canonical player rows. Shirt numbers are the bridge to our squads.
 * Returns null unless both team sheets are complete and the listed goals add up to the score:
 * a fallback that is not sure must not write.
 */
export function fifaPlayerStats(live: any, matchProviderId: string, home: TeamRef, away: TeamRef): PlayerStat[] | null {
  const H = live?.HomeTeam, A = live?.AwayTeam;
  if (!H || !A || live.MatchStatus !== 0) return null;
  const sheet = (t: any) => (t.Players ?? []).filter((p: any) => p?.Status === 1).length === 11;
  if (!sheet(H) || !sheet(A)) return null;
  if ((H.Goals ?? []).length !== H.Score || (A.Goals ?? []).length !== A.Score) return null;

  const out: PlayerStat[] = [];
  for (const [t, o, team] of [[H, A, home], [A, H, away]] as const) {
    const on = new Map<string, number>(), off = new Map<string, number>();
    for (const s of t.Substitutions ?? []) {
      if (s?.IdPlayerOn) on.set(s.IdPlayerOn, fifaMinute(s.Minute));
      if (s?.IdPlayerOff) off.set(s.IdPlayerOff, fifaMinute(s.Minute));
    }
    const count = (list: any[], pred: (x: any) => boolean) => (list ?? []).filter(pred).length;
    const conceded = (o.Goals ?? []).map((g: any) => fifaMinute(g.Minute));
    for (const p of t.Players ?? []) {
      const id = String(p?.IdPlayer ?? '');
      const started = p?.Status === 1;
      if (!id || (!started && !on.has(id))) continue;
      /* card 1 = yellow, 2 = straight red, 3 = second yellow (the first one is listed on its own) */
      const red = (t.Bookings ?? []).find((b: any) => b?.IdPlayer === id && b.Card !== 1);
      const ends = [off.get(id), red ? fifaMinute(red.Minute) : undefined].filter((x): x is number => x !== undefined);
      const window: OnPitch = { from: started ? 0 : on.get(id)!, to: ends.length ? Math.min(...ends) : null };
      const minutes = Math.max(1, minutesFromWindow(window));
      out.push({
        matchProviderId, team,
        player: {
          id, nameEn: p.PlayerName?.[0]?.Description ?? null, nameHe: null,
          shirt: toShirt(p.ShirtNumber), position: FIFA_POS[p.Position] ?? null,
        },
        minutes, started,
        /* goal 1 = penalty, 2 = goal, 3 = own goal, listed under the side that gained it */
        goals: count(t.Goals, (g) => g.IdPlayer === id && g.Type !== 3),
        assists: count(t.Goals, (g) => g.IdAssistPlayer === id),
        ownGoals: count(o.Goals, (g) => g.IdPlayer === id && g.Type === 3),
        yellowCards: count(t.Bookings, (b) => b.IdPlayer === id && b.Card === 1),
        redCards: red ? 1 : 0,
        saves: 0, penaltiesSaved: 0, penaltiesMissed: 0,
        goalsConceded: concededWhileOn(window, conceded),
        extra: { source: 'fifa' },
      });
    }
  }
  return out;
}

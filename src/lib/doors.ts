/**
 * lib/doors.ts — מה פתוח עכשיו באפליקציות האחיות (contract v13, `shared.doors`).
 *
 * ★ קישור מבטיח רק מה שהשרת אמר שפתוח, ורק עד `until`. אין תשובה = אין הבטחה.
 * ★ קריאה אחת לחמש דקות לכל היותר, משותפת לכל המסכים בלשונית.
 */
import { useEffect, useState } from 'react';
import { doors as fetchDoors, openDoors, type DoorMatch, type Doors, type SharedClient } from '../../ecosystem/sdk.ts';
import { supabase } from './supabase.ts';
import { TEAMS } from '../data/squads.ts';

const KEY = 'ui.doors.v1';
const TTL = 5 * 60_000;
let cached: { t: number; d: Doors } | null = null;
let flight: Promise<Doors | null> | null = null;

function fromTab(): typeof cached {
  if (cached) return cached;
  try { cached = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); } catch { cached = null; }
  return cached;
}

export async function loadDoors(now = Date.now()): Promise<Doors | null> {
  const c = fromTab();
  if (c && now - c.t < TTL) return c.d;
  flight ??= fetchDoors(supabase as unknown as SharedClient).then((r) => {
    if (!r.ok || !Array.isArray(r.matches) || !Array.isArray(r.clubs) || !Array.isArray(r.rounds)) return null;
    cached = { t: Date.now(), d: { at: r.at, rounds: r.rounds, matches: r.matches, clubs: r.clubs, stories: r.stories ?? {} } };
    try { sessionStorage.setItem(KEY, JSON.stringify(cached)); } catch { /* הזיכרון מספיק */ }
    return cached.d;
  }).catch(() => null).finally(() => { flight = null; });
  return flight;
}

/** מזהי הקבוצות של השרת → המזהים של המסך (`T6`), לפי המספר ולא לפי שם. קבוצה שאינה בליגה הזאת = null. */
export function onScreen(d: Doors, teams: readonly { id: string; externalId: string }[] = TEAMS): Doors {
  const by = new Map(teams.map((t) => [t.externalId, t.id]));
  const id = (k: string | null) => (k ? by.get(k) ?? null : null);
  return {
    ...d,
    matches: d.matches.map((m) => ({ ...m, homeTeam: id(m.homeKey), awayTeam: id(m.awayKey) })),
    clubs: d.clubs.map((c) => ({ ...c, team: id(c.key) ?? '' })),
  };
}

/** `null` = עוד לא יודעים, או שאי אפשר היה לשאול. פג תוקף גם בדף שנשאר פתוח. */
export function useDoors(nowMs: number): Doors | null {
  const [d, setD] = useState<Doors | null>(() => fromTab()?.d ?? null);
  useEffect(() => {
    let on = true;
    void loadDoors().then((x) => { if (on && x) setD(x); });
    return () => { on = false; };
  }, []);
  return d ? openDoors(onScreen(d), nowMs) : null;
}

/**
 * המשחק להציע: משחק של המחזור שעל המסך שהקבוצות שלי בו, אחריו כל משחק של המחזור,
 * ואחריו (המחזור נגמר, הבא עוד לא נפתח) המשחק הקרוב באותה ליגה.
 * ליגה אחרת לא מוצעת — קישור ממשיך את מה שקוראים.
 */
export function pickDoorMatch(matches: readonly DoorMatch[], fixtureIds: ReadonlySet<string>, myTeams: ReadonlySet<string> = new Set(), league: { has(id: string): boolean } = new Set<string>()): DoorMatch | null {
  const isMine = (m: DoorMatch) => (m.homeTeam && myTeams.has(m.homeTeam)) || (m.awayTeam && myTeams.has(m.awayTeam));
  const rank = (m: DoorMatch) => {
    const here = !!m.fixture && fixtureIds.has(m.fixture);
    if (!here && !(m.homeTeam && m.awayTeam && league.has(m.homeTeam) && league.has(m.awayTeam))) return -1;
    return (here ? 0 : 2) + (isMine(m) ? 0 : 1);
  };
  return matches.filter((m) => rank(m) >= 0)
    .sort((a, b) => rank(a) - rank(b) || Date.parse(a.until) - Date.parse(b.until))[0] ?? null;
}

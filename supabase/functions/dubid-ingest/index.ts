/**
 * ⚠ נוצר אוטומטית — אל תערכו כאן.
 *
 * נבנה על ידי scripts/bundle-edge.mjs מתוך:
 *   ecosystem/feed/types.ts
 *   ecosystem/feed/derive.ts
 *   ecosystem/feed/sofascore.ts
 *   ecosystem/feed/scores365.ts
 *   ecosystem/feed/reconcile.ts
 *   ecosystem/feed/second.ts
 *   ecosystem/feed/cache.ts
 *   supabase/functions/dubid-ingest/_src/standings.ts
 *   supabase/functions/dubid-ingest/_src/handler.ts
 *
 * ★ קובץ אחד בכוונה. פריסה דרך ה-Dashboard היא הדבקה אחת:
 *   Edge Functions → dubid-ingest → index.ts → להחליף הכל.
 *   עורך ה-Dashboard לא יוצר תיקיות, וכל קובץ נוסף הוא עוד
 *   נקודת כשל שקטה. כבר היו שלוש.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/* ── ecosystem/feed/types.ts ──────────────────────── */

// ecosystem/feed — byte-identical in every repo of the universe; owned by the contract; no provider field name outside its adapter file
/**
 * ecosystem/feed/types.ts — החוזה הקנוני של הקליטה.
 *
 * ★ הכלל היחיד של הקובץ הזה: **שום שם שדה של ספק לא מופיע בו.**
 *
 * מתאם מחזיר `Snapshot`. `game.ingest_snapshot` במסד מקבל בדיוק
 * את המבנה הזה. להחליף ספק = לכתוב קובץ מתאם חדש, בלי לגעת
 * במסד, בלי לגעת במנוע הניקוד, ובלי לגעת בשום מסך.
 */

export type FixtureStatus =
  | 'scheduled' | 'live' | 'finished' | 'postponed' | 'abandoned';

export type Position = 'GK' | 'DEF' | 'MID' | 'FWD';

export interface TeamRef {
  /** המזהה אצל הספק. המסד קושר אותו פעם אחת ומאז זה חיפוש מפתח. */
  id: string;
  nameEn?: string | null;
  nameHe?: string | null;
}

export interface PlayerRef {
  id: string;
  nameEn?: string | null;
  nameHe?: string | null;
  shirt?: number | null;
  position?: Position | null;
}

/**
 * מטא־דאטה של הסגל — משתנה בין מחזורים, לא בתוך משחק.
 *
 * ★ נפרד מ-`PlayerStat` בכוונה: ביצועים נכתבים דרך
 *   `ingest_snapshot`, וזה נכתב דרך פונקציות משלו. שני קצבים
 *   שונים, שתי טבלאות שונות, שתי סיבות שונות להיכשל.
 */
export interface SquadMeta {
  /** שווי שוק ביורו. מזין את התמחור 1–5. */
  marketValues: Array<{ providerId: string; marketValue: number }>;
  /**
   * מי לא זמין. `reason` הוא מה שהספק אמר, גולמי — המסד מחליט
   * מה זה אומר. המתאם לא ממציא סיווג שהוא לא יודע.
   */
  availability: Array<{ providerId: string; reason: string; note?: string | null }>;
}

export interface Fixture {
  providerId: string;
  home: TeamRef;
  away: TeamRef;
  /** ISO-8601. null = שעה לא פורסמה. לעולם לא ממציאים אחת. */
  kickoff: string | null;
  status: FixtureStatus;
  homeGoals?: number | null;
  awayGoals?: number | null;
}

/** ביצועי שחקן במשחק אחד — בדיוק השדות שמנוע הניקוד צורך. */
export interface PlayerStat {
  matchProviderId: string;
  team: TeamRef;
  player: PlayerRef;
  minutes: number;
  started: boolean;
  goals: number;
  assists: number;
  ownGoals: number;
  yellowCards: number;
  redCards: number;
  saves: number;
  penaltiesSaved: number;
  penaltiesMissed: number;
  /** ספיגות **בזמן שהיה על המגרש**. ראו derive.ts. */
  goalsConceded: number;
  /**
   * כל השאר. נשמר ב-`core.player_match_stats.extra` ואינו משפיע
   * על ניקוד — עד שיוחלט שכן, וזה יהיה שינוי חוק ולא מיגרציה.
   */
  extra?: Record<string, unknown>;
}

export interface Alert {
  kind:
    | 'var'                  // החלטת VAR — הספק לא אומר איזה שער בוטל
    | 'card_rescinded'       // כרטיס שבוטל — נקודות שצריך להחזיר
    | 'unknown_event'        // אירוע שהמתאם לא ידע למפות
    | 'source_disagreement'  // שני מקורות, שתי תוצאות
    | 'source_down'
    | 'fixture_not_final';
  severity: 'block' | 'warn';
  detail: Record<string, unknown>;
}

export interface RawBlob {
  kind: string;
  externalId?: string | null;
  payload: unknown;
}

export interface Snapshot {
  phase: 'fixtures' | 'live' | 'final' | 'sweep' | 'squads';
  /** קוד ליגה (core.leagues.code). חסר = הליגה הראשית. */
  league?: string;
  gameweek: { number: number };
  fixtures: Fixture[];
  stats: PlayerStat[];
  alerts: Alert[];
  raw: RawBlob[];
}

/**
 * הבאת JSON אחת. מוזרקת למתאם כדי שאפשר יהיה לבדוק אותו בלי רשת.
 *
 * ★ יושבת כאן ולא בכל מתאם: שני מתאמים שמגדירים `Http` משלהם
 *   אינם יכולים לחיות באותו קובץ, והפריסה ל-Dashboard דורשת
 *   בדיוק את זה — קובץ אחד.
 */
export type Http = (url: string) => Promise<any>;

/** מה שכל מתאם חייב לספק. */
export interface Provider {
  readonly name: string;
  /** מספר המחזור הנוכחי אצל הספק. */
  currentRound(): Promise<number>;
  /** לוח המשחקים של מחזור — בלי סטטיסטיקה. */
  round(n: number): Promise<{ fixtures: Fixture[]; raw: RawBlob[] }>;
  /** סטטיסטיקה אישית לכל משחק ברשימה. */
  stats(fixtures: Fixture[]): Promise<{
    stats: PlayerStat[];
    alerts: Alert[];
    raw: RawBlob[];
    meta?: SquadMeta;
  }>;
}

export const emptySnapshot = (round: number, phase: Snapshot['phase']): Snapshot => ({
  phase,
  gameweek: { number: round },
  fixtures: [],
  stats: [],
  alerts: [],
  raw: [],
});

/* ── ecosystem/feed/derive.ts ──────────────────────── */

// ecosystem/feed — byte-identical in every repo of the universe; owned by the contract; no provider field name outside its adapter file
/**
 * ecosystem/feed/derive.ts — גזירות משותפות לכל המתאמים.
 *
 * ★ למה זה לא יושב בתוך המתאם
 *
 * "כמה ספג בזמן שהיה על המגרש" הוא חוק של המשחק, לא של הספק.
 * אם כל מתאם היה מחשב אותו בעצמו, שני מקורות היו נותנים שתי
 * תשובות לאותו משחק — וזו בדיוק הקטגוריה של באגים שמתגלים
 * דרך משתמש שסופר נקודות ידנית.
 *
 * המתאם מחלץ עובדות גולמיות (מי נכנס בדקה כמה, מתי נכנס שער).
 * החישוב קורה פעם אחת, כאן.
 */

/** חלון הימצאות על המגרש, בדקות משחק. */
export interface OnPitch {
  from: number;
  /** דקת יציאה. null = סיים את המשחק. */
  to: number | null;
}

/**
 * ספיגות בזמן שהיה על המגרש.
 *
 * ★ שער בדקה 45 לשחקן שהוחלף בדקה 45 — נספר.
 *   הגבול סגור משני הצדדים בכוונה: ספק שמדווח שער והחלפה
 *   באותה דקה אינו מבחין ביניהם, וחלוקה לטובת "לא ספג"
 *   הייתה נותנת שער נקי למי שהיה על המגרש כשספגו.
 */
export function concededWhileOn(window: OnPitch, opponentGoalMinutes: number[]): number {
  if (window.from < 0) return 0;
  const to = window.to ?? Number.POSITIVE_INFINITY;
  return opponentGoalMinutes.filter((m) => m >= window.from && m <= to).length;
}

/** דקות ששוחקו לפי החלון — גיבוי כשהספק לא מדווח. */
export function minutesFromWindow(window: OnPitch, fullTime = 90): number {
  const to = window.to ?? fullTime;
  return Math.max(0, Math.min(to, fullTime) - Math.max(0, window.from));
}

const POSITION_MAP: Record<string, Position> = {
  G: 'GK', GK: 'GK', GOALKEEPER: 'GK', 'שוער': 'GK',
  D: 'DEF', DF: 'DEF', DEF: 'DEF', DEFENDER: 'DEF', 'מגן': 'DEF',
  M: 'MID', MF: 'MID', MID: 'MID', MIDFIELDER: 'MID', 'קשר': 'MID',
  F: 'FWD', FW: 'FWD', FWD: 'FWD', A: 'FWD', ATT: 'FWD', ATTACKER: 'FWD',
  FORWARD: 'FWD', STRIKER: 'FWD', 'חלוץ': 'FWD',
};

/**
 * עמדה.
 *
 * ★ מחזיר `null` ולא ניחוש. עמדה שגויה משנה את ערך השער
 *   (שוער 6 · חלוץ 4) ואת הבדיקה מול המערך — וזה נזק שקט.
 *   `null` פשוט אומר "אל תשתמש בעמדה כראיה במיפוי".
 */
export function toPosition(raw: unknown): Position | null {
  if (typeof raw !== 'string') return null;
  return POSITION_MAP[raw.trim().toUpperCase()] ?? null;
}

/** מספר חולצה — רק מספר שלם סביר. '' ו-0 אינם מספרי חולצה. */
export function toShirt(raw: unknown): number | null {
  const n = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
}

/** מספר לא שלילי, בלי NaN ובלי undefined שמחליק ל-0 בטעות. */
export function num(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/** ISO-8601 מ-unix seconds. null נשאר null — שעה לא ממציאים. */
export function isoFromUnix(seconds: unknown): string | null {
  const n = typeof seconds === 'number' ? seconds : Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000).toISOString();
}

/* ── ecosystem/feed/sofascore.ts ──────────────────────── */

// ecosystem/feed — byte-identical in every repo of the universe; owned by the contract; no provider field name outside its adapter file
/**
 * ecosystem/feed/sofascore.ts — המתאם הראשי.
 *
 * ★ כל שם שדה של הספק נמצא בקובץ הזה ורק בו.
 *   בדיקה לפני פריסה: חיפוש של 'onTargetScoringAttempt' או
 *   'incidentClass' מחוץ לקובץ הזה חייב להחזיר אפס תוצאות.
 *
 * ★ מה נבדק בפועל מול מחזור 4 (13–15/09/2026):
 *   שבעת המשחקים, השעות, התוצאות, ההרכבים ו-60+ שדות לשחקן —
 *   כולל מכבי ת״א–הפועל ת״א 4:1.
 *
 * ★ מה **לא** נלקח מכאן: הדירוג (`rating`). הוא אלגוריתם סגור
 *   של צד שלישי שמשתנה בלי הודעה, ואי אפשר להסביר אותו
 *   למשתמש. הבריף דורש ניקוד שניתן להסבר. הוא נשמר ב-`extra`
 *   כמטא־דאטה בלבד.
 */

export interface SofascoreConfig {
  base?: string;
  tournamentId: number;
  seasonId: number;
}

const SOFA_BASE = 'https://api.sofascore.com/api/v1';

/* ------------------------------------------------------------------ *
 *  מיפוי סטטוס
 * ------------------------------------------------------------------ */
//  ★ 'suspended' ו-'interrupted' → abandoned ולא live.
//    משחק שהופסק אינו תוצאה, ומחזור לא ייסגר מעליו בטעות.
const SOFA_STATUS: Record<string, FixtureStatus> = {
  notstarted: 'scheduled',
  willstart: 'scheduled',
  delayed: 'scheduled',
  inprogress: 'live',
  finished: 'finished',
  postponed: 'postponed',
  canceled: 'abandoned',
  cancelled: 'abandoned',
  suspended: 'abandoned',
  interrupted: 'abandoned',
};

export function mapSofaStatus(raw: unknown): FixtureStatus {
  const key = String(raw ?? '').toLowerCase();
  return SOFA_STATUS[key] ?? 'scheduled';
}

const sofaTeam = (t: any): TeamRef => ({
  id: String(t?.id ?? ''),
  nameEn: t?.name ?? t?.fullName ?? null,
  nameHe: null,
});

export function mapFixture(event: any): Fixture | null {
  const id = event?.id;
  if (id === undefined || id === null) return null;

  return {
    providerId: String(id),
    home: sofaTeam(event.homeTeam),
    away: sofaTeam(event.awayTeam),
    kickoff: isoFromUnix(event.startTimestamp),
    status: mapSofaStatus(event?.status?.type),
    homeGoals: typeof event?.homeScore?.current === 'number' ? event.homeScore.current : null,
    awayGoals: typeof event?.awayScore?.current === 'number' ? event.awayScore.current : null,
  };
}

/* ------------------------------------------------------------------ *
 *  שערים — מי הבקיע נקבע מהתוצאה, לא מדגל הצד
 * ------------------------------------------------------------------ */
/**
 * ★ הפיתוי היה לקרוא את `isHome` של אירוע השער. הוא שקרי
 *   בשער עצמי: הספק מסמן בו את הצד שנזקף לזכותו, ושתי
 *   פרשנויות אפשריות נותנות שתי תשובות הפוכות לשאלה "מי ספג".
 *
 *   לכן: כל אירוע שער נושא תמונת מצב של התוצאה. הצד שהמספר
 *   שלו עלה הוא הצד שהבקיע. זה נכון גם לשער עצמי, גם לפנדל,
 *   וגם אם הספק ישנה מחר את משמעות `isHome`.
 */
export function goalMinutesBySide(incidents: any[]): { home: number[]; away: number[] } {
  const goals = incidents
    .filter((i) => i?.incidentType === 'goal')
    .slice()
    .sort((a, b) => num(a?.time) - num(b?.time));

  const home: number[] = [];
  const away: number[] = [];
  let prevHome = 0;
  let prevAway = 0;

  for (const g of goals) {
    const h = num(g?.homeScore);
    const a = num(g?.awayScore);
    const minute = num(g?.time);
    if (h > prevHome) home.push(minute);
    else if (a > prevAway) away.push(minute);
    prevHome = h;
    prevAway = a;
  }
  return { home, away };
}

/* ------------------------------------------------------------------ *
 *  חלונות הימצאות על המגרש
 * ------------------------------------------------------------------ */
export function onPitchWindows(
  incidents: any[],
  starters: Set<string>,
): Map<string, OnPitch> {
  const windows = new Map<string, OnPitch>();
  for (const id of starters) windows.set(id, { from: 0, to: null });

  for (const inc of incidents) {
    if (inc?.incidentType !== 'substitution') continue;
    const minute = num(inc?.time);
    const inId = inc?.playerIn?.id !== undefined ? String(inc.playerIn.id) : null;
    const outId = inc?.playerOut?.id !== undefined ? String(inc.playerOut.id) : null;

    if (outId) {
      const w = windows.get(outId);
      if (w) w.to = minute;
      else windows.set(outId, { from: 0, to: minute });
    }
    if (inId) windows.set(inId, { from: minute, to: null });
  }
  return windows;
}

/* ------------------------------------------------------------------ *
 *  כרטיסים — עם כיבוד ביטול
 * ------------------------------------------------------------------ */
/**
 * ★ `rescinded` הוא השדה שמונע את התרחיש "המשתמש הפסיד נקודה
 *   על כרטיס שבוטל". כרטיס מבוטל פשוט לא נספר — ואם הוא
 *   בוטל **אחרי** שהמחזור פורסם, הקליטה מתריעה (ראו index.ts).
 */
export function cardsByPlayer(incidents: any[]): Map<string, { yellow: number; red: number }> {
  const out = new Map<string, { yellow: number; red: number }>();

  for (const inc of incidents) {
    if (inc?.incidentType !== 'card') continue;
    if (inc?.rescinded === true) continue;

    const id = inc?.player?.id !== undefined ? String(inc.player.id) : null;
    if (!id) continue;

    const cls = String(inc?.incidentClass ?? '').toLowerCase();
    const row = out.get(id) ?? { yellow: 0, red: 0 };
    if (cls === 'yellow') row.yellow += 1;
    else if (cls === 'red') row.red += 1;
    else if (cls === 'yellowred') { row.yellow += 1; row.red += 1; }
    out.set(id, row);
  }
  return out;
}

export function ownGoalsByPlayer(incidents: any[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const inc of incidents) {
    if (inc?.incidentType !== 'goal') continue;
    if (String(inc?.incidentClass ?? '').toLowerCase() !== 'owngoal') continue;
    const id = inc?.player?.id !== undefined ? String(inc.player.id) : null;
    if (!id) continue;
    out.set(id, (out.get(id) ?? 0) + 1);
  }
  return out;
}

export function missedPenaltiesByPlayer(incidents: any[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const inc of incidents) {
    const cls = String(inc?.incidentClass ?? '').toLowerCase();
    if (cls !== 'missed' && cls !== 'missedpenalty') continue;
    if (inc?.incidentType === 'penaltyShootout') continue;   // פנדלים אחרי 120' אינם ניקוד
    const id = inc?.player?.id !== undefined ? String(inc.player.id) : null;
    if (!id) continue;
    out.set(id, (out.get(id) ?? 0) + 1);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 *  האירועים שהמתאם לא ידע למפות
 * ------------------------------------------------------------------ */
const KNOWN_EVENTS = new Set([
  'period', 'injuryTime', 'goal', 'card', 'substitution',
  'penaltyShootout', 'inGamePenalty',
]);

export function unknownEventKinds(incidents: any[]): string[] {
  const seen = new Set<string>();
  for (const inc of incidents) {
    const t = String(inc?.incidentType ?? '');
    if (t && t !== 'varDecision' && !KNOWN_EVENTS.has(t)) seen.add(t);
  }
  return [...seen];
}

/* ------------------------------------------------------------------ *
 *  משחק אחד → שורות שחקנים
 * ------------------------------------------------------------------ */
/**
 * שווי שוק וזמינות — נאספים מאותו מטען הרכבים.
 *
 * ★ למה מכאן ולא מקריאת סגל נפרדת: המטען הזה כבר נמשך לכל
 *   משחק, והוא מכסה את מי שבאמת משחק. קריאה נוספת לכל אחת
 *   מ-14 הקבוצות הייתה מכפילה את נפח הבקשות בשביל אותו נתון.
 */
export function mapSquadMeta(lineups: any): SquadMeta {
  const marketValues: SquadMeta['marketValues'] = [];
  const availability: SquadMeta['availability'] = [];

  for (const side of ['home', 'away'] as const) {
    for (const row of lineups?.[side]?.players ?? []) {
      const id = row?.player?.id;
      const value = row?.player?.proposedMarketValueRaw?.value;
      if (id !== undefined && typeof value === 'number' && value > 0) {
        marketValues.push({ providerId: String(id), marketValue: value });
      }
    }

    /* ★ הספק מדווח מי חסר, אבל קוד הסיבה שלו אינו מתועד.
       לכן: הסיבה נשמרת גולמית והמסד מחליט. המתאם לא מתרגם
       מספר שהוא לא יודע מה משמעותו לסטטוס שמשפיע על בחירה. */
      for (const miss of lineups?.[side]?.missingPlayers ?? []) {
        const id = miss?.player?.id;
        if (id === undefined || id === null) continue;
        availability.push({
          providerId: String(id),
          reason: 'missing',
          note: [miss?.type, miss?.reason].filter((x) => x !== undefined).join('/') || null,
        });
      }
  }

  return { marketValues, availability };
}

export function mapMatchStats(
  fixture: Fixture,
  lineups: any,
  incidentsPayload: any,
): { stats: PlayerStat[]; alerts: Alert[] } {
  const stats: PlayerStat[] = [];
  const alerts: Alert[] = [];
  const incidents: any[] = Array.isArray(incidentsPayload?.incidents)
    ? incidentsPayload.incidents
    : Array.isArray(incidentsPayload) ? incidentsPayload : [];

  const goals = goalMinutesBySide(incidents);
  const cards = cardsByPlayer(incidents);
  const ownGoals = ownGoalsByPlayer(incidents);
  const missed = missedPenaltiesByPlayer(incidents);

  const starters = new Set<string>();
  for (const side of ['home', 'away'] as const) {
    for (const p of lineups?.[side]?.players ?? []) {
      if (p?.substitute === false && p?.player?.id !== undefined) {
        starters.add(String(p.player.id));
      }
    }
  }
  const windows = onPitchWindows(incidents, starters);

  /* ★ VAR: לא מוחל אוטומטית. האירוע לא אומר איזה שער בוטל,
     וניחוש כאן משנה דירוג. עולה כהתרעה חוסמת. */
  const varEvents = incidents.filter((i) => i?.incidentType === 'varDecision');
  if (varEvents.length > 0) {
    alerts.push({
      kind: 'var',
      severity: 'block',
      detail: {
        match: fixture.providerId,
        count: varEvents.length,
        minutes: varEvents.map((v) => num(v?.time)),
      },
    });
  }

  /* כרטיס שבוטל — מעניין גם כשהוא לא נספר, כי ייתכן שכבר ניקדנו אותו */
  const rescinded = incidents.filter((i) => i?.incidentType === 'card' && i?.rescinded === true);
  if (rescinded.length > 0) {
    alerts.push({
      kind: 'card_rescinded',
      severity: 'warn',
      detail: {
        match: fixture.providerId,
        players: rescinded.map((c) => c?.player?.name ?? null),
      },
    });
  }

  const unknown = unknownEventKinds(incidents);
  if (unknown.length > 0) {
    alerts.push({
      kind: 'unknown_event',
      severity: 'warn',
      detail: { match: fixture.providerId, kinds: unknown },
    });
  }

  for (const side of ['home', 'away'] as const) {
    const teamRef = side === 'home' ? fixture.home : fixture.away;
    const against = side === 'home' ? goals.away : goals.home;

    for (const row of lineups?.[side]?.players ?? []) {
      const pid = row?.player?.id;
      if (pid === undefined || pid === null) continue;
      const id = String(pid);
      const st = row?.statistics ?? {};

      /* ★ שחקן בלי דקות ובלי סטטיסטיקה = לא ירד למגרש.
         שורת אפסים עבורו אינה נתון — היא רעש שמסתיר חוסר. */
      const minutes = num(st?.minutesPlayed);
      if (minutes === 0 && Object.keys(st).length === 0) continue;

      const window = windows.get(id) ?? { from: 0, to: minutes > 0 ? null : 0 };
      const card = cards.get(id) ?? { yellow: 0, red: 0 };

      stats.push({
        matchProviderId: fixture.providerId,
        team: teamRef,
        player: {
          id,
          nameEn: row?.player?.name ?? null,
          nameHe: null,
          shirt: toShirt(row?.shirtNumber ?? row?.jerseyNumber ?? row?.player?.jerseyNumber),
          position: toPosition(row?.position ?? row?.player?.position),
        },
        minutes,
        started: row?.substitute === false,
        goals: num(st?.goals),
        assists: num(st?.goalAssist),
        ownGoals: ownGoals.get(id) ?? 0,
        yellowCards: card.yellow,
        redCards: card.red,
        saves: num(st?.saves),
        penaltiesSaved: 0,
        penaltiesMissed: missed.get(id) ?? 0,
        goalsConceded: minutes > 0 ? concededWhileOn(window, against) : 0,
        extra: {
          shots: num(st?.totalShots),
          shotsOnTarget: num(st?.onTargetScoringAttempt),
          keyPasses: num(st?.keyPass),
          bigChancesCreated: num(st?.bigChanceCreated),
          dribblesWon: num(st?.wonContest),
          dribblesAttempted: num(st?.totalContest),
          tacklesWon: num(st?.wonTackle),
          tackles: num(st?.totalTackle),
          interceptions: num(st?.interceptionWon),
          clearances: num(st?.totalClearance),
          recoveries: num(st?.ballRecovery),
          duelsWon: num(st?.duelWon),
          aerialsWon: num(st?.aerialWon),
          passesAccurate: num(st?.accuratePass),
          passes: num(st?.totalPass),
          touches: num(st?.touches),
          savesInsideBox: num(st?.savedShotsFromInsideTheBox),
          /* מטא־דאטה בלבד — לא מנקד. ראו הערת הפתיחה. */
          providerRating: typeof st?.rating === 'number' ? st.rating : null,
        },
      });
    }
  }

  return { stats, alerts };
}

/* ------------------------------------------------------------------ *
 *  הספק
 * ------------------------------------------------------------------ */
export function createSofascore(http: Http, cfg: SofascoreConfig): Provider {
  const base = cfg.base ?? SOFA_BASE;
  const t = cfg.tournamentId;
  const s = cfg.seasonId;

  return {
    name: 'sofascore',

    async currentRound() {
      const data = await http(`${base}/unique-tournament/${t}/season/${s}/rounds`);
      const n = data?.currentRound?.round;
      if (!Number.isInteger(n)) throw new Error('sofascore: currentRound חסר');
      return n as number;
    },

    async round(n) {
      const data = await http(`${base}/unique-tournament/${t}/season/${s}/events/round/${n}`);
      const events: any[] = Array.isArray(data?.events) ? data.events : [];
      const fixtures = events.map(mapFixture).filter((f): f is Fixture => f !== null);
      const raw: RawBlob[] = [{ kind: 'round', externalId: String(n), payload: data }];
      return { fixtures, raw };
    },

    async stats(fixtures) {
      const stats: PlayerStat[] = [];
      const alerts: Alert[] = [];
      const raw: RawBlob[] = [];
      const seenValue = new Map<string, number>();
      const seenMissing = new Map<string, { providerId: string; reason: string; note?: string | null }>();

      for (const f of fixtures) {
        /* משחק שלא התחיל אינו נסרק — אין מה לקרוא ואין למי לנקד */
        if (f.status === 'scheduled' || f.status === 'postponed') continue;

        try {
          const [lineups, incidents] = await Promise.all([
            http(`${base}/event/${f.providerId}/lineups`),
            http(`${base}/event/${f.providerId}/incidents`),
          ]);

          raw.push({ kind: 'lineups', externalId: f.providerId, payload: lineups });
          raw.push({ kind: 'incidents', externalId: f.providerId, payload: incidents });

          const mapped = mapMatchStats(f, lineups, incidents);
          stats.push(...mapped.stats);
          alerts.push(...mapped.alerts);

          /* ★ Map ולא מערך: אותו שחקן מופיע בכמה משחקים, ושורה
             כפולה הייתה מייצרת עדכון כפול על אותו ערך. */
          const meta = mapSquadMeta(lineups);
          for (const v of meta.marketValues) seenValue.set(v.providerId, v.marketValue);
          for (const a of meta.availability) seenMissing.set(a.providerId, a);
        } catch (err) {
          /* ★ משחק אחד שנפל אינו מפיל מחזור. הוא מדווח. */
          alerts.push({
            kind: 'source_down',
            severity: 'warn',
            detail: { match: f.providerId, error: String(err) },
          });
        }
      }

      return {
        stats, alerts, raw,
        meta: {
          marketValues: [...seenValue.entries()].map(([providerId, marketValue]) =>
            ({ providerId, marketValue })),
          availability: [...seenMissing.values()],
        },
      };
    },
  };
}

/* ── ecosystem/feed/scores365.ts ──────────────────────── */

// ecosystem/feed — byte-identical in every repo of the universe; owned by the contract; no provider field name outside its adapter file
/**
 * ecosystem/feed/scores365.ts — מתאם הגיבוי.
 *
 * ★ שלושה תפקידים, ולא ארבעה:
 *
 *   1. **הצלבה.** שני מקורות שמסכימים על תוצאה = פרסום בטוח.
 *      שניים שחולקים = התרעה חוסמת, וזו בדיוק הסיבה שהוא כאן.
 *   2. **רשת ביטחון.** המקור הראשי נפל או נחסם → הלוח, השעות
 *      והתוצאות עדיין מגיעים.
 *   3. **גשר שמות.** הוא מחזיר שמות **בעברית** עם מספרי חולצה,
 *      וזה מה שמחבר בין קובץ הסגלים (עברית בלבד, 457 שחקנים)
 *      לבין המקור הראשי (לטינית בלבד).
 *
 * ★ 17.10.2026 — הוא **כן** מקור סטטיסטיקה. SofaScore נחסם (403
 *   מ-Supabase ומ-GitHub), ומבנה `game` של 365scores אומת מול
 *   שני משחקים אמיתיים (tests/fixtures/scores365-game-*.json):
 *   לכל שחקן בהרכב יש `stats[]` עם דקות, שערים, בישולים, בעיטות,
 *   מסירות מפתח ועוד, ויש `events[]` עם שערים, כרטיסים והחלפות.
 *
 *   כללי האמון:
 *    1. שערים, בישולים, כרטיסים והחלפות נלקחים מ-`events[]`
 *       (ניתנים לביקורת, עם דקה). `stats[]` משמש לדקות, הצלות
 *       ולנתוני ה-extra, ומשמש גם כהצלבה.
 *    2. סכום השערים מהאירועים חייב להיות שווה לתוצאה. אחרת —
 *       התרעה **חוסמת** (`source_disagreement`), לא ניחוש.
 *    3. סוג אירוע שלא מוכר → `unknown_event`, לא התעלמות שקטה.
 */

export interface Scores365Config {
  base?: string;
  competitionId: number;
  /** 2 = עברית. זו הסיבה המרכזית להחזיק את המקור הזה. */
  langId?: number;
}

const S365_BASE = 'https://webws.365scores.com/web';

/**
 * The ONE answer to "is this 365scores game over?".
 *
 * ★ 27.12.2026: `gameTimeAndStatusDisplayType === 1` means "show the status text instead of
 *   the clock", which is true at full time AND AT HALF-TIME (statusGroup 3, "Halftime").
 *   Reading it as "ended" settled matches on the half-time score and cached the half-time
 *   payload for six hours. statusGroup decides; the other fields count only when it is absent.
 */
export function ended365(game: any): boolean {
  if (!game) return false;
  // Suspended, abandoned and postponed games carry group 4 too. On 30.12.2026 a one-minute suspension was read as
  // full time, cached for six hours, and two matches were settled from an empty first minute.
  if (/suspend|aband|postpon|cancel|interrupt|delay/i.test(`${game.statusText ?? ''} ${game.shortStatusText ?? ''}`)) return false;
  const regulation = Array.isArray(game.stages) ? game.stages.find((s: any) => num(s?.id) === 9) : null;
  if (regulation && regulation.isEnded === false) return false;
  const group = num(game.statusGroup);
  if (group > 0) return group === 4;
  if (/half|break|interval/i.test(String(game.statusText ?? ''))) return false;
  return num(game.winner) > 0 || game.gameTimeAndStatusDisplayType === 1;
}

/**
 * ★ טבלת הסטטוסים היא **שמרנית בכוונה**: כל מה שלא מזוהה
 *   בוודאות כ"הסתיים" חוזר כ-'scheduled'. מקור גיבוי שמכריז
 *   בטעות "הסתיים" יגרום לסגירת מחזור מוקדמת, וזה הנזק הגדול
 *   ביותר שמקור משני יכול לגרום.
 */
export function map365Status(game: any): FixtureStatus {
  const group = num(game?.statusGroup);
  /* ★ משחק שנדחה/בוטל מגיע כ-statusGroup 4 ("הסתיים") עם ניקוד -1 לשני
     הצדדים ובלי מנצח. בלי הבדיקה הזו הוא נחשב 'finished' והמחזור היה
     מתקדם לניקוד על משחק שלא שוחק. */
  const text = String(game?.statusText ?? '');
  const noScore = typeof game?.homeCompetitor?.score === 'number' && game.homeCompetitor.score < 0
    && typeof game?.awayCompetitor?.score === 'number' && game.awayCompetitor.score < 0;
  if (/postpon|cancel|aband|suspend/i.test(text)) return /aband/i.test(text) ? 'abandoned' : 'postponed';
  if (group === 4 && noScore && num(game?.winner) <= 0) return 'postponed';
  if (ended365(game)) return 'finished';
  if (group === 3 || num(game?.gameTime) > 0) return 'live';
  return 'scheduled';
}

/** שעה שלא ניתן לפרש היא `null`. לעולם לא ניחוש. */
export function parseKickoff(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const s365Team = (c: any): TeamRef => ({
  id: String(c?.id ?? ''),
  nameEn: c?.nameForURL ?? null,
  nameHe: c?.name ?? null,      // ← הערך שבגללו המקור הזה קיים
});

export function mapGame(game: any): Fixture | null {
  if (game?.id === undefined || game?.id === null) return null;
  return {
    providerId: String(game.id),
    home: s365Team(game.homeCompetitor),
    away: s365Team(game.awayCompetitor),
    kickoff: parseKickoff(game.startTime),
    status: map365Status(game),
    homeGoals: typeof game?.homeCompetitor?.score === 'number' && game.homeCompetitor.score >= 0
      ? game.homeCompetitor.score : null,
    awayGoals: typeof game?.awayCompetitor?.score === 'number' && game.awayCompetitor.score >= 0
      ? game.awayCompetitor.score : null,
  };
}

/** סגל בעברית — הצד שלו בגשר השמות. */
export interface SquadRow {
  providerId: string;
  nameHe: string | null;
  shirt: number | null;
  teamProviderId: string;
}

export function mapSquad(payload: any, teamProviderId: string): SquadRow[] {
  const list: any[] = payload?.squads?.[0]?.athletes
    ?? payload?.athletes
    ?? payload?.competitor?.squad
    ?? [];
  return list
    .filter((a) => a?.id !== undefined)
    .map((a) => ({
      providerId: String(a.id),
      nameHe: a?.name ?? null,
      shirt: toShirt(a?.jerseyNumber ?? a?.shirtNumber),
      teamProviderId,
    }));
}


/* ------------------------------------------------------------------ *
 *  סטטיסטיקה אישית ממשחק אחד — `game.homeCompetitor.lineups.members`
 * ------------------------------------------------------------------ */

/** "39'" → 39 · "12/17 (71%)" → 12 · "0.68" → 0.68 · חסר → 0 */
export function statNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw !== 'string') return 0;
  const m = raw.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : 0;
}

/* 'Goal Disallowed' (VAR) הוא שער שלא נספר — אין לו השפעה על ניקוד, לכן אינו התרעה. */
const S365_KNOWN_EVENTS = new Set(['Goal', 'Yellow Card', 'Red Card', 'Substitution', 'Woodwork', 'Goal Disallowed']);

interface PlayerTally {
  goals: number; assists: number; own: number; yellow: number; red: number; missedPen: number;
}

export function mapGameStats(
  fixture: Fixture,
  game: any,
  heGame?: any,
): { stats: PlayerStat[]; alerts: Alert[] } {
  const stats: PlayerStat[] = [];
  const alerts: Alert[] = [];
  if (!game?.homeCompetitor || !game?.awayCompetitor) {
    return { stats, alerts: [{
      kind: 'source_down', severity: 'warn',
      detail: { source: 'scores365', match: fixture.providerId, error: 'game ריק' },
    }] };
  }

  const homeId = game.homeCompetitor.id;
  const awayId = game.awayCompetitor.id;
  const events: any[] = Array.isArray(game.events) ? game.events : [];
  const names = new Map<number, any>();
  for (const m of game.members ?? []) names.set(m.id, m);
  /* ★ `game` חייב להיות בשפה 1 (אנגלית): שמות סוגי האירועים מתורגמים
     יחד עם השפה ("Goal" ← "שער"), והמיפוי כאן נשען על השמות האנגליים.
     שמות השחקנים והחולצות בעברית מגיעים מקריאה שנייה (`heGame`) —
     המזהים זהים בשתי השפות, וההתאמה לסגל נעשית לפי עברית. */
  const namesHe = new Map<number, any>();
  for (const m of heGame?.members ?? []) namesHe.set(m.id, m);

  /* ── אירועים → ספירה לכל שחקן + דקות שערים לכל צד ───────────── */
  const tally = new Map<number, PlayerTally>();
  const t = (id: number): PlayerTally => {
    let row = tally.get(id);
    if (!row) { row = { goals: 0, assists: 0, own: 0, yellow: 0, red: 0, missedPen: 0 }; tally.set(id, row); }
    return row;
  };
  /** דקות שערים שנזקפו **לטובת** כל צד (שער עצמי נזקף ליריבה). */
  const goalsFor = new Map<number, number[]>([[homeId, []], [awayId, []]]);
  const onAt = new Map<number, number>();   // שחקן → דקת כניסה
  const offAt = new Map<number, number>();  // שחקן → דקת יציאה
  const unknown = new Set<string>();
  const ownEvents: Array<{ competitorId: number; minute: number }> = [];

  const sorted = [...events].sort((a, b) => num(a?.order) - num(b?.order));
  for (const e of sorted) {
    const type = String(e?.eventType?.name ?? '');
    const sub = String(e?.eventType?.subTypeName ?? '');
    const minute = num(e?.gameTime);
    const pid = num(e?.playerId);

    if (type === 'Goal') {
      const own = /own/i.test(sub);
      if (own) t(pid).own += 1; else t(pid).goals += 1;
      for (const a of e?.extraPlayers ?? []) if (!own) t(num(a)).assists += 1;
      /* ★ למי נזקף שער עצמי: בלה ליגה (בארסה 7-2, 20.10.2026) competitorId של
         אירוע שער עצמי הוא **הצד שנהנה** מהשער. כדי לא להסתמך על הנחה, שני
         הכיוונים נבדקים מול התוצאה הסופית אחרי הלולאה (resolveOwnGoals). */
      if (own) ownEvents.push({ competitorId: e.competitorId, minute });
      else goalsFor.get(e.competitorId)?.push(minute);
    } else if (type === 'Yellow Card') {
      t(pid).yellow += 1;
    } else if (type === 'Red Card') {
      /* כרטיס אדום שני (צהוב-אדום) — הצהוב הראשון כבר נספר בנפרד */
      t(pid).red += 1;
    } else if (type === 'Substitution') {
      onAt.set(pid, minute);
      for (const off of e?.extraPlayers ?? []) offAt.set(num(off), minute);
    } else if (/penalt/i.test(type) && /(miss|fail|saved)/i.test(type)) {
      t(pid).missedPen += 1;
    } else if (!S365_KNOWN_EVENTS.has(type)) {
      unknown.add(type + (sub ? `/${sub}` : ''));
    }
  }

  if (unknown.size > 0) {
    alerts.push({
      kind: 'unknown_event', severity: 'warn',
      detail: { source: 'scores365', match: fixture.providerId, kinds: [...unknown] },
    });
  }

  /* ── שערים עצמיים: בוחרים את הכיוון שמתאים לתוצאה הסופית ─────────
     A = ה-competitorId הוא הנהנה (ברירת מחדל, כך נצפה). B = הוא הקבוצה של
     המבקיע. בלי תוצאה תקינה — A. דטרמיניסטי, בלי אקראיות. */
  {
    const hs0 = game.homeCompetitor.score;
    const as0 = game.awayCompetitor.score;
    const fix = (flip: boolean) => {
      const h = [...goalsFor.get(homeId)!]; const a = [...goalsFor.get(awayId)!];
      for (const o of ownEvents) {
        const ben = flip ? (o.competitorId === homeId ? awayId : homeId) : o.competitorId;
        (ben === homeId ? h : a).push(o.minute);
      }
      return { h, a };
    };
    const A = fix(false);
    const scoreOk = typeof hs0 === 'number' && typeof as0 === 'number' && hs0 >= 0 && as0 >= 0;
    const useFlip = scoreOk && !(A.h.length === hs0 && A.a.length === as0)
      && (() => { const B = fix(true); return B.h.length === hs0 && B.a.length === as0; })();
    const pick = useFlip ? fix(true) : A;
    goalsFor.set(homeId, pick.h);
    goalsFor.set(awayId, pick.a);
  }

  /* ── הצלבה: סכום השערים חייב להיות שווה לתוצאה ──────────────── */
  const hs = game.homeCompetitor.score;
  const as = game.awayCompetitor.score;
  const sumHome = goalsFor.get(homeId)!.length;
  const sumAway = goalsFor.get(awayId)!.length;
  if (typeof hs === 'number' && typeof as === 'number' && hs >= 0 && as >= 0
      && (sumHome !== hs || sumAway !== as)) {
    alerts.push({
      kind: 'source_disagreement', severity: 'block',
      detail: {
        source: 'scores365', match: fixture.providerId,
        score: [hs, as], fromEvents: [sumHome, sumAway],
      },
    });
  }

  /* ── שחקנים ────────────────────────────────────────────────── */
  for (const side of ['homeCompetitor', 'awayCompetitor'] as const) {
    const comp = game[side];
    const teamRef = side === 'homeCompetitor' ? fixture.home : fixture.away;
    const against = goalsFor.get(comp.id === homeId ? awayId : homeId) ?? [];

    for (const row of comp?.lineups?.members ?? []) {
      /* 1 = פותח · 2 = ספסל. 3 = חסר · 4 = סגל מקצועי — לא שיחקו */
      if (row?.status !== 1 && row?.status !== 2) continue;
      const pid = num(row?.id);
      if (!pid) continue;

      const byType = new Map<number, string>();
      for (const s of row?.stats ?? []) byType.set(s?.type, s?.value);
      const stat = (type: number) => statNumber(byType.get(type));

      const started = row.status === 1;
      let minutes = stat(30);
      /* ★ ספסלן בלי דקות ובלי סטטיסטיקה = לא עלה. שורת אפסים
         עבורו היא רעש, לא נתון. */
      if (!started && minutes === 0 && !row?.hasStats) continue;

      const from = started ? 0 : (onAt.get(pid) ?? -1);
      const to = started ? (offAt.get(pid) ?? null) : null;
      const window: OnPitch = { from, to };
      if (started && minutes === 0) minutes = to ?? 90;   // פותח בלי שדה דקות

      const tl = tally.get(pid) ?? { goals: 0, assists: 0, own: 0, yellow: 0, red: 0, missedPen: 0 };
      const member = names.get(pid);

      /* הצלבה פנימית: סטטיסטיקת הספק מול האירועים */
      if (byType.has(27) && stat(27) !== tl.goals) {
        alerts.push({
          kind: 'source_disagreement', severity: 'warn',
          detail: { source: 'scores365', match: fixture.providerId, player: pid,
                    field: 'goals', stat: stat(27), events: tl.goals },
        });
      }

      stats.push({
        matchProviderId: fixture.providerId,
        team: teamRef,
        player: {
          id: String(pid),
          nameEn: member?.name ?? null,
          nameHe: namesHe.get(pid)?.name ?? null,
          shirt: toShirt(member?.jerseyNumber ?? namesHe.get(pid)?.jerseyNumber),
          position: toPosition(row?.position?.name),
        },
        minutes,
        started,
        goals: tl.goals,
        assists: tl.assists,
        ownGoals: tl.own,
        yellowCards: tl.yellow,
        redCards: tl.red,
        saves: stat(23),
        penaltiesSaved: 0,
        penaltiesMissed: tl.missedPen,
        goalsConceded: minutes > 0 ? concededWhileOn(window, against) : 0,
        extra: {
          shots: stat(3),
          shotsOnTarget: stat(4),
          keyPasses: stat(46),
          bigChancesCreated: stat(24),
          dribblesWon: stat(54),
          tacklesWon: stat(39),
          interceptions: stat(41),
          clearances: stat(40),
          recoveries: stat(86),
          touches: stat(45),
          blocks: stat(59),
          foulsMade: stat(42),
          wasFouled: stat(37),
          providerRating: typeof row?.ranking === 'number' ? row.ranking : null,
        },
      });
    }
  }

  return { stats, alerts };
}


export function createScores365(http: Http, cfg: Scores365Config): Provider & {
  squad(teamProviderId: string): Promise<SquadRow[]>;
} {
  const base = cfg.base ?? S365_BASE;
  const lang = cfg.langId ?? 2;
  const q = `appTypeId=5&langId=${lang}&timezoneName=Asia/Jerusalem&competitions=${cfg.competitionId}`;

  /**
   * ★ `results` מחזיר רק את העמוד האחרון (שבעה משחקים). מחזור ישן —
   *   השלמה של מחזור 5 ב-17.10 — נמצא בעמודים הקודמים, שמקושרים
   *   ב-`paging.previousPage`. עוקבים עד עמוד שרובו נמוך מהמבוקש
   *   או עונה אחרת (אותו עמוד עשוי להכיל שתיהן), ולא יותר מ-8 עמודים.
   */
  async function games(downToRound?: number): Promise<any[]> {
    const origin = new URL(base).origin;
    const [first, fixtures] = await Promise.all([
      http(`${base}/games/results/?${q}`).catch(() => null),
      http(`${base}/games/fixtures/?${q}`).catch(() => null),
    ]);
    const out: any[] = [
      ...(Array.isArray(first?.games) ? first.games : []),
      ...(Array.isArray(fixtures?.games) ? fixtures.games : []),
    ];
    const season = Math.max(0, ...out.map((g) => num(g?.seasonNum)));

    let prev: string | undefined = first?.paging?.previousPage;
    let page: any[] = Array.isArray(first?.games) ? first.games : [];
    for (let i = 0; downToRound !== undefined && prev && i < 8; i++) {
      /* ★ עוצרים כשרוב העמוד ישן מהמבוקש, לא כשמשחק אחד ישן: משחק חוזר ממחזור 2
         שנערך בדצמבר עצר את הדפדוף, ומחזור 11 חזר ריק. */
      const rounds = page.map((g) => num(g?.roundNum)).filter((r) => r > 0);
      const older = rounds.filter((r) => r < downToRound).length;
      if (older > 0 && older * 2 >= rounds.length) break;
      const next = await http(`${origin}${prev}`).catch(() => null);
      if (!next) break;
      page = (Array.isArray(next.games) ? next.games : [])
        .filter((g: any) => num(g?.seasonNum) === season);
      if (page.length === 0) break;            // עברנו לעונה קודמת
      out.push(...page);
      prev = next?.paging?.previousPage;
    }
    return out;
  }

  return {
    name: 'scores365',

    async currentRound() {
      const all = await games();
      /* המחזור הנוכחי = הנמוך ביותr שעדיין לא הסתיים כולו. */
      const byRound = new Map<number, boolean>();
      for (const g of all) {
        const r = num(g?.roundNum);
        if (!r) continue;
        const done = map365Status(g) === 'finished';
        byRound.set(r, (byRound.get(r) ?? true) && done);
      }
      const open = [...byRound.entries()].filter(([, done]) => !done).map(([r]) => r);
      if (open.length > 0) return Math.min(...open);
      const rounds = [...byRound.keys()];
      if (rounds.length === 0) throw new Error('scores365: אין מחזורים');
      return Math.max(...rounds);
    },

    async round(n) {
      const all = await games(n);
      const of = all.filter((g) => num(g?.roundNum) === n);
      const fixtures = of.map(mapGame).filter((f): f is Fixture => f !== null);
      return {
        fixtures,
        raw: [{ kind: 'round', externalId: String(n), payload: { games: of } }],
      };
    },

    async stats(fixtures): Promise<{ stats: PlayerStat[]; alerts: Alert[]; raw: RawBlob[] }> {
      const stats: PlayerStat[] = [];
      const alerts: Alert[] = [];
      const raw: RawBlob[] = [];

      for (const f of fixtures) {
        /* משחק שלא התחיל או נדחה אינו נסרק */
        if (f.status === 'scheduled' || f.status === 'postponed') continue;
        try {
          const url = (l: number) =>
            `${base}/game/?appTypeId=5&langId=${l}&timezoneName=Asia/Jerusalem&gameId=${f.providerId}`;
          /* אנגלית לאירועים (שמות יציבים), עברית לשמות — ראו mapGameStats */
          const [payload, heLoaded] = await Promise.all([
            http(url(1)),
            http(url(2)).catch(() => null),
          ]);
          raw.push({ kind: 'game', externalId: f.providerId, payload });
          const mapped = mapGameStats(f, payload?.game, heLoaded?.game);
          stats.push(...mapped.stats);
          alerts.push(...mapped.alerts);
        } catch (err) {
          /* ★ משחק אחד שנפל אינו מפיל מחזור. הוא מדווח. */
          alerts.push({
            kind: 'source_down', severity: 'warn',
            detail: { source: 'scores365', match: f.providerId, error: String(err) },
          });
        }
      }
      return { stats, alerts, raw };
    },

    async squad(teamProviderId) {
      const payload = await http(
        `${base}/squads/?appTypeId=5&langId=${lang}&competitors=${teamProviderId}`,
      );
      return mapSquad(payload, teamProviderId);
    },
  };
}

/* ── ecosystem/feed/reconcile.ts ──────────────────────── */

// ecosystem/feed — byte-identical in every repo of the universe; owned by the contract; no provider field name outside its adapter file
/**
 * ecosystem/feed/reconcile.ts — מה קורה כששני מקורות לא מסכימים.
 *
 * ★ למה בכלל שני מקורות
 *
 * מקור יחיד הוא נקודת כשל יחידה בשני מובנים: הוא יכול ליפול,
 * והוא יכול **לטעות בשקט**. הראשון מורגש מיד; השני מתגלה רק
 * כשמשתמש סופר נקודות ידנית ומגלה שהשער של השחקן שלו נעלם.
 *
 * הכלל: המקור הראשי הוא זה שכותב. המקור המשני לא מתקן אותו —
 * הוא **חולק עליו**, וחילוקי דעות על תוצאה חוסמים פרסום.
 * המערכת אף פעם לא בוחרת לבד מי צודק.
 */

/** התאמת משחקים בין שני מקורות — לפי צמד הקבוצות, לא לפי מזהה. */
function keyOf(f: Fixture): string {
  const norm = (s: string | null | undefined) =>
    (s ?? '').toLowerCase().replace(/[^a-z֐-׿]/g, '');
  return [norm(f.home.nameEn) || norm(f.home.nameHe),
          norm(f.away.nameEn) || norm(f.away.nameHe)].join('|');
}

export interface Reconciliation {
  alerts: Alert[];
  /** כמה משחקים נבדקו בפועל בשני המקורות */
  compared: number;
  agreed: number;
}

export function reconcileFixtures(primary: Fixture[], backup: Fixture[]): Reconciliation {
  const alerts: Alert[] = [];
  const byKey = new Map(backup.map((f) => [keyOf(f), f]));
  let compared = 0;
  let agreed = 0;

  for (const p of primary) {
    const b = byKey.get(keyOf(p));
    if (!b) continue;

    /* משווים רק כששני הצדדים מכריזים "הסתיים" ויש תוצאה.
       מקור שעדיין מציג משחק חי אינו "חולק" — הוא מאחר. */
    const bothFinal = p.status === 'finished' && b.status === 'finished';
    const bothScored = p.homeGoals !== null && p.homeGoals !== undefined
      && b.homeGoals !== null && b.homeGoals !== undefined;
    if (!bothFinal || !bothScored) continue;

    compared += 1;
    if (p.homeGoals === b.homeGoals && p.awayGoals === b.awayGoals) {
      agreed += 1;
      continue;
    }

    alerts.push({
      kind: 'source_disagreement',
      severity: 'block',
      detail: {
        match: p.providerId,
        teams: `${p.home.nameEn ?? p.home.nameHe} – ${p.away.nameEn ?? p.away.nameHe}`,
        primary: `${p.homeGoals}-${p.awayGoals}`,
        backup: `${b.homeGoals}-${b.awayGoals}`,
      },
    });
  }

  return { alerts, compared, agreed };
}

/**
 * שמות בעברית מהמקור המשני, לפי צמד הקבוצות.
 *
 * ★ זה מה שהופך "Osher Davida" ל"אושר דוידה" בלי טרנסליטרציה.
 *   טרנסליטרציה היא ניחוש; חיבור לפי קבוצה ומספר חולצה הוא עובדה.
 */
export function hebrewByShirt(
  rows: Array<{ teamProviderId: string; shirt: number | null; nameHe: string | null }>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    if (r.shirt === null || !r.nameHe) continue;
    out.set(`${r.teamProviderId}#${r.shirt}`, r.nameHe);
  }
  return out;
}

/* ── ecosystem/feed/second.ts ──────────────────────── */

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
 *
 * Rules: a source votes only when it says, in its own final status, that regular time is over.
 * A source that is late abstains; it does not disagree. Two equal votes are a result.
 */

export type SecondSource = 'fifa' | 'livescore' | 'scores365';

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

/* ── the primary, re-read by day and league (2 KB a match), so it votes too ── */
/** Every competition either game plays: IL league, State Cup, Toto Cup, EN, ES, GR and the three UEFA cups. */
const S365_COMPETITIONS = '7,11,42,49,84,546,572,573,7685';
export const s365DayUrl = (day: string) => {
  const d = day.split('-').reverse().join('/');
  return `https://webws.365scores.com/web/games/?appTypeId=5&langId=1&timezoneName=UTC&competitions=${S365_COMPETITIONS}&startDate=${d}&endDate=${d}`;
};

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
    ['fifa', fifaDayUrl, fifaVotes], ['livescore', livescoreDayUrl, livescoreVotes],
  ];
  for (const day of days) {
    try {
      const payload = await http(s365DayUrl(day));
      for (const w of watched) {
        const vote = new Date(w.kickoff).toISOString().slice(0, 10) === day ? s365Vote(payload, w.ref) : null;
        if (vote) out.push({ watch: w, vote });
      }
    } catch (err) { down.push(`scores365 ${day}: ${String(err).slice(0, 80)}`); }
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

/* ── ecosystem/feed/cache.ts ──────────────────────── */

// ecosystem/feed — byte-identical in every repo of the universe; owned by the contract; no provider field name outside its adapter file
/**
 * ecosystem/feed/cache.ts — one shared read-through cache + one shared rate budget
 * for every app that reads a free football source (DUBID · OFFSIDES · FAN LIFE).
 *
 * Why: two apps polling the same free host for the same game burn the same free
 * allowance twice and invite a block. With this wrapper:
 *   1. The same request (canonical URL) is fetched ONCE; every app reads the copy
 *      from core.feed_cache until its TTL runs out.
 *   2. Only one caller refreshes a key at a time (a short claim); the others get the
 *      previous copy or wait a moment for the fresh one.
 *   3. All apps together stay under one per-host budget (requests / minute).
 *   4. When the source fails or the budget is spent, the last good copy is served
 *      (stale-if-error) instead of nothing — "late but correct" beats "missing".
 *
 * Pure TypeScript, no dependencies: the store is three RPCs on the shared schema
 * (ecosystem/sql/0005_feed_cache.sql), passed in by the app.
 */

/** The three shared RPCs. `rpc` is the app's own supabase client call on schema `shared`. */
export interface FeedStore {
  read(key: string): Promise<{ payload: unknown; age_s: number; fresh: boolean } | null>;
  begin(key: string, host: string, perMinute: number, app: string): Promise<'fetch' | 'wait' | 'over_budget'>;
  write(key: string, source: string, payload: unknown, ttlSec: number, app: string): Promise<void>;
}

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: any; error: any }>;

/** FeedStore on top of the shared RPCs. */
export function supabaseFeedStore(rpc: Rpc): FeedStore {
  return {
    async read(key) {
      const { data, error } = await rpc('feed_cache_read', { p_key: key });
      if (error || !data || data.payload === undefined || data.payload === null) return null;
      return { payload: data.payload, age_s: Number(data.age_s ?? 0), fresh: data.fresh === true };
    },
    async begin(key, host, perMinute, app) {
      const { data, error } = await rpc('feed_cache_begin', { p_key: key, p_host: host, p_per_minute: perMinute, p_app: app });
      if (error) return 'fetch'; // the cache is an optimisation: never block a read on it
      return data === 'wait' || data === 'over_budget' ? data : 'fetch';
    },
    async write(key, source, payload, ttlSec, app) {
      await rpc('feed_cache_write', { p_key: key, p_source: source, p_payload: payload, p_ttl_s: Math.max(5, Math.round(ttlSec)), p_app: app });
    },
  };
}

/**
 * Same request = same key, whoever asks. Query params are sorted, and the time zone
 * is dropped (every adapter parses kick-offs as ISO with an offset, so the zone is
 * presentation only). The language stays: names differ per language.
 */
export function canonicalKey(raw: string): string {
  try {
    const u = new URL(raw);
    const ps = [...u.searchParams.entries()]
      .filter(([k]) => k.toLowerCase() !== 'timezonename')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const q = ps.map(([k, v]) => `${k}=${v}`).join('&');
    return `${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}${q ? '?' + q : ''}`;
  } catch {
    return raw;
  }
}

/** The URL actually fetched: the canonical form, in UTC, so every app asks the exact same thing. */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.searchParams.has('timezoneName')) u.searchParams.set('timezoneName', 'UTC');
    return u.toString();
  } catch {
    return raw;
  }
}

export interface CachePolicy {
  /** seconds a copy is fresh; may look at the payload (a finished game never changes) */
  ttl(url: URL, payload: any): number;
  /** shared requests / minute allowed against this host, all apps together */
  perMinute(host: string): number;
  /** a copy older than this is never served, even as a fallback */
  staleMaxSec: number;
}

/**
 * How long a copy of one 365scores game lives. Six hours only for a game that is over AND old enough for the
 * provider to have finished correcting it; a suspended game is re-read like a live one.
 */
const live365 = (g: any) => g && Number(g.statusGroup) === 3;
const gameTtl = (g: any, live: number, waiting: number): number => {
  if (ended365(g)) {
    const age = Date.now() - Date.parse(String(g.startTime ?? ''));
    return g.justEnded || !(age > 3 * 3600e3) ? 120 : age > 12 * 3600e3 ? 6 * 3600 : 1800;
  }
  if (live365(g) || (g && Number(g.statusGroup) === 4)) return live;
  return waiting;
};

/** Defaults tuned for the free sources the universe uses today. */
export const DEFAULT_POLICY: CachePolicy = {
  ttl(url, p) {
    const path = url.pathname;
    if (url.host.includes('365scores')) {
      // Sportradar play-by-play relayed by 365scores (timed corners / offsides)
      if (url.host.startsWith('sportradarpbp.')) return /isfinished=true/i.test(url.search) ? 1800 : 60;
      if (/\/game\/stats\/?$/.test(path)) {
        const g = Array.isArray(p?.games) ? p.games[0] : null;
        // filterId=6 is the first half alone: closed once the second half is on
        const half = /filterid=6/i.test(url.search) && Number(g?.gameTime) > 50;
        return gameTtl(g, half ? 600 : 45, 300);
      }
      if (/\/game\/?$/.test(path)) {
        const g = p?.game;
        return gameTtl(g, 20, 120);
      }
      if (/\/games\/(fixtures|results|current)\/?$/.test(path)) return 300;
      if (/\/standings\/?$/.test(path)) return 1800;
      if (/\/search\/?$/.test(path)) return 86400;
      return 120;
    }
    if (url.host.includes('espn.com')) {
      if (/\/summary\/?$/.test(path)) {
        const st = p?.header?.competitions?.[0]?.status?.type;
        return st?.completed ? 6 * 3600 : st?.state === 'in' ? 30 : 300;
      }
      if (/\/scoreboard\/?$/.test(path)) return 60;
      return 600;
    }
    return 60;
  },
  perMinute(host) {
    if (host.includes('365scores')) return 90;
    if (host.includes('espn.com')) return 60;
    if (host.includes('sofascore')) return 20;
    return 30;
  },
  staleMaxSec: 3 * 86400,
};

const cacheSleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Wrap an app's own Http with the shared cache. Same signature in, same out —
 * every adapter keeps working unchanged.
 */
export function sharedHttp(inner: Http, store: FeedStore, app: string, policy: CachePolicy = DEFAULT_POLICY): Http {
  return async function cached(raw: string): Promise<any> {
    const url = canonicalUrl(raw);
    const key = canonicalKey(url);
    let u: URL;
    try { u = new URL(url); } catch { return inner(raw); }

    let prev: { payload: unknown; age_s: number; fresh: boolean } | null = null;
    try { prev = await store.read(key); } catch { prev = null; }
    if (prev?.fresh) return prev.payload;

    let verdict: 'fetch' | 'wait' | 'over_budget' = 'fetch';
    try { verdict = await store.begin(key, u.host, policy.perMinute(u.host), app); } catch { verdict = 'fetch'; }

    if (verdict !== 'fetch') {
      const usable = prev && prev.age_s <= policy.staleMaxSec ? prev.payload : null;
      // someone else is refreshing this exact key right now: a recent copy is good enough
      if (verdict === 'wait' && usable !== null) return usable;
      if (verdict === 'wait') {
        // nothing to fall back on: give them a moment
        for (let i = 0; i < 4; i++) {
          await cacheSleep(700);
          try {
            const again = await store.read(key);
            if (again?.fresh) return again.payload;
          } catch { /* keep waiting */ }
        }
      }
      if (usable !== null) return usable;
      if (verdict === 'over_budget') throw new Error(`feed budget spent for ${u.host}`);
      // waited and nothing arrived: fetch ourselves
    }

    try {
      const payload = await inner(url);
      try { await store.write(key, u.host, payload, policy.ttl(u, payload), app); } catch { /* cache write is best-effort */ }
      return payload;
    } catch (err) {
      if (prev && prev.age_s <= policy.staleMaxSec) return prev.payload; // stale-if-error
      throw err;
    }
  };
}

/* ── supabase/functions/dubid-ingest/_src/standings.ts ──────────────────────── */

/**
 * dubid-ingest/_src/standings.ts — טבלת הליגה הרשמית מ-365scores.
 *
 * ★ למה מהספק ולא מחושבת: המסד מכיר רק מחזורים מאז שהליגה חוברה
 *   (אנגליה ממחזור 8). טבלה מחושבת מהם אומרת "שוחקו: 2" לקבוצה ששיחקה 9 —
 *   טבלה שגויה, לא חסרה.
 *
 * ★ המתאם שמרני: שורה שחסר בה מספר אחד נזרקת, ו-`game.ingest_set_standings`
 *   מסרב לכתוב טבלה שלא כל הקבוצות בה (ולא כל שורה ממופה). כלומר מבנה
 *   תשובה שהשתנה מוביל ל"אין טבלה" — לעולם לא לטבלה שגויה.
 *
 * שם שדה של הספק מופיע רק כאן.
 */

export interface StandingRow {
  teamProviderId: string;
  position: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
  form: string | null;
}

const int = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) ? v
  : typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v.trim())
  : null;

const first = (row: any, keys: string[]): number | null => {
  for (const k of keys) {
    const n = int(row?.[k]);
    if (n !== null) return n;
  }
  return null;
};

/** 365: 1 = ניצחון, 2 = הפסד, 0/3 = תיקו בחלק מהגרסאות — לא מנחשים: רק אותיות מפורשות. */
function formOf(row: any): string | null {
  const f = row?.form ?? row?.recentFormString;
  if (typeof f === 'string' && /^[WDL]{1,10}$/.test(f)) return f;
  return null;
}

/**
 * בוחר את טבלת הליגה מתוך התשובה: הטבלה של המתחרה המבוקש, ואם יש כמה
 * (שלבים/בתים) — זו עם הכי הרבה שורות. ליגה שמתפצלת לפלייאוף תיתן טבלה
 * חלקית → המסד ידחה אותה → המסך מסתיר את המדור. זה הכוונה.
 */
export function parse365Standings(payload: any, competitionId?: number): StandingRow[] {
  const tables: any[] = Array.isArray(payload?.standings) ? payload.standings : [];
  const candidates = tables.filter((t) =>
    Array.isArray(t?.rows) && (competitionId === undefined
      || t?.competitionId === undefined || int(t.competitionId) === competitionId));
  if (candidates.length === 0) return [];
  const table = candidates.reduce((a, b) => (b.rows.length > a.rows.length ? b : a));

  const out: StandingRow[] = [];
  for (const row of table.rows) {
    const id = row?.competitor?.id ?? row?.competitorId;
    if (id === undefined || id === null || String(id) === '') continue;
    const r: StandingRow = {
      teamProviderId: String(id),
      position:     first(row, ['position', 'pos']) ?? -1,
      played:       first(row, ['gamePlayed', 'gamesPlayed', 'played']) ?? -1,
      won:          first(row, ['gamesWon', 'won']) ?? -1,
      drawn:        first(row, ['gamesEven', 'gamesDrawn', 'draws', 'drawn']) ?? -1,
      lost:         first(row, ['gamesLost', 'lost']) ?? -1,
      goalsFor:     first(row, ['for', 'goalsFor', 'scoreFor']) ?? -1,
      goalsAgainst: first(row, ['against', 'goalsAgainst', 'scoreAgainst']) ?? -1,
      points:       first(row, ['points', 'pts']) ?? Number.NaN,
      form: formOf(row),
    };
    const counts = [r.position, r.played, r.won, r.drawn, r.lost, r.goalsFor, r.goalsAgainst];
    if (counts.some((n) => n < 0) || !Number.isFinite(r.points)) continue;
    if (r.won + r.drawn + r.lost !== r.played || r.position < 1) continue;
    out.push(r);
  }
  return out.sort((a, b) => a.position - b.position);
}

export function standingsUrl(competitionId: number): string {
  return `https://webws.365scores.com/web/standings/?appTypeId=5&langId=1&timezoneName=UTC&competitions=${competitionId}`;
}

/* ── supabase/functions/dubid-ingest/_src/handler.ts ──────────────────────── */

/**
 * Supabase Edge Function — dubid-ingest
 *
 *   POST /functions/v1/dubid-ingest
 *   x-ingest-token: <INGEST_TOKEN>
 *   { "phase": "auto" | "fixtures" | "live" | "final" | "sweep", "round": 5 }
 *
 * ═══════════════════════════════════════════════════════════════
 *  מה הפונקציה הזו עושה
 * ═══════════════════════════════════════════════════════════════
 *
 *   1. שואלת את המקור הראשי מהו המחזור הנוכחי
 *   2. מושכת לוח + סטטיסטיקה, ומושכת גם את לוח **המחזור הבא**
 *   3. מצליבה מול מקור גיבוי — אי־הסכמה על תוצאה חוסמת פרסום
 *   4. שולחת JSON קנוני אחד ל-`game.ingest_snapshot`
 *   5. מריצה `game.auto_advance()`
 *   6. אם מחזור בשל: מריצה את **מנוע הניקוד הקיים** ואז מפרסמת
 *
 * ★ שלב 6 הוא הסיבה שהפונקציה הזו לא מחשבת ניקוד בעצמה. הניקוד
 *   הרשמי רץ ב-`dubid-score-gameweek`, שמריץ את אותו מנוע TS
 *   שרץ בדפדפן. מימוש שני היה יוצר שני מספרים לאותו מחזור.
 *
 * ★ הפונקציה לא כותבת לשום טבלה. נתיב הכתיבה היחיד הוא ה-RPC.
 *
 * ═══════════════════════════════════════════════════════════════
 *  פריסה — קובץ אחד. אחד.
 * ═══════════════════════════════════════════════════════════════
 *
 * ★ שתי פריסות נכשלו לפני שהמסקנה הזו התקבלה:
 *
 *     `./_lib/ingest/x.ts`  →  Module not found בזמן bundle
 *     שישה קבצים שטוחים      →  500 בכל קריאה, בלי שורה ביומן
 *
 *   עורך ה-Dashboard מוסיף קובץ אחד בשורש בלבד, ואין דרך לוודא
 *   ממנו שכל הקבצים נשמרו ושכל ייבוא נפתר. כל קובץ נוסף הוא
 *   עוד נקודת כשל שקטה.
 *
 *   לכן `index.ts` שנפרס הוא **קובץ בודד ומלא**, בלי שום ייבוא
 *   יחסי. מקור האמת נשאר `ecosystem/feed/` + הקובץ הזה, וה-
 *   `index.ts` נבנה מהם על ידי `scripts/bundle-edge.mjs`.
 *
 * ★ `phase: "ping"` — בדיקה שלא נוגעת ברשת ולא במסד. אם היא
 *   מחזירה 200, הפונקציה נטענה כראוי והבעיה בהמשך. אם גם היא
 *   מחזירה 500, הקובץ לא נטען בכלל. שאלה אחת, תשובה חד־משמעית.
 *
 * ═══════════════════════════════════════════════════════════════
 *  סודות (Settings → Edge Functions)
 * ═══════════════════════════════════════════════════════════════
 *
 *   INGEST_TOKEN            מחרוזת אקראית. מי שלא שולח אותה — נדחה.
 *   SOFASCORE_TOURNAMENT    266   (ליגת העל)
 *   SOFASCORE_SEASON        96740 (עונת 2026/27)
 *   SCORES365_COMPETITION   42
 *
 * `SUPABASE_URL` ו-`SUPABASE_SERVICE_ROLE_KEY` מוזרקים אוטומטית.
 */

/* ★ הייבוא הזה נמחק בבנייה (`scripts/bundle-edge.mjs`) והמודולים
   מוטמעים בקובץ אחד. הוא נשאר כאן כדי שאפשר יהיה לקרוא את
   הקובץ ולעקוב אחרי המקור. */

/** מזהה בנייה — מופיע ב-ping, כדי לדעת איזו גרסה באמת פרוסה. */
const BUILD = 'dubid-ingest/6';

const CORS = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? 'https://dubid.dubelteam.com',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-ingest-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' },
  });

/**
 * רישום כישלון שאינו יכול להיכשל בעצמו.
 *
 * ★★ הבאג שהפונקציה הזו קיימת כדי שלא יחזור ★★
 *
 * הקוד היה `supabase.rpc(...).catch(() => {})`. ב-supabase-js v2
 * הבנאי שמוחזר מ-`rpc()` הוא **thenable בלבד**: יש לו `then`,
 * ואין לו `catch`. כלומר השורה הזו זרקה
 *
 *     TypeError: supabase.rpc(...).catch is not a function
 *
 * **מתוך בלוק ה-catch עצמו.** התוצאה הייתה הגרועה מכולן:
 * השגיאה המקורית נבלעה, הפונקציה קרסה מחוץ לכל טיפול, והפלטפורמה
 * החזירה "Internal Server Error" חלק — בלי גוף, בלי שורה ביומן
 * הריצות, ובלי שום דרך לדעת מה באמת נפל. שלוש שעות של איתור
 * הלכו על שגיאה שהייתה **במטפל בשגיאות**.
 *
 * הכלל: מטפל שגיאות לא מריץ שום דבר שיכול לזרוק, ואם הוא כן —
 * הוא עטוף בעצמו.
 */
async function logFailure(
  supabase: { rpc: (fn: string, args: Record<string, unknown>) => unknown },
  args: Record<string, unknown>,
): Promise<void> {
  try {
    await supabase.rpc('ingest_log_failure', args);
  } catch {
    /* אין לאן לדווח מכאן. הגוף של התשובה עדיין נושא את השגיאה. */
  }
}

/* ------------------------------------------------------------------ *
 *  HTTP אל הספקים
 * ------------------------------------------------------------------ */
/**
 * ★ שלוש החלטות, וכל אחת נובעת מכישלון אמיתי שקורה בשטח:
 *
 *   · User-Agent של דפדפן — בקשה בלי אחד נחסמת על ידי שכבת
 *     ההגנה של האתר, וזה נראה כמו "הספק נפל".
 *   · מרווח בין בקשות — עשרים בקשות ברצף מ-IP של שרת נראות
 *     כמו סריקה. שנייה אחת עולה בכלום ומונעת חסימה.
 *   · ניסיון חוזר פעמיים, ואז ויתור — לא לולאה. פונקציה
 *     שמנסה לנצח תיגמר בטיים־אאוט בלי שום דיווח.
 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

/**
 * ★★ המראות — התיקון ל-403 ★★
 *
 * `api.sofascore.com` החזיר 403 לכל קריאה מה-Edge Function.
 * User-Agent של דפדפן כבר היה כאן ולא הספיק: החסימה היא על
 * מארח ה-API הישיר מכתובות של ספקי ענן, לא על הכותרות.
 *
 * אותו API מוגש גם מ-`www.sofascore.com` (המארח שהאתר עצמו
 * קורא לו) ומ-`api.sofascore.app` (המארח של האפליקציה). שלושתם
 * מחזירים את אותו JSON.
 *
 * לכן: 403/451 אינו כישלון — הוא סיבה לנסות את המראה הבאה
 * עם אותו נתיב בדיוק. הכתובת שעבדה מוחזרת בדיווח, כדי שנדע
 * מה באמת קרה ולא ננחש בפעם הבאה.
 */
const MIRRORS: Record<string, string[]> = {
  'https://api.sofascore.com': [
    'https://api.sofascore.com',
    'https://www.sofascore.com',
    'https://api.sofascore.app',
  ],
};

/** לאיזו מראה עברנו בפועל — מדווח בתשובה. */
const mirrorInUse: Record<string, string> = {};

function mirrorsFor(url: string): string[] {
  try {
    const origin = new URL(url).origin;
    return MIRRORS[origin] ?? [origin];
  } catch {
    return [];
  }
}

function swapOrigin(url: string, origin: string): string {
  try {
    const u = new URL(url);
    const o = new URL(origin);
    u.protocol = o.protocol; u.host = o.host;
    return u.toString();
  } catch {
    return url;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** כותרות של דפדפן אמיתי, כולל Referer — בלעדיו נחסמים. */
function browserHeaders(target: string): HeadersInit {
  let site = 'https://www.sofascore.com';
  try { site = new URL(target).origin.replace('api.', 'www.'); } catch { /* ignore */ }
  return {
    'user-agent': UA,
    accept: 'application/json, text/plain, */*',
    'accept-language': 'en-US,en;q=0.9,he;q=0.8',
    referer: site + '/',
    origin: site,
    'cache-control': 'no-cache',
  };
}

/** ניסיון יחיד, בלי מראות ובלי ניסיון חוזר. מחזיר גם קוד ומצב. */
export async function probeOnce(
  url: string,
  sampleBytes = 220,
): Promise<{ url: string; status: number; ok: boolean; sample?: string; error?: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: browserHeaders(url) });
    clearTimeout(timer);
    const text = await res.text();
    return { url, status: res.status, ok: res.ok, sample: text.slice(0, sampleBytes) };
  } catch (err) {
    clearTimeout(timer);
    return { url, status: 0, ok: false, error: String(err) };
  }
}

function makeHttp(gapMs = 900) {
  let last = 0;

  return async function http(url: string): Promise<any> {
    const mirrors = mirrorsFor(url);
    /* המראה שכבר הוכיחה את עצמה בריצה הזו עולה לראש התור. */
    const origin0 = mirrors[0] ?? '';
    const preferred = mirrorInUse[origin0];
    const order = preferred
      ? [preferred, ...mirrors.filter((m) => m !== preferred)]
      : mirrors;

    let lastErr: unknown = new Error(`אין מארח לכתובת ${url}`);

    for (const origin of order.length ? order : ['']) {
      const target = origin ? swapOrigin(url, origin) : url;

      for (let attempt = 0; attempt < 3; attempt++) {
        const wait = last + gapMs - Date.now();
        if (wait > 0) await sleep(wait);
        last = Date.now();

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15_000);
        try {
          const res = await fetch(target, {
            signal: ctrl.signal,
            headers: browserHeaders(target),
          });
          clearTimeout(timer);

          if (res.status === 429 || res.status >= 500) {
            await sleep(1500 * (attempt + 1));
            continue;
          }
          /* ★ חסימה אינה תקלה זמנית — אין טעם לנסות שוב את אותו
             מארח. עוברים למראה הבאה מיד. */
          if (res.status === 403 || res.status === 451) {
            lastErr = new Error(`HTTP ${res.status} ${target}`);
            break;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status} ${target}`);

          if (origin && origin0) mirrorInUse[origin0] = origin;
          return await res.json();
        } catch (err) {
          clearTimeout(timer);
          lastErr = err;
          if (attempt === 2) break;
          await sleep(1200 * (attempt + 1));
        }
      }
    }

    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  };
}

/** מה המראות שנבחרו בפועל — נכנס לדיווח של כל ריצה. */
function mirrorReport(): Record<string, string> {
  return { ...mirrorInUse };
}

/* ------------------------------------------------------------------ *
 *  הריצה
 * ------------------------------------------------------------------ */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  /* ★ טוקן משלו ולא רק service_role: את הפונקציה קורא pg_cron
     דרך pg_net, ואסור ש-URL שדלף יריץ קליטה. */
  const expected = Deno.env.get('INGEST_TOKEN');
  const given = req.headers.get('x-ingest-token');
  if (!expected || given !== expected) return json({ error: 'forbidden' }, 403);

  /**
   * ★★ `db: { schema: 'game' }` — הדבר היחיד שהפיל את הקליטה ★★
   *
   * כל הפונקציות והטבלאות של המוצר יושבות בסכימת `game`.
   * PostgREST מגיש כמה סכימות, אבל **ברירת המחדל היא הראשונה
   * ברשימה** — `public`. לקוח בלי `db.schema` מחפש שם, ומקבל:
   *
   *     Could not find the function public.ingest_snapshot(...)
   *     in the schema cache
   *
   * הקליינט (`src/lib/supabase.ts`) מגדיר את זה מהיום הראשון.
   * ה-Edge Functions לא — ולכן הן נכשלו בקריאה הראשונה למסד.
   */
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { db: { schema: 'game' }, auth: { persistSession: false } },
  );

  const body = await req.json().catch(() => ({} as any));
  const phase: Snapshot['phase'] | 'auto' | 'ping' | 'probe' = body?.phase ?? 'auto';

  /* ★ דופק. בלי רשת, בלי מסד, בלי תלות בשום ספק.
     זו הבדיקה שאומרת "הקובץ נטען והסודות קיימים" — והיא מפרידה
     בין תקלת פריסה לתקלת ריצה בשאלה אחת. */
  if (phase === 'ping') {
    return json({
      ok: true,
      pong: true,
      version: BUILD,
      env: {
        supabaseUrl: Boolean(Deno.env.get('SUPABASE_URL')),
        serviceRole: Boolean(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')),
        tournament: Deno.env.get('SOFASCORE_TOURNAMENT') ?? null,
        season: Deno.env.get('SOFASCORE_SEASON') ?? null,
        competition: Deno.env.get('SCORES365_COMPETITION') ?? null,
      },
    });
  }

  /**
   * ★ בדיקת קווים — `phase: 'probe'`
   *
   * כשמקור נופל, השאלה היחידה שחשובה היא «מה בדיוק הוא מחזיר,
   * מכאן». את זה אי אפשר לבדוק משום מקום אחר: ה-Edge Function
   * היא היחידה שיושבת ברשת שממנה הקריאות באמת יוצאות.
   *
   * לכן היא בודקת בעצמה ומדווחת קודים, בלי לכתוב למסד ובלי
   * לגעת במחזור. `urls` בגוף הבקשה מאפשר לבדוק כתובת חדשה
   * בלי פריסה מחדש.
   */
  /**
   * ★ ניקוד מחדש של מחזור — `phase: 'rescore'`, `gameweekCode`.
   *   אחרי תיקון נתונים (db/69/70: סטטיסטיקה שנרשמה לשחקן הלא נכון).
   *   מריץ את אותו מנוע רשמי (`dubid-score-gameweek`) ומחזיר את הדוח.
   *   לא משנה סטטוס מחזור או פרסום — רק `lineup_scores`.
   */
  if ((phase as string) === 'rescore') {
    const code = typeof body?.gameweekCode === 'string' ? body.gameweekCode : '';
    const { data: gw } = await supabase.from('gameweeks').select('id, code, status').eq('code', code).maybeSingle();
    if (!gw?.id) return json({ ok: false, error: 'gameweek_not_found', code }, 404);
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/dubid-score-gameweek`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}` },
      body: JSON.stringify({ gameweekId: gw.id }),
    });
    let report: any = null;
    try { report = await res.json(); } catch { /* נבדק */ }
    await supabase.rpc('rescore_record', {
      p_gw_code: code, p_ok: res.ok && !!report?.ok, p_report: report ?? { status: res.status },
    });
    return json({ ok: res.ok && !!report?.ok, code, status: res.status, scored: report?.scored ?? null, failures: report?.failures ?? null });
  }

  /**
   * `phase: 'witness'` — the second opinion (db/72, ecosystem/feed/second.ts).
   * Reads the finished matches both games are waiting to have confirmed, asks three free sources, stores what
   * each one said (the database corrects a wrong result from them), and fills a missing team sheet from FIFA.
   */
  if ((phase as string) === 'witness') {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { db: { schema: 'shared' }, auth: { persistSession: false } });
    /* day lists are large and read once: they stay out of the shared database cache on purpose */
    const plain = makeHttp(150);
    const { data: due, error: dueErr } = await db.rpc('witness_due', { p_limit: 30 });
    if (dueErr) return json({ ok: false, error: dueErr.message }, 500);
    const watched = (due ?? []) as Watched[];
    let votes = 0;
    let down: string[] = [];
    if (watched.length) {
      const got = await collectVotes(plain, watched);
      down = got.down;
      const { data: n, error } = await db.rpc('record_votes', {
        p_checked: watched.map((w) => w.ref),
        p_votes: got.votes.map(({ watch, vote }) => ({
          ref: watch.ref, source: vote.source, theirRef: vote.ref, final: vote.final, hg: vote.hg, ag: vote.ag,
        })),
      });
      if (error) return json({ ok: false, error: error.message }, 500);
      votes = Number(n ?? 0);
    }
    /* the correction itself happens in the next database tick: it also knows which published rounds to re-read */

    const sheets: unknown[] = [];
    const { data: gaps } = await supabase.rpc('lineup_gaps');
    for (const g of (gaps ?? []) as any[]) {
      try {
        const live = await plain(fifaMatchUrl(g.fifaRef));
        const home = { id: String(live?.HomeTeam?.IdTeam ?? ''), nameEn: g.home, nameHe: g.homeHe };
        const away = { id: String(live?.AwayTeam?.IdTeam ?? ''), nameEn: g.away, nameHe: g.awayHe };
        const stats = fifaPlayerStats(live, g.fifaRef, home, away);
        if (!stats || !home.id || !away.id || live.HomeTeam.Score !== g.hg || live.AwayTeam.Score !== g.ag) {
          sheets.push({ ref: g.fifaRef, skipped: 'not_complete' });
          continue;
        }
        const { data: rep, error } = await supabase.rpc('ingest_snapshot', {
          p_source: 'fifa',
          p_payload: {
            phase: 'sweep', league: g.league, gameweek: { number: g.round },
            fixtures: [{ providerId: g.fifaRef, home, away, kickoff: g.kickoff, status: 'finished', homeGoals: g.hg, awayGoals: g.ag }],
            stats, alerts: [], raw: [],
          },
        });
        sheets.push({ ref: g.fifaRef, report: error ? error.message : rep });
      } catch (err) { sheets.push({ ref: g.fifaRef, error: String(err).slice(0, 120) }); }
    }
    return json({ ok: true, watched: watched.length, votes, down, sheets });
  }

  if (phase === 'probe') {
    const t = Deno.env.get('SOFASCORE_TOURNAMENT') ?? '266';
    const se = Deno.env.get('SOFASCORE_SEASON') ?? '96740';
    const comp = Deno.env.get('SCORES365_COMPETITION') ?? '42';
    const r = Number.isInteger(body?.round) ? body.round : 4;

    const targets: string[] = Array.isArray(body?.urls) && body.urls.length
      ? body.urls.slice(0, 12).map(String)
      : [
          `https://api.sofascore.com/api/v1/unique-tournament/${t}/season/${se}/rounds`,
          `https://www.sofascore.com/api/v1/unique-tournament/${t}/season/${se}/rounds`,
          `https://api.sofascore.app/api/v1/unique-tournament/${t}/season/${se}/rounds`,
          `https://www.sofascore.com/api/v1/unique-tournament/${t}/season/${se}/events/round/${r}`,
          `https://api.sofascore.app/api/v1/unique-tournament/${t}/season/${se}/events/round/${r}`,
          `https://webws.365scores.com/web/games/results/?appTypeId=5&langId=2&competitions=${comp}`,
          `https://webws.365scores.com/web/games/fixtures/?appTypeId=5&langId=2&competitions=${comp}`,
        ];

    /* ★ דגימה ארוכה (עד 60KB) כדי לאמת מבנה תשובה חדש לפני שכותבים לו מתאם. */
    const sampleBytes = Math.min(Math.max(Number(body?.sampleBytes) || 220, 220), 60_000);
    const results = [];
    for (const u of targets) {
      results.push(await probeOnce(u, sampleBytes));
      await sleep(400);
    }
    return json({ ok: true, version: BUILD, probe: results });
  }

  /* ★ ליגה: ללא `league` = הליגה הראשית (ישראל), בדיוק כמו קודם.
     ליגה משנית (יוון) רצה על 365scores בלבד — אין לה מקור ראשי. */
  const league: string | null = typeof body?.league === 'string' && body.league ? body.league : null;
  /* ★ sofascore מחזיר 403 מכל ה-Edge (נבדק) — כל טיק נכשל ויצר רעש והתראות.
     כבוי כברירת מחדל; 365scores הוא המקור. להפעלה חוזרת: SOFASCORE_ENABLED=1. */
  const isPrimary = Deno.env.get('SOFASCORE_ENABLED') === '1' && (league === null || body?.primary === true);
  const gwPrefix: string = typeof body?.gwPrefix === 'string' && body.gwPrefix ? body.gwPrefix : 'gw-';
  const gwCode = (n: number) => `${gwPrefix}${n}`;
  const leaguePart = league ? { league } : {};

  /* ★ מטמון משותף עם אופסיידס (ecosystem/feed/cache.ts + ecosystem/sql/0005_feed_cache.sql):
     אותה בקשה נמשכת פעם אחת לשתי האפליקציות בתוך ה-TTL, תקציב בקשות אחד לכל מארח,
     ובנפילה של המקור — העותק הטוב האחרון. */
  const sharedDb = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { db: { schema: 'shared' }, auth: { persistSession: false } },
  );
  const http = sharedHttp(makeHttp(), supabaseFeedStore((fn, args) => sharedDb.rpc(fn, args) as any), 'dubid');
  const primary = createSofascore(http, {
    tournamentId: Number(Deno.env.get('SOFASCORE_TOURNAMENT') ?? 266),
    seasonId: Number(Deno.env.get('SOFASCORE_SEASON') ?? 96740),
  });
  const backup = createScores365(http, {
    competitionId: Number(body?.competition365 ?? Deno.env.get('SCORES365_COMPETITION') ?? 42),
  });

  let round: number | null = Number.isInteger(body?.round) ? body.round : null;
  const done: unknown[] = [];

  try {
    /* ── 1. איזה מחזור ─────────────────────────────────────── */
    let source = primary;
    let usedBackup = false;

    if (!isPrimary) {
      usedBackup = true;
      source = backup as unknown as typeof primary;
      if (round === null) round = await backup.currentRound();
    } else if (round === null) {
      try {
        round = await primary.currentRound();
      } catch (err) {
        /* ★ המקור הראשי נפל — המחזור עדיין צריך להתקדם. */
        usedBackup = true;
        source = backup as unknown as typeof primary;
        round = await backup.currentRound();
        await logFailure(supabase, {
          p_source: 'sofascore', p_phase: 'fixtures',
          p_gw_code: null, p_error: String(err),
        });
      }
    }

    /* ── 2. לוח + סטטיסטיקה ──────────────────────────────────
       ★ גם כשהמחזור התבקש במפורש (השלמה) — מקור ראשי שנחסם לא
         עוצר את הריצה. עוברים לגיבוי, שהוא כבר מקור סטטיסטיקה. */
    let fixtures: Fixture[];
    let raw: RawBlob[];
    try {
      ({ fixtures, raw } = await source.round(round!));
    } catch (err) {
      if (usedBackup) throw err;
      usedBackup = true;
      source = backup as unknown as typeof primary;
      await logFailure(supabase, {
        p_source: 'sofascore', p_phase: 'fixtures',
        p_gw_code: gwCode(round!), p_error: String(err),
      });
      ({ fixtures, raw } = await backup.round(round!));
    }
    const alerts: Alert[] = [];

    const wantStats = phase === 'auto' || phase === 'live'
      || phase === 'final' || phase === 'sweep';

    let stats: Snapshot['stats'] = [];
    let meta: SquadMeta | undefined;
    if (wantStats) {
      const got = await source.stats(fixtures);
      stats = got.stats;
      alerts.push(...got.alerts);
      raw.push(...got.raw);
      meta = (got as { meta?: SquadMeta }).meta;
    }

    /* ★ המקור הראשי ענה על הלוח אבל לא נתן סטטיסטיקה (חסימה חלקית):
       משחק שהתחיל ואין לו ולו שורה אחת → משלימים מהגיבוי, כקליטה
       נפרדת תחת שמו. אותם משחקים בדיוק (מפתח: מחזור + בית + חוץ),
       אז אין כפילות. */
    const started = fixtures.filter((f) => f.status === 'live' || f.status === 'finished');
    if (wantStats && !usedBackup && started.length > 0 && stats.length === 0) {
      try {
        const b = await backup.round(round!);
        const bs = await backup.stats(b.fixtures);
        const { data: fb, error: fbErr } = await supabase.rpc('ingest_snapshot', {
          p_source: backup.name,
          p_payload: {
            phase: 'sweep', ...leaguePart, gameweek: { number: round! },
            fixtures: b.fixtures, stats: bs.stats, alerts: bs.alerts,
            raw: [...b.raw, ...bs.raw],
          } satisfies Snapshot,
        });
        if (fbErr) throw new Error(fbErr.message);
        done.push({ statsFallback: { source: backup.name, players: bs.stats.length, report: fb } });
      } catch (err) {
        await logFailure(supabase, {
          p_source: 'scores365', p_phase: 'sweep',
          p_gw_code: gwCode(round!), p_error: `stats fallback: ${String(err)}`,
        });
      }
    }

    /* ── 3. הצלבה מול הגיבוי ───────────────────────────────── */
    if (!usedBackup) {
      try {
        const b = await backup.round(round!);
        const rec = reconcileFixtures(fixtures, b.fixtures);
        alerts.push(...rec.alerts);
        done.push({ reconciled: rec.compared, agreed: rec.agreed });
      } catch (err) {
        alerts.push({
          kind: 'source_down', severity: 'warn',
          detail: { source: 'scores365', error: String(err) },
        });
      }
    }

    /* ── 4. כתיבה — קריאה אחת, טרנזקציה אחת ────────────────── */
    const snapshot: Snapshot = {
      phase: phase === 'auto' ? 'sweep' : (phase as Snapshot['phase']),
      ...leaguePart,
      gameweek: { number: round! },
      fixtures, stats, alerts, raw,
    };

    const { data: report, error } = await supabase.rpc('ingest_snapshot', {
      p_source: usedBackup ? backup.name : primary.name,
      p_payload: snapshot,
    });
    if (error) throw new Error(`ingest_snapshot: ${error.message}`);
    done.push({ ingest: report });

    /* ── 4b. מטא־דאטה של הסגל: שווי שוק וזמינות ─────────────
       ★ אחרי הקליטה ולא לפניה: המיפוי בין מזהה הספק לשחקן
         נוצר בתוך `ingest_snapshot`, ובלעדיו כל שורה כאן
         הייתה נופלת על "שחקן לא מופה". */
    if (meta && (meta.marketValues.length > 0 || meta.availability.length > 0)) {
      const source = primary.name;

      const { data: valueReport } = await supabase.rpc('ingest_set_market_values', {
        p_rows: meta.marketValues.map((v) => ({ ...v, source })),
      });
      const { data: availReport } = await supabase.rpc('ingest_set_availability', {
        p_rows: meta.availability.map((a) => ({ ...a, source })),
      });
      done.push({ marketValues: valueReport, availability: availReport });

      /* ★ תמחור מחדש רק כששווי באמת זז. הפעימה רצה כל עשר
         דקות; תמחור מחדש בכל אחת מהן הוא עומס על כלום, והוא
         גם היה מייצר רעש ביומן הביקורת. */
      if ((valueReport as any)?.updated > 0) {
        const { data: priceReport } = await supabase.rpc('admin_reprice_from_market', {
          p_dry_run: false,
        });
        done.push({ reprice: priceReport });
      }
    }

    /* ── 4c. טבלת הליגה הרשמית ────────────────────────────────
       ★ בקשה אחת לליגה. המסד מסרב לטבלה חלקית/לא ממופה, כך שמבנה
         תשובה שהשתנה = אין טבלה במסך, לעולם לא טבלה שגויה. כישלון כאן
         לא מפיל את הקליטה. */
    if (league) {
      try {
        const comp = Number(body?.competition365 ?? Deno.env.get('SCORES365_COMPETITION') ?? 42);
        const rows = parse365Standings(await http(standingsUrl(comp)), comp);
        if (rows.length > 0) {
          const { data: st, error: stErr } = await supabase.rpc('ingest_set_standings', {
            p_league: league, p_source: 'scores365', p_rows: rows,
          });
          done.push({ standings: stErr ? `error: ${stErr.message}` : st });
        } else {
          done.push({ standings: 'no_rows' });
        }
      } catch (err) {
        done.push({ standings: `error: ${String(err)}` });
      }
    }

    /* ── 5. המחזור הבא — לוח בלבד, כדי שייווצר בזמן ───────── */
    //  ★ בלי זה, המחזור הבא נולד רק אחרי שהנוכחי פורסם, והמשתמש
    //    מגלה את המשחקים שלו יום לפני הדדליין.
    try {
      const next = await source.round(round! + 1);
      if (next.fixtures.length > 0) {
        const { data: nextReport } = await supabase.rpc('ingest_snapshot', {
          p_source: usedBackup ? backup.name : primary.name,
          p_payload: {
            phase: 'fixtures',
            ...leaguePart,
            gameweek: { number: round! + 1 },
            fixtures: next.fixtures,
            stats: [], alerts: [], raw: next.raw,
          } satisfies Snapshot,
        });
        done.push({ nextRound: nextReport });
      }
    } catch {
      /* המחזור הבא עוד לא פורסם — מצב תקין לחלוטין */
    }

    /* ── 6. מחזור החיים ────────────────────────────────────── */
    const { data: advance, error: advErr } = await supabase.rpc('auto_advance');
    if (advErr) throw new Error(`auto_advance: ${advErr.message}`);
    done.push({ advance });

    /* ── 7. ניקוד רשמי ואז פרסום ───────────────────────────── */
    const ready = (advance as any)?.readyToPublish as string | null;
    if (ready) {
      const { data: gw } = await supabase
        .from('gameweeks').select('id').eq('code', ready).single();

      if (gw?.id) {
        const scored = await fetch(
          `${Deno.env.get('SUPABASE_URL')}/functions/v1/dubid-score-gameweek`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
            },
            body: JSON.stringify({ gameweekId: gw.id }),
          },
        );

        /* ★ הדוח, לא קוד ה-HTTP. «200» אינו «נוקדו כולם»: בעבר
           פרסום קרה גם כשלא נוקד אף הרכב. השער האטומי במסד
           (`publish_scored_gameweek`) משווה את הדוח למה שהוא סופר. */
        let report: any = null;
        try { report = await scored.json(); } catch { /* נבדק מיד */ }

        if (!scored.ok || !report || typeof report.fingerprint !== 'string') {
          await logFailure(supabase, {
            p_source: 'scoring', p_phase: 'final',
            p_gw_code: ready,
            p_error: `score-gameweek ${scored.status}${report?.error ? ` ${report.error}` : ''}`,
          });
          done.push({ publish: 'skipped_scoring_failed' });
        } else {
          const failures = Array.isArray(report.failures) ? report.failures.length : 0;
          const { data: gate, error: pubErr } = await supabase.rpc('publish_scored_gameweek', {
            p_gw_code: ready,
            p_scored: Number(report.scored ?? 0),
            p_fingerprint: report.fingerprint,
            p_failures: failures,
          });
          if (pubErr) {
            done.push({ publish: `failed: ${pubErr.message}` });
          } else if (gate && gate.ok === false) {
            /* סירוב הוא ערך, לא חריגה: ההתראה והביקורת כבר נכתבו
               במסד, והפעימה הבאה תנסה שוב. */
            done.push({ publish: `refused: ${gate.reason}` });
          } else {
            done.push({ publish: ready });
          }
        }
      }
    }

    return json({ ok: true, round, source: usedBackup ? 'backup' : 'primary',
                  mirrors: mirrorReport(), done });

  } catch (err) {
    /* ★ התשובה נבנית **לפני** הרישום. אם הרישום ייפול, המשתמש
       עדיין מקבל את השגיאה האמיתית בגוף התשובה — וזה מה
       שמופיע בכרטיס "פעימות" במסך הקליטה. */
    const response = json({ ok: false, error: String(err), round,
                            mirrors: mirrorReport() }, 500);

    await logFailure(supabase, {
      p_source: 'dubid-ingest',
      p_phase: phase === 'auto' ? 'sweep' : String(phase),
      p_gw_code: round ? gwCode(round) : null,
      p_error: String(err),
    });

    return response;
  }
});

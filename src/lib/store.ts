/**
 * lib/store.ts — מקור האמת.
 *
 * ═══════════════════════════════════════════════════════════════
 * ★ מה השתנה: Supabase החליף את localStorage
 * ═══════════════════════════════════════════════════════════════
 *
 * עד הסבב הזה כל ההגשות והתוצאות חיו ב-localStorage. זה עבד
 * מצוין להדגמה ולא עובד בכלל למשחק: כל מכשיר ראה דירוג אחר, שתי
 * לשוניות אצל אותו אדם היו שתי תחרויות נפרדות, והאדמין הזין
 * תוצאות שאף אחד חוץ ממנו לא ראה.
 *
 * עכשיו: **Supabase הוא מקור האמת, ורק הוא.** `localStorage` לא
 * מחזיק שום נתון של המשחק — לא הגשות, לא תוצאות, ולא טיוטות.
 * מה שיושב במכשיר הוא סשן ההזדהות בלבד, כמו עוגיית התחברות.
 *
 * ★ למה גם המטמון הוסר, לא רק הכתיבה
 *
 * מטמון קריאה נשמע תמים. הוא לא: הגשה ותוצאה קיימות כדי שכולם
 * יראו את **אותו** מספר, ומטמון במכשיר מחזיר בדיוק את המצב שבו
 * שני אנשים מסתכלים על אותה טבלה ורואים שני דירוגים. עדיף מסך
 * שאומר "לא מחובר" ממסך שמציג מספר ישן כאילו הוא נכון.
 *
 * ═══════════════════════════════════════════════════════════════
 * ★ למה הקריאות נשארו סינכרוניות
 * ═══════════════════════════════════════════════════════════════
 *
 * `listEntries()` ו-`getResults()` נקראות בתוך רינדור, בשמונה
 * מקומות. להפוך אותן ל-`async` היה אומר לכתוב מחדש כל מסך במוצר
 * — עשרות מצבי טעינה חדשים, כל אחד עם באג משלו.
 *
 * במקום זה יש **תמונת מצב בזיכרון**. היא מתמלאת מ-Supabase
 * (`hydrate`), מתעדכנת בזמן אמת, ומודיעה ל-React דרך אותו
 * `subscribeToStore` שכבר היה. הקריאות נשארות מיידיות, והנתונים
 * מגיעים מהשרת. אף קומפוננטה לא ידעה שמשהו השתנה.
 *
 * **הכתיבות, לעומת זאת, נהיו אסינכרוניות בכוונה.** הגשת הרכב
 * יכולה להידחות על ידי השרת (עבר הדדליין, שני שחקנים מאותה
 * קבוצה). עדכון אופטימי היה מראה למשתמש "נשמר" ואז מוחק לו את
 * ההרכב. במשחק תחרותי זה בלתי נסלח — ולכן המסך מחכה לתשובה.
 */
import { selectedLeague } from './league.ts';
import { onRevision } from './revisionBus.ts';
import type { Lineup, PlayerPerformance, TeamOutcome } from './scoring/types.ts';
import { supabase } from './supabase.ts';
import { hydrateAds } from './adsStore.ts';
import type { HouseAd } from './houseAds.ts';
import { ensureIdentity, currentIdentity } from './identity.ts';
import { refreshLiveData, currentGameweekCode } from './liveData.ts';
import { GAMEWEEK } from '../data/fixtures.ts';
import { tr } from './i18n/dict.ts';

/* ★★ אין כאן יותר מפתחות `localStorage`. ★★
 *
 * היו שלושה: הגשות, תוצאות, וסשן אדמין. כולם הוסרו.
 *
 * ★ למה מטמון של דירוג הוא לא "אופטימיזציה"
 *
 * הגשה ותוצאה הן דאטה **משותפת**: הן קיימות כדי שכולם יראו את
 * אותו מספר. מטמון במכשיר הופך אותן לפרטיות — ואז שני אנשים
 * שמסתכלים על אותה טבלה רואים שני דירוגים, וכל אחד בטוח שהוא
 * צודק. זה בדיוק המצב שהמעבר ל-Supabase בא לסיים.
 *
 * מה שנשאר במקומו: `live: false`, ומסך שאומר "לא מחובר" במקום
 * להציג מספר ישן כאילו הוא נכון.
 */

export interface LineupEntry {
  id: string;
  /** נשאר לתאימות. במצב מקוון הזהות היא הסשן, לא קוד. */
  magicCode: string;
  /** שם המאמן — הזהות של האדם. */
  displayName: string;
  /**
   * שם הקבוצה — הזהות של ה**הרכב**.
   *
   * ★ שני שמות ולא אחד: השם הפרטי מזהה, שם הקבוצה משתתף. זה
   *   ההבדל בין טבלה של שמות פרטיים לבין ליגה.
   */
  teamName?: string | null;
  gameweekId: string;
  mode: 'full' | 'five';
  userId: string;
  lineup: Lineup;
  submittedAt: string;
  /**
   * ★ ההרכב מוסתר כי המחזור עדיין פתוח.
   *
   * לפני הנעילה השרת מחזיר את **המשתתף** בלי ה**הרכב**: שם,
   * שם קבוצה וחותמת זמן, ו-`slots: []`. כך הטבלה מראה שהמחזור
   * מאוכלס בלי לאפשר להעתיק בחירות דקה לפני הנעילה.
   *
   * מסך שמקבל `hidden` חייב להציג משתתף ולא לנקד אותו — הרכב
   * ריק היה מקבל 0 ונראה כמו מישהו שנכשל.
   */
  hidden?: boolean;
  /** משתתף שנוצר על ידי האדמין. מוצג, לא מוסתר. */
}

export interface FixtureScore {
  fixtureId: string;
  homeGoals: number;
  awayGoals: number;
  final: boolean;
}

export interface GameweekResults {
  gameweekId: string;
  performances: Record<string, PlayerPerformance>;
  outcomes: Record<string, TeamOutcome>;
  fixtureScores: Record<string, FixtureScore>;
  /**
   * ★ סופי. האדמין לחץ "סיום מחזור".
   *
   * נשאר בדיוק כפי שהיה — כל מסך שקורא אותו לא צריך להשתנות.
   * מה שהוא **לא** אומר יותר: "מותר להראות מספרים". לזה יש
   * עכשיו `live`.
   */
  published: boolean;
  /**
   * ★ חי. ההרכבים נעולים והמחזור עוד לא נסגר.
   *
   * זה הדגל שפותח את הניקוד באמצע השבוע. הוא נגזר בשרת
   * מאותו תנאי שנועל את ההגשות (`now() >= lock_at`), ולכן
   * הוא לא תלוי בכך שמישהו יזכור ללחוץ "נעילה".
   */
  live: boolean;
  /** מספר המשחקים במחזור, ומתוכם כמה כבר הסתיימו. */
  fixturesTotal: number;
  fixturesFinal: number;
  /** הסטטוס כלשונו בשרת — לתצוגת ניהול. */
  status?: string;
  /**
   * ★ מתי באמת נכנס עדכון אחרון, ולא "עכשיו".
   *
   * ריק כשעוד לא נכנסה שום סטטיסטיקה למחזור. מסך שמציג
   * "עודכן לפני רגע" כשלא קרה כלום הוא מסך שמלמדים לא
   * להאמין לו.
   */
  updatedAt: string | null;
}

/**
 * ★ מתי מותר להראות מספרים.
 *
 * מקום אחד לשאלה הזו. קודם כל מסך שאל `results.published`
 * בעצמו — ולכן הוספת מצב שלישי הייתה דורשת לתקן שבעה מסכים
 * ולשכוח אחד.
 */
export function scoringVisible(results: GameweekResults): boolean {
  return (results.published || results.live)
      && Object.keys(results.performances).length > 0;
}

/** ★ המספרים על המסך עדיין יכולים לזוז. */
export function scoringIsLive(results: GameweekResults): boolean {
  return !results.published && results.live;
}

export interface GameweekState {
  code: string;
  number: number;
  status: string;
  lockAt: string;
  firstKickoffAt: string;
  /** distinct user_id עם הגשה — זהה ל-managers (db/66). */
  entrants: number;
  /** ★ db/66: מאמנים ייחודיים / הגשות. */
  managers?: number;
  lineups?: number;
  /** ★ שדות ההתקדמות מ-`db/24`. אופציונליים — מסד ישן לא מחזיר אותם. */
  locked?: boolean;
  published?: boolean;
  fixturesTotal?: number;
  fixturesFinal?: number;
  fixturesLive?: number;
  lastEventAt?: string | null;
}

/* ================================================================== */
/* תמונת המצב                                                          */
/* ================================================================== */

interface Snapshot {
  entries: LineupEntry[];
  results: Record<string, GameweekResults>;
  gameweek: GameweekState | null;
  /** `false` = עובדים מהמטמון בלבד. המסך יכול להגיד את זה למשתמש. */
  live: boolean;
  loading: boolean;
  /** קוד השגיאה האחרונה מהשרת, אם יש. */
  lastError: string | null;
}

const snapshot: Snapshot = {
  entries: [],
  results: {},
  gameweek: null,
  live: false,
  loading: true,
  lastError: null,
};

function notify() {
  try {
    window.dispatchEvent(new Event('dubid:store'));
  } catch {
    /* SSR / לא בדפדפן */
  }
}

export function storeStatus(): { live: boolean; loading: boolean; error: string | null } {
  return { live: snapshot.live, loading: snapshot.loading, error: snapshot.lastError };
}

/* ------------------------------------------------------------------ */
/* מעבר ממצב הדגמה למשחק אמיתי                                          */
/* ------------------------------------------------------------------ */

/**
 * ★ ניקוי חד-פעמי של כל מה שנשאר במכשירים.
 *
 * במהלך הפיתוח נצברו במכשירים הגשות, תוצאות וטיוטות — כולן
 * במפתחות `dubid.*`. הן כבר לא נקראות על ידי שום קוד, אבל הן
 * עדיין שם, והן מבלבלות: מי שיפתח DevTools יראה "הגשה" שאינה
 * קיימת בשום מקום בעולם.
 *
 * העלאת `DATA_EPOCH` = ניקוי נוסף בכניסה הבאה.
 *
 * ⚠ **לא נמחק:** `sb-*` — סשן ההזדהות של Supabase. מחיקה שלו
 *   הייתה מנתקת את המשתמש מכל מה שהגיש. זו הזהות, לא הדאטה.
 */
const DATA_EPOCH = 'gw2-server-only-1';
const EPOCH_KEY = 'dubid.epoch.v1';

export function purgeLocalGameData(): number {
  try {
    if (localStorage.getItem(EPOCH_KEY) === DATA_EPOCH) return 0;

    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      // כל מפתח של המוצר, חוץ מסמן ה-epoch עצמו.
      if (k.startsWith('dubid.') && k !== EPOCH_KEY) doomed.push(k);
    }
    for (const k of doomed) localStorage.removeItem(k);

    localStorage.setItem(EPOCH_KEY, DATA_EPOCH);
    if (doomed.length) notify();
    return doomed.length;
  } catch {
    return 0;   // מצב פרטי — לא שוברים את האפליקציה בשביל ניקיון
  }
}

/** נשאר בשם הישן לתאימות עם קוד שקורא לו. */
export const purgeDemoDataOnce = purgeLocalGameData;

/* ================================================================== */
/* טעינה מהשרת                                                         */
/* ================================================================== */

function emptyResults(gameweekId: string): GameweekResults {
  return {
    gameweekId,
    performances: {},
    outcomes: {},
    fixtureScores: {},
    published: false,
    live: false,
    fixturesTotal: 0,
    fixturesFinal: 0,
    updatedAt: null,
  };
}

/**
 * ★ נרמול התשובה מהשרת.
 *
 * מסד שעוד לא קיבל את `db/24` מחזיר מפתחות ישנים בלבד. בלי
 * ברירות המחדל האלה `results.live` היה `undefined`, שהוא
 * falsy — כלומר המוצר היה מתנהג בדיוק כמו קודם במקום להישבר.
 * זו התנהגות מכוונת: מיגרציה שלא רצה עדיין לא מפילה מסך.
 */
function normalizeResults(raw: unknown, gameweekId: string): GameweekResults {
  const r = (raw ?? {}) as Partial<GameweekResults>;
  return {
    ...emptyResults(gameweekId),
    ...r,
    gameweekId,
    published: r.published === true,
    live: r.live === true,
    fixturesTotal: Number(r.fixturesTotal ?? 0),
    fixturesFinal: Number(r.fixturesFinal ?? 0),
    updatedAt: r.updatedAt ?? null,
  };
}

let hydrating: Promise<void> | null = null;
let activeGameweek = '';

/**
 * מביא הכל מהשרת. קריאות מקבילות מתאחדות.
 *
 * ★ כישלון כאן אינו קטלני. התמונה נשארת מה שהייתה (מטמון או ריק),
 *   `live` נופל ל-`false`, והמסך יכול להגיד "לא מחובר" במקום
 *   להציג דירוג ישן כאילו הוא נכון.
 */
export function hydrate(gameweekId: string, force = false): Promise<void> {
  /* ★ האיחוד תקף רק לאותו מחזור.
     קודם `hydrate('gw-3')` שנקראה בזמן ש-`hydrate('gw-2')`
     באוויר קיבלה את ההבטחה של gw-2, לא טענה את gw-3 מעולם,
     והשאירה `activeGameweek` על gw-2 — כך שכל `refresh()`
     אחר כך (כולל אחרי הגשה) משך את המחזור הלא נכון. */
  if (hydrating && !force && activeGameweek === gameweekId) return hydrating;
  activeGameweek = gameweekId;

  hydrating = (async () => {
    snapshot.loading = true;
    notify();
    try {
      await ensureIdentity();

      const [entriesRes, resultsRes, stateRes] = await Promise.all([
        supabase.rpc('entries', { p_gw_code: gameweekId }),
        supabase.rpc('results', { p_gw_code: gameweekId }),
        supabase.rpc('gameweek_state', { p_gw_code: gameweekId }),
      ]);

      if (entriesRes.error || resultsRes.error) {
        throw entriesRes.error ?? resultsRes.error;
      }

      /* ★ db/65: לפני הנעילה גם המערך של אחרים מוסתר (null) — נרמול למחרוזת ריקה. */
      snapshot.entries = ((entriesRes.data ?? []) as LineupEntry[]).map((e) => (
        e.lineup && e.lineup.formation == null ? { ...e, lineup: { ...e.lineup, formation: '' } } : e));
      const r = normalizeResults(resultsRes.data, gameweekId);
      snapshot.results = { ...snapshot.results, [gameweekId]: r };
      snapshot.gameweek = (stateRes.data ?? null) as GameweekState | null;
      snapshot.live = true;
      snapshot.lastError = null;
    } catch (err) {
      /* ★ התמונה **לא** מוחלפת בכלום.
         מה שכבר נטען נשאר על המסך, `live` נופל, ומסך הסטטוס
         אומר שהחיבור אבד. מה שאין — אין, ואין מאיפה להמציא. */
      snapshot.live = false;
      snapshot.lastError = errorCode(err);
    } finally {
      snapshot.loading = false;
      hydrating = null;
      notify();
    }
  })();

  return hydrating;
}

/** רענון יזום — אחרי כתיבה, או כשהטאב חוזר לפוקוס. */
export function refresh(): Promise<void> {
  return activeGameweek ? hydrate(activeGameweek, true) : Promise.resolve();
}

/**
 * ★ זמן אמת.
 *
 * בלי זה, משתמש שהאדמין פרסם לו תוצאות היה צריך לרענן את הדף
 * כדי לראות אותן. עם זה, הדירוג נפתח על המסך שלו בזמן שהוא
 * מסתכל עליו — וזה בדיוק הרגע שהמוצר קיים בשבילו.
 *
 * `postgres_changes` על שלוש טבלאות בלבד. כל אירוע גורר רענון
 * מלא ולא עדכון חלקי: הרענון הוא שלוש שאילתות זולות, ועדכון
 * חלקי הוא מקור לחוסר עקביות שקשה לאתר.
 */
export function startRealtime(gameweekId: string): () => void {
  /* ★ הוספה: `game.data_revision`.
     שלוש ההאזנות המקוריות נשארות — הן עובדות ברגע שהטבלאות
     בפרסום. `data_revision` הוא **הערוץ שתמיד עובד**: `db/13`
     כבר הוסיף אותו לפרסום ונתן לו מדיניות SELECT, ו-`db/24`
     חיבר אליו גם את `core.player_match_stats` ואת
     `game.user_lineups`. כלומר: כל עדכון תוצאה במהלך המחזור
     מעלה מונה אחד, וכל מכשיר פתוח מרענן — פעם אחת. */
  /* ★ ערוץ אחד מנותב (lib/revisionBus): רק שינויים שמשנים הגשות/תוצאות/מצב
     המחזור. סטטיסטיקת שחקנים מושכת רק כשהמחזור נעול/חי/בניקוד — במחזור פתוח
     היא מגיעה מליגות ומחזורים אחרים ולא משנה כלום על המסך. */
  const stopRev = onRevision(['user_lineups', 'gameweeks', 'weekly_matches'],
    () => { void hydrate(gameweekId, true); }, 2500);
  const stopStats = onRevision(['player_match_stats'], () => {
    const st = snapshot.gameweek?.status;
    if (st && ['locked', 'live', 'scoring', 'published'].includes(st)) void hydrate(gameweekId, true);
  }, 4000);

  const stopPoll = startLivePolling(gameweekId);

  return () => {
    stopPoll();
    stopRev();
    stopStats();
  };
}

/**
 * ★ רשת הביטחון: סקר תקופתי, רק כשהמחזור חי וכשהטאב פתוח.
 *
 * Realtime הוא WebSocket. הוא נופל — רשת סלולרית שמתחלפת,
 * טאב שהיה ברקע חצי שעה, פרוקסי שסוגר חיבורים. משתמש שיושב
 * מול הטבלה בשבת בערב ורואה מספר קפוא לא יודע שהחיבור נפל;
 * הוא יודע שהמוצר שבור.
 *
 * שלושה כללים ששומרים על זה זול:
 *
 *   1. **רק כשחי.** מחזור פתוח או מפורסם — אין מה לסקור.
 *   2. **רק כשרואים.** טאב מוסתר לא מבקש כלום.
 *   3. **רענון מיידי בחזרה לפוקוס.** זה הרגע שבו המשתמש
 *      באמת מסתכל, וזה גם הרגע שבו הפער הכי גדול.
 *
 * 45 שניות: מספיק צפוף כדי שגול יגיע בזמן שמסתכלים, ורחוק
 * מספיק כדי שלא יעלה יותר משלוש שאילתות זולות בדקה.
 */
const LIVE_POLL_MS = 45_000;

function startLivePolling(gameweekId: string): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;

  const shouldPoll = () => {
    const r = snapshot.results[gameweekId];
    return !!r && r.live && !r.published;
  };

  const tick = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (!shouldPoll()) return;
    void hydrate(gameweekId, true);
  };

  const onVisible = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') tick();
  };

  try {
    timer = setInterval(tick, LIVE_POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
  } catch {
    /* SSR / לא בדפדפן */
  }

  return () => {
    if (timer) clearInterval(timer);
    try {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    } catch { /* noop */ }
  };
}

/**
 * ★ למה זה לא מחזיר סתם "NETWORK".
 *
 * "אין חיבור לשרת" היא ההודעה הכי מתסכלת שאפשר לתת, כי היא
 * נכונה בכל מקרה ולא עוזרת באף אחד. ברוב המקרים אין שום בעיית
 * רשת: המיגרציה לא רצה, הסכימה לא חשופה, או כניסת אורחים כבויה.
 * שלוש בעיות שונות, שלושה תיקונים שונים, ואותה הודעה.
 *
 * PostgREST מבדיל ביניהן — הוא רק לא עושה את זה בעברית:
 *
 *   PGRST202 / 404   הפונקציה לא קיימת    → המיגרציה לא רצה
 *   PGRST106         הסכימה לא חשופה      → Exposed schemas
 *   401 / 403        אין הרשאה            → GRANT או RLS
 *   TypeError        באמת אין רשת
 */
function errorCode(err: unknown): string {
  const e = (err ?? {}) as { message?: unknown; code?: unknown; status?: unknown; name?: unknown };
  const msg = err instanceof Error ? err.message
    : e.message !== undefined ? String(e.message)
    : String(err);
  const code = e.code !== undefined ? String(e.code) : '';
  const status = Number(e.status ?? 0);

  const known = [
    'DEADLINE_PASSED', 'GAMEWEEK_LOCKED', 'GAMEWEEK_NOT_FOUND', 'CAPTAIN_REQUIRED',
    'LINEUP_SIZE', 'PLAYER_NOT_FOUND', 'PLAYER_NOT_IN_SQUAD', 'ADMIN_REQUIRED',
    'AUTH_REQUIRED', 'ALREADY_PUBLISHED', 'OVER_BUDGET',
    'NAME_REQUIRED', 'TEAM_NOT_FOUND', 'PRICE_RANGE', 'BAD_STATUS', 'NO_SEASON',
  ].find((c) => msg.includes(c));
  if (known) return known;

  if (msg.includes('one_player_per_team')) return 'DUPLICATE_TEAM';
  if (msg.includes('no_duplicate_player')) return 'DUPLICATE_PLAYER';

  // --- אבחון תשתית ---
  if (code === 'PGRST106' || msg.includes('not exposed') || msg.includes('schema must be one of')) {
    return 'SCHEMA_NOT_EXPOSED';
  }
  if (code === 'PGRST202' || code === '42883'
      || msg.includes('Could not find the function')
      || msg.includes('does not exist')) {
    return 'MIGRATION_MISSING';
  }
  if (msg.includes('Anonymous sign-ins are disabled') || msg.includes('anonymous_provider_disabled')) {
    return 'ANON_DISABLED';
  }
  if (status === 401 || status === 403 || code === '42501') return 'NO_PERMISSION';
  if (msg.includes('Invalid API key') || msg.includes('JWSError')) return 'BAD_KEY';
  if (msg.includes('Failed to fetch') || e.name === 'TypeError') return 'OFFLINE';

  return 'NETWORK';
}

/** הודעה לקוד שגיאה, בשפה הפעילה (getters). מקום אחד — לא ניסוח לכל מסך. */
export const ERROR_HE: Record<string, string> = {
  get DEADLINE_PASSED() { return tr('board.err.DEADLINE_PASSED'); },
  get GAMEWEEK_LOCKED() { return tr('board.err.GAMEWEEK_LOCKED'); },
  get GAMEWEEK_NOT_FOUND() { return tr('board.err.GAMEWEEK_NOT_FOUND'); },
  get CAPTAIN_REQUIRED() { return tr('board.err.CAPTAIN_REQUIRED'); },
  get LINEUP_SIZE() { return tr('board.err.LINEUP_SIZE'); },
  get PLAYER_NOT_FOUND() { return tr('board.err.PLAYER_NOT_FOUND'); },
  get PLAYER_NOT_IN_SQUAD() { return tr('board.err.PLAYER_NOT_IN_SQUAD'); },
  get DUPLICATE_TEAM() { return tr('board.err.DUPLICATE_TEAM'); },
  get DUPLICATE_PLAYER() { return tr('board.err.DUPLICATE_PLAYER'); },
  get ADMIN_REQUIRED() { return tr('board.err.ADMIN_REQUIRED'); },
  get AUTH_REQUIRED() { return tr('board.err.AUTH_REQUIRED'); },
  get ALREADY_PUBLISHED() { return tr('board.err.ALREADY_PUBLISHED'); },
  get NAME_REQUIRED() { return tr('board.err.NAME_REQUIRED'); },
  get TEAM_NOT_FOUND() { return tr('board.err.TEAM_NOT_FOUND'); },
  get PRICE_RANGE() { return tr('board.err.PRICE_RANGE'); },
  get BAD_STATUS() { return tr('board.err.BAD_STATUS'); },
  get NO_SEASON() { return tr('board.err.NO_SEASON'); },
  get OVER_BUDGET() { return tr('board.err.OVER_BUDGET'); },
  get NETWORK() { return tr('board.err.NETWORK'); },
  get OFFLINE() { return tr('board.err.OFFLINE'); },
  // ★ שלוש ההודעות האלה אומרות **מה לעשות**, לא רק שמשהו נכשל.
  MIGRATION_MISSING: 'המסד לא הוגדר עדיין — חסרות מיגרציות. ראו docs/INSTALL.md שלב 1.',
  SCHEMA_NOT_EXPOSED: 'הסכימות לא חשופות ב-Supabase. Settings → API → Exposed schemas: public, core, game, shared.',
  ANON_DISABLED: 'כניסת אורחים כבויה. Authentication → Providers → Anonymous sign-ins.',
  NO_PERMISSION: 'אין הרשאה לקרוא מהמסד. בדקו GRANT ו-RLS (db/09 §9).',
  BAD_KEY: 'מפתח ה-API לא תקין. בדקו VITE_SUPABASE_PUBLISHABLE_KEY.',
};

export function errorMessageHe(code: string): string {
  return ERROR_HE[code] ?? ERROR_HE.NETWORK;
}

/* ================================================================== */
/* קריאה — סינכרונית, מהתמונה                                          */
/* ================================================================== */

export function listEntries(gameweekId?: string, mode?: 'full' | 'five'): LineupEntry[] {
  return snapshot.entries.filter(
    (e) => (!gameweekId || e.gameweekId === gameweekId) && (!mode || e.mode === mode),
  );
}

/**
 * ההגשה שלי למצב ולמחזור הזה — אם קיימת.
 * זה מה שהופך "טיוטה" ל"הרכב נעול".
 */
export function findMyEntry(
  gameweekId: string, mode: 'full' | 'five', userId: string,
): LineupEntry | undefined {
  const me = currentIdentity()?.id ?? userId;
  return listEntries(gameweekId, mode).find((e) => e.userId === me || e.userId === userId);
}

export function getResults(gameweekId: string): GameweekResults {
  return snapshot.results[gameweekId] ?? emptyResults(gameweekId);
}

export function getGameweekState(): GameweekState | null {
  return snapshot.gameweek;
}

/* ================================================================== */
/* כתיבה — אסינכרונית, דרך השרת                                        */
/* ================================================================== */

/**
 * הגשת הרכב.
 *
 * ★ שימו לב מה **לא** נשלח: מחיר, קבוצה, עמדה. השרת קורא אותם
 *   מהסגל. קליינט ששולח `price: 0` לא מקבל שחקן בחינם.
 */
export async function saveEntry(
  displayName: string,
  gameweekId: string,
  mode: 'full' | 'five',
  _userId: string,
  lineup: Lineup,
  _priceById?: Map<string, number> | Record<string, number>,
  teamName?: string,
): Promise<LineupEntry> {
  const id = await ensureIdentity();

  const slots = lineup.slots
    .filter((s) => s.playerId)
    .map((s) => ({
      slot_no: s.slotNo,
      // המסד מכיר '101'; הקליינט מכיר 'P101'. התרגום כאן, במקום אחד.
      ext_player_id: s.playerId.replace(/^P/, ''),
      is_captain: !!s.isCaptain,
      is_vice: !!s.isVice,
      is_bench: !!s.isBench,
    }));

  /* ★ D10: הגשה היא הלוך-ושוב אחד עם תקרה. כשל רשת/תקרה אינו "נכשל" —
     ייתכן שהשרת כבר קיבל. בודקים בשרת לפני שאומרים למשתמש לנסות שוב, וכך
     אין גם הגשה כפולה וגם לא "נכשל" על הרכב שנקלט. */
  const sameLineup = (e: LineupEntry | undefined): e is LineupEntry => {
    if (!e) return false;
    const want = new Set(slots.map((x) => 'P' + x.ext_player_id));
    const got = e.lineup.slots.filter((x) => x.playerId).map((x) => x.playerId);
    return got.length === want.size && got.every((pid) => want.has(pid));
  };

  let rpcError: string | null = null;
  try {
    const res = await Promise.race([
      supabase.rpc('submit_entry', {
        p_gw_code: gameweekId,
        p_mode: mode,
        p_formation: lineup.formation,
        p_slots: slots,
        p_display_name: displayName.trim() || null,
        p_team_name: teamName?.trim() || null,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), 15_000)),
    ]);
    if (res.error) rpcError = errorCode(res.error);
  } catch (err) {
    rpcError = 'NETWORK';   // תקרה או רשת — בשני המקרים בודקים בשרת
  }

  if (rpcError && rpcError !== 'NETWORK' && rpcError !== 'OFFLINE') throw new Error(rpcError);

  await refresh().catch(() => undefined);
  let mine = findMyEntry(gameweekId, mode, id.id);
  if (rpcError) {
    if (sameLineup(mine)) return mine;          // השרת קיבל — התשובה רק לא הגיעה
    throw new Error(rpcError);
  }
  if (!mine) {
    await refresh().catch(() => undefined);
    mine = findMyEntry(gameweekId, mode, id.id);
  }
  if (mine) return mine;

  // השרת קיבל אבל הרענון לא הספיק. מחזירים ייצוג עקבי כדי שהמסך
  // יתקדם; הרענון הבא יחליף אותו בשורה האמיתית.
  return {
    id: `pending-${Date.now()}`,
    magicCode: '',
    displayName: displayName.trim(),
    teamName: teamName?.trim() || null,
    gameweekId, mode, userId: id.id,
    lineup, submittedAt: new Date().toISOString(),
  };
}

/** ביטול הגשה — חזרה לעריכה. מותר רק לפני הנעילה ולפני פרסום. */
export async function deleteEntry(entryId: string): Promise<void> {
  const entry = snapshot.entries.find((e) => e.id === entryId);
  if (!entry) return;
  const { error } = await supabase.rpc('withdraw_entry', {
    p_gw_code: entry.gameweekId, p_mode: entry.mode,
  });
  if (error) throw new Error(errorCode(error));
  await refresh();
}

/* ------------------------------------------------------------------ */
/* אדמין                                                               */
/* ------------------------------------------------------------------ */

export async function upsertPerformance(
  gameweekId: string, perf: PlayerPerformance,
): Promise<void> {
  const { error } = await supabase.rpc('admin_upsert_player_stat', {
    p_gw_code: gameweekId,
    p_ext_player: perf.playerId.replace(/^P/, ''),
    p_stats: {
      minutes: perf.minutes, goals: perf.goals, assists: perf.assists,
      ownGoals: perf.ownGoals, yellowCards: perf.yellowCards, redCards: perf.redCards,
      saves: perf.saves, penaltiesSaved: perf.penaltiesSaved,
      penaltiesMissed: perf.penaltiesMissed, goalsConceded: perf.goalsConceded,
      cleanSheet: perf.cleanSheet,
    },
  });
  if (error) throw new Error(errorCode(error));
  await refresh();
}

/**
 * תוצאת משחק. ה-`outcomesForFixture` שהקורא מחשב אינו נשלח —
 * המסד גוזר W/D/L מהשערים בעצמו (`core.v_team_match_results`).
 * שני מקורות לאותה עובדה הם שני מקורות שיכולים לא להסכים.
 */
export async function upsertFixtureScore(
  gameweekId: string,
  score: FixtureScore,
  outcomesForFixture: TeamOutcome[],
): Promise<void> {
  const [home, away] = outcomesForFixture;
  if (!home || !away) throw new Error('FIXTURE_TEAMS_MISSING');

  const { error } = await supabase.rpc('admin_upsert_match', {
    p_gw_code: gameweekId,
    p_ext_home: home.teamId.replace(/^T/, ''),
    p_ext_away: away.teamId.replace(/^T/, ''),
    p_home_goals: score.homeGoals,
    p_away_goals: score.awayGoals,
    p_final: score.final,
  });
  if (error) throw new Error(errorCode(error));
  await Promise.all([refresh(), refreshLiveData()]);
}

export async function setPublished(gameweekId: string, published: boolean): Promise<void> {
  const { error } = await supabase.rpc('admin_set_published', {
    p_gw_code: gameweekId, p_published: published,
  });
  if (error) throw new Error(errorCode(error));
  await refresh();
}

/** נשמר לתאימות עם קוד שקורא לו. הכתיבה עצמה עוברת בפונקציות למעלה. */
export async function saveResults(results: GameweekResults): Promise<void> {
  await setPublished(results.gameweekId, results.published);
}

/* ================================================================== */
/* ניהול — הרשאה                                                       */
/* ================================================================== */

/**
 * ★★ מה נמחק מכאן, ולמה זה היה חייב להימחק ★★
 *
 * היו כאן `ADMIN_PIN_HASH`, `tryAdminLogin`, `isAdminSession`,
 * `adminLogout`, ומונה ניסיונות ב-`sessionStorage` — שער סיסמה
 * שרץ **בדפדפן**.
 *
 * הוא יצר מקור אמת שני ל"אני אדמין", והשניים נפרדו: סיסמה נכונה
 * הדליקה את הדגל המקומי, הקריאה לשרת נכשלה, והמשתמש נכנס למסך
 * שבו שום פעולה לא עובדת — ומאז דילג על מסך הכניסה בכל רענון.
 *
 * הפיתוי היה "לחסוך הלוך-ושוב לשרת על שגיאת הקלדה". זה לא שווה
 * מצב שבו המסך פתוח וההרשאה לא קיימת.
 *
 * **עכשיו יש בדיקה אחת, והיא בשרת.** ראו `lib/adminGate.ts`.
 */

/** האם המשתמש הנוכחי אדמין **במסד**. זו הבדיקה היחידה שקובעת. */
export async function isDatabaseAdmin(): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc('is_admin');
    return !error && data === true;
  } catch {
    // ★ ספק = לא. "לא הצלחתי לבדוק" אינו "כן".
    return false;
  }
}

/** הוק-עזר: מרענן קומפוננטה בכל פעם שהחנות משתנה. */
export function subscribeToStore(cb: () => void): () => void {
  window.addEventListener('dubid:store', cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener('dubid:store', cb);
    window.removeEventListener('storage', cb);
  };
}

/* ------------------------------------------------------------------ */
/* קודי קסם — נשאר לתאימות                                             */
/* ------------------------------------------------------------------ */

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function makeMagicCode(): string {
  return (
    'DB-' +
    Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('')
  );
}

/** שחזור לפי שם + קוד. במצב מקוון השחזור עובר ב-`identity.ts`. */
export function findEntry(displayName: string, magicCode: string): LineupEntry | undefined {
  const name = displayName.trim().toLowerCase();
  const code = magicCode.trim().toUpperCase();
  return snapshot.entries.find(
    (e) => e.displayName.trim().toLowerCase() === name && e.magicCode.toUpperCase() === code,
  );
}

/* ================================================================== */
/* אדמין · סגלים                                                       */
/* ================================================================== */

/**
 * ★ למה הסגלים לא היו ניתנים לעריכה עד עכשיו
 *
 * הם היו **קובץ**: `src/data/squads.ts`, 112kb שנבנו בסקריפט
 * מתוך גיליון. זה עבד מצוין כל עוד אף אחד לא עבר קבוצה, אף אחד
 * לא נפצע, ואף מחיר לא היה צריך איזון.
 *
 * ארבע הפעולות שקורות בעולם האמיתי — חתימה, מעבר, תמחור,
 * פציעה — דרשו עד עכשיו לערוך קובץ, לבנות מחדש, ולפרוס. כלומר
 * הן לא קרו.
 *
 * עכשיו הן RPC, **והבורר קורא מהמסד.**
 *
 * ★ הפער שנסגר
 *
 * עד מיגרציה 13 היה כתוב כאן: "`src/data/squads.ts` לא מתעדכן
 * אוטומטית משינוי באדמין; שחקן חדש ייכנס להגשות אבל לא יופיע
 * בבורר עד שהקובץ ייבנה מחדש."
 *
 * זה היה הפער, וזה בדיוק מה שנראה כמו "האדמין לא שומר": הכתיבה
 * הצליחה, ושום מסך לא קרא. `game.squads()` ו-`lib/liveData.ts`
 * סוגרים אותו — כל פעולה כאן מרעננת את הרישום החי, ומונה
 * `game.data_revision` משדר את השינוי לכל מכשיר שפתוח.
 */

export interface AdminPlayerRow {
  id: string;
  nameHe: string;
  nameEn: string | null;
  position: 'GK' | 'DEF' | 'MID' | 'FWD';
  price: number | null;
  shirt: number | null;
  status: 'active' | 'injured' | 'suspended' | 'loaned_out' | 'left';
  /* ★ אותם שדות שהמסך הראשי מקבל.
     מסך ניהול שרואה פחות ממה שהמשתמש רואה הוא מסך שעורך משהו
     אחר: אדמין שמוסיף שחקן בלי דרג מקבל שחקן שנראה שונה מכל
     שאר הליגה, ולא מבין למה. */
  tier: number | null;
  overallRank: number | null;
  nationality: string | null;
  /**
   * בכמה קבוצות שורת הסגל שלו פתוחה כרגע. 1 = תקין.
   *
   * ★ 2+ אינו באג תצוגה: `submit_entry` אוכף «שחקן אחד מכל
   *   קבוצה», ושחקן פתוח בשתיים יכול להיבחר כנציג של אחת
   *   ולהיספר כשנייה.
   */
  openTeams?: number;
}

export interface AdminTeamSquad {
  teamId: string;
  nameHe: string;
  short: string;
  city: string | null;
  stadium: string | null;
  players: AdminPlayerRow[];
}

export async function fetchAdminSquads(): Promise<AdminTeamSquad[]> {
  // ★ db/62: הסגלים של הליגה שהלוח עובד עליה (בלי בחירה — הראשית, כמו קודם).
  const { data, error } = await supabase.rpc('admin_squads', { p_league: selectedLeague() });
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as AdminTeamSquad[];
}

export async function adminUpsertPlayer(input: {
  teamId: string;
  nameHe: string;
  /** ריק = שחקן חדש. */
  playerId?: string;
  nameEn?: string;
  position: AdminPlayerRow['position'];
  price?: number | null;
  shirt?: number | null;
  status?: AdminPlayerRow['status'];
  tier?: number | null;
  overallRank?: number | null;
  nationality?: string | null;
  isClubCaptain?: boolean | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc('admin_upsert_player', {
    p_ext_team: input.teamId.replace(/^T/, ''),
    p_name_he: input.nameHe.trim(),
    p_ext_player: input.playerId ? input.playerId.replace(/^P/, '') : null,
    p_name_en: input.nameEn?.trim() || null,
    p_position: input.position,
    p_price: input.price ?? null,
    p_shirt: input.shirt ?? null,
    p_status: input.status ?? 'active',
    p_tier: input.tier ?? null,
    p_overall_rank: input.overallRank ?? null,
    p_nationality: input.nationality?.trim() || null,
    p_is_captain: input.isClubCaptain ?? null,
  });
  if (error) throw new Error(errorCode(error));
  /* ★ הרענון הוא חלק מהפעולה, לא תופעת לוואי שלה.
     בלעדיו האדמין רואה טופס שהתרוקן ולא שחקן שנוסף — וזה
     נראה בדיוק כמו כישלון. */
  await refreshLiveData();
  return `P${String(data)}`;
}

export async function adminMovePlayer(playerId: string, toTeamId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_move_player', {
    p_ext_player: playerId.replace(/^P/, ''),
    p_ext_team: toTeamId.replace(/^T/, ''),
  });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

export async function adminSetPrice(playerId: string, price: number): Promise<void> {
  const { error } = await supabase.rpc('admin_set_price', {
    p_ext_player: playerId.replace(/^P/, ''),
    p_price: price,
  });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

export async function adminSetPlayerStatus(
  playerId: string, status: AdminPlayerRow['status'],
): Promise<void> {
  const { error } = await supabase.rpc('admin_set_player_status', {
    p_ext_player: playerId.replace(/^P/, ''),
    p_status: status,
  });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

/* ------------------------------------------------------------------ */
/* ניהול — קבוצות, לוח משחקים, דדליין                                   */
/* ------------------------------------------------------------------ */

/** קבוצה: שם, קיצור, עיר, אצטדיון. `teamId` ריק = קבוצה חדשה. */
export async function adminUpsertTeam(input: {
  teamId?: string;
  nameHe: string;
  nameEn?: string;
  short?: string;
  city?: string;
  stadium?: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('admin_upsert_team', {
    p_ext_team: input.teamId ? input.teamId.replace(/^T/, '') : null,
    p_name_he: input.nameHe.trim(),
    p_name_en: input.nameEn?.trim() || null,
    p_short: input.short?.trim() || null,
    p_city: input.city?.trim() || null,
    p_stadium: input.stadium?.trim() || null,
  });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
  return `T${String(data)}`;
}

/**
 * משחק חדש או הזזת שעה.
 *
 * ★ השרת מזיז את הדדליין בעצמו (`admin_resync_deadline`), ולכן
 *   אין כאן חישוב שני. שני מקומות שגוזרים דדליין הם שני מקומות
 *   שיום אחד לא יסכימו — והמסך יראה "פתוח" בזמן שהשרת דוחה.
 */
export async function adminUpsertFixture(
  gameweekId: string, homeTeamId: string, awayTeamId: string, kickoffIso: string,
): Promise<string> {
  const { data, error } = await supabase.rpc('admin_upsert_fixture', {
    p_gw_code: gameweekId,
    p_ext_home: homeTeamId.replace(/^T/, ''),
    p_ext_away: awayTeamId.replace(/^T/, ''),
    p_kickoff: kickoffIso,
  });
  if (error) throw new Error(errorCode(error));
  await Promise.all([refresh(), refreshLiveData()]);
  return String(data);
}

export async function adminDeleteFixture(matchId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_fixture', { p_match_id: matchId });
  if (error) throw new Error(errorCode(error));
  await Promise.all([refresh(), refreshLiveData()]);
}

/** דדליין ידני — לסגור מוקדם, או לפתוח שוב אחרי דחיית משחק. */
export async function adminSetDeadline(gameweekId: string, lockAtIso: string): Promise<void> {
  const { error } = await supabase.rpc('admin_set_deadline', {
    p_gw_code: gameweekId, p_lock_at: lockAtIso,
  });
  if (error) throw new Error(errorCode(error));
  await Promise.all([refresh(), refreshLiveData()]);
}

export type GameweekStatusCode = 'upcoming' | 'open' | 'locked' | 'live' | 'settled';

/**
 * סטטוס המחזור.
 *
 * ★ זו הנעילה האמיתית. `submit_entry` בודקת אותו לפני `lock_at`,
 *   ולכן "נעילה מוקדמת" כאן חוסמת הגשות מיד — גם אם השעון עוד
 *   לא הגיע לדדליין.
 */
export async function adminSetStatus(
  gameweekId: string, status: GameweekStatusCode,
): Promise<void> {
  const { error } = await supabase.rpc('admin_set_status', {
    p_gw_code: gameweekId, p_status: status,
  });
  if (error) throw new Error(errorCode(error));
  await Promise.all([refresh(), refreshLiveData()]);
}

/* ================================================================== */
/* כניסת אדמין — סיסמה אחת                                             */
/* ================================================================== */

/**
 * ★ למה זה עבר לשרת.
 *
 * קודם נדרשו שני דברים שלא קשורים זה לזה: קוד שפתח את המסך,
 * ו-`UPDATE game.users SET is_admin` ידני ב-SQL Editor שנתן
 * הרשאה לשמור. מי שעשה רק את הראשון קיבל מסך מלא שבו כל לחיצה
 * נכשלת, וזה נראה כמו באג ולא כמו שלב שנשכח.
 *
 * `game.claim_admin` עושה את שניהם: משווה בשרת, ואם נכון —
 * מסמן את הקורא כאדמין. אין שלב שני.
 */
export interface AdminClaimResult {
  ok: boolean;
  /**
   * ★ הקוד המדויק, לא "NETWORK" גורף.
   *
   * הגרסה הראשונה מיפתה **כל** שגיאה שאינה "המיגרציה חסרה"
   * ל-`NETWORK`, והציגה "השרת לא ענה. בדקו חיבור ונסו שוב."
   * זה שלח לחפש בעיית רשת כשהבעיה הייתה סכימה לא חשופה או
   * כניסת אורחים כבויה — והשאיר את המשתמש בלי דרך להתקדם,
   * כי אי אפשר להיכנס כדי לראות את בדיקת המערכת.
   *
   * עכשיו הקוד עובר כמו שהוא, והמסך יודע להסביר אותו.
   */
  error?: string;
  triesLeft?: number;
  retryInSeconds?: number;
}

export async function claimAdmin(secret: string): Promise<AdminClaimResult> {
  try {
    await ensureIdentity();
    const { data, error } = await supabase.rpc('claim_admin', { p_secret: secret });
    if (error) {
      const code = errorCode(error);
      return {
        ok: false,
        // הפונקציה לא קיימת = db/12 לא רץ. הודעה מדויקת עדיפה
        // על "סיסמה שגויה", שהיא שקר שישלח לחפש במקום הלא נכון.
        error: code === 'MIGRATION_MISSING' ? 'NO_SECRET_CONFIGURED' : code,
      };
    }
    return (data ?? { ok: false, error: 'NETWORK' }) as AdminClaimResult;
  } catch (err) {
    return { ok: false, error: errorCode(err) };
  }
}

export async function releaseAdmin(): Promise<void> {
  try { await supabase.rpc('release_admin'); } catch { /* יציאה לא נכשלת */ }
}

export const ADMIN_ERROR_HE: Record<string, string> = {
  BAD_SECRET: 'סיסמה שגויה.',
  LOCKED: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.',
  AUTH_REQUIRED: 'אין זהות פעילה. רעננו את הדף.',
  NO_SECRET_CONFIGURED: 'המסד לא הוגדר עדיין. צריך להריץ את db/RUN-ALL.sql.',
};

/**
 * ההודעה למסך הכניסה. נופלת ל-`ERROR_HE` הכללי, שכבר יודע
 * להסביר סכימה לא חשופה, אורחים כבויים, והרשאות.
 */
export function adminMessageHe(code: string): string {
  return ADMIN_ERROR_HE[code] ?? errorMessageHe(code);
}

/* ================================================================== */
/* בדיקת מערכת                                                         */
/* ================================================================== */

/**
 * ★ למה זה קיים.
 *
 * "אין חיבור לשרת" יכול לנבוע מחמישה דברים שונים, וכל אחד מהם
 * מתוקן במקום אחר בלוח הבקרה של Supabase. במקום לנחש — בודקים
 * כל חוליה בנפרד ואומרים איזו נפלה.
 *
 * הבדיקות רצות **בסדר התלות**: אין טעם לבדוק סגלים אם הסכימה
 * לא חשופה, כי התוצאה תהיה אותה שגיאה בדיוק ותסתיר את המקור.
 */
export interface HealthCheck {
  id: string;
  label: string;
  ok: boolean | null;      // null = לא נבדק (חוליה קודמת נפלה)
  detail: string;
  fix?: string;
}

export async function runHealthChecks(): Promise<HealthCheck[]> {
  const out: HealthCheck[] = [];
  const skip = (id: string, label: string, why: string): HealthCheck =>
    ({ id, label, ok: null, detail: why });

  /* 1 — זהות */
  let identityOk = false;
  try {
    const id = await ensureIdentity();
    identityOk = id.online;
    out.push({
      id: 'auth',
      label: 'זהות (כניסת אורח)',
      ok: identityOk,
      detail: identityOk ? `מחובר · ${id.id.slice(0, 8)}…` : 'לא הצלחנו ליצור זהות',
      fix: identityOk ? undefined
        : 'Authentication → Providers → Anonymous sign-ins → להדליק',
    });
  } catch {
    out.push({
      id: 'auth', label: 'זהות (כניסת אורח)', ok: false,
      detail: 'שגיאה ביצירת זהות',
      fix: 'Authentication → Providers → Anonymous sign-ins → להדליק',
    });
  }

  /* ★ הבדיקות נשאלות על המחזור **הנוכחי** ולא על 'gw-2'.
   *
   *   שלוש הבדיקות למטה היו מקודדות על 'gw-2'. ברגע שהמחזור
   *   הפעיל התקדם, שלושתן נצבעו אדום על מסד תקין לגמרי — ובדיקת
   *   הסכימה שנופלת גם קוטעת את שאר השרשרת. כלומר האדמין היה
   *   רואה "המסד שבור" בדיוק כשהכול עובד.
   *
   *   `currentGameweekCode()` ריק עד הטעינה הראשונה, ולכן הזרע
   *   של `GAMEWEEK` הוא הגיבוי — אותו דפוס בדיוק כמו בכל שאר
   *   הקוראים. */
  const probeGw = currentGameweekCode() || GAMEWEEK.id;

  /* 2 — הסכימה חשופה + המיגרציות רצו */
  let schemaOk = false;
  try {
    const { data, error } = await supabase.rpc('gameweek_state', { p_gw_code: probeGw });
    if (error) throw error;
    schemaOk = !!data;
    out.push({
      id: 'schema',
      label: 'מסד · סכימה ומיגרציות',
      ok: schemaOk,
      detail: schemaOk
        ? `מחזור ${(data as { number?: number }).number ?? '?'} נמצא`
        : `המחזור ${probeGw} לא נמצא`,
      fix: schemaOk ? undefined : 'להריץ db/09 ו-db/11, ואז לבדוק Exposed schemas',
    });
  } catch (err) {
    const c = errorCode(err);
    out.push({
      id: 'schema', label: 'מסד · סכימה ומיגרציות', ok: false,
      detail: errorMessageHe(c),
      fix: c === 'SCHEMA_NOT_EXPOSED'
        ? 'Settings → API → Exposed schemas → public, core, game, shared'
        : 'להריץ את המיגרציות לפי docs/INSTALL.md שלב 1',
    });
  }

  if (!schemaOk) {
    out.push(skip('live', 'דאטת כדורגל מהשרת', 'לא נבדק — הסכימה לא זמינה'));
    out.push(skip('drafts', 'טיוטות בשרת', 'לא נבדק — הסכימה לא זמינה'));
    out.push(skip('squads', 'סגלים ומחירים', 'לא נבדק — הסכימה לא זמינה'));
    out.push(skip('clock', 'שעון השרת', 'לא נבדק — הסכימה לא זמינה'));
    out.push(skip('admin', 'הרשאת ניהול', 'לא נבדק — הסכימה לא זמינה'));
    return out;
  }

  /* ★ 2b — הבדיקה שהייתה חסרה, וששלוש תקלות נבעו מהיעדרה.
     "האדמין לא שומר" היה בעצם "אף מסך לא קורא". הבדיקה הזו
     שואלת בדיוק את מה שהמסך שואל, וסופרת. */
  try {
    const { data, error } = await supabase.rpc('squads');
    if (error) throw error;
    const payload = (data ?? {}) as {
      teams?: unknown[]; players?: unknown[]; revision?: number;
    };
    const teams = payload.teams?.length ?? 0;
    const players = payload.players?.length ?? 0;
    const ok = teams >= 2 && players > 0;
    out.push({
      id: 'live',
      label: 'דאטת כדורגל מהשרת',
      ok,
      detail: ok
        ? `${teams} קבוצות · ${players} שחקנים · גרסה ${payload.revision ?? '?'}`
        : 'המסד ריק — המסך יציג את הקובץ המקומי',
      fix: ok ? undefined : 'להריץ db/03_seed_squads.sql ואז db/13_live_data.sql',
    });
  } catch (err) {
    out.push({
      id: 'live', label: 'דאטת כדורגל מהשרת', ok: false,
      detail: errorMessageHe(errorCode(err)),
      fix: 'להריץ db/13_live_data.sql — game.squads() לא נמצאה',
    });
  }

  /* ★ 2c — טיוטות. בלי זה, בניית הרכב לא נשמרת בין מכשירים
     והמשתמש מגלה את זה רק כשהוא פותח את הטלפון. */
  try {
    const { error } = await supabase.rpc('my_drafts', { p_gw_code: probeGw });
    if (error) throw error;
    out.push({
      id: 'drafts', label: 'טיוטות בשרת', ok: true,
      detail: 'ההרכב שבבנייה נשמר ועובר בין מכשירים',
    });
  } catch (err) {
    out.push({
      id: 'drafts', label: 'טיוטות בשרת', ok: false,
      detail: errorMessageHe(errorCode(err)),
      fix: 'להריץ db/13_live_data.sql (§5)',
    });
  }

  /* 3 — סגלים ומחירים */
  try {
    const { data, error } = await supabase.rpc('results', { p_gw_code: probeGw });
    if (error) throw error;
    out.push({
      id: 'squads', label: 'תוצאות ונתוני מחזור', ok: true,
      detail: (data as { published?: boolean })?.published
        ? 'המחזור פורסם' : 'המחזור עוד לא פורסם (תקין)',
    });
  } catch (err) {
    out.push({
      id: 'squads', label: 'תוצאות ונתוני מחזור', ok: false,
      detail: errorMessageHe(errorCode(err)),
      fix: 'להריץ db/09_live_mvp.sql',
    });
  }

  /* 4 — שעון */
  try {
    const { data, error } = await supabase.rpc('server_now');
    if (error) throw error;
    const drift = Math.abs(Number(data) - Date.now());
    out.push({
      id: 'clock', label: 'שעון השרת', ok: drift < 120_000,
      detail: `הפרש ${Math.round(drift / 1000)} שניות מהמכשיר`,
      fix: drift < 120_000 ? undefined : 'הפרש גדול — שעון המכשיר לא מדויק',
    });
  } catch {
    out.push({
      id: 'clock', label: 'שעון השרת', ok: false,
      detail: 'game.server_now() לא נמצאה',
      fix: 'להריץ db/09_live_mvp.sql (§3b)',
    });
  }

  /* 5 — הרשאה */
  try {
    const isAdmin = await isDatabaseAdmin();
    out.push({
      id: 'admin', label: 'הרשאת ניהול', ok: isAdmin,
      detail: isAdmin ? 'יש הרשאה' : 'אין הרשאה למשתמש הזה',
      fix: isAdmin ? undefined : 'להקליד את הסיסמה במסך הכניסה — היא מעניקה את ההרשאה',
    });
  } catch {
    out.push({ id: 'admin', label: 'הרשאת ניהול', ok: false, detail: 'לא ניתן לבדוק' });
  }

  return out;
}

/* ================================================================== */
/* לוח הניהול המלא — מחזורים, חוקים, תוכן, ניתוח                        */
/* ================================================================== */
/**
 * ★ למה כל אלה כאן ולא בקומפוננטה
 *
 * מסך שקורא `supabase.rpc` ישירות הוא מסך שיודע איך המסד בנוי.
 * ביום שפונקציה תשנה שם, החיפוש יעבור על קומפוננטות ולא על
 * שכבת נתונים — וזה בדיוק המקום שבו שוכחים אחת.
 *
 * כאן: כל קריאה עטופה, כל שגיאה מתורגמת לקוד אחד, וכל כתיבה
 * מרעננת את מה שצריך להתרענן.
 */

export interface GameweekRow {
  code: string;
  /** קוד הליגה (db/34+). */
  league?: string;
  number: number;
  label: string;
  status: string;
  isCurrent: boolean;
  lockAt: string;
  fixtures: number;
  entries: number;
  published: boolean;
  /** ★ מ-`db/24`. אופציונליים כדי שמסד ישן לא יפיל את המסך. */
  locked?: boolean;
  fixturesFinal?: number;
  fixturesLive?: number;
  lastEventAt?: string | null;
}

/** התקדמות המחזור — מה שכפתור "סיום מחזור" חייב להראות לידו. */
export interface GameweekProgress {
  code: string;
  status: string;
  locked: boolean;
  published: boolean;
  fixturesTotal: number;
  fixturesFinal: number;
  fixturesLive: number;
  scoredPlayers: number;
  entries: number;
  lastEventAt: string | null;
}

export async function gameweekProgress(gameweekId: string): Promise<GameweekProgress> {
  const { data, error } = await supabase.rpc('gameweek_progress', { p_gw_code: gameweekId });
  if (error) throw new Error(errorCode(error));
  return data as GameweekProgress;
}

/**
 * ★ סיום מחזור.
 *
 * זו לא פונקציה חדשה בשרת — היא `admin_set_published`, אותו
 * נתיב כתיבה יחיד שקיים מ-`db/09`. השם כאן הוא של הפעולה
 * במוצר ("סיום מחזור"), לא של השדה במסד ("published"), כי
 * זה מה שהאדמין חושב שהוא עושה.
 *
 * ⚠ הפיכה: `reopenGameweek` מחזירה את המחזור למצב חי. הפעולה
 *   נרשמת ביומן. טעות בהזנת תוצאה היא תרחיש ודאי, ומצב שאי
 *   אפשר לצאת ממנו הופך טעות קטנה לאסון.
 */
export async function finishGameweek(gameweekId: string): Promise<void> {
  await setPublished(gameweekId, true);
}

export async function reopenGameweek(gameweekId: string): Promise<void> {
  await setPublished(gameweekId, false);
}

export interface LeagueOverviewRow {
  league: string;
  name: string;
  ingest: boolean;
  round: null | {
    code: string; number: number; status: string; lockAt: string;
    fixtures: number; fixturesFinal: number;
    entries: { fiveHuman: number; fiveHouse: number; fullHuman: number; fullHouse: number };
    housePlanned: number; alertsBlock: number; alertsWarn: number;
  };
  standings: { rows: number; updatedAt: string | null };
  lastRun: null | { at: string | null; status: string; gw: string };
}

export interface StorageReport {
  databaseBytes: number;
  quotaBytes: number;
  tables: Array<{ table: string; bytes: number }>;
  revision: number;
}

/** ★ db/65: גודל המסד מול מכסת החינם. */
export async function adminStorageReport(): Promise<StorageReport> {
  const { data, error } = await supabase.rpc('admin_storage_report');
  if (error) throw new Error(errorCode(error));
  return data as StorageReport;
}

/** ★ db/67: שמות שחקנים באנגלית — חוסרים, משיכה מהספק, החלה. אדמין בלבד. */
export interface NameGaps { league: string; total: number; missing: number; rows: Array<{ playerId: string; nameHe: string; team: string }> }
export async function adminNameGaps(league: string): Promise<NameGaps> {
  const { data, error } = await supabase.rpc('admin_name_gaps', { p_league: league });
  if (error) throw new Error(errorCode(error));
  return data as NameGaps;
}
export async function adminNamesFetch(league: string): Promise<{ ok: boolean; requests?: number; reason?: string }> {
  const { data, error } = await supabase.rpc('admin_names_fetch', { p_league: league });
  if (error) throw new Error(errorCode(error));
  return data as { ok: boolean; requests?: number };
}
export async function adminNamesApply(league: string): Promise<{ ok: boolean; filled?: number; gaps?: number; pending?: number; pairs?: number }> {
  const { data, error } = await supabase.rpc('admin_names_apply', { p_league: league });
  if (error) throw new Error(errorCode(error));
  return data as { ok: boolean; filled?: number; gaps?: number; pending?: number };
}

/** ★ db/69: יישור סגל מול הספק — תכנון (בלי שינוי), דוח, ביצוע. אדמין בלבד. */
export interface SquadSyncReport {
  runId: number; createdAt: string; appliedAt: string | null;
  summary: { ok?: boolean; matched?: number; ours?: number; provider?: number; items?: Record<string, number>;
             applied?: Record<string, number>; statsMoved?: number; rescore?: Array<{ code: string; status: string }>; reason?: string };
  items: Array<{ kind: string; applied: boolean; name: string | null; from: string | null; to: string | null; detail: Record<string, unknown> }>;
}
export async function adminSquadSyncPlan(league: string): Promise<SquadSyncReport['summary'] & { runId?: number }> {
  const { data, error } = await supabase.rpc('admin_squad_sync_plan', { p_league: league });
  if (error) throw new Error(errorCode(error));
  return data as SquadSyncReport['summary'] & { runId?: number };
}
export async function adminSquadSyncApply(runId: number): Promise<SquadSyncReport['summary']> {
  const { data, error } = await supabase.rpc('admin_squad_sync_apply', { p_run: runId });
  if (error) throw new Error(errorCode(error));
  return data as SquadSyncReport['summary'];
}
export async function adminSquadSyncReport(league: string): Promise<SquadSyncReport | null> {
  const { data, error } = await supabase.rpc('admin_squad_sync_report', { p_league: league });
  if (error) throw new Error(errorCode(error));
  return (data ?? null) as SquadSyncReport | null;
}

/** ★ db/74: עדכון שבועי של סגלים ומחירים — מצב, ומתג כיבוי. אדמין בלבד. */
export interface SquadsAuto {
  enabled: boolean;
  leagues: Array<{ league: string; step: string; doneAt: string | null; prices: Record<string, number> | null;
                   note: { held?: boolean; applied?: Record<string, number>; prices?: { ok: boolean; changed?: number; reason?: string } } }>;
}
export async function adminSquadsAuto(enabled?: boolean): Promise<SquadsAuto> {
  const { data, error } = await supabase.rpc('admin_squads_auto', { p_enabled: enabled ?? null });
  if (error) throw new Error(errorCode(error));
  return data as SquadsAuto;
}

/** ★ db/62: מצב כל הליגות במבט אחד. אדמין בלבד. */
export async function adminLeaguesOverview(): Promise<LeagueOverviewRow[]> {
  const { data, error } = await supabase.rpc('admin_leagues_overview');
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as LeagueOverviewRow[];
}

export async function gameweeksList(): Promise<GameweekRow[]> {
  const { data, error } = await supabase.rpc('gameweeks_list');
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as GameweekRow[];
}

export async function adminCreateGameweek(input: {
  number: number;
  lockAt?: string | null;
  label?: string;
  makeCurrent?: boolean;
}): Promise<{ code: string; number: number; lockAt: string }> {
  const { data, error } = await supabase.rpc('admin_create_gameweek', {
    p_number: input.number,
    p_lock_at: input.lockAt ?? null,
    p_label: input.label?.trim() || null,
    p_make_current: !!input.makeCurrent,
    // ★ db/62: המחזור נוצר בליגה שהלוח עובד עליה, עם הקידומת שלה (gr-/en-/es-).
    p_league: selectedLeague(),
  });
  if (error) throw new Error(errorCode(error));
  await Promise.all([refresh(), refreshLiveData()]);
  return data as { code: string; number: number; lockAt: string };
}

/**
 * ★ הפעולה המשמעותית ביותר בלוח: היא מה שכל המשתמשים רואים.
 *   ולכן היא מרעננת גם את ההגשות — הן שייכות למחזור אחר עכשיו.
 */
export async function adminSetCurrentGameweek(gameweekId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_set_current_gameweek', {
    p_gw_code: gameweekId,
  });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
  await refresh();
}

export async function adminDeleteGameweek(gameweekId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_gameweek', { p_gw_code: gameweekId });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

export interface ImportReport {
  received: number;
  added: number;
  updated: number;
  removed: number;
  problems: Array<{ row: number; issue: string; value?: string }>;
  lockAt: string | null;
}

/**
 * קליטת לוח משחקים.
 *
 * ★ המבנה מנורמל בכוונה — הוא **לא** מה ש-API-Football מחזיר.
 *   מי שמתרגם הוא הצד שמדבר עם הספק (Edge Function מחר, הדבקה
 *   ידנית היום). כך היום שבו הספק מתחלף נוגע בקובץ אחד.
 */
export async function adminImportFixtures(
  gameweekId: string,
  fixtures: Array<{ home: string; away: string; kickoff: string }>,
  replace = false,
): Promise<ImportReport> {
  const { data, error } = await supabase.rpc('admin_import_fixtures', {
    p_gw_code: gameweekId,
    p_payload: fixtures,
    p_replace: replace,
  });
  if (error) throw new Error(errorCode(error));
  await Promise.all([refresh(), refreshLiveData()]);
  return data as ImportReport;
}

/* ---------------------------------------------------------------- */

export async function adminSetRule(key: string, points: number): Promise<void> {
  const { error } = await supabase.rpc('admin_set_rule', { p_key: key, p_points: points });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

export async function adminClearRule(key: string): Promise<void> {
  const { error } = await supabase.rpc('admin_clear_rule', { p_key: key });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

/* ---------------------------------------------------------------- */

export interface ContentRow {
  key: string;
  value: unknown;
  note: string | null;
  active: boolean;
  updatedAt: string;
}

export async function adminContentList(): Promise<ContentRow[]> {
  const { data, error } = await supabase.rpc('admin_content_list');
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as ContentRow[];
}

export async function adminSetContent(
  key: string, value: string, note?: string, active = true,
): Promise<void> {
  const { error } = await supabase.rpc('admin_set_content', {
    /* ★ הערך נשלח כ-JSON. המסד מחזיק JSONB, ומחרוזת גולמית
       הייתה נדחית כ-"invalid input syntax for type json". */
    p_key: key, p_value: value, p_note: note?.trim() || null, p_active: active,
  });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

export async function adminDeleteContent(key: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_content', { p_key: key });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

/* ---------------------------------------------------------------- */

export interface Analytics {
  gameweek: string;
  audience: Record<string, number>;
  entries: Record<string, number>;
  drafts: Record<string, number>;
  conversion: number | null;
  topPicks: Array<{ player: string; team: string; picks: number; pct: number }>;
  topCaptains: Array<{ player: string; picks: number }>;
  retention: Record<string, number>;
  generatedAt: string;
}

export async function adminAnalytics(gameweekId?: string): Promise<Analytics> {
  const { data, error } = await supabase.rpc('admin_analytics', {
    p_gw_code: gameweekId ?? null,
  });
  if (error) throw new Error(errorCode(error));
  return data as Analytics;
}

export interface DataIssue {
  level: 'error' | 'warn';
  code: string;
  title: string;
  detail: string;
  fix?: string;
}

export async function adminDataQuality(): Promise<DataIssue[]> {
  const { data, error } = await supabase.rpc('admin_data_quality');
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as DataIssue[];
}

export interface AuditRow {
  action: string;
  entity: string;
  id: string;
  value: unknown;
  at: string;
  who: string;
}

export async function adminAudit(limit = 40): Promise<AuditRow[]> {
  const { data, error } = await supabase.rpc('admin_audit', { p_limit: limit });
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as AuditRow[];
}

/* ------------------------------------------------------------------ */
/* בוטים                                                               */
/* ------------------------------------------------------------------ */

export interface BotResult {
  added: number;
  /** ★ db/65: מפוזר — עד מתי ייכנסו. */
  spread?: boolean;
  until?: string;
  skipped: number;
  problems: Array<{ bot: number; issue: string }>;
}

/**
 * הוספת בוטים למחזור.
 *
 * ★ אידמפוטנטי: בוט שכבר הגיש נספר ב-`skipped` ולא נוצר שוב.
 *   לחיצה כפולה על הכפתור לא מכפילה את הטבלה.
 */
export async function adminAddBots(
  gameweekId: string, mode: 'full' | 'five', count: number,
): Promise<BotResult> {
  // ★ db/65: ברירת המחדל — מפוזר על פני השעות הקרובות, לא באותה שנייה.
  const { data, error } = await supabase.rpc('admin_add_bots', {
    p_gw_code: gameweekId, p_mode: mode, p_count: count, p_spread: true,
  });
  if (error) throw new Error(errorCode(error));
  await refresh();
  return (data ?? { added: 0, skipped: 0, problems: [] }) as BotResult;
}

export interface HouseReport {
  config: { enabled: boolean; min_per_round: number; max_per_round: number; updated_at: string };
  roster: Record<string, number>;
  rounds: Array<{ code: string; status: string; mode: 'five' | 'full'; planned: number;
                  submitted: number; nextDue: string | null; problems: string[] }>;
}

/** משתתפי הבית (db/60): מצב לכל מחזור פעיל. אדמין בלבד. */
export async function adminHouseReport(): Promise<HouseReport> {
  const { data, error } = await supabase.rpc('admin_house_report');
  if (error) throw new Error(errorCode(error));
  return data as HouseReport;
}

export async function adminHouseSet(enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('admin_house_set', { p_enabled: enabled });
  if (error) throw new Error(errorCode(error));
}

export async function adminRemoveBots(
  gameweekId: string, mode?: 'full' | 'five',
): Promise<number> {
  const { data, error } = await supabase.rpc('admin_remove_bots', {
    p_gw_code: gameweekId, p_mode: mode ?? null,
  });
  if (error) throw new Error(errorCode(error));
  await refresh();
  return ((data as { removed?: number })?.removed) ?? 0;
}

/* ------------------------------------------------------------------ */
/* יומן פעילות                                                         */
/* ------------------------------------------------------------------ */

export interface ActivityRow {
  id: number;
  action: string;
  mode: string | null;
  gw: string | null;
  who: string;
  isBot: boolean;
  detail: string | null;
  at: string;
  /** משפט מוכן: "שחר שלח הרכב · דוביד 5". */
  text: string;
}

export interface ActivityStats {
  total: number;
  humans: number;
  bots: number;
  withdraw: number;
  today: number;
  five: number;
  full: number;
  byHour: Array<{ hour: number; n: number }>;
}

export async function adminActivity(
  limit = 60, gameweekId?: string,
): Promise<ActivityRow[]> {
  const { data, error } = await supabase.rpc('admin_activity', {
    p_limit: limit, p_gw_code: gameweekId ?? null,
  });
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as ActivityRow[];
}

export async function adminActivityStats(gameweekId?: string): Promise<ActivityStats> {
  const { data, error } = await supabase.rpc('admin_activity_stats', {
    p_gw_code: gameweekId ?? null,
  });
  if (error) throw new Error(errorCode(error));
  return (data ?? {
    total: 0, humans: 0, bots: 0, withdraw: 0, today: 0, five: 0, full: 0, byHour: [],
  }) as ActivityStats;
}

/* ------------------------------------------------------------------ */
/* פרסום פנימי — ניהול                                                 */
/* ------------------------------------------------------------------ */

/**
 * מודעה כפי שהאדמין רואה אותה: כולל מכובות, כולל מחוץ לחלון,
 * וכולל המספרים.
 *
 * ★ שדות המדידה נפרדים מ-`HouseAd` בכוונה: הקומפוננטה שמציגה
 *   מודעה למשתמש לא צריכה לדעת שקיימים בכלל קליקים, ואסור לה
 *   לקבל אותם בטעות דרך אותו טיפוס.
 */
export interface AdminAd extends HouseAd {
  impressions: number;
  clicks: number;
}

export async function adminAds(): Promise<AdminAd[]> {
  const { data, error } = await supabase.rpc('admin_ads');
  if (error) throw new Error(errorCode(error));
  return (Array.isArray(data) ? data : []) as AdminAd[];
}

export async function adminUpsertAd(ad: HouseAd): Promise<void> {
  const { error } = await supabase.rpc('admin_upsert_ad', {
    p_id: ad.id,
    p_brand: ad.brand,
    p_headline: ad.headline,
    p_body: ad.body,
    p_cta: ad.cta,
    p_url: ad.url,
    p_weight: ad.weight,
    p_enabled: ad.enabled,
    p_placements: ad.placements,
    p_starts_at: ad.startsAt,
    p_ends_at: ad.endsAt,
  });
  if (error) throw new Error(errorCode(error));
  /* ★ המודעות נטענות מחדש מיד, כדי שהאדמין יראה את השינוי
     במסך הרגיל ולא רק בטופס שלו. */
  await hydrateAds();
}

export async function adminSetAdEnabled(id: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('admin_set_ad_enabled', {
    p_id: id, p_enabled: enabled,
  });
  if (error) throw new Error(errorCode(error));
  await hydrateAds();
}

export async function adminDeleteAd(id: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_ad', { p_id: id });
  if (error) throw new Error(errorCode(error));
  await hydrateAds();
}

export interface AdStats {
  days: number;
  impressions: number;
  clicks: number;
  byPlacement: Array<{ placement: string; impressions: number; clicks: number }>;
}

export async function adminAdStats(days = 30): Promise<AdStats> {
  const { data, error } = await supabase.rpc('admin_ad_stats', { p_days: days });
  if (error) throw new Error(errorCode(error));
  return (data ?? { days, impressions: 0, clicks: 0, byPlacement: [] }) as AdStats;
}

/* ------------------------------------------------------------------ */
/* לידים ומשפך                                                         */
/* ------------------------------------------------------------------ */

export interface LeadRow {
  email: string;
  consent: boolean;
  source: string;
  gw: string | null;
  name: string;
  isGuest: boolean;
  entries: number;
  at: string;
}

export async function adminLeads(limit = 200): Promise<LeadRow[]> {
  const { data, error } = await supabase.rpc('admin_leads', { p_limit: limit });
  if (error) throw new Error(errorCode(error));
  return (Array.isArray(data) ? data : []) as LeadRow[];
}

export interface Funnel {
  users: number;
  guests: number;
  registered: number;
  played: number;
  withPass: number;
  passUsed: number;
  leads: number;
  leadsOptIn: number;
}

export async function adminFunnel(): Promise<Funnel> {
  const { data, error } = await supabase.rpc('admin_funnel');
  if (error) throw new Error(errorCode(error));
  return (data ?? {
    users: 0, guests: 0, registered: 0, played: 0,
    withPass: 0, passUsed: 0, leads: 0, leadsOptIn: 0,
  }) as Funnel;
}

export interface DailyRow {
  day: string;
  newUsers: number;
  entries: number;
  passes: number;
  leads: number;
}

export async function adminDaily(days = 14): Promise<DailyRow[]> {
  const { data, error } = await supabase.rpc('admin_daily', { p_days: days });
  if (error) throw new Error(errorCode(error));
  return (Array.isArray(data) ? data : []) as DailyRow[];
}

/**
 * ★ CSV מהשרת ולא הרכבה בדפדפן.
 *
 * ציטוט לפי RFC 4180 (מרכאות בתוך שדה מוכפלות) הוא בדיוק סוג
 * הדבר שנשבר בשקט על שם עם פסיק — ואז שורה אחת בקובץ מזיזה
 * את כל העמודות. `quote_nullable` של PostgreSQL כבר עושה את
 * זה נכון.
 */
export async function adminLeadsCsv(): Promise<string> {
  const { data, error } = await supabase.rpc('admin_leads_csv');
  if (error) throw new Error(errorCode(error));
  return typeof data === 'string' ? data : '';
}

/* =====================================================================
 *  קליטה אוטומטית (db/26, db/27)
 * =====================================================================
 *
 *  ★ שום לוגיקה כאן. הקובץ הזה הוא צינור: המסך שואל, השרת עונה.
 *    כל החלטה — מה מופה, מה חוסם, מתי מפרסמים — יושבת במסד.
 */

export interface IngestRun {
  id: string; source: string; phase: string; gw: string | null;
  status: 'running' | 'ok' | 'partial' | 'failed';
  startedAt: string; finishedAt: string | null;
  fixtures: number; playersSeen: number; playersMapped: number;
  unmapped: number; error: string | null;
}

export interface IngestAlert {
  id: number; gw: string | null; kind: string;
  severity: 'block' | 'warn';
  detail: Record<string, unknown>; createdAt: string;
}

export interface IngestGameweek {
  code: string; number: number; status: string; isCurrent: boolean;
  lockAt: string | null; fixtures: number; final: number;
  fingerprint: string | null; stableSince: string | null;
  movedAfterPublish: boolean;
}

export interface IngestState {
  config: {
    enabled: boolean; stable_minutes: number; auto_publish: boolean;
    auto_open_next: boolean; auto_map_players: boolean; name_threshold: number;
  } | null;
  runs: IngestRun[];
  alerts: IngestAlert[];
  unmappedCount: number;
  blockingCount: number;
  gameweeks: IngestGameweek[];
}

export interface UnmappedRow {
  id: number; source: string; type: string; externalId: string;
  name: string | null; nameHe: string | null; team: string | null;
  shirt: number | null; position: string | null;
  candidates: Array<{ extPlayer: string; nameHe: string; shirt: number | null; score: number }>;
  blocking: boolean; seen: number; lastSeenAt: string;
}

export async function ingestState(): Promise<IngestState> {
  const { data, error } = await supabase.rpc('admin_ingest_state');
  if (error) throw new Error(errorCode(error));
  return data as IngestState;
}

export async function ingestUnmapped(limit = 200): Promise<UnmappedRow[]> {
  const { data, error } = await supabase.rpc('admin_unmapped', { p_limit: limit });
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as UnmappedRow[];
}

export async function ingestMapPlayer(
  source: string, externalId: string, extPlayer: string,
): Promise<void> {
  const { error } = await supabase.rpc('admin_map_player', {
    p_source: source, p_external_id: externalId, p_ext_player: extPlayer,
  });
  if (error) throw new Error(errorCode(error));
}

export async function ingestUnmap(source: string, externalId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_unmap', {
    p_source: source, p_external_id: externalId,
  });
  if (error) throw new Error(errorCode(error));
}

export async function ingestClearAlert(id: number): Promise<void> {
  const { error } = await supabase.rpc('admin_clear_alert', { p_id: id });
  if (error) throw new Error(errorCode(error));
}

export async function ingestSetConfig(patch: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.rpc('admin_set_ingest_config', { p_patch: patch });
  if (error) throw new Error(errorCode(error));
}

export async function ingestSetEndpoint(url: string, token: string): Promise<void> {
  const { error } = await supabase.rpc('admin_set_ingest_endpoint', {
    p_url: url, p_token: token,
  });
  if (error) throw new Error(errorCode(error));
}

/** "הרץ עכשיו" — אותה פעימה שה-cron מריץ, בלי לחכות לשעון. */
export async function ingestNow(): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc('admin_ingest_now');
  if (error) throw new Error(errorCode(error));
  return (data ?? {}) as Record<string, unknown>;
}

export interface HistoryRow {
  code: string; number: number; label: string | null;
  publishedAt: string | null; lockAt: string | null;
  entries: number; fixtures: number;
  topScore: number | null; myPoints: number | null; myRank: number | null;
  /** ★ מבט לפי פורמט (p_mode=null): חמישייה והרכב מלא נפרדים, לא מאוחדים. */
  byMode?: Partial<Record<'five' | 'full', {
    entries: number; topScore: number | null; myPoints: number | null; myRank: number | null;
  }>>;
}

/** זיכרון המחזורים שעברו — נגיש גם לאורח. */
export async function gameweekHistory(limit = 20, mode: 'five' | 'full' | null = null): Promise<HistoryRow[]> {
  /* ★ ארכיון לפי ליגה: בליגה הראשית אין פרמטר (התנהגות קיימת). */
  const lg = selectedLeague();
  const { data, error } = await supabase.rpc('history_summary', {
    p_mode: mode, p_limit: limit, ...(lg ? { p_league: lg } : {}),
  });
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as HistoryRow[];
}

/**
 * פעימות — מה המסד שלח ומה חזר.
 *
 * ★ נפרד מ-`ingestState`: `ingest_runs` נכתבת מתוך ה-Edge
 *   Function, ולכן היא ריקה בדיוק במקרים שבהם הכי צריך מידע —
 *   הפונקציה לא נפרסה, הטוקן שגוי, או שהיא נפלה בטעינה.
 */
export interface IngestDispatch {
  requestId: number;
  requestedAt: string;
  origin: 'cron' | 'admin' | string;
  status: number | null;
  timedOut?: boolean | null;
  error?: string | null;
  body: string | null;
}

export async function ingestDispatches(limit = 10): Promise<IngestDispatch[]> {
  const { data, error } = await supabase.rpc('admin_ingest_dispatches', { p_limit: limit });
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as IngestDispatch[];
}

/** ★ db/72: מה אמר כל מקור על כל משחק שהסתיים. */
export interface ResultVoteRow {
  kickoff: string; home: string; away: string; checks: number;
  hg: number | null; ag: number | null; votes: number; confirmed: boolean;
  by_source: Record<string, string | null> | null;
}
export async function adminResultVotes(): Promise<ResultVoteRow[]> {
  const { data, error } = await supabase.rpc('admin_result_votes');
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as ResultVoteRow[];
}

/* =====================================================================
 *  עמדה ותיקון סגלים (db/29)
 * ===================================================================== */

export async function adminSetPlayerPosition(
  playerId: string,
  position: AdminPlayerRow['position'],
  teamId?: string,
): Promise<void> {
  const { error } = await supabase.rpc('admin_set_player_position', {
    p_ext_player: playerId.replace(/^P/, ''),
    p_position: position,
    p_ext_team: teamId ? teamId.replace(/^T/, '') : null,
  });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

export interface SquadConflict {
  player: string;
  nameHe: string;
  teams: Array<{ team: string; nameHe: string; shirt: number | null; status: string }>;
}

export async function adminSquadConflicts(): Promise<SquadConflict[]> {
  const { data, error } = await supabase.rpc('admin_squad_conflicts');
  if (error) throw new Error(errorCode(error));
  return (data ?? []) as SquadConflict[];
}

/** משאיר את השחקן בקבוצה אחת וסוגר את השאר. לא מוחק. */
export async function adminResolveSquadConflict(
  playerId: string, teamId: string,
): Promise<void> {
  const { error } = await supabase.rpc('admin_resolve_squad_conflict', {
    p_ext_player: playerId.replace(/^P/, ''),
    p_ext_team: teamId.replace(/^T/, ''),
  });
  if (error) throw new Error(errorCode(error));
  await refreshLiveData();
}

/* =====================================================================
 *  הלוח הפומבי (db/30)
 * =====================================================================
 *
 *  ★ פתוח לאורח שלא נרשם ולמי שלא הגיש. זו הנקודה: מי שלא
 *    הספיק להגיש הוא בדיוק האדם שהכי כדאי להחזיר בשבוע הבא,
 *    והמוצר אמר לו עד היום "אין לך מה לעשות כאן".
 */

export interface I18nNames { he?: string | null; en?: string | null; el?: string | null }

export interface BoardFixture {
  home: string; homeNameHe: string; homeNames?: I18nNames;
  away: string; awayNameHe: string; awayNames?: I18nNames;
  kickoff: string;
  status: 'scheduled' | 'live' | 'finished' | 'postponed' | 'abandoned';
  homeGoals: number | null;
  awayGoals: number | null;
}

export interface TableRow {
  team: string; nameHe: string; short: string;
  played: number; won: number; drawn: number; lost: number;
  goalsFor: number; goalsAgainst: number; goalDiff: number; points: number;
}

/** טבלת הליגה הרשמית (db/57). rows ריק = אין טבלה רשמית — המסך מסתיר. */
export interface StandingsRow {
  position: number; team: string; names: I18nNames; short: string | null;
  played: number; won: number; drawn: number; lost: number;
  goalsFor: number; goalsAgainst: number; goalDiff: number; points: number;
  form: string | null;
}
export interface LeagueStandings {
  league: string; source: string | null; updatedAt: string | null; rows: StandingsRow[];
}

export interface PublicBoard {
  /** הליגה של המחזור (db/57). חסר בשרת ישן. */
  league?: string;
  standings?: LeagueStandings;
  gameweek: {
    code: string; number: number; label: string | null;
    status: string; lockAt: string; live: boolean; entries: number;
  } | null;
  fixtures: BoardFixture[];
  table: TableRow[];
}

export async function publicBoard(gameweekCode?: string): Promise<PublicBoard> {
  const { data, error } = await supabase.rpc('public_board', {
    p_gw_code: gameweekCode ?? null,
  });
  if (error) throw new Error(errorCode(error));
  return data as PublicBoard;
}

export interface Recap {
  gw: string;
  exists: boolean;
  status?: string;
  entries: number;
  hasEntry: boolean;
  mode?: 'five' | 'full' | null;
  teamName?: string | null;
  points?: number | null;
  rank?: number | null;
  /** המקום הרשמי במחזור הקודם שפורסם — אותה ליגה ואותו פורמט (db/59). */
  prevRank?: number | null;
  beatPercent?: number | null;
  best?: { player: string; nameHe: string | null; points: number } | null;
  worst?: { player: string; nameHe: string | null; points: number } | null;
  captain?: { player: string; nameHe: string | null; points: number } | null;
  top?: { name: string | null; points: number } | null;
}

export async function gameweekRecap(gameweekCode: string, mode?: 'five' | 'full'): Promise<Recap> {
  const { data, error } = await supabase.rpc('gameweek_recap', {
    p_gw_code: gameweekCode, p_mode: mode ?? null,
  });
  if (error) throw new Error(errorCode(error));
  return data as Recap;
}

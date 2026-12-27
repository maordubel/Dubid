/**
 * lib/liveData.ts — דאטת הכדורגל מגיעה מהשרת.
 *
 * ═══════════════════════════════════════════════════════════════
 * ★★ הבאג שהמודול הזה קיים כדי לתקן ★★
 * ═══════════════════════════════════════════════════════════════
 *
 * לוח הניהול **כתב** למסד. אף מסך לא **קרא** ממנו.
 *
 * 14 הקבוצות ו-351 השחקנים חיו ב-`src/data/squads.ts` — קובץ
 * TypeScript שנארז לתוך ה-JavaScript בזמן בנייה. לוח המשחקים
 * חי ב-`src/data/fixtures.ts`. האדמין שינה מחיר, הפונקציה רצה,
 * השורה השתנתה — והמסך המשיך להראות את המספר מהקובץ.
 *
 * זה נראה בדיוק כמו "האדמין לא שומר". הוא שמר.
 *
 * ═══════════════════════════════════════════════════════════════
 * ★ למה מוטציה במקום, ולא מודול חדש שכולם עוברים אליו
 * ═══════════════════════════════════════════════════════════════
 *
 * `TEAMS`, `PLAYERS`, `TEAM_BY_ID` ו-`PLAYERS_BY_TEAM` מיובאים
 * בשמונה קבצים, וכל קריאה אליהם היא סינכרונית בתוך רינדור.
 * להפוך אותם ל-`async` פירושו לכתוב מחדש כל מסך במוצר, עם עשרות
 * מצבי טעינה חדשים — כל אחד עם באג משלו.
 *
 * במקום זה: **אותם אובייקטים בדיוק, תוכן חדש.** ייבוא ב-ES
 * מחזיק הפניה לאותו מערך; `splice` ו-`Map.set` משנים את מה
 * שכולם רואים, בלי שאף קובץ ידע שמשהו קרה.
 *
 * זו בדיוק השיטה של `lib/store.ts` להגשות ולתוצאות, ומאותה
 * סיבה. אין כאן ארכיטקטורה שנייה.
 *
 * ═══════════════════════════════════════════════════════════════
 * ★ הקובץ הסטטי לא נמחק, והוא לא מקור אמת
 * ═══════════════════════════════════════════════════════════════
 *
 * `src/data/squads.ts` נשאר בתפקיד אחד: **הפריים הראשון.** הוא
 * מה שנראה במאיות השנייה שבין פתיחת הדף לתשובת השרת, והוא מה
 * שנשאר על המסך אם הרשת נופלת באמצע.
 *
 * ⚠ הוא **לא** משמש כגיבוי אחרי שהשרת ענה. ברגע שהגיעה תשובה,
 *   היא מחליפה הכל. ליגה חצי-מהשרת-חצי-מהקובץ היא בדיוק סוג
 *   חוסר-העקביות שקשה לאתר: המחיר החדש והשחקן הישן, באותו מסך.
 */
import { supabase } from './supabase.ts';
import { codeCandidates, uniqueShorts } from './teamCodes.ts';
import { onRevision } from './revisionBus.ts';
import { selectedLeague } from './league.ts';
import { displayName } from './i18n/names.ts';
import { setPlayerSearch } from './playerNames.ts';
import { tr } from './i18n/dict.ts';
import { type Locale } from './i18n/locales.ts';
import {
  LEAGUE, TEAMS, PLAYERS, TEAM_BY_ID, PLAYERS_BY_TEAM,
  type TeamRow, type PlayerRow,
} from '../data/squads.ts';
import { applyLiveFixtures, GAMEWEEK, type LiveFixturePayload } from '../data/fixtures.ts';
import { hydrateContent } from './content.ts';
import { hydrateAds } from './adsStore.ts';
import type { Position } from './scoring/types.ts';

/* ================================================================== */
/* מה שהשרת מחזיר                                                      */
/* ================================================================== */

interface SquadsPayload {
  season?: { code: string; nameHe: string | null; nameEn: string | null; label: string };
  teams?: Array<{
    id: string; externalId: string; nameHe: string; nameEn: string; nameEl?: string | null;
    short: string; city: string | null; stadium: string | null;
  }>;
  players?: Array<{
    id: string; externalId: string; teamId: string; position: string;
    nameHe: string; nameEn: string; nameEl?: string | null; shirt: number | null;
    tier: number; price: number; overallRank: number | null; rated: boolean;
    nationality: string | null; isClubCaptain: boolean; status: string;
  }>;
  revision?: number;
}

/** זמינות שחקן. הקובץ הסטטי לא הכיר את המושג — המסד כן. */
export type PlayerStatus = 'active' | 'injured' | 'suspended' | 'loaned_out' | 'left';

/**
 * ★ סטטוס יושב במפה נפרדת ולא בתוך `PlayerRow`.
 *
 * `PlayerRow` נוצר אוטומטית מ-`scripts/build-squads.mjs`. הוספת
 * שדה שם הייתה נמחקת בבנייה הבאה של הקובץ. מפה צדדית שורדת.
 */
const statusById = new Map<string, PlayerStatus>();

export function playerStatus(playerId: string): PlayerStatus {
  return statusById.get(playerId) ?? 'active';
}

/** האם השחקן זמין למשחק. פצוע/מורחק — כן לבחירה, עם סימון. */
export function isPlayerAvailable(playerId: string): boolean {
  const s = playerStatus(playerId);
  return s !== 'left' && s !== 'loaned_out';
}

/* ★ getters: הטקסט נקרא בזמן הרינדור, בשפה הפעילה. */
export const STATUS_HE: Record<PlayerStatus, string> = {
  active: '',
  get injured() { return tr('board.status.injured'); },
  get suspended() { return tr('board.status.suspended'); },
  get loaned_out() { return tr('board.status.loanedOut'); },
  get left() { return tr('board.status.left'); },
};

/* ================================================================== */
/* מצב                                                                 */
/* ================================================================== */

interface LiveState {
  /**
   * ★ קוד המחזור הפעיל, **כפי שהשרת אמר**.
   *
   * זה השדה שמשחרר את המוצר מ-'gw-2' שהיה כתוב בקוד. כל עוד
   * הקליינט ידע את המחזור בעל פה, שום לוח ניהול לא היה יכול
   * לפתוח מחזור חדש בלי פריסה.
   */
  gameweek: string;
  /** ★ מכסת שחקנים למועדון במחזור הנוכחי (שרת: game.club_cap). 1 = עונה רגילה, 2 = פלייאוף. */
  clubCap: number;
  /**
   * override-ים של חוקי הניקוד, כפי שהאדמין קבע אותם.
   * מפה ריקה = ברירות המחדל שבקוד. ראו `lib/ruleOverrides.ts`.
   */
  rules: Record<string, number>;
  /** ★ ה-overrides הגלובליים של היום (לוח הניהול עורך אותם). `rules` = מה שחל
   *  על המחזור הנוכחי: התמונה המוקפאת שלו (db/58), ואם אין — אלה. */
  globalRules: Record<string, number>;
  /** hash החוקים המוקפאים של המחזור הנוכחי; null = אין תמונה. */
  rulesHash: string | null;
  /** מונה הגרסה של המסד. עולה בכל שינוי דאטה, בכל מקור. */
  revision: number;
  /** מונה מקומי — עולה בכל החלפה בפועל. יעד ל-`useMemo`. */
  version: number;
  /** `true` = מה שעל המסך הגיע מהשרת. `false` = הזרע הסטטי. */
  fromServer: boolean;
  loading: boolean;
  error: string | null;
}

const state: LiveState = {
  gameweek: '',
  clubCap: 1,
  rules: {},
  globalRules: {},
  rulesHash: null,
  revision: 0,
  version: 0,
  fromServer: false,
  loading: false,
  error: null,
};

/** מכסת מועדון של המחזור הנוכחי, כפי שהשרת קבע. 1 עד שנטען אחרת. */
export function clubCap(): number {
  return state.clubCap;
}

export function liveDataVersion(): number {
  return state.version;
}

/**
 * המחזור שהשרת מכריז עליו כפעיל.
 *
 * ריק עד הטעינה הראשונה. הקורא צריך ליפול חזרה ל-`GAMEWEEK.id`
 * (הזרע), בדיוק כמו בכל שאר הדאטה.
 */
export function currentGameweekCode(): string {
  return state.gameweek;
}

/** ה-override-ים שחלים על המחזור הנוכחי (מוקפאים, db/58). מפה ריקה = ברירות המחדל. */
export function ruleOverrides(): Record<string, number> {
  return state.rules;
}

/** ה-override-ים הגלובליים של היום — מה שיחול על המחזור **הבא** שייפתח. ללוח הניהול. */
export function globalRuleOverrides(): Record<string, number> {
  return state.globalRules;
}

/** hash החוקים המוקפאים של המחזור הנוכחי (או null). */
export function frozenRulesHash(): string | null {
  return state.rulesHash;
}

export function liveDataStatus(): { fromServer: boolean; loading: boolean; error: string | null } {
  return { fromServer: state.fromServer, loading: state.loading, error: state.error };
}

const EVENT = 'dubid:livedata';

function notify() {
  state.version += 1;
  try {
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* SSR / לא בדפדפן */
  }
}

export function subscribeToLiveData(cb: () => void): () => void {
  try {
    window.addEventListener(EVENT, cb);
    return () => window.removeEventListener(EVENT, cb);
  } catch {
    return () => {};
  }
}

/* ================================================================== */
/* החלפת התוכן                                                         */
/* ================================================================== */

const POSITIONS: Position[] = ['GK', 'DEF', 'MID', 'FWD'];

function toPosition(raw: string): Position {
  return (POSITIONS as string[]).includes(raw) ? (raw as Position) : 'MID';
}

/** דרג הוא `1|2|3|4|5` בטיפוס. כל דבר אחר הוא כרטיס שבור. */
function toTier(raw: unknown): 1 | 2 | 3 | 4 | 5 {
  const n = Math.round(Number(raw));
  return (n >= 1 && n <= 5 ? n : 3) as 1 | 2 | 3 | 4 | 5;
}

/**
 * ★ הלב: אותם אובייקטים, תוכן חדש.
 *
 * `splice(0, length, …items)` ולא השמה. השמה הייתה יוצרת מערך
 * חדש שרק המודול הזה מכיר, וכל שאר המוצר היה ממשיך להצביע על
 * הישן — כלומר בדיוק הבאג שאנחנו מתקנים, רק במקום אחר.
 */
/** שפת התצוגה של שמות. נקבעת מ-I18nProvider; שינוי → החלה מחדש של הסגל האחרון. */
let displayLocale: Locale = 'he';   // ★ שפת הזרע הסטטי — לא קשור לברירת המחדל של הממשק
let lastSquads: SquadsPayload | null = null;

/**
 * קיצור קבוצה: בעברית כמו בשרת; באנגלית/יוונית — קוד של 3 אותיות אם הקיצור עברי.
 *
 * ★ U02: קודם זה היה "3 האותיות הראשונות" — וכל ה"הפועל" יצאו HAP וכל ה"מכבי" MAC.
 *   עכשיו: ראשי תיבות (Hapoel Tel Aviv → HTA, Maccabi Haifa → MHA, Hapoel Beer Sheva → HBS),
 *   ו-`uniqueShorts` מוודא שאין שני מועדונים עם אותו קוד באותה ליגה.
 */
function localizedShort(
  t: { short?: string | null; nameHe: string; nameEn?: string | null; nameEl?: string | null }, l: Locale,
): string {
  const base = t.short || t.nameHe;
  if (l === 'he' || !/[\u0590-\u05FF]/.test(base)) return base;
  const nm = (l === 'el' ? t.nameEl : null) || t.nameEn;
  return (nm && codeCandidates(nm)[0]) || base;
}


/** צילום הזרע הסטטי כפי שהוא (עברית) — כדי שהחלפת שפה תהיה הפיכה גם בלי שרת. */
const seedTeams = TEAMS.map((t) => ({ ...t }));
const seedPlayers = PLAYERS.map((p) => ({ ...p }));

function relocalizeSeed(): void {
  seedTeams.forEach((s, i) => {
    const t = TEAMS[i];
    if (!t || t.id !== s.id) return;
    t.nameHe = displayName({ he: s.nameHe, en: s.nameEn, el: s.nameEl }, displayLocale) || s.nameHe;
    t.short = localizedShort(s, displayLocale);
  });
  uniqueShorts(TEAMS.map((t, i) => ({ get short() { return t.short; }, set short(v: string) { t.short = v; },
    nameHe: seedTeams[i]?.nameHe ?? t.nameHe, nameEn: seedTeams[i]?.nameEn, nameEl: seedTeams[i]?.nameEl })), displayLocale);
  seedPlayers.forEach((s, i) => {
    const p = PLAYERS[i];
    if (!p || p.id !== s.id) return;
    p.nameHe = displayName({ he: s.nameHe, en: s.nameEn, el: s.nameEl }, displayLocale) || s.nameHe;
  });
}

export function setDisplayLocale(l: Locale): void {
  if (l === displayLocale) return;
  displayLocale = l;
  if (lastSquads) { if (applyLiveSquads(lastSquads)) notify(); return; }
  if (!state.fromServer) { relocalizeSeed(); notify(); }
}

export function applyLiveSquads(payload: SquadsPayload): boolean {
  lastSquads = payload;
  const rawTeams = payload.teams ?? [];
  const rawPlayers = payload.players ?? [];

  /* ⚠ שער שפיות. תשובה ריקה או חלקית מהשרת לא מוחקת את הליגה
     מהמסך — זו הייתה החלפה של "מידע ישן" ב"שום מידע", וזה גרוע
     יותר. הזרע הסטטי נשאר, `fromServer` נשאר false, והמסך יכול
     להגיד את זה. */
  if (rawTeams.length === 0 || rawPlayers.length === 0) return false;

  const teams: TeamRow[] = rawTeams.map((t) => ({
    id: t.id,
    externalId: t.externalId,
    nameHe: displayName({ he: t.nameHe, en: t.nameEn, el: t.nameEl }, displayLocale) || t.nameHe,
    nameEn: t.nameEn ?? t.nameHe,
    nameEl: t.nameEl ?? null,
    short: localizedShort(t, displayLocale),
    city: t.city,
    stadium: t.stadium,
  }));
  uniqueShorts(teams.map((tm, i) => ({
    get short() { return tm.short; }, set short(v: string) { tm.short = v; },
    nameHe: rawTeams[i].nameHe, nameEn: rawTeams[i].nameEn, nameEl: rawTeams[i].nameEl,
  })), displayLocale);

  /* ★ H02: חיפוש לפי כל השמות האמיתיים, לא רק המוצג */
  for (const p of rawPlayers) setPlayerSearch(p.id, [p.nameHe, p.nameEn, p.nameEl]);
  const players: PlayerRow[] = rawPlayers.map((p) => ({
    id: p.id,
    externalId: p.externalId,
    teamId: p.teamId,
    position: toPosition(p.position),
    nameHe: displayName({ he: p.nameHe, en: p.nameEn, el: p.nameEl }, displayLocale) || p.nameHe,
    nameEn: p.nameEn ?? p.nameHe,
    nameEl: p.nameEl ?? null,
    shirt: p.shirt ?? null,
    tier: toTier(p.tier),
    price: Number(p.price) || 1,
    overallRank: p.overallRank ?? null,
    rated: !!p.rated,
    nationality: p.nationality ?? null,
    isClubCaptain: !!p.isClubCaptain,
  }));

  // ----- קבוצות -----
  TEAMS.splice(0, TEAMS.length, ...teams);
  TEAM_BY_ID.clear();
  for (const t of teams) TEAM_BY_ID.set(t.id, t);

  // ----- שחקנים -----
  PLAYERS.splice(0, PLAYERS.length, ...players);
  statusById.clear();
  for (const p of rawPlayers) statusById.set(p.id, (p.status ?? 'active') as PlayerStatus);

  // ----- הנגזרת -----
  PLAYERS_BY_TEAM.splice(
    0,
    PLAYERS_BY_TEAM.length,
    ...teams.map((t) => ({ team: t, players: players.filter((p) => p.teamId === t.id) })),
  );

  /* שם הליגה לכותרות (תצוגה לפי שפה, כמו שאר השמות). */
  if (payload.season) {
    LEAGUE.code = payload.season.code;
    LEAGUE.nameEn = payload.season.nameEn ?? LEAGUE.nameEn;
    LEAGUE.nameHe = displayName({ he: payload.season.nameHe, en: payload.season.nameEn }, displayLocale)
                    || LEAGUE.nameHe;
    LEAGUE.season = payload.season.label || LEAGUE.season;
  }

  if (typeof payload.revision === 'number') state.revision = payload.revision;
  state.fromServer = true;
  return true;
}

/* ================================================================== */
/* טעינה                                                               */
/* ================================================================== */

let inFlight: Promise<void> | null = null;

/**
 * ★ מונה דורות — מי שהתחיל מאוחר יותר מנצח.
 *
 * `hydrateLiveData(true)` נקראת מכל אירוע `data_revision` ומכל
 * כתיבה של האדמין. קליטת לוח משחקים או שלוש עריכות מחיר רצופות
 * מייצרות ריצות חופפות — ובלי מונה, ריצה שהתחילה ראשונה ונענתה
 * אחרונה הייתה מדביקה סגל **ישן** מעל החדש.
 *
 * המונה עולה בתחילת כל ריצה; ריצה שמגלה שהמונה כבר התקדם
 * פשוט זורקת את התוצאה שלה.
 */
let generation = 0;

/**
 * מביא סגלים + לוח משחקים. קריאות מקבילות מתאחדות.
 *
 * ★ כישלון אינו קטלני: הזרע הסטטי נשאר על המסך והמוצר עובד.
 *   מה שכן קורה הוא ש-`fromServer` נשאר `false`, וזה מה שמסך
 *   הבריאות באדמין מציג.
 */
/**
 * מביא את המחזור הפעיל, את הסגלים, ואת לוח המשחקים.
 *
 * ★ בלי פרמטר. **השרת** אומר איזה מחזור פעיל.
 *
 * זו לא נוחות — זו הנקודה. קודם הקליינט קרא ל-`hydrateLiveData('gw-2')`
 * עם קבוע מהקוד, ולכן פתיחת מחזור 3 דרשה עריכת קובץ ופריסה.
 * עכשיו `game.current_gameweek()` מחליט, והאדמין מחליף אותו בכפתור.
 *
 * ★ כישלון אינו קטלני: הזרע הסטטי נשאר על המסך והמוצר עובד.
 *   `fromServer` נשאר `false`, וזה מה שמסך הבריאות מציג.
 */
export function hydrateLiveData(force = false): Promise<void> {
  if (inFlight && !force) return inFlight;

  const mine = ++generation;

  inFlight = (async () => {
    state.loading = true;
    notify();
    try {
      /* המחזור, הסגלים, חוקי הניקוד והתוכן — כולם במקביל.
         אף אחד מהם לא תלוי באחר, וארבע קריאות טוריות היו
         מוסיפות שלושה הלוך-ושוב למסך הראשון. */
      /* ★ ליגה לא-ראשית נשלחת במפורש; בלי בחירה — בלי פרמטר, כמו תמיד. */
      const lg = selectedLeague();
      const lgArgs = lg ? { p_league: lg } : undefined;
      const [gwRes, squadsRes, rulesRes] = await Promise.all([
        supabase.rpc('current_gameweek', lgArgs),
        supabase.rpc('squads', lgArgs),
        supabase.rpc('scoring_rules'),
        hydrateContent(),
        /* ★ הפרסום הפנימי נטען יחד עם כל השאר ולא בבקשה נפרדת.
           קריאה חמישית טורית הייתה מוסיפה הלוך-ושוב למסך הראשון
           בשביל רצועה שיושבת מתחת לקפל. */
        hydrateAds(),
      ]);

      /* ★ חוקי הניקוד לא מפילים כלום אם הם נכשלו: מפה ריקה
         פירושה "ברירות המחדל שבקוד", כלומר המשחק של אתמול. */
      if (!rulesRes.error && rulesRes.data && typeof rulesRes.data === 'object') {
        state.globalRules = rulesRes.data as Record<string, number>;
        if (!state.rulesHash) state.rules = state.globalRules;
      }

      if (squadsRes.error) throw squadsRes.error;
      /* ריצה חדשה יותר כבר באוויר — התוצאה הזו מיושנת. */
      if (mine !== generation) return;

      const code = typeof gwRes.data === 'string' && gwRes.data ? gwRes.data : '';
      const changedGw = !!code && code !== state.gameweek;
      if (code) state.gameweek = code;

      let changed = applyLiveSquads((squadsRes.data ?? {}) as SquadsPayload);

      /* ★ הלוח נטען אחרי הסגלים, בכוונה.
         `applyLiveFixtures` בונה תוויות (יריבה, יום) שמסתמכות
         על `TEAM_BY_ID`. סדר הפוך היה מייצר לוח שמצביע על
         קבוצות מהקובץ הישן. */
      /* ★ נפילה חזרה ל-`GAMEWEEK.id` ולא למשתנה ריק.
         קודם היה כאן `activeGameweek` שמעולם לא נכתב — כלומר אם
         `current_gameweek` נכשל, `target` היה מחרוזת ריקה והלוח
         **לא נמשך בכלל**. האפליקציה הייתה רצה על סגלים מהשרת
         ולוח משחקים מהקובץ, בלי שום סימן שמשהו לא בסדר. */
      const target = state.gameweek || GAMEWEEK.id;
      if (target) {
        /* ★ שלושתן תלויות רק בקוד המחזור — במקביל, הלוך-ושוב אחד במקום שלושה. */
        const [fx, cap, fr] = await Promise.all([
          supabase.rpc('fixtures', { p_gw_code: target }),
          supabase.rpc('club_cap', { p_gw_code: target }),
          supabase.rpc('gameweek_rules_for', { p_gw_code: target }),
        ]);
        if (mine !== generation) return;
        if (!fx.error && fx.data) {
          changed = applyLiveFixtures(fx.data as LiveFixturePayload) || changed;
        }
        /* ★ מכסת המועדון נקבעת בשרת לפי המחזור. כשל/פונקציה חסרה → נשארים על 1
           (ההתנהגות הקיימת); לעולם לא מרחיבים מכסה בגלל שגיאת רשת. */
        const n = Number(cap.data);
        if (!cap.error && Number.isInteger(n) && n >= 1 && n <= 3 && n !== state.clubCap) {
          state.clubCap = n;
          changed = true;
        }

        /* ★ D02: החוקים המוקפאים של המחזור (db/58). כך הניקוד הזמני על המסך
           זהה לניקוד הרשמי, גם אם האדמין שינה איזון אחרי שהמחזור נפתח.
           אין תמונה / פונקציה חסרה → ה-overrides של היום, כמו קודם. */
        const frozen = !fr.error && fr.data && typeof fr.data === 'object' ? fr.data as { overrides?: unknown; hash?: unknown } : null;
        const nextRules = frozen && frozen.overrides && typeof frozen.overrides === 'object'
          ? frozen.overrides as Record<string, number> : state.globalRules;
        const nextHash = frozen && typeof frozen.hash === 'string' ? frozen.hash : null;
        if (nextHash !== state.rulesHash || nextRules !== state.rules) {
          state.rules = nextRules;
          state.rulesHash = nextHash;
          changed = true;
        }
      }

      state.error = null;
      if (changed || changedGw) notify();
    } catch (err) {
      state.fromServer = false;
      state.error = err instanceof Error ? err.message : String(err);
    } finally {
      /* ★ רק הריצה האחרונה מכבה את הדגלים. אחרת ריצה ישנה
         שמסתיימת אחרי חדשה הייתה מכריזה "סיימנו לטעון" בזמן
         שהחדשה עדיין באוויר. */
      if (mine === generation) {
        state.loading = false;
        inFlight = null;
      }
      notify();
    }
  })();

  return inFlight;
}

export function refreshLiveData(): Promise<void> {
  return hydrateLiveData(true);
}

/**
 * ★ זמן אמת על **מונה אחד**, לא על שש טבלאות.
 *
 * שינוי מחיר אחד באדמין נוגע ב-3 טבלאות. האזנה לכולן הייתה
 * מביאה שלושה אירועים ושלושה רענונים לאותו שינוי. `data_revision`
 * הוא שורה אחת שעולה פעם אחת לכל פעולה (טריגר STATEMENT), ולכן
 * מכשיר שפתוח מגלה שינוי — פעם אחת.
 */
export function startLiveDataRealtime(): () => void {
  /* ★ רק מה שמשנה סגלים/לוח/חוקים/תוכן. הגשות וסטטיסטיקה — הכי תכופים —
     לא מושכים יותר סגל שלם (lib/revisionBus). */
  return onRevision(
    ['teams', 'players', 'squads', 'gameweeks', 'weekly_matches', 'mode_config', 'scoring_overrides', 'content'],
    () => { void hydrateLiveData(true); },
    5000,
  );
}

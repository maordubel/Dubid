/**
 * src/data/fixtures.ts — לוח המשחקים.
 *
 * ═══════════════════════════════════════════════════════════════
 * ★ מה השתנה: הלוח מגיע מהשרת
 * ═══════════════════════════════════════════════════════════════
 *
 * עד כאן הקובץ הזה **היה** הלוח: שבע שורות מוקלדות, שנארזו לתוך
 * ה-JavaScript בזמן בנייה. אדמין שהזיז משחק היה צריך שמישהו
 * יערוך קובץ, יבנה, ויפרוס — כלומר הלוח שעל המסך של המשתמשים לא
 * היה קשור ללוח שבמסד.
 *
 * עכשיו: `game.fixtures('gw-2')` היא מקור האמת, ו-`applyLiveFixtures`
 * מחליפה את התוכן כאן. הערכים שנשארו בקובץ הם **הזרע** — מה
 * שנראה בפריים הראשון ומה שנשאר אם הרשת נופלת.
 *
 * ★ למה `let` ולא `const`
 *
 * `GAMEWEEK_DEADLINE` ו-`FIRST_KICKOFF` הם מחרוזות. אי אפשר
 * "לשנות מחרוזת במקום" כמו שמשנים מערך. ייבוא ב-ES הוא **קישור
 * חי**: מי שמייבא `GAMEWEEK_DEADLINE` רואה את הערך העדכני, כל
 * עוד ההשמה נעשית **בתוך הקובץ הזה**. לכן `applyLiveFixtures`
 * גרה כאן, ולא ב-`lib/liveData.ts`.
 *
 * הערת נורמליזציה היסטורית: הלוח שסופק ידנית כתב "הפועל קריית
 * שמונה", והקבוצה הרשומה בסגלים היא "עירוני קריית שמונה" (T10).
 * אותה קבוצה. מאז המיפוי חי במסד ולא כאן.
 */
import { TEAM_BY_ID } from './squads.ts';
import { tr, activeLocale } from '../lib/i18n/dict.ts';
import { LOCALE_META } from '../lib/i18n/locales.ts';
import { leagueTimezone } from '../lib/leagueTz.ts';

export interface Fixture {
  id: string;
  homeTeamId: string;
  awayTeamId: string;
  /** ISO, שעון ישראל */
  kickoff: string;
  dayLabel: string;
  /**
   * האם שעת הפתיחה אושרה מול הלוח הרשמי.
   * false = מוצג "שעה תיקבע" במקום שעה מומצאת.
   */
  timeConfirmed: boolean;
}

/**
 * ★ אובייקט ולא קבוע: `applyLiveFixtures` מעדכנת את השדות שלו
 *   במקום. כל מי שמייבא `GAMEWEEK` ממשיך להצביע על אותו אובייקט.
 */
/** תווית מחזור בשפה הפעילה. "מחזור N" (ברירת המחדל וגם מה שהשרת שומר) מתורגם; תווית מותאמת נשארת כפי שהיא. */
export function localizedRoundLabel(label: string | null | undefined, number: number): string {
  const raw = label || '';
  const m = /^מחזור\s+(\d+)$/.exec(raw);
  if (!raw) return tr('board.fx.round', { n: number });
  return m ? tr('board.fx.round', { n: m[1] }) : raw;
}

/* ★ label/seasonLabel הם accessors: כל מי שקורא `GAMEWEEK.label` מקבל את השפה הפעילה,
   וכתיבה (applyLiveFixtures) שומרת את הערך הגולמי. */
let gwLabelRaw = 'מחזור 4';
let seasonLabelRaw = 'ליגת העל 2026/27';
export const GAMEWEEK = {
  id: 'gw-4',
  number: 4,
  get label(): string { return localizedRoundLabel(gwLabelRaw, this.number); },
  set label(v: string) { gwLabelRaw = v; },
  get seasonLabel(): string {
    return seasonLabelRaw === 'ליגת העל 2026/27' ? tr('board.fx.season') : seasonLabelRaw;
  },
  set seasonLabel(v: string) { seasonLabelRaw = v; },
};

/**
 * ★ הזרע — מחזור 4 כפי שהוא במסד.
 *
 * ★ למה זה עדיין כאן אחרי שהשרת הוא מקור האמת
 *
 * המסך הראשון. בין פתיחת הדף לתשובת השרת עוברות מאות מילישניות,
 * ובהן הלובי כבר מרנדר. לובי בלי לוח משחקים בפריים הראשון נראה
 * כמו מוצר ריק.
 *
 * ★ הדדליין נגזר מבעיטת הפתיחה **המוקדמת ביותר**, ולא מהמאוחרת.
 *   אחרת מי שמחכה עד ראשון בוחר שחקן אחרי שכבר ראה חמישה
 *   משחקים — יתרון מידע שהורס את התחרות. השרת גוזר אותו באותה
 *   דרך בדיוק (`game.admin_resync_deadline`).
 */
const FIXTURE_SEED: Fixture[] = [
  // ראשון 13/09 — המחזור נפתח בראשון ולא בשבת: 12/09 הוא ראש השנה.
  { id: 'gw4-1', homeTeamId: 'T14', awayTeamId: 'T1',  kickoff: '2026-09-13T20:30:00+03:00', dayLabel: 'ראשון', timeConfirmed: true },
  // שני 14/09
  { id: 'gw4-2', homeTeamId: 'T13', awayTeamId: 'T7',  kickoff: '2026-09-14T19:30:00+03:00', dayLabel: 'שני',   timeConfirmed: true },
  { id: 'gw4-3', homeTeamId: 'T9',  awayTeamId: 'T8',  kickoff: '2026-09-14T19:30:00+03:00', dayLabel: 'שני',   timeConfirmed: true },
  { id: 'gw4-4', homeTeamId: 'T10', awayTeamId: 'T4',  kickoff: '2026-09-14T20:00:00+03:00', dayLabel: 'שני',   timeConfirmed: true },
  // ★ דרבי תל אביב הראשון של העונה · בלומפילד
  { id: 'gw4-5', homeTeamId: 'T3',  awayTeamId: 'T6',  kickoff: '2026-09-14T20:30:00+03:00', dayLabel: 'שני',   timeConfirmed: true },
  // שלישי 15/09
  { id: 'gw4-6', homeTeamId: 'T11', awayTeamId: 'T2',  kickoff: '2026-09-15T19:30:00+03:00', dayLabel: 'שלישי', timeConfirmed: true },
  { id: 'gw4-7', homeTeamId: 'T5',  awayTeamId: 'T12', kickoff: '2026-09-15T20:00:00+03:00', dayLabel: 'שלישי', timeConfirmed: true },
];

/** ★ dayLabel נגזר מהתאריך בזמן הקריאה (בשפה הפעילה), לא נשמר — החלפת שפה מתעדכנת מיד. */
function withLiveDay(f: Fixture): Fixture {
  const fallback = f.dayLabel;
  return { ...f, get dayLabel() { return dayLabelOf(this.kickoff) || fallback; } };
}

export const FIXTURES: Fixture[] = FIXTURE_SEED.map(withLiveDay);

/** כל המשחקים של קבוצה במחזור, לפי זמן. בדרך כלל אחד. */
export const FIXTURES_BY_TEAM: Record<string, Fixture[]> = {};

/** מפה: מזהה קבוצה → היריבה שלה במחזור הנוכחי (או null אם אין לה משחק). */
export const OPPONENT_BY_TEAM: Record<string, { opponentId: string; isHome: boolean; fixture: Fixture } | undefined> = {};

/** בונה מחדש את מפת היריבות מ-`FIXTURES`. נקראת בטעינה ובכל עדכון. */
function rebuildOpponents() {
  for (const k of Object.keys(OPPONENT_BY_TEAM)) delete OPPONENT_BY_TEAM[k];
  for (const k of Object.keys(FIXTURES_BY_TEAM)) delete FIXTURES_BY_TEAM[k];
  /* ★ קבוצה עם שני משחקים במחזור: המפה הישנה שמרה את האחרון שנקרא.
     עכשיו — כולם ב-FIXTURES_BY_TEAM, והיריבה "הראשית" היא המשחק המוקדם. */
  const byTime = [...FIXTURES].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  for (const f of byTime) {
    (FIXTURES_BY_TEAM[f.homeTeamId] ??= []).push(f);
    (FIXTURES_BY_TEAM[f.awayTeamId] ??= []).push(f);
    OPPONENT_BY_TEAM[f.homeTeamId] ??= { opponentId: f.awayTeamId, isHome: true, fixture: f };
    OPPONENT_BY_TEAM[f.awayTeamId] ??= { opponentId: f.homeTeamId, isHome: false, fixture: f };
  }
}
rebuildOpponents();

export function fixtureLabel(f: Fixture): string {
  const home = TEAM_BY_ID.get(f.homeTeamId)?.nameHe ?? f.homeTeamId;
  const away = TEAM_BY_ID.get(f.awayTeamId)?.nameHe ?? f.awayTeamId;
  return `${home} – ${away}`;
}

/**
 * ★ אזור הזמן ננעל על ישראל, ולא נגזר מהמכשיר.
 *
 * באג שנתפס: `toLocaleTimeString('he-IL')` בלי `timeZone` משתמש
 * באזור הזמן של המכשיר. משחק ב-20:00 שעון ישראל הוצג כ-17:00
 * לכל מי שהמכשיר שלו ב-UTC — וגם בכל רינדור בצד שרת.
 *
 * הליגה משחקת בישראל. השעה שמוצגת היא שעת המשחק, נקודה — גם
 * למשתמש שיושב בניו יורק.
 *
 * ★ זה קריטי כפליים מאז שהלוח מגיע מהמסד: `game.fixtures()`
 *   מחזירה UTC (`…Z`). בלי `timeZone` מפורש, אותו משחק היה
 *   מוצג בשעה אחרת לכל משתמש.
 */
/* ★ מאז ריבוי הליגות — אזור הזמן של הליגה הנבחרת (lib/leagueTz). */
const tzNow = () => leagueTimezone();

export function kickoffTimeLabel(iso: string, confirmed = true): string {
  if (!confirmed) return tr('board.fx.timeTbd');
  const l = activeLocale();
  return new Date(iso).toLocaleTimeString(LOCALE_META[l].intl, {
    hour: '2-digit', minute: '2-digit', timeZone: tzNow(),
    ...(l === 'he' ? {} : { hourCycle: 'h23' as const }),
  });
}

/**
 * "2026-09-05T20:00" (מה ש-`datetime-local` נותן) → ISO עם ההסטה
 * של ישראל **באותו תאריך**.
 *
 * ★ למה לא להדביק `+03:00`
 *
 * ישראל עוברת לשעון חורף. מחזור שנקלט בנובמבר עם `+03:00` קבוע
 * היה נשמר שעה מוקדם מדי — כלומר הדדליין היה נסגר שעה לפני מה
 * שהאדמין ראה על המסך, והמשתמשים היו מפספסים את המחזור.
 *
 * ★ ולמה לא לתת ל-`new Date()` לפרש
 *
 * `new Date('2026-09-05T20:00')` מתפרש לפי אזור הזמן של
 * **המכשיר**. אדמין שנוסע לחו״ל היה קולט לוח בשעות אחרות, בלי
 * שום סימן.
 *
 * המעבר השני על ההסטה קיים בשביל לילות המעבר לשעון קיץ, שבהם
 * ההסטה עצמה משתנה בתוך הטווח שאנחנו מתקנים.
 */
function tzOffsetMinutes(utcMs: number, tz: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p: Record<string, string> = {};
  for (const part of dtf.formatToParts(new Date(utcMs))) p[part.type] = part.value;
  const asUtc = Date.UTC(
    +p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second,
  );
  return (asUtc - utcMs) / 60000;
}

export function leagueLocalToIso(local: string): string {
  /* ★ בדיקת צורה ולא רק `Number.isNaN`.
     `Date.parse(':00Z')` **אינו** NaN בכל המנועים — הוא מחזיר
     רגע כלשהו. כלומר שדה ריק היה נקלט כתאריך תקין, והמחזור
     היה מקבל דדליין שרירותי בלי שום שגיאה. */
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return '';
  const naive = Date.parse(`${local}:00Z`);
  if (Number.isNaN(naive)) return '';
  let off = tzOffsetMinutes(naive, tzNow());
  off = tzOffsetMinutes(naive - off * 60000, tzNow());
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${local}:00${sign}${hh}:${mm}`;
}

export function kickoffDateLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(LOCALE_META[activeLocale()].intl, {
    day: '2-digit', month: '2-digit', timeZone: tzNow(),
  });
}

/** יום בשבוע בעברית, לפי שעון ישראל. נגזר ולא מוקלד. */
function dayLabelOf(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(LOCALE_META[activeLocale()].intl, {
      weekday: 'long', timeZone: tzNow(),
    }).replace(/^יום\s+/, '');
  } catch {
    return '';
  }
}

/** האם יש ולו משחק אחד בלי שעה מאושרת. מוצג כאזהרה באדמין. */
export let HAS_UNCONFIRMED_TIMES: boolean = FIXTURES.some((f) => !f.timeConfirmed);

/**
 * ★ נגזר מהמשחקים ולא מוקלד בנפרד.
 *
 * אילו זה היה שדה נפרד, יום אחד מישהו היה מזיז משחק ושוכח
 * לעדכן אותו — והמשחק היה ממשיך לקבל הרכבים אחרי שהכדור כבר
 * מתגלגל.
 *
 * זהו ערך תצוגה בלבד. האכיפה היא `game.gameweeks.lock_at` בשרת.
 */
export let GAMEWEEK_DEADLINE: string = FIXTURES
  .map((f) => f.kickoff)
  .sort()[0] ?? new Date().toISOString();

export let FIRST_KICKOFF: string = GAMEWEEK_DEADLINE;

/* ================================================================== */
/* עדכון מהשרת                                                         */
/* ================================================================== */

export interface LiveFixturePayload {
  gameweek?: {
    id: string; number: number; label: string; status: string;
    lockAt: string; firstKickoffAt: string;
  } | null;
  fixtures?: Array<{
    id: string; homeTeamId: string; awayTeamId: string; kickoff: string;
    status: string; homeGoals: number | null; awayGoals: number | null;
  }>;
}

/** סטטוס המשחק כפי שהמסד מכיר אותו. לא בתוך `Fixture` — ראו למטה. */
export type FixtureStatus = 'scheduled' | 'live' | 'finished' | 'postponed' | 'abandoned';

/**
 * ★ מפה צדדית ולא שדה ב-`Fixture`.
 *
 * `Fixture` מיובא בארבעה מסכים ובבדיקות. הוספת שדה חובה הייתה
 * מפילה כל מקום שבונה `Fixture` ידנית — כולל הזרע שמעל. מפה
 * לפי מזהה עולה אפס, ולא נוגעת באף חתימה.
 */
const fixtureStatusById = new Map<string, FixtureStatus>();

const fixtureScoreById = new Map<string, [number, number]>();
/** התוצאה כפי שהיא בשרת (חי או סופי), או `null` לפני הפתיחה. */
export function fixtureScore(id: string): [number, number] | null {
  return fixtureStatus(id) === 'scheduled' ? null : fixtureScoreById.get(id) ?? null;
}
export function fixtureStatus(id: string): FixtureStatus {
  return fixtureStatusById.get(id) ?? 'scheduled';
}

/**
 * מחליפה את הלוח בזה שהגיע מהשרת.
 *
 * מחזירה `true` אם משהו באמת השתנה — כדי שהקורא לא ידווח על
 * עדכון שלא היה ולא יפעיל רינדור מיותר.
 *
 * ⚠ תשובה בלי משחקים **לא** מוחקת את הלוח. מסך בלי לוח נראה
 *   כמו מוצר שבור, ומחזור שהמסד לא מכיר עדיין הוא מצב חוקי
 *   לגמרי (למשל בזמן שהאדמין בונה אותו).
 */
export function applyLiveFixtures(payload: LiveFixturePayload): boolean {
  const raw = payload.fixtures ?? [];

  /* ★★ המחזור מתעדכן **לפני** הבדיקה על הלוח, ובנפרד ממנה. ★★
   *
   * קודם הפונקציה יצאה מיד כשהלוח היה ריק — ולכן מחזור חדש
   * שהאדמין פתח והפך לפעיל **לפני** שקלט לו משחקים השאיר את
   * `GAMEWEEK` על המחזור הקודם. הכותרת אמרה "מחזור 2", רצועת
   * המשחקים הציגה את השבוע שעבר, וכל לוח הניהול עבד על המחזור
   * הישן — בזמן שההגשות כבר נשמרו לחדש.
   *
   * מחזור בלי משחקים הוא מצב חוקי לגמרי. לוח ריק הוא לא סיבה
   * לשקר לגבי איזה מחזור זה. */
  const gw = payload.gameweek;
  let touched = false;
  if (gw && gw.id) {
    touched = GAMEWEEK.id !== gw.id;
    GAMEWEEK.id = gw.id;
    GAMEWEEK.number = gw.number;
    GAMEWEEK.label = gw.label || `מחזור ${gw.number}`; // גולמי; התצוגה מתורגמת ב-getter
    if (gw.lockAt) GAMEWEEK_DEADLINE = gw.lockAt;
    FIRST_KICKOFF = gw.firstKickoffAt || GAMEWEEK_DEADLINE;
  }

  /* ⚠ הלוח עצמו — כאן כן יוצאים. תשובה בלי משחקים לא מוחקת
     לוח קיים: מסך בלי לוח נראה כמו מוצר שבור. */
  if (raw.length === 0) {
    /* ★ M07: מחזור **אחר** בלי לוח — לא משאירים את הלוח של המחזור הקודם
       (היריבות במגרש היו של השבוע שעבר). אותו מחזור בלי תשובה — נשאר. */
    if (touched && FIXTURES.length > 0) {
      FIXTURES.splice(0, FIXTURES.length);
      rebuildOpponents();
      fixtureStatusById.clear();
    }
    return touched;
  }

  const next: Fixture[] = raw.map((f) => withLiveDay({
    id: f.id,
    homeTeamId: f.homeTeamId,
    awayTeamId: f.awayTeamId,
    kickoff: f.kickoff,
    dayLabel: '',
    // כל משחק שיושב במסד הוא משחק עם שעה. "שעה תיקבע" היה מצב
    // של קובץ ידני שחסרה בו שורה.
    timeConfirmed: true,
  }));

  FIXTURES.splice(0, FIXTURES.length, ...next);
  rebuildOpponents();

  fixtureStatusById.clear();
  fixtureScoreById.clear();
  for (const f of raw) {
    fixtureStatusById.set(f.id, (f.status ?? 'scheduled') as FixtureStatus);
    if (typeof f.homeGoals === 'number' && typeof f.awayGoals === 'number') fixtureScoreById.set(f.id, [f.homeGoals, f.awayGoals]);
  }

  HAS_UNCONFIRMED_TIMES = FIXTURES.some((f) => !f.timeConfirmed);

  /* ★ אין מחזור בתשובה — נגזור את הדדליין מהלוח עצמו.
     כשיש מחזור, הערך שלו כבר נקבע למעלה והוא מנצח: השרת הוא זה
     שאוכף את הנעילה, ושני מספרים שונים במסך ובאכיפה הם משתמש
     שלוחץ "הגש" ומקבל דחייה בלי להבין למה. */
  if (!gw) {
    GAMEWEEK_DEADLINE = FIXTURES.map((f) => f.kickoff).sort()[0] ?? GAMEWEEK_DEADLINE;
    FIRST_KICKOFF = GAMEWEEK_DEADLINE;
  }

  return true;
}

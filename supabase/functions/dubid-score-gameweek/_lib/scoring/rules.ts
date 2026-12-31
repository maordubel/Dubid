/**
 * ⚠ נוצר אוטומטית — אל תערכו כאן.
 *
 * הועתק מ-src/lib/ על ידי scripts/sync-edge-shared.mjs.
 * כל שינוי כאן יימחק בפריסה הבאה. ערכו את המקור.
 */
/**
 * scoring/rules.ts — חוקי הניקוד כדאטה.
 *
 * ליגה חדשה או שינוי איזון = שורה חדשה בטבלת scoring_rulesets.
 * לא commit, לא deploy, ולא `if (league === 'IL')` בשום מקום.
 */
import type { Position } from './types.ts';

export interface PersonalRules {
  goal: Record<Position, number>;
  assist: number;
  cleanSheet: Record<Position, number>;
  cleanSheetMinMinutes: number;
  minutesPlayed: number;
  minutes60Plus: number;
  yellowCard: number;
  redCard: number;
  ownGoal: number;
  savesPer: number;
  savesPoints: number;
  penaltySaved: number;
  penaltyMissed: number;
  goalsConcededPer: number;
  goalsConceded: Record<Position, number>;
  /**
   * קיר הגנתי: מי שמגיע לסף של פעולות הגנה במשחק מקבל בונוס אחד קבוע.
   * סף ולא נקודה לפעולה — כך זה הישג שרואים, ולא זרזיף של שברי נקודות.
   * GK/DEF: חטיפות + יירוטים + הרחקות + חסימות. MID/FWD: גם חילוצי כדור.
   * סף 0 = כבוי לעמדה.
   */
  defensiveWall: { points: number; threshold: Record<Position, number> };
  /** כוכב המשחק: הדירוג הגבוה במשחק שהסתיים, לפי ספק הנתונים (`actions.star`). */
  star: number;
  /**
   * נקודות לכל פעולה מדודה. מפתח → נקודות ליחידה.
   *
   * ★ מפה ולא שדות: הוספת סטטיסטיקה מנוקדת היא שורה בטבלת
   *   החוקים, לא שינוי בטיפוס ובמנוע. מפתח שאינו מופיע כאן
   *   פשוט לא מנוקד, ומפתח עם 0 שקול לכך.
   *
   * ★ ברירת המחדל ריקה. השדות נאספים כבר היום לכל שחקן, אבל
   *   הדלקתם משנה **איזון**, לא קוד — ולכן היא החלטת מוצר
   *   שנעשית במודע, ולא תופעת לוואי של שדרוג.
   */
  actions: Readonly<Record<string, number>>;
}

/**
 * הסטטיסטיקות שנאספות ויכולות להיות מנוקדות.
 *
 * ★ הרשימה הזו היא החוזה בין המתאם (`src/lib/ingest`), המסד
 *   (`core.player_match_stats.extra`) והמנוע. שם שמופיע כאן
 *   ולא שם — לא ינוקד, ואף אחד לא ישים לב.
 */
export const ACTION_STATS = [
  'shots', 'shotsOnTarget', 'keyPasses', 'bigChancesCreated',
  'dribblesWon', 'tacklesWon', 'interceptions', 'clearances',
  'recoveries', 'aerialsWon', 'savesInsideBox', 'blocks',
] as const;

export type ActionStat = (typeof ACTION_STATS)[number];

/**
 * הצעת איזון לפתיחת עומק הניקוד.
 *
 * ★ שמרנית בכוונה. הבריף דורש «הרבה אירועי ניקוד משמעותיים כדי
 *   להקטין תיקו», אבל ערכים גבוהים על סטטיסטיקות בנפח גבוה
 *   מתגמלים **דקות**, לא כישרון: שחקן שמשחק 90 דקות בקבוצה
 *   שסופגת לחץ יצבור הרחקות בלי לתרום דבר.
 *
 *   לכן: מה שדורש כוונה (הזדמנות גדולה שנוצרה, בעיטה למסגרת)
 *   מתומחר גבוה; מה שנובע מנפח (הרחקות, ריבאונדים) מתומחר
 *   נמוך. מגן עם 6 חטיפות, 4 יירוטים ו-5 הרחקות מרוויח ~3
 *   נקודות — משמעותי, ועדיין פחות משער.
 *
 * ⚠ להפעיל אחרי הרצה על מחזור שכבר הסתיים והשוואת הדירוג לפני
 *   ואחרי. שינוי איזון בלי לראות את ההשפעה הוא ניחוש.
 */
export const RECOMMENDED_ACTIONS: Readonly<Record<ActionStat, number>> = {
  shots: 0,
  shotsOnTarget: 0.5,
  keyPasses: 0.5,
  bigChancesCreated: 1,
  dribblesWon: 0.25,
  tacklesWon: 0.25,
  interceptions: 0.25,
  clearances: 0.1,
  recoveries: 0.1,
  aerialsWon: 0.1,
  savesInsideBox: 0.5,
  blocks: 0.1,
};

export interface ResultBonusRules {
  W: number;
  D: number;
  L: number;
  /** 0 = גם מי שלא שיחק מקבל. 1+ = רק מי ששיחק לפחות כך דקות. */
  requireMinutes: number;
}

/**
 * בונוס DUBID — "כולם תרמו". מספר השחקנים בהרכב שהבקיעו או בישלו.
 *
 * ★ מחליף את "השער הווירטואלי" (כל 2 שערים של כל הקבוצות = 5), שהביא
 *   46% מהניקוד בדוביד 11 בלי שאף בחירה של המשתמש השפיעה עליו.
 *   נמדד על 249 הרכבים: 3 תורמים ב-33% מהרכבי 11, 2 תורמים ב-11% מהרכבי 5.
 */
export interface LineupBonusRules {
  contributors: number;
  points: number;
}

/**
 * הקפטן: כל הנקודות שלו כפולות, חיוביות ושליליות, כולל תוצאת הקבוצה.
 * לא ירד למגרש — הכפולה עוברת לסגן. אין חריגים נוספים, בכוונה: חוק
 * שאפשר לומר במשפט אחד הוא חוק שמשתמש מחשב לבד ומקבל אותו מספר.
 */
export interface DubidCaptainRules {
  multiplier: number;
  transferToViceIfMinutesBelow: number;
}

export interface ConstraintRules {
  lineupSize: number;
  maxPlayersPerTeam: number;
  benchSize: number;
  formationAllowed: string[];
  requireCaptain: boolean;
}

export interface RuleSet {
  version: number;
  leagueCode: string | null;
  personal: PersonalRules;
  resultBonus: ResultBonusRules;
  lineupBonus: LineupBonusRules;
  captain: DubidCaptainRules;
  constraints: ConstraintRules;
}

/* -------------------------------------------------------------------
   ניקוד 2 — ארבעה חלקים, בכל ליגה ובשני המצבים (docs/SCORING.md):
     השחקן · הקבוצה שלו · הקפטן ×2 · בונוס DUBID
   הטבלה האישית היא התקן שאוהדי פנטזי כבר מכירים.
   ------------------------------------------------------------------- */
const GOAL: Record<Position, number> = { GK: 10, DEF: 6, MID: 5, FWD: 4 };
const CLEAN: Record<Position, number> = { GK: 4, DEF: 4, MID: 1, FWD: 0 };
const CONCEDED: Record<Position, number> = { GK: -1, DEF: -1, MID: 0, FWD: 0 };

/** ברירת המחדל של המוצר, לכל ארבע הליגות. */
export const IL_PREMIER: RuleSet = {
  version: 2,
  leagueCode: 'IL_PREMIER',
  personal: {
    goal: GOAL,
    assist: 3,
    cleanSheet: CLEAN,
    cleanSheetMinMinutes: 60,
    minutesPlayed: 1,
    minutes60Plus: 2,
    yellowCard: -1,
    redCard: -3,
    ownGoal: -2,
    savesPer: 3,
    savesPoints: 1,
    penaltySaved: 5,
    penaltyMissed: -2,
    goalsConcededPer: 2,
    goalsConceded: CONCEDED,
    defensiveWall: { points: 2, threshold: { GK: 0, DEF: 10, MID: 12, FWD: 12 } },
    star: 3,
    // ★ ריק = אין נקודה לפעולה בודדת. ראו RECOMMENDED_ACTIONS.
    actions: {},
  },
  // כמו בטבלה: ניצחון 3, תיקו 1 — רק למי ששיחק.
  resultBonus: { W: 3, D: 1, L: 0, requireMinutes: 1 },
  lineupBonus: { contributors: 3, points: 5 },
  captain: { multiplier: 2, transferToViceIfMinutesBelow: 1 },
  constraints: {
    lineupSize: 11,
    maxPlayersPerTeam: 1,
    benchSize: 0,
    formationAllowed: ['4-3-3', '4-4-2', '3-5-2', '4-2-3-1', '5-3-2', '3-4-3'],
    requireCaptain: true,
  },
};

/**
 * דוגמה להרחבה לליגה זרה — 15 שחקנים, עד 2 מאותה קבוצה, קפטן ×2.
 * שימו לב: אין כאן שום קוד חדש. רק ערכים.
 */
export const EN_PREMIER: RuleSet = {
  ...IL_PREMIER,
  leagueCode: 'EN_PL',
  lineupBonus: { contributors: 4, points: 5 },
  constraints: {
    ...IL_PREMIER.constraints,
    lineupSize: 15,
    maxPlayersPerTeam: 2,
    benchSize: 4,
  },
};

/**
 * דוביד 5 על 5 — הפורמט המהיר מהמשחק המקורי, חי עכשיו בתוך אותו מנוע.
 * 5 שחקנים (שוער + 4 שחקני שדה), תקציב 15 מיליון יורו, שחקן אחד מכל
 * קבוצה, שני מערכים בדיוק כמו במקור: 2-1-1 ו-1-2-1 (הגנה-קישור-התקפה,
 * שוער תמיד בנפרד). אותו `scoreLineup`, אותו `validateLineup` —
 * הפורמט הקטן לא צריך קוד חדש, רק ערכים אחרים.
 */
export const DUBID_5X5: RuleSet = {
  ...IL_PREMIER,
  // חמישה שחקנים: שני תורמים הם כבר הישג (11% מההרכבים).
  lineupBonus: { contributors: 2, points: 5 },
  constraints: {
    ...IL_PREMIER.constraints,
    lineupSize: 5,
    maxPlayersPerTeam: 1,
    formationAllowed: ['2-1-1', '1-2-1'],
  },
};

/** תקציב 5 על 5, במיליוני יורו — אילוץ UI, לא חלק מהמנוע הגנרי. */
export const DUBID_5X5_BUDGET = 15;


export function ruleSetFromJson(
  data: Partial<RuleSet> & Record<string, unknown>,
  base: RuleSet = IL_PREMIER,
): RuleSet {
  return {
    ...base,
    ...data,
    personal: {
      ...base.personal,
      ...(data.personal ?? {}),
      /* ★ מיזוג ולא דריסה: ruleset היסטורי בלי `actions` היה
         מוחק את ההגדרה הפעילה ומחזיר ניקוד אחר לאותו מחזור. */
      actions: { ...base.personal.actions, ...((data.personal as any)?.actions ?? {}) },
    },
    resultBonus: { ...base.resultBonus, ...(data.resultBonus ?? {}) },
    lineupBonus: { ...base.lineupBonus, ...(data.lineupBonus ?? {}) },
    captain: { ...base.captain, ...(data.captain ?? {}) },
    constraints: { ...base.constraints, ...(data.constraints ?? {}) },
  } as RuleSet;
}

/* =================================================================== */
/* התאמת החוקים לכמות הקבוצות שבפועל יש בליגה                          */
/* =================================================================== */

/**
 * ★ אריתמטיקה שאי אפשר לעקוף:
 *   עם `maxPlayersPerTeam = 1`, מספר השחקנים בהרכב לא יכול לעלות על
 *   מספר הקבוצות בליגה. 11 שחקנים דורשים 11 קבוצות שונות.
 *
 * כשהדאטה חלקי (למשל 6 קבוצות מתוך 14), יש שתי אפשרויות גרועות
 * ואחת טובה:
 *   ✗ להגדיל את maxPlayersPerTeam — שובר את חוק הליבה של המשחק
 *   ✗ להשאיר 11 ולתת למשתמש להיתקע במסך חצי-ריק
 *   ✓ להריץ מצב הדגמה עם הרכב מוקטן, ולומר את זה במפורש
 *
 * הפונקציה מחזירה את החוקים המותאמים + דגל שה-UI חייב להציג.
 */
export interface ResolvedRules {
  rules: RuleSet;
  isDemo: boolean;
  teamsAvailable: number;
  teamsRequired: number;
  missingTeams: number;
}

/** מערך מתאים לגודל הרכב נתון (כולל שוער). */
export function formationForSize(size: number): string {
  const table: Record<number, string> = {
    5: '2-1-1', 6: '2-2-1', 7: '3-2-1', 8: '3-3-1',
    9: '3-3-2', 10: '4-3-2', 11: '4-3-3',
  };
  return table[size] ?? '4-3-3';
}

export function resolveRules(teamsAvailable: number, base: RuleSet = IL_PREMIER): ResolvedRules {
  /* ★ מינימום מועדונים שונים = ceil(גודל / מכסה), לא גודל × מכסה. */
  const required = Math.ceil(base.constraints.lineupSize / base.constraints.maxPlayersPerTeam);
  if (teamsAvailable >= required) {
    return { rules: base, isDemo: false, teamsAvailable, teamsRequired: required, missingTeams: 0 };
  }

  const size = Math.max(5, Math.min(base.constraints.lineupSize,
    teamsAvailable * base.constraints.maxPlayersPerTeam));
  return {
    rules: {
      ...base,
      constraints: {
        ...base.constraints,
        lineupSize: size,
        formationAllowed: [formationForSize(size)],
      },
    },
    isDemo: true,
    teamsAvailable,
    teamsRequired: required,
    missingTeams: required - teamsAvailable,
  };
}

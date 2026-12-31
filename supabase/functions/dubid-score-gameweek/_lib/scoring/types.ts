/**
 * ⚠ נוצר אוטומטית — אל תערכו כאן.
 *
 * הועתק מ-src/lib/ על ידי scripts/sync-edge-shared.mjs.
 * כל שינוי כאן יימחק בפריסה הבאה. ערכו את המקור.
 */
/**
 * scoring/types.ts — הטיפוסים של מנוע הניקוד.
 *
 * המנוע חי גם בדפדפן (תצוגה מקדימה חיה של הניקוד) וגם ב-Supabase Edge
 * Function (החישוב הרשמי). אותו קוד בדיוק בשני המקומות — כך אי אפשר
 * שהמספר שהמשתמש רואה בזמן אמת יהיה שונה מהמספר שנשמר ב-DB.
 */

export type Position = 'GK' | 'DEF' | 'MID' | 'FWD';
export type MatchResult = 'W' | 'D' | 'L';

/**
 * עיגול לשתי ספרות.
 *
 * ★ היה מוגדר פעמיים — ב-`engine.ts` וב-`ranking.ts`. שתי
 *   הגדרות זהות אינן בעיה עד שמאחדים את הקבצים לקובץ אחד
 *   לפריסה, ואז הן שתי הצהרות `const` באותו סקופ והמודול לא
 *   נטען. נתפס על ידי בודק ההתנגשויות ב-bundle-edge.mjs.
 */
export const round2 = (n: number) => Math.round(n * 100) / 100;

/** קודי סיבה. ה-UI מתרגם אותם — אין מחרוזות תצוגה במנוע. */
export const Reason = {
  Minutes: 'minutes',
  Goal: 'goal',
  Assist: 'assist',
  CleanSheet: 'clean_sheet',
  Saves: 'saves',
  PenaltySaved: 'penalty_saved',
  PenaltyMissed: 'penalty_missed',
  GoalsConceded: 'goals_conceded',
  OwnGoal: 'own_goal',
  Yellow: 'yellow_card',
  Red: 'red_card',
  /**
   * פעולה מדודה — בעיטה למסגרת, מסירת מפתח, חטיפה, יירוט…
   *
   * ★ קוד סיבה **אחד** לכל המשפחה, והסטטיסטיקה הספציפית יושבת
   *   ב-`meta.stat`. החלופה הייתה עשרה קודים חדשים, וכל הוספה
   *   עתידית הייתה דורשת שינוי בטיפוס, במנוע, בתוויות ובכל
   *   מסך שעושה `switch`. כך הוספת סטטיסטיקה מנוקדת היא שורה
   *   בחוקים — דאטה, לא קוד.
   */
  Action: 'action',
  ResultBonus: 'result_bonus',
  /** הגיע לסף פעולות ההגנה במשחק. */
  DefensiveWall: 'defensive_wall',
  /** הדירוג הגבוה במשחק. */
  Star: 'star',
  /** בונוס DUBID — מספיק שחקנים בהרכב הבקיעו או בישלו. */
  LineupBonus: 'lineup_bonus',
  CaptainMultiplier: 'captain_multiplier',
  CaptainTransferred: 'captain_transferred',
} as const;
export type ReasonCode = (typeof Reason)[keyof typeof Reason];

/** ביצועי שחקן במחזור (מצטבר על פני כל משחקיו במחזור). */
export interface PlayerPerformance {
  playerId: string;
  teamId: string;
  position: Position;
  minutes: number;
  goals: number;
  assists: number;
  ownGoals: number;
  yellowCards: number;
  redCards: number;
  saves: number;
  penaltiesSaved: number;
  penaltiesMissed: number;
  goalsConceded: number;
  cleanSheet: boolean;
  played: boolean;
  /**
   * מונים נוספים שנאספו במחזור: בעיטות, מסירות מפתח, חטיפות…
   *
   * ★ אופציונלי בכוונה. הרכב היסטורי שנוקד לפני שהשדות האלה
   *   נאספו חייב להמשיך להיות ניתן לחישוב מחדש ולהחזיר **בדיוק**
   *   את אותו מספר. `undefined` = אין נתון = אין נקודות.
   */
  actions?: Readonly<Record<string, number>>;
}

/** תוצאת הקבוצה האמיתית במחזור. */
export interface TeamOutcome {
  teamId: string;
  result: MatchResult;
  goalsFor: number;
  goalsAgainst: number;
}

export interface LineupSlot {
  slotNo: number;
  playerId: string;
  /** snapshot מרגע ההגשה — הסגל משתנה, ההרכב לא. */
  teamId: string;
  position: Position;
  /**
   * ★ שווי השחקן ברגע ההגשה, קפוא.
   *
   * מחירים משתנים במהלך העונה. בלי ההקפאה, הרכב מלפני חודש
   * "מתייקר" רטרואקטיבית ופתאום נראה כאילו חרג מהתקציב —
   * למרות שבזמן אמת הוא היה חוקי לגמרי.
   *
   * אופציונלי כי טיוטה עוד לא הגישה כלום. מתמלא ב-`saveEntry`.
   */
  price?: number;
  isCaptain?: boolean;
  isVice?: boolean;
  isBench?: boolean;
}

export interface Lineup {
  lineupId: string;
  userId: string;
  gameweekId: string;
  formation: string;
  slots: LineupSlot[];
}

export interface ScoreLine {
  reason: ReasonCode;
  points: number;
  count?: number;
  playerId?: string;
  teamId?: string;
  meta?: Record<string, unknown>;
}

export interface PlayerScore {
  playerId: string;
  teamId: string;
  position: Position;
  isCaptain: boolean;
  lines: ScoreLine[];
  subtotal: number;
}

export interface LineupScore {
  lineupId: string;
  gameweekId: string;
  rulesetVersion: number;
  players: PlayerScore[];
  bonusLines: ScoreLine[];
  /** סכימת פעולות אישיות בלבד */
  personalPoints: number;
  /** בונוס תוצאה קבוצתית */
  resultPoints: number;
  /** התוספת שנבעה מהקפטן הדובידי */
  captainPoints: number;
  /** בונוס DUBID. השם נשאר בגלל העמודה `virtual_points` במסד. */
  virtualPoints: number;
  totalPoints: number;
}

/** מזהי שגיאות ולידציה. ה-UI מתרגם. */
export const ErrorCode = {
  LineupSize: 'lineup_size',
  DuplicateTeam: 'duplicate_team',
  DuplicatePlayer: 'duplicate_player',
  FormationInvalid: 'formation_invalid',
  FormationMismatch: 'formation_mismatch',
  CaptainMissing: 'captain_missing',
  CaptainDuplicate: 'captain_duplicate',
  NoGoalkeeper: 'no_goalkeeper',
  NotEnoughTeams: 'not_enough_teams',
} as const;
export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ValidationIssue {
  code: ErrorCodeValue;
  params: Record<string, string | number>;
}

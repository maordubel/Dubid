/**
 * ⚠ נוצר אוטומטית — אל תערכו כאן.
 *
 * הועתק מ-src/lib/ על ידי scripts/sync-edge-shared.mjs.
 * כל שינוי כאן יימחק בפריסה הבאה. ערכו את המקור.
 */
/**
 * scoring/ranking.ts — דירוג דטרמיניסטי ושוברי שוויון.
 *
 * ★ למה זה קובץ נפרד מ-engine.ts
 *
 * `scoreLineup` הוא פונקציה של הרכב **אחד**. דירוג הוא תמיד פעולה
 * על *קבוצת* הגשות — ולכן הוא כאן, ולא שם.
 *
 * ★ אין אקראיות. בשום מקום.
 *
 * שני משתמשים עם אותו ניקוד יקבלו תמיד את אותו סדר, בכל הרצה, בכל
 * שרת. `Math.random()` לא מופיע בקובץ הזה, וגם `Date.now()` לא —
 * חותמת ההגשה מגיעה מהנתונים, לא מהשעון של המכונה שמריצה.
 */
import { Reason, type LineupScore } from './types.ts';

/* =================================================================== */
/* שוברי שוויון                                                        */
/* =================================================================== */

/**
 * ההיררכיה מהברִיף, לפי הסדר. כל שלב הוא "מי תרם יותר כדורגל".
 *
 *   1. ניקוד כולל
 *   2. ביצועי הקפטן
 *   3. שערים של שחקני ההרכב
 *   4. בישולים של שחקני ההרכב
 *   5. שערים נקיים
 *   6. חותמת ההגשה הרשמית — מוקדם יותר מנצח
 *
 * ★ שוברי שוויון לא מייצרים נקודות. הם רק קובעים סדר.
 *   הניקוד שמוצג למשתמש לא משתנה בגללם, אף פעם.
 */
export interface TieBreakVector {
  totalPoints: number;
  captainPoints: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  /** מספר: מוקדם יותר = קטן יותר. נגזר מהחותמת, לא מהשעון. */
  submittedAtMs: number;
}

export function tieBreakVector(score: LineupScore, submittedAt: string): TieBreakVector {
  const lines = score.players.flatMap((p) => p.lines);
  const countOf = (reason: string) =>
    lines.filter((l) => l.reason === reason).reduce((a, l) => a + (l.count ?? 1), 0);

  const parsed = Date.parse(submittedAt);

  return {
    totalPoints: score.totalPoints,
    captainPoints: score.captainPoints,
    goals: countOf(Reason.Goal),
    assists: countOf(Reason.Assist),
    cleanSheets: countOf(Reason.CleanSheet),
    // חותמת לא תקינה לא מזכה ביתרון: היא נדחקת לסוף התור.
    submittedAtMs: Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER,
  };
}

/** סדר ההשוואה. שינוי כאן משנה את הדירוג בכל המוצר — בכוונה. */
const COMPARATORS: ReadonlyArray<(v: TieBreakVector) => number> = [
  (v) => v.totalPoints,
  (v) => v.captainPoints,
  (v) => v.goals,
  (v) => v.assists,
  (v) => v.cleanSheets,
  (v) => -v.submittedAtMs, // מוקדם יותר = טוב יותר
];

export function compareForRank(a: TieBreakVector, b: TieBreakVector): number {
  for (const get of COMPARATORS) {
    const diff = get(b) - get(a);
    if (diff !== 0) return diff;
  }
  return 0;
}

export interface RankedEntry<T> {
  rank: number;
  /** האם השוויון נשאר בלתי פתור גם אחרי כל שוברי השוויון. */
  tied: boolean;
  /** באיזה שלב נשבר השוויון. null = לא היה שוויון. לתצוגה ולביקורת. */
  brokenBy: TieBreakStage | null;
  entry: T;
  vector: TieBreakVector;
}

export type TieBreakStage =
  | 'total' | 'captain' | 'goals'
  | 'assists' | 'clean_sheets' | 'submitted_at';

const STAGES: readonly TieBreakStage[] = [
  'total', 'captain', 'goals',
  'assists', 'clean_sheets', 'submitted_at',
];

/**
 * מדרג רשימת הגשות.
 *
 * שוויון אמיתי (כל השלבים זהים) מקבל את אותו מקום — לא מקום
 * שרירותי. `tied: true` מאפשר ל-UI להציג "מקום 7 (שווה)" בכנות.
 */
export function rankEntries<T>(
  items: ReadonlyArray<{ entry: T; score: LineupScore; submittedAt: string }>,
): Array<RankedEntry<T>> {
  const withVectors = items.map((i) => ({
    entry: i.entry,
    vector: tieBreakVector(i.score, i.submittedAt),
  }));

  const ordered = [...withVectors].sort((a, b) => compareForRank(a.vector, b.vector));

  const out: Array<RankedEntry<T>> = [];
  let lastRank = 0;

  ordered.forEach((item, i) => {
    const prev = i > 0 ? ordered[i - 1] : null;
    const identical = prev !== null && compareForRank(prev.vector, item.vector) === 0;
    if (!identical) lastRank = i + 1;

    const next = ordered[i + 1] ?? null;
    const tied =
      identical || (next !== null && compareForRank(item.vector, next.vector) === 0);

    out.push({
      rank: lastRank,
      tied,
      brokenBy: prev === null ? null : stageThatBroke(prev.vector, item.vector),
      entry: item.entry,
      vector: item.vector,
    });
  });

  return out;
}

/** באיזה שלב נפרדו שני הווקטורים. null = זהים לגמרי. */
export function stageThatBroke(a: TieBreakVector, b: TieBreakVector): TieBreakStage | null {
  for (let i = 0; i < COMPARATORS.length; i++) {
    if (COMPARATORS[i](b) !== COMPARATORS[i](a)) return STAGES[i];
  }
  return null;
}


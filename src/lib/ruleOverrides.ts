/**
 * lib/ruleOverrides.ts — איזון ניקוד בלי פריסה.
 *
 * ═══════════════════════════════════════════════════════════════
 * ★ הבעיה
 * ═══════════════════════════════════════════════════════════════
 *
 * `scoring/rules.ts` הוא קוד. שינוי של נקודה אחת — "בישול שווה 3
 * או 4?" — דרש עריכת קובץ, בנייה ופריסה. כלומר: איזון של משחק
 * תחרותי היה תלוי במפתח.
 *
 * ═══════════════════════════════════════════════════════════════
 * ★ הפתרון: מפה שטוחה של override-ים
 * ═══════════════════════════════════════════════════════════════
 *
 * המסד מחזיק `{ "assist": 4, "goal.FWD": 5 }` — **רק** מה שהאדמין
 * שינה בפועל. כל השאר נשאר ברירת המחדל שבקוד.
 *
 * ★ למה לא להעביר את כל ה-RuleSet למסד
 *
 * שלוש סיבות:
 *
 *  1. שורה שנמחקה בטעות מטבלה הופכת את המשחק לחסר חוק. עם
 *     override-ים, טבלה ריקה = בדיוק ההתנהגות של היום.
 *  2. חוק חדש שנוסף בקוד עובד מיד, בלי הגירה של דאטה.
 *  3. ה-`RuleSet` הוא מבנה מקונן עם `Record<Position, number>`
 *     ומדיניות קפטן. JSON חופשי במסד היה מזמין מבנה לא תקין
 *     שמפיל את המנוע בזמן ריצה.
 *
 * ═══════════════════════════════════════════════════════════════
 * ★ מה **לא** ניתן לשינוי מכאן, ובכוונה
 * ═══════════════════════════════════════════════════════════════
 *
 * גודל ההרכב, המערכים המותרים, ו"שחקן אחד מכל קבוצה". אלה לא
 * איזון — הם **המשחק**. שינוי שלהם באמצע מחזור היה פוסל הרכבים
 * שכבר הוגשו כחוקיים, וזה לא דבר שצריך להיות מרחק לחיצה.
 *
 * ★ הקובץ טהור: אין רשת, אין DOM. הוא מקבל מפה ומחזיר RuleSet.
 */
import { DUBID_5X5, IL_PREMIER, type RuleSet } from './scoring/rules.ts';
import type { Position } from './scoring/types.ts';

/** מפה שטוחה, כפי שהיא חוזרת מ-`game.scoring_rules()`. */
export type RuleOverrides = Record<string, number>;

const POSITIONS: Position[] = ['GK', 'DEF', 'MID', 'FWD'];

/**
 * ★ המפתחות שמותר לשנות — רשימה סגורה.
 *
 * מפתח שלא כאן פשוט **מתעלמים** ממנו. זה לא קפדנות: מפתח עם
 * שגיאת כתיב שנשמר במסד היה מוצג לאדמין כאילו הוא פועל, בזמן
 * שהוא לא עושה כלום — והוא היה מגלה את זה רק כשהניקוד יוצא
 * שגוי.
 *
 * התווית היא מה שמוצג בלוח הניהול. עברית, כי זה הקהל.
 */
export const RULE_KEYS: Array<{
  key: string;
  label: string;
  group: 'אישי' | 'עונשים' | 'שוער' | 'תוצאה' | 'קפטן' | 'בונוס DUBID';
  hint?: string;
}> = [
  { key: 'goal.GK',  label: 'שער · שוער',  group: 'אישי' },
  { key: 'goal.DEF', label: 'שער · מגן',   group: 'אישי' },
  { key: 'goal.MID', label: 'שער · קשר',   group: 'אישי' },
  { key: 'goal.FWD', label: 'שער · חלוץ',  group: 'אישי' },
  { key: 'assist',   label: 'בישול',       group: 'אישי' },
  { key: 'minutesPlayed', label: 'הופעה', group: 'אישי',
    hint: 'עד 60 דקות. 0 = כבוי.' },
  { key: 'minutes60Plus', label: 'מעל 60 דקות', group: 'אישי' },

  { key: 'star', label: 'כוכב המשחק', group: 'אישי',
    hint: 'הדירוג הגבוה במשחק לפי ספק הנתונים. 0 = כבוי.' },
  { key: 'defensiveWall.points', label: 'קיר הגנתי · נקודות', group: 'אישי' },
  { key: 'defensiveWall.DEF', label: 'קיר הגנתי · סף מגן', group: 'אישי',
    hint: 'חטיפות + יירוטים + הרחקות + חסימות. 0 = כבוי.' },
  { key: 'defensiveWall.MID', label: 'קיר הגנתי · סף קשר', group: 'אישי',
    hint: 'כולל חילוצי כדור. 0 = כבוי.' },
  { key: 'defensiveWall.FWD', label: 'קיר הגנתי · סף חלוץ', group: 'אישי' },

  { key: 'yellowCard', label: 'כרטיס צהוב', group: 'עונשים' },
  { key: 'redCard',    label: 'כרטיס אדום', group: 'עונשים' },
  { key: 'ownGoal',    label: 'שער עצמי',   group: 'עונשים' },

  { key: 'cleanSheet.GK',  label: 'שער נקי · שוער', group: 'שוער' },
  { key: 'cleanSheet.DEF', label: 'שער נקי · מגן',  group: 'שוער' },
  { key: 'cleanSheet.MID', label: 'שער נקי · קשר',  group: 'שוער' },
  { key: 'cleanSheet.FWD', label: 'שער נקי · חלוץ', group: 'שוער' },
  { key: 'goalsConceded.GK',  label: 'ספיגות · שוער', group: 'עונשים', hint: 'לכל שני שערים.' },
  { key: 'goalsConceded.DEF', label: 'ספיגות · מגן',  group: 'עונשים', hint: 'לכל שני שערים.' },
  { key: 'savesPoints',    label: 'הצלות',          group: 'שוער',
    hint: 'נקודות לכל שלוש הצלות. 0 = כבוי.' },
  { key: 'penaltySaved',   label: 'עצירת פנדל',     group: 'שוער' },
  { key: 'penaltyMissed',  label: 'החמצת פנדל',     group: 'עונשים' },

  { key: 'result.W', label: 'ניצחון הקבוצה', group: 'תוצאה' },
  { key: 'result.D', label: 'תיקו',          group: 'תוצאה' },
  { key: 'result.L', label: 'הפסד',          group: 'תוצאה' },

  { key: 'captain.multiplier', label: 'מכפיל הקפטן', group: 'קפטן',
    hint: '★ שינוי כאן משנה את כל אופי המשחק. פי 2 הוא האיזון הנוכחי.' },

  { key: 'lineupBonus.points', label: 'בונוס DUBID · נקודות', group: 'בונוס DUBID' },
  { key: 'lineupBonus.full', label: 'כמה תורמים · דוביד 11', group: 'בונוס DUBID',
    hint: 'שחקנים שהבקיעו או בישלו. 0 = כבוי.' },
  { key: 'lineupBonus.five', label: 'כמה תורמים · דוביד 5', group: 'בונוס DUBID' },
];

const isFive = (r: RuleSet) => r.constraints.lineupSize === DUBID_5X5.constraints.lineupSize;

const ALLOWED = new Set(RULE_KEYS.map((r) => r.key));

/**
 * מחזיר את הערך הנוכחי של מפתח, לפי RuleSet.
 * משמש את לוח הניהול כדי להראות "מה זה עכשיו".
 */
export function readRule(rules: RuleSet, key: string): number | undefined {
  const [head, tail] = key.split('.');

  if (head === 'goal' && tail) return rules.personal.goal[tail as Position];
  if (head === 'cleanSheet' && tail) return rules.personal.cleanSheet[tail as Position];
  if (head === 'result' && tail) {
    return rules.resultBonus[tail as 'W' | 'D' | 'L'];
  }
  if (head === 'captain' && tail === 'multiplier') return rules.captain.multiplier;
  if (head === 'goalsConceded' && tail) return rules.personal.goalsConceded[tail as Position];
  if (head === 'defensiveWall' && tail) {
    const w = rules.personal.defensiveWall;
    return tail === 'points' ? w.points : w.threshold[tail as Position];
  }
  if (head === 'lineupBonus' && tail) {
    if (tail === 'points') return rules.lineupBonus.points;
    /* הסף הוא לכל מצב לחוד; במצב השני מציגים את ברירת המחדל שלו. */
    if ((tail === 'five') === isFive(rules)) return rules.lineupBonus.contributors;
    return (tail === 'five' ? DUBID_5X5 : IL_PREMIER).lineupBonus.contributors;
  }
  if (!tail) {
    const v = (rules.personal as unknown as Record<string, unknown>)[head];
    return typeof v === 'number' ? v : undefined;
  }
  return undefined;
}

/**
 * מחיל override-ים על RuleSet ומחזיר **חדש**.
 *
 * ★ אף פעם לא משנה את המקור. `IL_PREMIER` הוא קבוע מיובא בשבעה
 *   מקומות; שינוי שלו במקום היה מדליף איזון של מצב אחד לשני,
 *   ורק אחרי שמישהו פתח את המסך בסדר מסוים.
 */
export function applyOverrides(rules: RuleSet, overrides: RuleOverrides): RuleSet {
  const keys = Object.keys(overrides ?? {}).filter((k) => ALLOWED.has(k));
  if (keys.length === 0) return rules;

  const next: RuleSet = {
    ...rules,
    personal: {
      ...rules.personal,
      goal: { ...rules.personal.goal },
      cleanSheet: { ...rules.personal.cleanSheet },
      goalsConceded: { ...rules.personal.goalsConceded },
      defensiveWall: {
        ...rules.personal.defensiveWall,
        threshold: { ...rules.personal.defensiveWall.threshold },
      },
    },
    resultBonus: { ...rules.resultBonus },
    lineupBonus: { ...rules.lineupBonus },
    captain: { ...rules.captain },
    constraints: rules.constraints,
    /* ★ הגרסה עולה. היא נכתבת לתוך כל `LineupScore`, ולכן שתי
       תוצאות שחושבו תחת איזון שונה לא נראות זהות בהיסטוריה. */
    version: rules.version + 1,
  };

  for (const key of keys) {
    const value = overrides[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const [head, tail] = key.split('.');

    if (head === 'goal' && POSITIONS.includes(tail as Position)) {
      next.personal.goal[tail as Position] = value;
    } else if (head === 'cleanSheet' && POSITIONS.includes(tail as Position)) {
      next.personal.cleanSheet[tail as Position] = value;
    } else if (head === 'result' && (tail === 'W' || tail === 'D' || tail === 'L')) {
      next.resultBonus[tail] = value;
    } else if (head === 'captain' && tail === 'multiplier') {
      /* ★ מכפיל שלילי או אפס הופך את הקפטן לעונש. הטווח נאכף
         גם בשרת, אבל מספר אחד שחומק מפיל מחזור שלם. */
      next.captain.multiplier = Math.max(1, value);
    } else if (head === 'goalsConceded' && POSITIONS.includes(tail as Position)) {
      next.personal.goalsConceded[tail as Position] = value;
    } else if (head === 'defensiveWall' && tail === 'points') {
      next.personal.defensiveWall.points = value;
    } else if (head === 'defensiveWall' && POSITIONS.includes(tail as Position)) {
      next.personal.defensiveWall.threshold[tail as Position] = Math.max(0, Math.round(value));
    } else if (head === 'lineupBonus' && tail === 'points') {
      next.lineupBonus.points = value;
    } else if (head === 'lineupBonus' && (tail === 'five') === isFive(rules)) {
      next.lineupBonus.contributors = Math.max(0, Math.round(value));
    } else if (!tail) {
      (next.personal as unknown as Record<string, number>)[head] = value;
    }
  }

  return next;
}

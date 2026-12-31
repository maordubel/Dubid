/**
 * ⚠ נוצר אוטומטית — אל תערכו כאן.
 *
 * הועתק מ-src/lib/ על ידי scripts/sync-edge-shared.mjs.
 * כל שינוי כאן יימחק בפריסה הבאה. ערכו את המקור.
 */
/**
 * scoring/labels.ts — תרגום קודי הסיבה לשפת אדם.
 *
 * המנוע מחזיר `ReasonCode` ולא מחרוזות תצוגה, בכוונה: אותו ציון
 * מוצג בעברית, ייצא ל-CSV, ויום אחד גם באנגלית — בלי לגעת בחישוב.
 * הקובץ הזה הוא הגשר, והוא היחיד שמותר לו להכיר את שתי השפות.
 *
 * ★ הברִיף: "לעולם לא להציג רק ציון סופי".
 *   בשביל זה כל שורה כאן קיימת.
 */
import { Reason, type ReasonCode } from './types.ts';
import { DICT, tr, type DictKey } from '../i18n/dict.ts';

export interface ReasonLabel {
  he: string;
  /** ארבעת חלקי הניקוד — אותם ארבעה במסך החוקים, בפירוט ובכרטיס השיתוף. */
  group: ReasonGroup;
  /** אירוע שלילי. ה-UI צובע אותו אחרת. */
  negative?: boolean;
}

/**
 * שמות הסטטיסטיקות המנוקדות, בעברית.
 *
 * ★ `Reason.Action` הוא קוד אחד למשפחה שלמה, והסטטיסטיקה
 *   הספציפית מגיעה ב-`meta.stat`. המפה הזו היא מה שהופך
 *   `{stat:'keyPasses'}` ל"מסירות מפתח" במסך — בלי שהמנוע
 *   יכיר מילה אחת בעברית.
 */
export const ACTION_LABELS: Record<string, string> = {
  shots:             'בעיטות',
  shotsOnTarget:     'בעיטות למסגרת',
  keyPasses:         'מסירות מפתח',
  bigChancesCreated: 'הזדמנויות שנוצרו',
  dribblesWon:       'כיבושים',
  tacklesWon:        'חטיפות',
  interceptions:     'יירוטים',
  clearances:        'הרחקות',
  recoveries:        'ריבאונדים',
  aerialsWon:        'ניצחונות באוויר',
  savesInsideBox:    'הצלות מתוך הרחבה',
  blocks:            'חסימות',
};

/** התווית המלאה לשורת ניקוד, כולל הסטטיסטיקה שמאחוריה. */
export function lineLabel(reason: ReasonCode, meta?: Record<string, unknown>): string {
  if (reason === Reason.Action && typeof meta?.stat === 'string') {
    const k = `score.act.${meta.stat}`;
    return k in DICT ? tr(k as DictKey) : (ACTION_LABELS[meta.stat] ?? meta.stat);
  }
  const rk = `score.reason.${reason}`;
  return rk in DICT ? tr(rk as DictKey) : (REASON_LABELS[reason]?.he ?? reason);
}

/** שם קבוצת הניקוד בשפה הפעילה. */
export function groupLabel(g: ReasonGroup): string {
  return tr(`score.group.${g}` as DictKey);
}

export type ReasonGroup = 'player' | 'club' | 'captain' | 'bonus';

export const REASON_LABELS: Record<ReasonCode, ReasonLabel> = {
  [Reason.Goal]:               { he: 'שערים',            group: 'player' },
  [Reason.Assist]:             { he: 'בישולים',          group: 'player' },
  [Reason.PenaltyMissed]:      { he: 'פנדל שהוחמץ',      group: 'player', negative: true },
  [Reason.CleanSheet]:         { he: 'שער נקי',          group: 'player' },
  [Reason.Saves]:              { he: 'הצלות',            group: 'player' },
  [Reason.PenaltySaved]:       { he: 'פנדל שנעצר',       group: 'player' },
  [Reason.GoalsConceded]:      { he: 'ספיגות',           group: 'player', negative: true },
  [Reason.OwnGoal]:            { he: 'שער עצמי',         group: 'player', negative: true },
  [Reason.Minutes]:            { he: 'דקות משחק',        group: 'player' },
  [Reason.Action]:             { he: 'פעולות',           group: 'player' },
  [Reason.Yellow]:             { he: 'כרטיס צהוב',       group: 'player', negative: true },
  [Reason.Red]:                { he: 'כרטיס אדום',       group: 'player', negative: true },
  [Reason.ResultBonus]:        { he: 'תוצאת הקבוצה',     group: 'club' },
  [Reason.DefensiveWall]:      { he: 'קיר הגנתי',        group: 'player' },
  [Reason.Star]:               { he: 'כוכב המשחק',       group: 'player' },
  [Reason.LineupBonus]:        { he: 'בונוס DUBID',      group: 'bonus' },
  [Reason.CaptainMultiplier]:  { he: 'הקפטן',            group: 'captain' },
  [Reason.CaptainTransferred]: { he: 'הסרט עבר לסגן',    group: 'captain' },
};

/** סדר קבוע. לא לפי ניקוד — כדי שהעין תלמד מקום אחד. */
export const GROUP_ORDER: readonly ReasonGroup[] = ['player', 'club', 'captain', 'bonus'];

export function labelFor(reason: ReasonCode): ReasonLabel {
  return REASON_LABELS[reason] ?? { he: reason, group: 'player' };
}

/**
 * טקסט ההסבר לשורה בודדת.
 * "שערים ×2" קריא יותר מ-"goal, count: 2" — וזה כל ההבדל בין
 * לוח מחוונים למשחק.
 */
export function lineText(reason: ReasonCode, count?: number, meta?: Record<string, unknown>): string {
  const label = lineLabel(reason, meta);
  // מספר שהוא מידה ולא מכפלה: "90 דקות", לא "דקות ×90".
  if (count && (reason === Reason.Minutes || reason === Reason.DefensiveWall ||
                reason === Reason.LineupBonus)) return `${label} (${count})`;
  return count && count > 1 ? `${label} ×${count}` : label;
}

/**
 * ★ תגיות אירוע ליד שחקן (שער, בישול, כרטיס…) — בהשראת פנטזי.
 * נגזר אך ורק משורות הניקוד, כלומר מאותו מקור שהניקוד עצמו; שום חישוב נוסף.
 * רק אירועים שאדם מזהה במבט: לא "בעיטות" ולא "דקות".
 */
export type EventKind = 'goal' | 'assist' | 'yellow' | 'red' | 'ownGoal' | 'penMissed' | 'save' | 'cleanSheet' | 'star';
export interface EventBadge { kind: EventKind; count: number }

const BADGE_OF: Partial<Record<ReasonCode, EventKind>> = {
  [Reason.Goal]: 'goal', [Reason.Assist]: 'assist',
  [Reason.Yellow]: 'yellow', [Reason.Red]: 'red',
  [Reason.OwnGoal]: 'ownGoal', [Reason.PenaltyMissed]: 'penMissed',
  [Reason.PenaltySaved]: 'save', [Reason.CleanSheet]: 'cleanSheet',
  [Reason.Star]: 'star',
};

const BADGE_ORDER: readonly EventKind[] =
  ['goal', 'assist', 'star', 'cleanSheet', 'save', 'penMissed', 'yellow', 'red', 'ownGoal'];

export function eventBadges(lines: ReadonlyArray<{ reason: ReasonCode; count?: number }>): EventBadge[] {
  const acc = new Map<EventKind, number>();
  for (const l of lines) {
    const k = BADGE_OF[l.reason];
    if (!k) continue;
    acc.set(k, (acc.get(k) ?? 0) + Math.max(1, l.count ?? 1));
  }
  return BADGE_ORDER.filter((k) => acc.has(k)).map((k) => ({ kind: k, count: acc.get(k)! }));
}

/**
 * lib/roundOpening.ts — מתי מחזור נפתח: שני 09:00 שעון אתונה של שבוע הנעילה.
 * ★ אותו כלל כמו בשרת (db/37_weekly_cadence.sql). תצוגה בלבד; הפתיחה עצמה בשרת.
 */
const ZONE = 'Europe/Athens';

function athensOffset(ms: number): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

export function openingOf(lockAt: string): number | null {
  const lock = Date.parse(lockAt);
  if (!Number.isFinite(lock)) return null;
  const local = new Date(lock + athensOffset(lock));
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday, 9);
  return wall - athensOffset(wall - athensOffset(wall));
}

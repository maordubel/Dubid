/**
 * lib/rulesExplain.ts — מה שכתוב במסך החוקים נגזר מהחוקים.
 *
 * ★ המסך לא יודע מספרים. הוא מקבל `RuleSet` — אותו אובייקט שהמנוע
 *   מנקד לפיו — ולכן שינוי של האדמין משנה את שניהם יחד.
 *
 * ★ ארבעה חלקים, ותמיד באותו סדר: השחקן · הקבוצה שלו · הקפטן ·
 *   בונוס DUBID. אותם ארבעה מופיעים בפירוט הניקוד ובכרטיס השיתוף,
 *   כך שמי שקרא את החוקים פעם אחת יודע לקרוא כל תוצאה.
 *
 * ★ חוק כבוי (0) לא מוצג: שורה עם "0" היא הבטחה שלא תמומש.
 *
 * הקובץ טהור: אין DOM, אין רשת, אין זמן. הוא נבדק במלואו.
 */
import type { RuleSet } from './scoring/rules.ts';
import { Reason, type PlayerPerformance, type Position, type ScoreLine } from './scoring/types.ts';
import { scoreLineup } from './scoring/engine.ts';
import { GROUP_ORDER, type ReasonGroup } from './scoring/labels.ts';
import { tr, type DictKey } from './i18n/dict.ts';

export interface RuleRow {
  label: string;
  /** מוכן לתצוגה: `+6`, `-1`. */
  value: string;
  /** מידע משלים בשורה משלו. */
  note?: string;
}

export interface RuleBlock {
  key: ReasonGroup;
  title: string;
  /** משפט אחד שאומר את כל החלק. */
  lead: string;
  rows: RuleRow[];
}

const POS: readonly Position[] = ['GK', 'DEF', 'MID', 'FWD'];
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const posNames = (list: Position[]) => list.map((p) => tr(`rules.pos.${p}` as DictKey)).join(' / ');

/** עמדות עם אותו ערך הן שורה אחת; ערך 0 אינו שורה. */
function byValue(values: Record<Position, number>): Array<[number, Position[]]> {
  const m = new Map<number, Position[]>();
  for (const p of POS) if (values[p]) m.set(values[p], [...(m.get(values[p]) ?? []), p]);
  return [...m.entries()].sort((a, b) => b[0] - a[0]);
}

function playerRows(rules: RuleSet): RuleRow[] {
  const p = rules.personal;
  const rows: RuleRow[] = [];
  const add = (key: DictKey, points: number, note?: string) => {
    if (points) rows.push({ label: tr(key), value: signed(points), note });
  };

  add('rules.min60', p.minutes60Plus);
  add('rules.appearance', p.minutesPlayed);

  for (const [v, list] of byValue(p.goal)) {
    rows.push({ label: tr('rules.goalPos', { pos: posNames(list) }), value: signed(v) });
  }
  add('rules.assist', p.assist);
  add('rules.star', p.star, tr('rules.starNote'));

  for (const [v, list] of byValue(p.cleanSheet)) {
    rows.push({
      label: tr('rules.cleanSheetPos', { pos: posNames(list) }),
      value: signed(v),
      note: tr('rules.cleanSheetMin', { n: p.cleanSheetMinMinutes }),
    });
  }
  add('rules.saves', p.savesPoints, tr('rules.savesPer', { n: p.savesPer }));
  add('rules.penSaved', p.penaltySaved);

  const wall = p.defensiveWall;
  if (wall.points) {
    const byNeed = new Map<number, Position[]>();
    for (const pos of POS) {
      const n = wall.threshold[pos];
      if (n > 0) byNeed.set(n, [...(byNeed.get(n) ?? []), pos]);
    }
    for (const [n, list] of [...byNeed].sort((a, b) => a[0] - b[0])) {
      rows.push({
        label: tr('rules.wallPos', { pos: posNames(list) }),
        value: signed(wall.points),
        note: tr(list.includes('MID') || list.includes('FWD') ? 'rules.wallMid' : 'rules.wallDef', { n }),
      });
    }
  }

  for (const [v, list] of byValue(p.goalsConceded)) {
    rows.push({
      label: tr('rules.concededPos', { pos: posNames(list) }),
      value: signed(v),
      note: tr('rules.concededPer', { n: p.goalsConcededPer }),
    });
  }
  add('rules.yellow', p.yellowCard);
  add('rules.red', p.redCard);
  add('rules.penMissed', p.penaltyMissed);
  add('rules.ownGoal', p.ownGoal);
  return rows;
}

function clubRows(rules: RuleSet): RuleRow[] {
  const rb = rules.resultBonus;
  const out: RuleRow[] = [];
  if (rb.W) out.push({ label: tr('rules.win'), value: signed(rb.W) });
  if (rb.D) out.push({ label: tr('rules.draw'), value: signed(rb.D) });
  if (rb.L) out.push({ label: tr('rules.loss'), value: signed(rb.L) });
  return out;
}

/** מסך החוקים כולו, בארבעה חלקים. חלק כבוי לא מופיע. */
export function ruleBlocks(rules: RuleSet): RuleBlock[] {
  const c = rules.captain;
  const b = rules.lineupBonus;
  const rb = rules.resultBonus;
  const all: Record<ReasonGroup, RuleBlock | null> = {
    player: {
      key: 'player', title: tr('score.group.player'), lead: tr('rules.block.player'),
      rows: playerRows(rules),
    },
    club: clubRows(rules).length ? {
      key: 'club', title: tr('score.group.club'),
      lead: rb.requireMinutes > 1
        ? tr('rules.block.clubMin', { n: rb.requireMinutes })
        : tr(rb.requireMinutes === 1 ? 'rules.block.club' : 'rules.block.clubAny'),
      rows: clubRows(rules),
    } : null,
    captain: c.multiplier > 1 ? {
      key: 'captain', title: `${tr('score.group.captain')} ×${c.multiplier}`,
      lead: tr('rules.block.captain', { n: c.multiplier }),
      rows: c.transferToViceIfMinutesBelow > 0
        ? [{ label: tr('rules.vice'), value: `×${c.multiplier}`, note: tr('rules.viceNote') }]
        : [],
    } : null,
    bonus: b.points && b.contributors > 0 ? {
      key: 'bonus', title: tr('score.group.bonus'), lead: tr('rules.block.bonus'),
      rows: [{ label: tr('rules.bonusRow', { n: b.contributors }), value: signed(b.points) }],
    } : null,
  };
  return GROUP_ORDER.map((g) => all[g]).filter((x): x is RuleBlock => x !== null);
}

/**
 * הדוגמה במסך החוקים: קשר ששיחק 90 דקות, הבקיע, ניצח, והוא הקפטן.
 * מחושבת במנוע עצמו — ולכן היא נכונה גם אחרי שינוי של האדמין.
 */
export function exampleScore(rules: RuleSet): { lines: ScoreLine[]; total: number } {
  const perf: PlayerPerformance = {
    playerId: 'EX', teamId: 'EX', position: 'MID', minutes: 90, goals: 1, assists: 0,
    ownGoals: 0, yellowCards: 0, redCards: 0, saves: 0, penaltiesSaved: 0, penaltiesMissed: 0,
    goalsConceded: 1, cleanSheet: false, played: true,
  };
  const s = scoreLineup(
    { lineupId: 'EX', userId: 'EX', gameweekId: 'EX', formation: '',
      slots: [{ slotNo: 1, playerId: 'EX', teamId: 'EX', position: 'MID', isCaptain: true }] },
    { EX: perf },
    { EX: { teamId: 'EX', result: 'W', goalsFor: 2, goalsAgainst: 1 } },
    rules, { validate: false },
  );
  const lines = s.players[0].lines.filter((l) => l.reason !== Reason.CaptainTransferred);
  return { lines, total: s.players[0].subtotal };
}

/** סדר ההכרעה, כמו ב-`COMPARATORS` של המנוע. */
export function tiebreakSteps(): string[] {
  return [
    tr('rules.tb.total'), tr('rules.tb.captain'), tr('rules.tb.goals'),
    tr('rules.tb.assists'), tr('rules.tb.cleanSheets'), tr('rules.tb.time'),
  ];
}

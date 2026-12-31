/**
 * טסטים למנוע הניקוד — לפי מפרט הניקוד של המוצר:
 *   שער: שוער/מגן 6 · קשר 5 · חלוץ 4   |   בישול 3   |   קלין-שיט 4
 *   כרטיס: צהוב ‎-1‎ · אדום ‎-3‎
 *   בונוס תוצאה: ניצחון ‎+4‎ · תיקו ‎+1‎
 *   שער וירטואלי: כל 2 שערים של קבוצות ההרכב = ‎+5‎
 *   הקפטן הדובידי: ×3 · חסינות כרטיסים · העברה לסגן
 *
 *   node --experimental-strip-types --test tests/scoring.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { scoreLineup, rankGameweek } from '../src/lib/scoring/engine.ts';
import { IL_PREMIER, DUBID_5X5, EN_PREMIER, resolveRules, formationForSize,
         type RuleSet } from '../src/lib/scoring/rules.ts';
import { validateLineup, teamCoverage, teamBlock, checkLeagueCapacity,
         LineupInvalidError, formatIssue } from '../src/lib/scoring/validate.ts';
import { ErrorCode, Reason, type Lineup, type LineupSlot,
         type PlayerPerformance, type Position, type TeamOutcome } from '../src/lib/scoring/types.ts';

/* ---------------- עזרים ---------------- */
const POSITIONS: Position[] = ['GK','DEF','DEF','DEF','DEF','MID','MID','MID','FWD','FWD','FWD'];

function perf(n: number, pos: Position, o: Partial<PlayerPerformance> = {}): PlayerPerformance {
  return {
    playerId: `P${n}`, teamId: `T${n}`, position: pos,
    minutes: 90, goals: 0, assists: 0, ownGoals: 0, yellowCards: 0, redCards: 0,
    saves: 0, penaltiesSaved: 0, penaltiesMissed: 0, goalsConceded: 0,
    cleanSheet: false, played: true, ...o,
  };
}
const outcome = (n: number, result: 'W'|'D'|'L', gf: number, ga = 0): TeamOutcome =>
  ({ teamId: `T${n}`, result, goalsFor: gf, goalsAgainst: ga });

function lineup(opts: { teams?: string[]; captain?: number; vice?: number; formation?: string } = {}): Lineup {
  const slots: LineupSlot[] = POSITIONS.map((position, i) => ({
    slotNo: i + 1,
    playerId: `P${i + 1}`,
    teamId: opts.teams ? opts.teams[i] : `T${i + 1}`,
    position,
    isCaptain: (opts.captain ?? 9) === i + 1,
    isVice: opts.vice === i + 1,
  }));
  return { lineupId: 'L1', userId: 'U1', gameweekId: 'GW7',
           formation: opts.formation ?? '4-3-3', slots };
}

/** לבדיקות מתמטיקה טהורה: מדלגים על הוולידציה (יש לה טסטים משלה). */
const math = (lu: Lineup, perfs: any, outs: any = {}, rules: RuleSet = IL_PREMIER) =>
  scoreLineup(lu, perfs, outs, rules, { validate: false });

const line = (score: any, playerId: string, reason: string) =>
  score.players.find((p: any) => p.playerId === playerId)?.lines.find((l: any) => l.reason === reason);
const sub = (score: any, playerId: string) =>
  score.players.find((p: any) => p.playerId === playerId)!.subtotal;

/* =================================================================
   1 · ציון אינדיבידואלי — לפי המפרט
   ================================================================= */
const solo = (n: number, pos: Position, o: Partial<PlayerPerformance>, outs: any = {}, rules = IL_PREMIER) =>
  sub(math(lineup({ captain: 99 }), { [`P${n}`]: perf(n, pos, o) }, outs, rules), `P${n}`);
/** הנקודות מעבר ל-2 של 60+ דקות. */
const extra = (n: number, pos: Position, o: Partial<PlayerPerformance>) => solo(n, pos, o) - 2;

test('דקות: עד 60 = 1 · 60 ומעלה = 2 · לא שיחק = 0', () => {
  assert.equal(solo(3, 'DEF', { minutes: 12 }), 1);
  assert.equal(solo(3, 'DEF', { minutes: 59 }), 1);
  assert.equal(solo(3, 'DEF', { minutes: 60 }), 2);
  assert.equal(solo(10, 'FWD', { minutes: 0, played: false }), 0);
});

test('שער: שוער 10 · מגן 6 · קשר 5 · חלוץ 4 · בישול 3', () => {
  const bySlot: Array<[number, Position, number]> = [[1, 'GK', 10], [2, 'DEF', 6], [6, 'MID', 5], [9, 'FWD', 4]];
  for (const [n, pos, pts] of bySlot) assert.equal(extra(n, pos, { goals: 1 }), pts, `${pos} goal`);
  assert.equal(extra(6, 'MID', { assists: 2 }), 6);
});

test('שער נקי: שוער ומגן 4 · קשר 1 · חלוץ 0, ודורש 60 דקות', () => {
  assert.equal(extra(1, 'GK', { cleanSheet: true }), 4);
  assert.equal(extra(2, 'DEF', { cleanSheet: true }), 4);
  assert.equal(extra(6, 'MID', { cleanSheet: true }), 1);
  assert.equal(extra(9, 'FWD', { cleanSheet: true }), 0);
  assert.equal(solo(1, 'GK', { minutes: 45, cleanSheet: true }), 1);
});

test('שוער: נקודה לכל 3 הצלות, 5 על עצירת פנדל', () => {
  assert.equal(extra(1, 'GK', { saves: 2 }), 0);
  assert.equal(extra(1, 'GK', { saves: 7 }), 2);
  assert.equal(extra(1, 'GK', { penaltiesSaved: 1 }), 5);
});

test('ספיגות: שוער ומגן ‎-1‎ לכל שניים, קשר וחלוץ לא', () => {
  assert.equal(extra(1, 'GK', { goalsConceded: 1 }), 0);
  assert.equal(extra(2, 'DEF', { goalsConceded: 5 }), -2);
  assert.equal(extra(6, 'MID', { goalsConceded: 5 }), 0);
});

test('עונשים: צהוב ‎-1‎ · אדום ‎-3‎ · שער עצמי ‎-2‎ · פנדל שהוחמץ ‎-2‎', () => {
  assert.equal(extra(6, 'MID', { yellowCards: 1, redCards: 1 }), -4);
  assert.equal(extra(6, 'MID', { ownGoals: 1 }), -2);
  assert.equal(extra(6, 'MID', { penaltiesMissed: 1 }), -2);
});

test('★ קיר הגנתי: מגן 10 פעולות, קשר וחלוץ 12 כולל חילוצים — בונוס אחד', () => {
  const cbit = { tacklesWon: 3, interceptions: 2, clearances: 3, blocks: 2 };
  assert.equal(extra(2, 'DEF', { actions: cbit }), 2);
  assert.equal(extra(2, 'DEF', { actions: { ...cbit, blocks: 1 } }), 0, '9 זה לא 10');
  assert.equal(extra(2, 'DEF', { actions: { ...cbit, blocks: 1, recoveries: 9 } }), 0, 'חילוצים לא נספרים למגן');
  assert.equal(extra(2, 'DEF', { actions: { ...cbit, clearances: 30 } }), 2, 'סף, לא נקודה לפעולה');
  assert.equal(extra(6, 'MID', { actions: cbit }), 0);
  assert.equal(extra(6, 'MID', { actions: { ...cbit, recoveries: 2 } }), 2);
  assert.equal(extra(1, 'GK', { actions: { ...cbit, clearances: 30 } }), 0, 'שוער מתוגמל על הצלות');
});

test('כוכב המשחק = 3', () => {
  assert.equal(extra(9, 'FWD', { actions: { star: 1 } }), 3);
});

/* =================================================================
   2 · תוצאת הקבוצה
   ================================================================= */
test('כמו בטבלה: ניצחון 3 · תיקו 1 · הפסד 0', () => {
  for (const [result, pts] of [['W', 3], ['D', 1], ['L', 0]] as const) {
    assert.equal(solo(3, 'DEF', {}, { T3: outcome(3, result, 1) }), 2 + pts, `result ${result}`);
  }
});

test('★ מי שלא עלה למגרש לא מקבל את הניצחון של הקבוצה', () => {
  assert.equal(solo(3, 'DEF', { minutes: 0, played: false }, { T3: outcome(3, 'W', 1) }), 0);
  assert.equal(solo(3, 'DEF', { minutes: 5 }, { T3: outcome(3, 'W', 1) }), 4);
});

/* =================================================================
   3 · בונוס DUBID
   ================================================================= */
test('★ בונוס DUBID: 3 שחקנים שונים שהבקיעו או בישלו = 5', () => {
  const two = { P6: perf(6, 'MID', { goals: 3 }), P7: perf(7, 'MID', { assists: 1 }) };
  assert.equal(math(lineup({ captain: 99 }), two).virtualPoints, 0, 'שלושה שערים של אחד הם שחקן אחד');
  const three = math(lineup({ captain: 99 }), { ...two, P2: perf(2, 'DEF', { goals: 1, assists: 1 }) });
  assert.equal(three.virtualPoints, 5);
  assert.equal(three.bonusLines[0].count, 3);
});

test('שערים של הקבוצות לא מזכים בכלום', () => {
  const outs = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`T${i + 1}`, outcome(i + 1, 'D', 3, 3)]));
  assert.equal(math(lineup({ captain: 99 }), {}, outs).totalPoints, 0);
});

test('בדוביד 5 מספיקים שניים', () => {
  const p = { P6: perf(6, 'MID', { goals: 1 }), P7: perf(7, 'MID', { assists: 1 }) };
  assert.equal(math(lineup({ captain: 99 }), p, {}, DUBID_5X5).virtualPoints, 5);
});

/* =================================================================
   4 · ★ אכיפת מגבלת ההרכב — Distinct Team ID per 11
   ================================================================= */
test('הרכב תקין: 11 שחקנים מ-11 קבוצות שונות', () => {
  assert.deepEqual(validateLineup(lineup(), IL_PREMIER), []);
});

test('שני שחקנים מאותה קבוצה נחסמים, וההודעה מציינת את הקבוצה', () => {
  const teams = Array.from({ length: 11 }, (_, i) => `T${i + 1}`);
  teams[5] = teams[0];
  const issues = validateLineup(lineup({ teams }), IL_PREMIER);
  const dup = issues.find((i) => i.code === ErrorCode.DuplicateTeam);
  assert.ok(dup);
  assert.equal(dup!.params.teams, 'T1');
  assert.match(formatIssue(dup!, 'he'), /T1/);
});

test('המנוע מסרב לנקד הרכב שמפר את האילוץ', () => {
  const teams = Array.from({ length: 11 }, (_, i) => `T${i + 1}`);
  teams[3] = teams[2];
  assert.throws(() => scoreLineup(lineup({ teams }), {}, {}), LineupInvalidError);
});

test('teamBlock מחזיר ל-UI מי תופס את הקבוצה', () => {
  const lu = lineup();
  const free = teamBlock(lu, 'T99', IL_PREMIER);
  assert.equal(free.blocked, false);

  const taken = teamBlock(lu, 'T1', IL_PREMIER);
  assert.equal(taken.blocked, true);
  assert.equal(taken.occupiedBy, 'P1');
  assert.match(taken.reasonHe!, /כבר יש לך שחקן/);
});

test('מפת כיסוי: 11 אוישו, 3 פנויות מתוך 14', () => {
  const all = Array.from({ length: 14 }, (_, i) => `T${i + 1}`);
  const cov = teamCoverage(lineup(), all, IL_PREMIER);
  assert.equal(cov.filter((c) => c.filled).length, 11);
  assert.equal(cov.filter((c) => !c.filled).length, 3);
});

test('ליגה עם פחות מ-11 קבוצות נחסמת בהודעה מפורשת', () => {
  const issue = checkLeagueCapacity(6, IL_PREMIER);
  assert.ok(issue);
  assert.equal(issue!.code, ErrorCode.NotEnoughTeams);
  assert.equal(issue!.params.missing, 5);
  assert.match(formatIssue(issue!, 'he'), /חסרות 5/);

  assert.equal(checkLeagueCapacity(11, IL_PREMIER), null);
});

test('resolveRules: 6 קבוצות -> מצב הדגמה עם הרכב של 6', () => {
  const r = resolveRules(6, IL_PREMIER);
  assert.equal(r.isDemo, true);
  assert.equal(r.missingTeams, 5);
  assert.equal(r.rules.constraints.lineupSize, 6);
  assert.equal(r.rules.constraints.maxPlayersPerTeam, 1);   // הכלל לא נשבר
  assert.deepEqual(r.rules.constraints.formationAllowed, ['2-2-1']);
  assert.equal(formationForSize(6), '2-2-1');

  const full = resolveRules(14, IL_PREMIER);
  assert.equal(full.isDemo, false);
  assert.equal(full.rules.constraints.lineupSize, 11);
});

test('ליגה זרה יכולה להתיר 2 מאותה קבוצה — בלי שינוי קוד', () => {
  const teams = Array.from({ length: 11 }, (_, i) => `T${i + 1}`);
  teams[5] = teams[0];
  const rules: RuleSet = { ...EN_PREMIER,
    constraints: { ...EN_PREMIER.constraints, lineupSize: 11, benchSize: 0 } };
  assert.deepEqual(validateLineup(lineup({ teams }), rules), []);
});

test('מערך לא תואם לעמדות נדחה', () => {
  const issues = validateLineup(lineup({ formation: '4-4-2' }), IL_PREMIER);
  assert.ok(issues.some((i) => i.code === ErrorCode.FormationMismatch));
});

/* =================================================================
   5 · ★ הקפטן הדובידי
   ================================================================= */
test('★ הקפטן: כל הנקודות ×2, כולל תוצאת הקבוצה', () => {
  const s = scoreLineup(lineup(), { P9: perf(9, 'FWD', { goals: 1, yellowCards: 1 }) },
    { T9: outcome(9, 'W', 1) }, IL_PREMIER);
  // 2 דקות + 4 שער - 1 צהוב + 3 ניצחון = 8
  assert.equal(line(s, 'P9', Reason.CaptainMultiplier).points, 8);
  assert.equal(sub(s, 'P9'), 16);
  assert.equal(s.captainPoints, 8);
});

test('גם ציון שלילי מוכפל — חוק אחד בלי חריגים', () => {
  const s = scoreLineup(lineup(), { P9: perf(9, 'FWD', { ownGoals: 2, redCards: 1 }) },
    { T9: outcome(9, 'L', 0, 3) }, IL_PREMIER);
  assert.equal(sub(s, 'P9'), -10);   // 2 - 4 - 3 = -5, ×2
});

test('קפטן שלא שיחק — הכפולה עוברת לסגן', () => {
  const s = scoreLineup(lineup({ captain: 9, vice: 11 }),
    { P9: perf(9, 'FWD', { minutes: 0, played: false }), P11: perf(11, 'FWD', { goals: 1 }) },
    {}, IL_PREMIER);
  assert.ok(line(s, 'P11', Reason.CaptainTransferred));
  assert.equal(line(s, 'P11', Reason.CaptainMultiplier).points, 6);
  assert.equal(line(s, 'P9', Reason.CaptainMultiplier), undefined);
});

test('קפטן שלא שיחק ואין סגן פעיל — אין מכפיל', () => {
  const s = scoreLineup(lineup({ captain: 9 }),
    { P9: perf(9, 'FWD', { minutes: 0, played: false }) }, {}, IL_PREMIER);
  assert.equal(s.captainPoints, 0);
});

/* =================================================================
   6 · תרחיש מחזור מלא — כל המספרים מחושבים ביד
   ================================================================= */
test('מחזור מלא: שחקנים 57 · קבוצות 18 · קפטן 15 · בונוס 5 = 95', () => {
  const performances: Record<string, PlayerPerformance> = {
    P1:  perf(1, 'GK',  { cleanSheet: true, saves: 4 }),           // 2+4+1 = 7
    P2:  perf(2, 'DEF', { goals: 1, goalsConceded: 1 }),           // 2+6   = 8
    P3:  perf(3, 'DEF', { goalsConceded: 2 }),                     // 2-1   = 1
    P4:  perf(4, 'DEF', { cleanSheet: true,
                          actions: { clearances: 8, tacklesWon: 2 } }), // 2+4+2 = 8
    P5:  perf(5, 'DEF', { yellowCards: 1 }),                       // 2-1   = 1
    P6:  perf(6, 'MID', { assists: 2 }),                           // 2+6   = 8
    P7:  perf(7, 'MID', { goals: 1 }),                             // 2+5   = 7
    P8:  perf(8, 'MID', { minutes: 50, redCards: 1 }),             // 1-3   = -2
    P9:  perf(9, 'FWD', { goals: 2, yellowCards: 1, actions: { star: 1 } }), // 2+8-1+3 = 12
    P10: perf(10, 'FWD', { minutes: 0, played: false }),           // 0
    P11: perf(11, 'FWD', { goals: 1, minutes: 70 }), // 2+4 = 6
  };
  performances.P6.cleanSheet = true;                                // +1 = 9
  const outcomes: Record<string, TeamOutcome> = {
    T1: outcome(1,'W',2), T2: outcome(2,'D',1), T3: outcome(3,'L',0),
    T4: outcome(4,'D',0), T5: outcome(5,'W',3), T6: outcome(6,'W',2),
    T7: outcome(7,'D',1), T8: outcome(8,'L',0), T9: outcome(9,'W',2),
    T10: outcome(10,'W',1), T11: outcome(11,'W',3),
  };
  const s = scoreLineup(lineup({ captain: 9 }), performances, outcomes, IL_PREMIER);

  assert.equal(s.personalPoints, 7 + 8 + 1 + 8 + 1 + 9 + 7 - 2 + 12 + 0 + 6);
  assert.equal(s.resultPoints, 3 * 5 + 3, 'T10 ניצחה אבל השחקן לא שיחק');
  assert.equal(s.captainPoints, 15);   // 12 + 3
  assert.equal(s.virtualPoints, 5);    // P2, P6, P7, P9, P11
  assert.equal(s.totalPoints, 57 + 18 + 15 + 5);
  assert.equal(sub(s, 'P9'), 30);
});

test('דירוג מטפל בשוויון', () => {
  const mk = (total: number, id: string): any => ({
    lineupId: id, gameweekId: 'GW7', rulesetVersion: 1, players: [], bonusLines: [],
    personalPoints: 0, resultPoints: 0, captainPoints: 0, virtualPoints: 0, totalPoints: total,
  });
  assert.deepEqual(rankGameweek([mk(50,'a'), mk(70,'b'), mk(50,'c')]).map((r) => r.rank), [1, 2, 2]);
});

/* ── D01: כשירות מועדונים עם מכסה > 1 (פלייאוף) ─────────────────── */
const capRules = (size: number, max: number) =>
  ({ ...IL_PREMIER, constraints: { ...IL_PREMIER.constraints, lineupSize: size, maxPlayersPerTeam: max } });

test('D01 T01: 11 שחקנים, מכסה 2, 6 מועדונים → עובר', () => {
  assert.equal(checkLeagueCapacity(6, capRules(11, 2)), null);
});
test('D01 T02: 11 שחקנים, מכסה 2, 5 מועדונים → נכשל, required=6', () => {
  const i = checkLeagueCapacity(5, capRules(11, 2));
  assert.ok(i); assert.equal(i!.params.required, 6); assert.equal(i!.params.missing, 1);
});
test('D01: טבלת הקבלה 11/1/11, 11/1/10, 5/1/5, 5/2/3', () => {
  assert.equal(checkLeagueCapacity(11, capRules(11, 1)), null);
  assert.ok(checkLeagueCapacity(10, capRules(11, 1)));
  assert.equal(checkLeagueCapacity(5, capRules(5, 1)), null);
  assert.equal(checkLeagueCapacity(3, capRules(5, 2)), null);
});
test('D01: מכסה 0 / גודל לא שלם נדחים', () => {
  assert.ok(checkLeagueCapacity(20, capRules(11, 0)));
  assert.ok(checkLeagueCapacity(20, capRules(11.5, 1)));
});
test('D01: resolveRules עם מכסה 2 — 6 מועדונים לא הופך להדגמה', () => {
  const r = resolveRules(6, capRules(11, 2));
  assert.equal(r.isDemo, false); assert.equal(r.teamsRequired, 6);
  const d = resolveRules(4, capRules(11, 2));
  assert.equal(d.isDemo, true); assert.equal(d.rules.constraints.lineupSize, 8);
});

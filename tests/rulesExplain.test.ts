/**
 * טסטים ל-`rulesExplain` — השכבה שמתרגמת חוקים לטקסט שהמשתמש קורא.
 *
 * ★ למה דווקא זה נבדק בקפדנות
 *
 * מסך החוקים הוא המקום היחיד במוצר שיכול לשקר בלי שאף בדיקה
 * תרגיש. ניקוד שגוי נופל בטסט; **הסבר** שגוי פשוט מוצג. עד
 * עכשיו המסך הכריז על ערכים שנכתבו ביד — ומרגע שהאדמין שינה
 * חוק אחד, המערכת חישבה מספר אחד והמסך הבטיח אחר.
 *
 *   node --experimental-strip-types --test tests/rulesExplain.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DUBID_5X5, IL_PREMIER } from '../src/lib/scoring/rules.ts';
import { exampleScore, ruleBlocks, tiebreakSteps } from '../src/lib/rulesExplain.ts';
import { applyOverrides } from '../src/lib/ruleOverrides.ts';
import { GROUP_ORDER, groupLabel } from '../src/lib/scoring/labels.ts';
import { rankEntries } from '../src/lib/scoring/ranking.ts';

const rowsOf = (rules: typeof IL_PREMIER, key: string) => ruleBlocks(rules).find((b) => b.key === key)?.rows ?? [];
const find = (rows: Array<{ label: string; value: string; note?: string }>, needle: string) =>
  rows.find((r) => r.label.includes(needle));

test('ארבעה חלקים, באותו סדר ובאותם שמות כמו בפירוט הניקוד', () => {
  const blocks = ruleBlocks(IL_PREMIER);
  assert.deepEqual(blocks.map((b) => b.key), [...GROUP_ORDER]);
  for (const b of blocks) assert.ok(b.title.startsWith(groupLabel(b.key)), b.key);
  assert.ok(blocks.every((b) => b.lead.length > 0));
});

test('המספרים נגזרים מהחוקים, ושינוי של האדמין משנה את המסך', () => {
  assert.equal(find(rowsOf(IL_PREMIER, 'player'), 'בישול')?.value, '+3');
  assert.equal(find(rowsOf(IL_PREMIER, 'player'), 'כרטיס צהוב')?.value, '-1');
  assert.equal(find(rowsOf(IL_PREMIER, 'club'), 'ניצחון')?.value, '+3');
  const changed = applyOverrides(IL_PREMIER, { assist: 4, 'goal.GK': 6, 'result.W': 2 });
  assert.equal(find(rowsOf(changed, 'player'), 'בישול')?.value, '+4');
  assert.equal(find(rowsOf(changed, 'player'), 'שער — שוער / מגן')?.value, '+6', 'ערך זהה = שורה אחת');
  assert.equal(find(rowsOf(changed, 'club'), 'ניצחון')?.value, '+2');
});

test('חוק מכובה לא מוצג', () => {
  const off = applyOverrides(IL_PREMIER, {
    savesPoints: 0, star: 0, 'defensiveWall.points': 0, 'lineupBonus.points': 0,
    'result.W': 0, 'result.D': 0,
  });
  const labels = rowsOf(off, 'player').map((r) => r.label).join('|');
  assert.ok(!/הצלות|כוכב|קיר/.test(labels), labels);
  assert.deepEqual(ruleBlocks(off).map((b) => b.key), ['player', 'captain']);
  assert.ok(!/— חלוץ/.test(rowsOf(IL_PREMIER, 'player').map((r) => r.label).filter((l) => l.startsWith('שער נקי')).join()),
    'שער נקי לחלוץ שווה 0 ולכן אינו שורה');
});

test('הקפטן והבונוס אומרים את המספר של המצב', () => {
  const cap = ruleBlocks(applyOverrides(IL_PREMIER, { 'captain.multiplier': 3 })).find((b) => b.key === 'captain')!;
  assert.match(cap.title, /×3/); assert.match(cap.lead, /פי 3/);
  assert.match(rowsOf(IL_PREMIER, 'bonus')[0].label, /^3 /);
  assert.match(rowsOf(DUBID_5X5, 'bonus')[0].label, /^2 /);
});

test('הדוגמה במסך היא תוצאה של המנוע: (2+5+3)×2 = 20', () => {
  const ex = exampleScore(IL_PREMIER);
  assert.equal(ex.total, 20);
  assert.equal(ex.lines.reduce((a, l) => a + l.points, 0), ex.total);
  assert.equal(exampleScore(applyOverrides(IL_PREMIER, { 'captain.multiplier': 3 })).total, 30);
});

test('שוברי השוויון במסך הם מספר השלבים שבמנוע', () => {
  const steps = tiebreakSteps();
  const [r] = rankEntries([{ entry: 1, submittedAt: '2026-08-01T09:00:00Z', score: {
    lineupId: 'a', gameweekId: 'g', rulesetVersion: 2, players: [], bonusLines: [],
    personalPoints: 0, resultPoints: 0, captainPoints: 0, virtualPoints: 0, totalPoints: 0 } }]);
  assert.equal(steps.length, Object.keys(r.vector).length);
  assert.equal(steps[0], 'ניקוד כולל');
  assert.equal(steps.at(-1), 'זמן ההגשה הרשמי — מי שהגיש קודם');
});

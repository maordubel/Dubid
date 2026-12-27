import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchPath, openDoors, roundPath, type DoorMatch, type Doors } from '../ecosystem/sdk.ts';
import { onScreen, pickDoorMatch } from '../src/lib/doors.ts';

const H = 3600_000, now = Date.parse('2026-12-28T10:00:00Z');
const m = (id: string, h: number, a: string, b: string, fixture = id): DoorMatch => ({ id, ref: null, home: a, away: b, league: 'L', until: new Date(now + h * H).toISOString(), arenas: 1, fixture, homeTeam: a, awayTeam: b, homeKey: a, awayKey: b });
const base: Doors = { at: '', rounds: [], matches: [m('late', 5, 'T1', 'T2'), m('soon', 2, 'T3', 'T4'), m('gone', -1, 'T1', 'T3')], clubs: [], stories: {} };

test('a door closes at its deadline, also on a page left open', () => {
  assert.deepEqual(openDoors(base, now).matches.map((x) => x.id), ['late', 'soon']);
  assert.deepEqual(openDoors(base, now + 3 * H).matches.map((x) => x.id), ['late']);
});

test('my own team first, then the soonest match of the round, never another league', () => {
  const ms = openDoors(base, now).matches, all = new Set(['late', 'soon']);
  assert.equal(pickDoorMatch(ms, all)?.id, 'soon');
  assert.equal(pickDoorMatch(ms, all, new Set(['T1']))?.id, 'late');
  assert.equal(pickDoorMatch(ms, new Set()), null, 'not on the screen and not in this league');
  assert.equal(pickDoorMatch(ms, new Set(), undefined, new Set(['T1', 'T2']))?.id, 'late', 'round over: the next match of the same league');
});

test('teams are joined by number, and a team of another league is not a team here', () => {
  const d = onScreen({ ...base, matches: [m('x', 1, '6', '999')], clubs: [{ club: 'hapoel-tel-aviv', team: 'uuid', key: '6', nameEn: '', nameHe: '' }] }, [{ id: 'T6', externalId: '6' }]);
  assert.equal(d.matches[0].homeTeam, 'T6'); assert.equal(d.matches[0].awayTeam, null); assert.equal(d.clubs[0].team, 'T6');
});

test('the paths land where they say', () => {
  assert.equal(matchPath({ id: 'abc' }), '/#/match/abc');
  assert.equal(roundPath({ league: 'IL_PREMIER', gw: 'gw-16', five: true, full: false }), '/?league=IL_PREMIER&format=five&gw=gw-16');
});

test('every link of the house is a counted handoff', () => {
  const s = readFileSync(new URL('../src/components/NextDoor.tsx', import.meta.url), 'utf8');
  assert.equal((s.match(/<a /g) ?? []).length, (s.match(/trackedClick\(e,/g) ?? []).length);
});

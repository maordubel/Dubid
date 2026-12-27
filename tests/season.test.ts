import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSeason, mapSeason } from '../ecosystem/feed/season.ts';

const athlete = (id: number, stats: Record<string, string>, competitionId = 7) => ({
  id, highlightStats: [
  { competitionId: 9, stats: [{ name: 'Appearances', value: '1/1' }, { name: 'Goals', value: '9' }] },
  { competitionId, stats: Object.entries(stats).map(([name, value]) => ({ name, value })) },
  ],
});

test('season line: reads the league, not the cup, and drops the penalty note', () => {
  assert.deepEqual(mapSeason(athlete(5, { Appearances: '15/18', Goals: '12(1Pk)', Assists: '11', Rating: '8.3', 'Yellow Cards': '4', 'Red Cards': '0', 'Minutes Played': '1237' }), 7),
    { athlete: '5', apps: 15, teamGames: 18, minutes: 1237, goals: 12, assists: 11, yellow: 4, red: 0, cleanSheets: null, rating: 8.3 });
});
test('season line: a player who never played has zero matches and no rating', () => {
  const r = mapSeason(athlete(5, { Appearances: '0/17', Goals: '0', 'Minutes Played': '-' }), 7)!;
  assert.deepEqual([r.apps, r.teamGames, r.minutes, r.rating], [0, 17, null, null]);
});
test('season line: no line in this league is unknown, not zero', () => {
  assert.equal(mapSeason(athlete(5, { Appearances: '3/3' }, 11), 7), null);
  assert.equal(mapSeason({ id: 5 }, 7), null);
});
test('season line: asks for twenty players at a time', async () => {
  const urls: string[] = [];
  await fetchSeason(async (u) => { urls.push(u); return { athletes: [] }; }, Array.from({ length: 41 }, (_, i) => String(i)), 7);
  assert.equal(urls.length, 3);
});

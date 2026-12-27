import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectVotes, espnVotes, fifaPlayerStats, fifaVotes, findVote, livescoreVotes, s365Vote } from '../ecosystem/feed/second.ts';

const KO = '2026-12-27T14:00:00Z';
const name = (n: string) => [{ Description: n }];
const fifa = (over: any = {}) => ({ Results: [{ IdCompetition: '1', IdSeason: 's', IdStage: 'g', IdMatch: 'm', Date: KO,
  Home: { IdTeam: 'h', TeamName: name('Coventry City') }, Away: { IdTeam: 'a', TeamName: name('Chelsea') },
  HomeTeamScore: 1, AwayTeamScore: 3, MatchStatus: 0, ResultType: 1, ...over }] });
const live = (Eps: string) => ({ Stages: [{ Events: [{ Eid: '9', Esd: 20261227140000, Eps, Tr1: '1', Tr2: '3',
  T1: [{ ID: '1', Nm: 'Coventry City' }], T2: [{ ID: '2', Nm: 'Chelsea' }] }] }] });
const espn = (st: string) => ({ events: [{ id: '7', date: '2026-12-27T14:00Z', status: { type: { name: st } }, competitions: [{ competitors: [
  { homeAway: 'home', score: '1', team: { id: '1', displayName: 'Coventry City' } },
  { homeAway: 'away', score: '3', team: { id: '2', displayName: 'Chelsea' } }] }] }] });
const game = (statusGroup: number, statusText: string) => ({ games: [{ id: 5, startTime: KO, statusGroup, statusText, gameTimeAndStatusDisplayType: 1,
  homeCompetitor: { id: 1, name: 'Coventry', score: 0 }, awayCompetitor: { id: 2, name: 'Chelsea', score: 1 } }] });
const watch = { ref: '5', home: 'Coventry', away: 'Chelsea', kickoff: KO };

test('a source votes only when it says regular time is over', () => {
  assert.equal(fifaVotes(fifa())[0]!.final, true);
  assert.equal(fifaVotes(fifa({ MatchStatus: 3 }))[0]!.final, false);
  assert.equal(fifaVotes(fifa({ ResultType: 2 }))[0]!.final, false, 'decided on penalties');
  assert.equal(livescoreVotes(live('FT'))[0]!.final, true);
  assert.equal(livescoreVotes(live('HT'))[0]!.final, false);
  assert.equal(livescoreVotes(live('AET'))[0]!.final, false);
  assert.equal(espnVotes(espn('STATUS_FULL_TIME'))[0]!.final, true);
  assert.equal(espnVotes(espn('STATUS_HALFTIME'))[0]!.final, false);
  assert.equal(s365Vote(game(3, 'Halftime'), '5')!.final, false, 'the half-time bug of autumn 2026');
  assert.equal(s365Vote(game(4, 'Ended'), '5')!.final, true);
});

test('our match is found by kick-off and names, and an unsure match gets no vote', () => {
  const v = (home: string, away: string, kickoff = Date.parse(KO)) =>
    ({ ...fifaVotes(fifa())[0]!, home, away, kickoff });
  assert.ok(findVote(watch, [v('Coventry City', 'Chelsea')]));
  assert.equal(findVote(watch, [v('Coventry City', 'Chelsea', Date.parse(KO) + 3600e3)]), null);
  assert.equal(findVote({ ...watch, home: 'Maccabi Haifa', away: 'Hapoel Haifa' },
    [v('Maccabi Netanya', 'Hapoel Tel Aviv')]), null);
  assert.equal(findVote({ ...watch, home: 'Hapoel Tel Aviv', away: 'Maccabi Tel Aviv' },
    [v('Hapoel Haifa', 'Maccabi Tel Aviv'), v('Hapoel Tel Aviv', 'Maccabi Tel Aviv')])!.home, 'Hapoel Tel Aviv');
  assert.ok(findVote({ ...watch, home: 'Olympiacos', away: 'AEK Athens' }, [v('Olympiakos Piraeus', 'AEK')]));
});

test('a source that is down is reported and the others still vote', async () => {
  const http = async (u: string) => {
    if (u.includes('fifa')) throw new Error('HTTP 503');
    return u.includes('livescore') ? live('FT') : u.includes('espn') ? espn('STATUS_FULL_TIME') : game(4, 'Ended');
  };
  const got = await collectVotes(http, [watch]);
  assert.deepEqual(got.votes.map((v) => v.vote.source).sort(), ['espn', 'livescore', 'scores365']);
  assert.equal(got.down.length, 1);
});

test('FIFA team sheets become player rows, and an incomplete one is refused', () => {
  const payload = JSON.parse(readFileSync(new URL('./fixtures/fifa-live-isr.json', import.meta.url), 'utf8'));
  const h = { id: 'h', nameEn: 'h' } as any, a = { id: 'a', nameEn: 'a' } as any;
  const rows = fifaPlayerStats(payload, 'x', h, a)!;
  assert.equal(rows.filter((r) => r.started).length, 22);
  assert.equal(rows.reduce((n, r) => n + r.goals + r.ownGoals, 0), payload.HomeTeam.Score + payload.AwayTeam.Score);
  for (const t of [h, a]) {
    const minutes = rows.filter((r) => r.team === t).reduce((n, r) => n + r.minutes, 0);
    assert.ok(minutes > 880 && minutes <= 1000, `eleven men for ninety minutes, got ${minutes}`);
  }
  const broken = structuredClone(payload); broken.AwayTeam.Goals.pop();
  assert.equal(fifaPlayerStats(broken, 'x', h, a), null);
});

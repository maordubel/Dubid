import test from 'node:test';
import assert from 'node:assert/strict';
import { openingOf } from '../src/lib/roundOpening.ts';

const at = (iso: string) => new Date(openingOf(iso)!).toISOString();

test('a round opens on Monday 09:00 Athens of its lock week, winter and summer', () => {
  assert.equal(at('2026-12-29T17:30:00Z'), '2026-12-28T07:00:00.000Z');
  assert.equal(at('2027-01-02T13:00:00Z'), '2026-12-28T07:00:00.000Z');
  assert.equal(at('2027-04-17T13:00:00Z'), '2027-04-12T06:00:00.000Z');
  // Sunday 23:30 UTC is already Monday in Athens
  assert.equal(at('2027-01-10T23:30:00Z'), '2027-01-11T07:00:00.000Z');
  // the clocks change on Sunday 28.3.2027, inside the lock week
  assert.equal(at('2027-03-28T14:00:00Z'), '2027-03-22T07:00:00.000Z');
  assert.equal(openingOf('nonsense'), null);
});

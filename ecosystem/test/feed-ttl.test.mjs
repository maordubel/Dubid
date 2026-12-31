// A copy of a game may live for hours only when the game is over. On 30.12.2026 "Suspended" was cached as final for six hours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_POLICY } from "../feed/cache.ts";
import { ended365 } from "../feed/scores365.ts";

const game = new URL("https://webws.365scores.com/web/game/?gameId=1"), stats = (f = "") => new URL(`https://webws.365scores.com/web/game/stats/?games=1${f}`);
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const ttl = (url, g) => DEFAULT_POLICY.ttl(url, { game: g, games: [g] });

test("a suspended, interrupted or abandoned game is not over", () => {
  for (const statusText of ["Suspended", "Interrupted", "Abandoned", "Postponed", "Delayed"]) assert.equal(ended365({ statusGroup: 4, statusText }), false);
  assert.equal(ended365({ statusGroup: 4, statusText: "Ended" }), true);
});
test("a suspended game is read again like a live one", () => {
  assert.equal(ttl(game, { statusGroup: 4, statusText: "Suspended", startTime: ago(2) }), 20);
  assert.equal(ttl(stats(), { statusGroup: 4, statusText: "Suspended", startTime: ago(2) }), 45);
});
test("a finished game is kept longer only as it gets older", () => {
  const g = (h) => ({ statusGroup: 4, statusText: "Ended", startTime: ago(h) });
  assert.deepEqual([2, 5, 20].map((h) => ttl(game, g(h))), [120, 1800, 21600]);
});
test("the first half alone is closed once the second half is on", () => {
  assert.equal(ttl(stats("&filterId=6"), { statusGroup: 3, gameTime: 60 }), 600);
  assert.equal(ttl(stats("&filterId=6"), { statusGroup: 3, gameTime: 30 }), 45);
});

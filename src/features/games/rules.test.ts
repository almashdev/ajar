import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mayShow, countShown, shownToday, savedPrize, nextGame, wheelTurn, type GameCfg } from './rules.ts';

const cfg: GameCfg = { on: true, pages: 3, seconds: 45, exit: true, per_day: 2 };
const now = Date.UTC(2026, 10, 13, 15);
test('the game waits for page views, seconds or exit intent', () => {
  assert.equal(mayShow(cfg, {}, { pages: 1, startedAt: now - 5000 }, now), false);
  assert.equal(mayShow(cfg, {}, { pages: 3, startedAt: now - 5000 }, now), true);
  assert.equal(mayShow(cfg, {}, { pages: 1, startedAt: now - 46_000 }, now), true);
  assert.equal(mayShow(cfg, {}, { pages: 1, startedAt: now, exit: true }, now), true);
  assert.equal(mayShow({ ...cfg, on: false }, {}, { pages: 9, startedAt: 0 }, now), false);
});
test('a cap per day, a rest after a close and after a claim', () => {
  let m = countShown(countShown({}, now), now);
  assert.equal(shownToday(m, now), 2);
  assert.equal(mayShow(cfg, m, { pages: 9, startedAt: 0 }, now), false);
  assert.equal(shownToday(m, now + 86_400_000), 0);
  assert.equal(mayShow(cfg, { closedAt: now - 60_000 }, { pages: 9, startedAt: 0 }, now), false);
  assert.equal(mayShow(cfg, { claimedAt: now - 5 * 86_400_000 }, { pages: 9, startedAt: 0 }, now), false);
  m = { claimedAt: now - 31 * 86_400_000 };
  assert.equal(mayShow(cfg, m, { pages: 9, startedAt: 0 }, now), true);
});
test('a won prize stays saved until claimed or 14 days', () => {
  assert.equal(savedPrize({ won: { label: 'x', at: now - 1000 } }, now)?.label, 'x');
  assert.equal(savedPrize({ won: { label: 'x', at: now - 1000 }, claimedAt: now }, now), null);
  assert.equal(savedPrize({ won: { label: 'x', at: now - 15 * 86_400_000 } }, now), null);
});
test('games take turns and the wheel stops on the prize the server drew', () => {
  assert.equal(nextGame(0), 'wheel'); assert.equal(nextGame(1), 'doors');
  const turn = wheelTurn(['a', 'b', 'c', 'd'], 'b');
  assert.equal(turn % 360, 360 - 135);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mayShow, countShown, shownToday, savedPrize, nextGame, addSeen, unseen, GAMES, type GameCfg, type GameKind } from './rules.ts';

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

// Ported with the games: the rotation, and that every game lands on the prize the database drew.
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
test('thirteen games: every game once before one repeats, never the same twice in a row', () => {
  assert.equal(GAMES.length, 13);
  assert.ok(GAMES.includes('wheel') && GAMES.includes('doors') && GAMES.includes('pack'));
  let seen: GameKind[] = []; let last: GameKind | undefined; const round: GameKind[] = [];
  for (let i = 0; i < 13; i++) { const g = nextGame({ seen, last, r: rand })!; assert.ok(!round.includes(g), g); round.push(g); seen = addSeen(seen, g); last = g; }
  assert.deepEqual(seen, [last]);
  for (let i = 0; i < 50; i++) { const g = nextGame({ seen, last, r: rand })!; assert.notEqual(g, last); seen = addSeen(seen, g); last = g; }
});
test('games turned off never come; one game on repeats; none on gives none', () => {
  const weights = { wheel: 1, doors: 0, dice: 3 };
  for (let i = 0; i < 100; i++) assert.ok(['wheel', 'dice'].includes(nextGame({ weights, r: rand })!));
  assert.equal(nextGame({ weights: { doors: 1 }, seen: ['doors'], last: 'doors', r: rand }), 'doors');
  assert.equal(nextGame({ weights: {}, r: rand }), null);
  assert.deepEqual(unseen(['wheel'], ['wheel', 'doors']), ['doors']);
});

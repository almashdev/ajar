import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mayShow, countShown, shownToday, savedPrize, nextGame, addSeen, unseen, GAMES, wheelSlices, wheelStop, plinkoSlots, plinkoPath, handValue, deck, settle, cupSwaps, packCards, tearProgress, TORN, slotStrip, slotStops, dieFace, coinFlip, shortScale,
  type GameCfg, type GameKind, type PrizeWord } from './rules.ts';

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
const PRIZES: PrizeWord[] = [{ key: 'fee_25', short: '25%', label: '25% off the service fee' }, { key: 'fee_50', short: '50%', label: '50% off the service fee' }, { key: 'again', short: 'AGAIN', label: 'another go', replay: true }, { key: 'fee_100', short: '100%', label: 'No service fee' }];
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
test('twelve games: every game once before one repeats, never the same twice in a row', () => {
  assert.equal(GAMES.length, 12);
  assert.ok(GAMES.includes('wheel') && GAMES.includes('doors') && GAMES.includes('pack'));
  let seen: GameKind[] = []; let last: GameKind | undefined; const round: GameKind[] = [];
  for (let i = 0; i < 12; i++) { const g = nextGame({ seen, last, r: rand })!; assert.ok(!round.includes(g), g); round.push(g); seen = addSeen(seen, g); last = g; }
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
test('the wheel: 12 slices, every prize on it, and it stops inside a slice of the drawn prize', () => {
  const s = wheelSlices(PRIZES);
  assert.equal(s.length, 12);
  for (const p of PRIZES) assert.ok(s.some((x) => x.key === p.key), p.key);
  assert.equal(s.filter((x) => x.key === 'fee_25').length, 6);
  for (const p of PRIZES) for (let i = 0; i < 500; i++) {
    const { degrees } = wheelStop(s, p.key, rand);
    assert.equal(s[Math.floor(((360 - (degrees % 360)) % 360) / 30)]!.key, p.key);
    assert.ok(degrees >= 5 * 360);
  }
});
test('Plinko: 9 slots, the rarest in the middle, every path ends in a slot of the prize', () => {
  const slots = plinkoSlots(PRIZES);
  assert.equal(slots.length, 9);
  assert.equal(slots[4]!.key, 'fee_100');
  for (const p of PRIZES) for (let i = 0; i < 500; i++) {
    const { slot, moves } = plinkoPath(slots, p.key, rand);
    assert.equal(moves.length, 8);
    assert.equal(moves.filter(Boolean).length, slot);
    assert.equal(slots[slot]!.key, p.key);
  }
});
test('blackjack: hand values, the dealer to 17, every outcome named', () => {
  assert.equal(handValue([1, 13]), 21);
  assert.equal(handValue([1, 1, 9]), 21);
  assert.equal(handValue([10, 9, 5]), 24);
  assert.equal(settle([10, 9, 5], [10, 7], () => 2).result, 'bust');
  assert.equal(settle([1, 12], [10, 7], () => 2).result, 'blackjack');
  assert.equal(settle([10, 9], [10, 6], () => 10).result, 'win');
  assert.equal(settle([10, 8], [10, 8], () => 2).result, 'push');
  assert.equal(settle([10, 6], [10, 9], () => 2).result, 'lose');
  const d = deck(rand); assert.equal(d.length, 52); assert.equal(d.filter((c) => c === 1).length, 4);
});
test('the cups shuffle seven times, never the same swap twice in a row', () => {
  const s = cupSwaps(rand);
  assert.equal(s.length, 7);
  for (let i = 1; i < s.length; i++) assert.notDeepEqual(s[i], s[i - 1]);
});
test('the card pack: five cards, Ajar pictures first, the prize last; the strip opens past the line', () => {
  for (let i = 0; i < 50; i++) {
    const c = packCards(rand);
    assert.equal(c.length, 5);
    assert.deepEqual(c[4], { kind: 'prize' });
    const titles = c.slice(0, 4).map((x) => (x.kind === 'art' ? x.title : ''));
    assert.ok(titles.every(Boolean)); assert.equal(new Set(titles).size, 4);
  }
  assert.equal(tearProgress(10, 110, 200), 0.5);
  assert.equal(tearProgress(0, 50, 0), 0);
  assert.ok(tearProgress(0, 130, 200) >= TORN);
});
test('the reels stop on the drawn prize three times; dice and coin are for show; long words shrink', () => {
  const strip = slotStrip(PRIZES);
  for (const p of PRIZES) for (const at of slotStops(strip, p.key, rand)) assert.equal(strip[at]!.key, p.key);
  for (let i = 0; i < 100; i++) { const f = dieFace(rand); assert.ok(f >= 1 && f <= 6); assert.ok(['heads', 'tails'].includes(coinFlip(rand))); }
  assert.equal(shortScale('25%'), 1); assert.ok(shortScale('AGAIN') < 1);
});

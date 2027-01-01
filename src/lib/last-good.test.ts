import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastGood } from './last-good.ts';

const fail = () => Promise.reject(new Error('down'));
test('a public read is fresh while the database answers, and the last copy when it does not', async () => {
  assert.equal(await lastGood('a', async () => 1), 1);
  assert.equal(await lastGood('a', async () => 2), 2);
  assert.equal(await lastGood('a', fail), 2);
  assert.equal(await lastGood('a', () => new Promise<number>(() => {}), 5), 2);
  await assert.rejects(lastGood('never read', fail));
});
test('only the newest 300 are kept', async () => {
  for (let i = 0; i <= 300; i++) await lastGood(`k${i}`, async () => i);
  await assert.rejects(lastGood('k0', fail));
  assert.equal(await lastGood('k300', fail), 300);
});
test('the same question of many is one read, and one kind of question holds three lines at most', async () => {
  let runs = 0, busy = 0, most = 0; const go: Array<() => void> = [];
  const slow = (v: number) => async () => { runs++; busy++; most = Math.max(most, busy); await new Promise<void>((r) => go.push(r)); busy--; return v; };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const same = Array.from({ length: 20 }, () => lastGood('stock:one', slow(1)));
  const others = Array.from({ length: 6 }, (_, i) => lastGood(`stock:${i}`, slow(i)));
  await tick();
  assert.equal(runs, 3, 'twenty who ask the same are one, and two more run beside it');
  assert.equal(await lastGood('feed:x', async () => 9), 9, 'another kind of question does not wait');
  while (go.length) { go.shift()!(); await tick(); }
  assert.deepEqual(await Promise.all(same), Array(20).fill(1));
  assert.deepEqual(await Promise.all(others), [0, 1, 2, 3, 4, 5]);
  assert.equal(runs, 7); assert.equal(most, 3);
  await assert.rejects(lastGood('stock:bad', fail));
  assert.equal(await lastGood('stock:bad', async () => 5), 5, 'a failed read gives its line back');
});

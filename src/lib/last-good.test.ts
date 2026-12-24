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

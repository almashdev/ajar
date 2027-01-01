import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldRead } from './held-read.ts';

const turn = () => new Promise((r) => setTimeout(r, 0));
test('a heavy read runs once however many ask, and nobody waits for it', async () => {
  let runs = 0, done: (v: number) => void = () => {};
  const read = heldRead(1000, () => { runs++; return new Promise<number>((r) => { done = r; }); });
  for (let i = 0; i < 50; i++) assert.equal(read(0), undefined);
  assert.equal(runs, 1);
  done(7); await turn();
  assert.equal(read(999), 7); assert.equal(runs, 1);
  assert.equal(read(1000), 7, 'the old answer while the new one loads'); assert.equal(runs, 2);
});
test('a failed read keeps the last answer and is tried again after a minute', async () => {
  let runs = 0;
  const read = heldRead(1000, async () => { runs++; if (runs === 2) throw new Error('down'); return runs; });
  read(0); await turn();
  assert.equal(read(1000), 1); await turn();
  assert.equal(read(2000), 1); assert.equal(runs, 2);
  read(61_000); await turn();
  assert.equal(read(61_001), 3);
});

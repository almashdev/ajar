import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tickWithHeal } from './index.ts';

test('the tick reports, runs a rerun once, then heals', async () => {
  const ran: string[] = []; const reports: string[][] = []; let healed = 0;
  const jobs = [{ name: 'a', every: 1, run: async () => { ran.push('a'); } }, { name: 'b', every: 60, run: async () => { ran.push('b'); } }];
  const now = new Date('2026-11-27T10:01:00Z');
  const out = await tickWithHeal(jobs, { report: async (r) => { reports.push(r.map((x) => x.name)); return reports.length === 1 ? ['b'] : []; }, heal: async () => { healed++; } }, now);
  assert.deepEqual(ran, ['a', 'b']);
  assert.deepEqual(reports, [['a'], ['b']]);
  assert.equal(healed, 1);
  assert.equal(out.at(-1)?.name, 'heal');
});

test('a failing engine never stops the tick', async () => {
  const out = await tickWithHeal([{ name: 'a', run: async () => {} }], { report: async () => { throw new TypeError('db down'); }, heal: async () => {} });
  assert.deepEqual(out.map((r) => [r.name, r.ok]), [['a', true], ['heal', false]]);
});

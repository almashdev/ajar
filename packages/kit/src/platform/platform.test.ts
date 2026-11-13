import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSchema } from './schema.ts';
import { health, healthResponse } from './health.ts';
import { due, tick } from './tick.ts';
import { LastGood } from './last-good.ts';

test('schema marker: behind, ahead, unknown, equal', () => {
  assert.equal(checkSchema(10, 10).ok, true); assert.equal((checkSchema(10, 9) as { reason: string }).reason, 'behind'); assert.equal((checkSchema(10, 11) as { reason: string }).reason, 'ahead'); assert.equal((checkSchema(10, null) as { reason: string }).reason, 'unknown');
});
test('health: 503 when a critical check fails or hangs, no error text leaks', async () => {
  const ok = await healthResponse([{ name: 'db', run: async () => true }], '1.2.3'); assert.equal(ok.status, 200);
  const bad = await health([{ name: 'db', run: async () => { throw new Error('password=hunter2 at db.internal'); } }, { name: 'mail', critical: false, run: async () => false }]);
  assert.equal(bad.ok, false); assert.ok(!JSON.stringify(bad).includes('hunter2'));
  const hang = await health([{ name: 'slow', run: () => new Promise(() => {}) }], undefined, 20); assert.equal(hang.ok, false);
  assert.equal((await health([{ name: 'mail', critical: false, run: async () => false }])).ok, true);
});
test('tick: cadence, daily time with offset, weekdays; one failure does not stop the rest', async () => {
  const t = Date.UTC(2026, 10, 12, 13, 5);   // Thursday 08:05 at UTC-5
  assert.equal(due({ every: 5 }, t), true); assert.equal(due({ every: 7 }, t), false); assert.equal(due({ dailyAt: '08:05' }, t, -300), true); assert.equal(due({ dailyAt: '08:05' }, t), false);
  assert.equal(due({ every: 1, weekdays: [1, 2] }, t), false);
  const ran: string[] = [];
  const r = await tick([{ name: 'a', every: 1, run: async () => { throw new TypeError('secret'); } }, { name: 'b', every: 1, run: async () => { ran.push('b'); } }, { name: 'c', dailyAt: '23:00', run: async () => { ran.push('c'); } }], new Date(t));
  assert.deepEqual(r.map((x) => [x.name, x.ok, x.error]), [['a', false, 'TypeError'], ['b', true, undefined]]); assert.deepEqual(ran, ['b']);
});
test('last good: fresh when it works, stale copy when it fails, nothing after the max age', async () => {
  const l = new LastGood<number>(1000);
  assert.deepEqual(await l.get('k', async () => 1, 0), { data: 1, asOf: 0, stale: false });
  assert.deepEqual(await l.get('k', async () => { throw new Error('x'); }, 500), { data: 1, asOf: 0, stale: true });
  assert.equal(await l.get('k', async () => { throw new Error('x'); }, 5000), null);
});

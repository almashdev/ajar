import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crawlerVerdict, tickWithHeal } from './index.ts';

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

test('the crawler line says quiet, well or how many failed', () => {
  const none = { last_minute: null, day: [], days: [], failing: [] };
  assert.match(crawlerVerdict(none), /^No crawler visit/);
  const ok = { ...none, day: [{ engine: 'google' as const, hits: 90, e5xx: 0, down: 0, app: 0, slow: 0, avg_ms: 50 }] };
  assert.equal(crawlerVerdict(ok), '90 crawler visits in the last 24 hours, no server error, none slow.');
  const bad = { ...none, day: [{ engine: 'google' as const, hits: 90, e5xx: 1, down: 1, app: 0, slow: 2, avg_ms: 50 }, { engine: 'bing' as const, hits: 10, e5xx: 2, down: 0, app: 2, slow: 0, avg_ms: 80 }] };
  assert.equal(crawlerVerdict(bad), '100 crawler visits in the last 24 hours: 3 server errors, 2 slow answers (5 seconds or more).');
});

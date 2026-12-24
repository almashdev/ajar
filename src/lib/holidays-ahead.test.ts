import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holidaysAhead } from './holidays-ahead.ts';

test('holidays ahead: the next ones in order, each with a code and a few days around it', () => {
  const h = holidaysAhead(new Date('2026-12-24T20:00:00Z'));
  assert.deepEqual(h.slice(0, 3).map((x) => x.code), ['CHRISTMAS26', 'NEWYEARS27', 'FAMILY27']);
  assert.deepEqual([h[0]!.from, h[0]!.to], ['2026-12-24', '2026-12-27']);
  assert.ok(h.every((x) => /^[A-Z0-9-]{4,24}$/.test(x.code) && x.from <= x.date && x.date < x.to));
});

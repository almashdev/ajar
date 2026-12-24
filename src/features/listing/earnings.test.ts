import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bars, total, type EarnMonth } from './earnings.ts';
const m = (month: number, currency: string, net_cents: number): EarnMonth => ({ month, currency, items: 1, gross_cents: net_cents + 100, commission_cents: 100, tips_cents: 0, net_cents });
test('twelve bars, the best month is full height, another currency is never added in', () => {
  const e = { months: [m(1, 'CAD', 1000), m(3, 'CAD', 4000), m(3, 'USD', 9000)] };
  const b = bars(e, 'CAD');
  assert.equal(b.length, 12); assert.equal(b[2]!.share, 100); assert.equal(b[0]!.share, 25); assert.equal(b[5]!.share, 0);
  assert.equal(total(e, 'CAD', 'net_cents'), 5000); assert.equal(total(e, 'USD', 'net_cents'), 9000);
});
test('an empty year draws no bar and never divides by zero', () => assert.ok(bars({ months: [] }, 'CAD').every((x) => x.share === 0)));

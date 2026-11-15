import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertCents, ratesFromValet } from './fx.ts';

test('valet rates become rates against the base', () => {
  const j = { observations: [{ d: '2026-11-12', FXUSDCAD: { v: '1.40' }, FXEURCAD: { v: '1.50' } }, { d: '2026-11-13', FXUSDCAD: { v: '1.25' } }] };
  assert.deepEqual(ratesFromValet(j, 'CAD', ['CAD', 'USD', 'EUR', 'GBP']), { USD: 0.8, EUR: 0.66666667 });
  assert.deepEqual(ratesFromValet(j, 'USD', ['CAD', 'EUR']), { CAD: 1.25, EUR: 0.83333333 });
  assert.deepEqual(ratesFromValet(null, 'CAD', ['USD']), {});
});
test('amounts convert through the base and stay null without a rate', () => {
  assert.equal(convertCents(1000, 'USD', 'CAD', 'CAD', { USD: 0.8 }), 1250);
  assert.equal(convertCents(1000, 'CAD', 'USD', 'CAD', { USD: 0.8 }), 800);
  assert.equal(convertCents(1000, 'USD', 'EUR', 'CAD', { USD: 0.8, EUR: 0.6 }), 750);
  assert.equal(convertCents(1000, 'USD', 'GBP', 'CAD', { USD: 0.8 }), null);
  assert.equal(convertCents(500, 'EUR', 'EUR', 'CAD', {}), 500);
});

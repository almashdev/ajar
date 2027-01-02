import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasLine, type Has } from './words.ts';
import { startFor } from './quote-words.ts';

const none: Has = { listings: 0, rentals: 0, orders: 0, saved: 0, wallet_cents: 0, ad_cents: 0, currency: 'CAD' };
test('what an account holds reads as a sentence', () => {
  assert.equal(hasLine(none), 'nothing yet');
  assert.equal(hasLine({ ...none, listings: 1 }), '1 listing');
  assert.match(hasLine({ ...none, listings: 2, rentals: 5, wallet_cents: 2000 }), /^2 listings, 5 rentals and \$20(\.00)? of credit$/);
});
test('the quote form opens for a lead only with its id', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  assert.equal(startFor('x', 'Sam'), undefined);
  assert.deepEqual(startFor(id, 'Sam'), { title: 'For Sam', about_kind: 'lead', about_ref: id });
});

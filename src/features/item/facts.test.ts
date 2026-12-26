import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askShopAbout, cancelLines, checksOf, completeness, getItRows, itemFaq, whoLine } from './facts.ts';

test('only the checks that were passed, and only the counts we hold', () => {
  assert.deepEqual(checksOf({ first: 'Sam', since: '2026-01-02' }), []);
  assert.deepEqual(checksOf({ first: 'Sam', since: '2026-01-02', email_checked: true, id_checked: true }), ['ID checked', 'Email confirmed']);
  assert.equal(whoLine({ first: 'Sam', since: '2026-01-02', rentals: 0, listings: 1 }), 'On Ajar since Jan 2, 2026, 1 item');
});
test('delivery only when the lister set it', () => {
  assert.equal(getItRows({ place: 'Toronto', handoff: null, currency: 'CAD' }).length, 1);
  assert.match(getItRows({ place: 'Toronto', handoff: { delivery: { km: 15, base_cents: 1000, km_cents: 100 }, shipping: null }, currency: 'CAD' })[1]![1], /Within 15 km, from \$10 plus \$1 a km/);
});
test('the answers follow the listing', () => {
  const f = { title: 'Drill', place: 'Toronto', nights: false, minDays: 2, deposit: null, instant: false, delivers: false, ships: false, hourly: false };
  const a = itemFaq(f).map((x) => x.a).join(' ');
  assert.match(a, /2 days/); assert.match(a, /no deposit hold/); assert.match(a, /pick it up in Toronto/);
  assert.match(itemFaq({ ...f, nights: true, deposit: '$200' }).map((x) => x.q + x.a).join(' '), /shortest stay.*2 nights/);
  assert.match(cancelLines(48, 50).join(' '), /48 hours.*50 percent/);
});
test('what a shop did not say stands in one line', () => { assert.match(askShopAbout({ price: false }), /^We check these for you: the price, free dates/); assert.doesNotMatch(askShopAbout({ price: true }), /price/); });
test('the meter counts and names what is missing', () => {
  const none = { photos: 0, description: '', included: '', rules: '', price_week: false, price_day: false, attributes: 0, attributes_of: 3, delivers: false, condition: false, title: '' };
  assert.equal(completeness(none).done, 0);
  const full = completeness({ photos: 5, description: 'x'.repeat(130), included: 'Case', rules: 'Clean', price_week: true, price_day: true, attributes: 2, attributes_of: 3, delivers: true, condition: true, title: 'Cordless drill kit' });
  assert.equal(full.done, full.of); assert.deepEqual(full.next, []);
});

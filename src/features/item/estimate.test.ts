import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimate } from './estimate.ts';

const none = { day: null, weekend: null, week: null, flat: null };
test('an estimate uses only what the shop published', () => {
  assert.equal(estimate(none, '2027-01-04', '2027-01-05'), null);
  assert.equal(estimate({ ...none, flat: 9000 }, '2027-01-04', '2027-01-05'), null, 'a price with no period is not multiplied');
  assert.deepEqual(estimate({ ...none, day: 4500 }, '2027-01-04', '2027-01-05'), { cents: 9000, how: '2 days at the day price' });
  assert.deepEqual(estimate({ ...none, day: 4500, weekend: 7000 }, '2027-01-09', '2027-01-10'), { cents: 7000, how: 'the weekend price' });
  assert.equal(estimate({ ...none, weekend: 7000 }, '2027-01-04', '2027-01-05'), null, 'a weekend price says nothing about a Monday');
});
test('the cheapest way of the shop\u2019s own prices', () => {
  const r = { ...none, day: 5000, week: 15000 };
  assert.deepEqual(estimate(r, '2027-01-04', '2027-01-08'), { cents: 15000, how: 'the week price' });
  assert.deepEqual(estimate(r, '2027-01-04', '2027-01-12'), { cents: 25000, how: '1 week and 2 days' });
  assert.deepEqual(estimate(r, '2027-01-04', '2027-01-17'), { cents: 30000, how: '2 weeks at the week price' });
});

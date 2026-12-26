import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rates, SENT, awayText } from './words.ts';

const none = { day: null, weekend: null, week: null, flat: null };
test('the price is the shop\u2019s own, for the shortest time, or "Price on request"', () => {
  assert.deepEqual(rates({ ...none, day: 4500, week: 15000 }), { main: ['$45', 'a day'], others: ['$150 a week'] });
  assert.deepEqual(rates(none), { main: ['Price on request', ''], others: [] });
});
test('after sending there is one short line, and no word about how it is handled (REQ-052)', () => {
  assert.deepEqual(SENT, ['Request sent', 'We will email you to confirm your price and dates.']);
});
test('how far: from the visitor or their town, and not inside it', () => {
  assert.equal(awayText(12.4, { name: 'Mississauga', me: false }, 'Toronto'), ', 12 km from Mississauga');
  assert.equal(awayText(4, { name: 'Toronto', me: false }, 'Toronto'), ''); assert.equal(awayText(4, { name: 'Toronto', me: true }, 'Toronto'), ', 4 km from you'); assert.equal(awayText(null, { name: 'Toronto', me: true }, 'Ajax'), '');
});

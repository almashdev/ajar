import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASK, rates, readOn, sentWords, awayText } from './words.ts';

const none = { day: null, weekend: null, week: null, flat: null };
test('the price is the shop\u2019s own, for the shortest time, or "Ask for price"', () => {
  assert.deepEqual(rates({ ...none, day: 4500, week: 15000 }), { main: ['$45', 'a day'], others: ['$150 a week'] });
  assert.deepEqual(rates(none), { main: ['Ask for price', ''], others: [] });
  assert.match(readOn({ ...none, flat: 900, read_at: '2026-12-24T15:00:00Z' }, 'Sample Tents'), /Dec 24, 2026/);
  assert.match(readOn({ ...none, read_at: '2026-12-24T15:00:00Z' }, 'Sample Tents'), /names no price/);
});
test('a shop that has not joined is never said to have the request', () => {
  const said = [...sentWords({ joined: false, business: 'Sample Tents', chase: true }), ASK.closed('Sample Tents'), ASK.teamNote('Sample Tents')].join(' ');
  assert.match(said, /our team contacts Sample Tents/i); assert.doesNotMatch(said, /we asked|we sent|has your request on|Sample Tents (has|answers)|you asked/i);
  assert.match(sentWords({ joined: true, business: 'Sample Tents', chase: false })[0], /Sample Tents has your request/);
});
test('how far: from the visitor or their town, and not inside it', () => {
  assert.equal(awayText(12.4, { name: 'Mississauga', me: false }, 'Toronto'), ', 12 km from Mississauga');
  assert.equal(awayText(4, { name: 'Toronto', me: false }, 'Toronto'), ''); assert.equal(awayText(4, { name: 'Toronto', me: true }, 'Toronto'), ', 4 km from you'); assert.equal(awayText(null, { name: 'Toronto', me: true }, 'Ajax'), '');
});

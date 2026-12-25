import { test } from 'node:test';
import assert from 'node:assert/strict';
import { money, dayRange, endSentence, sayPhone, toE164, plural, count, dayWord, perDay, rentalsOf } from './format.ts';

test('money shows whole dollars without cents and cents when there are some', () => {
  assert.equal(money(2500), '$25'); assert.equal(money(2550), '$25.50'); assert.equal(money(null), '');
});
test('a day range reads in plain words', () => { assert.equal(dayRange('2026-11-14', '2026-11-16'), 'Nov 14, 2026 to Nov 16, 2026'); assert.equal(dayRange('2026-11-14', '2026-11-14'), 'Nov 14, 2026'); });
test('phone numbers become E.164 or nothing', () => {
  assert.equal(toE164('(416) 555-0101'), '+14165550101'); assert.equal(toE164('+44 20 7946 0958'), '+442079460958'); assert.equal(toE164('12345'), null); assert.equal(toE164(''), null);
  assert.equal(sayPhone('+14165550101'), '1 416 555 0101'); assert.equal(sayPhone('+442079460958'), '+442079460958');
});
test('plural', () => { assert.equal(plural(1, 'day'), '1 day'); assert.equal(plural(3, 'day'), '3 days'); assert.equal(plural(16000, 'item'), '16,000 items'); assert.equal(count(3094), '3,094'); });
test('a stay is priced a night and is not called a rental', () => { assert.equal(dayWord('stays'), 'night'); assert.equal(dayWord('tools'), 'day'); assert.equal(dayWord(null), 'day'); assert.equal(perDay(8000, 'stays'), '$80 a night'); assert.equal(perDay(2500, 'tools'), '$25 a day'); assert.equal(rentalsOf({ id: 'stays', name: 'Small stays' }), 'Small stays'); assert.equal(rentalsOf({ id: 'sports', name: 'Sports' }), 'Sports rentals'); });
test('a sentence that ends on a time gets one full stop, not two', () => {
  assert.equal(endSentence('It waits until Nov 15, 7:13 a.m.'), 'It waits until Nov 15, 7:13 a.m.');
  assert.equal(endSentence('Saved on Nov 15'), 'Saved on Nov 15.');
});

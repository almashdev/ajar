import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slotDays } from './call-slots.ts';

test('open times are grouped by the day in Toronto, also over the change of the clock', () => {
  const d = slotDays(['2027-03-12T14:00:00+00:00', '2027-03-12T21:40:00+00:00', '2027-03-15T13:00:00+00:00']);
  assert.deepEqual(d.map((x) => [x.day, x.times.map((t) => t.label)]), [['Friday, March 12', ['9:00 a.m.', '4:40 p.m.']], ['Monday, March 15', ['9:00 a.m.']]]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, dayState, monthDays, monthLines, pick, type Calendar } from './calendar.ts';

const cal: Calendar = { until: '2027-06-25', booked: [{ from: '2027-01-03', to: '2027-01-09' }, { from: '2027-01-30', to: '2027-02-02' }], closed: [{ from: '2027-01-17', to: '2027-01-17' }] }, today = '2026-12-25';
test('months and their days', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01'); assert.equal(addMonths('2027-01', -1), '2026-12');
  const feb = monthDays('2027-02'); assert.equal(feb.length, 1 + 28); assert.equal(feb[1], '2027-02-01');
});
test('what a day is', () => {
  assert.equal(dayState('2026-12-24', cal, today), 'past'); assert.equal(dayState('2027-01-05', cal, today), 'booked'); assert.equal(dayState('2027-01-17', cal, today), 'closed');
  assert.equal(dayState('2027-01-10', cal, today), 'free'); assert.equal(dayState('2027-01-10', cal, today, '2027-01-20'), 'past'); assert.equal(dayState('2027-07-01', cal, today), 'past');
});
test('two presses choose days, never over a taken day, and never shorter than the shortest rental', () => {
  assert.deepEqual(pick('2027-01-10', { start: '', end: '' }, cal, 1), { start: '2027-01-10', end: '' });
  assert.deepEqual(pick('2027-01-12', { start: '2027-01-10', end: '' }, cal, 1), { start: '2027-01-10', end: '2027-01-12' });
  assert.deepEqual(pick('2027-01-10', { start: '2027-01-10', end: '' }, cal, 3), { start: '2027-01-10', end: '2027-01-12' });
  assert.deepEqual(pick('2027-01-11', { start: '2026-12-30', end: '' }, cal, 1), { start: '2027-01-11', end: '' }, 'a taken week between them starts again');
  assert.equal(pick('2027-01-05', { start: '', end: '' }, cal, 1), null);
  assert.equal(pick('2027-01-17', { start: '2027-01-15', end: '' }, cal, 1), null, 'no return on a closed day');
  assert.equal(pick('2027-01-17', { start: '', end: '' }, cal, 1), null, 'no pickup either');
});
test('the calendar in words', () => {
  assert.deepEqual(monthLines(cal, today), [['December 2026', 'Available'], ['January 2027', 'Taken Jan 3 to 9, Jan 30 to 31'], ['February 2027', 'Taken Feb 1 to 2']]);
});

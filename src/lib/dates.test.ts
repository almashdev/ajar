import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayMonth, longDate, longWhen, shortDate, shortWhen, todayIso, torontoOffsetMinutes, pickupPassed, torontoTime } from './dates.ts';

test('dates are written in Toronto time with our own words', () => {
  assert.equal(longDate('2026-11-14'), 'November 14, 2026');
  assert.equal(dayMonth('2026-09-03T15:00:00Z'), 'September 3');
  assert.equal(shortWhen('2026-11-14T20:05:00Z'), 'Nov 14, 3:05 p.m.');
  assert.equal(longWhen('2026-11-14T05:00:00Z'), 'November 14, 12:00 a.m.');
  assert.equal(shortWhen(null), '');
  assert.equal(longDate('not a date'), '');
  assert.equal(shortDate('2026-11-14'), 'Nov 14, 2026');
  assert.equal(todayIso(new Date('2026-11-15T03:00:00Z')), '2026-11-14');
  assert.ok(!/[\u202f\u00a0]/.test(shortWhen('2026-11-14T20:05:00Z')));
});

test('a Toronto time picked in a form becomes the right instant in winter and in summer', async () => {
  const { torontoLocalToIso } = await import('./dates.ts');
  assert.equal(torontoLocalToIso('2026-01-15T10:00'), '2026-01-15T15:00:00.000Z');
  assert.equal(torontoLocalToIso('2026-07-15T10:00'), '2026-07-15T14:00:00.000Z');
  assert.equal(torontoLocalToIso('tomorrow'), null);
});

test('the distance to UTC follows summer time', () => {
  assert.equal(torontoOffsetMinutes(new Date('2026-07-01T12:00:00Z')), -240);
  assert.equal(torontoOffsetMinutes(new Date('2026-12-24T12:00:00Z')), -300);
  assert.equal(torontoOffsetMinutes(new Date('2026-03-08T06:59:00Z')), -300);
  assert.equal(torontoOffsetMinutes(new Date('2026-03-08T07:01:00Z')), -240);
});
test('a pickup time that has passed', () => {
  const now = new Date('2026-12-26T19:15:00Z'); // 2:15 p.m. on a Saturday in Toronto
  assert.equal(torontoTime(now), '14:15');
  assert.ok(pickupPassed('2026-12-26', '10:00', now)); assert.ok(!pickupPassed('2026-12-26', '14:30', now)); assert.ok(!pickupPassed('2026-12-27', '10:00', now)); assert.ok(!pickupPassed('2026-12-26', '', now));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFeed, parseFeed } from './ical.ts';

test('a feed round-trips its busy days', () => {
  const f = buildFeed('Bike; blue', [{ uid: 'r1', start: '2026-12-01', end: '2026-12-03', summary: 'Booked, on Ajar' }], new Date('2026-11-15T00:00:00Z'));
  assert.match(f, /DTEND;VALUE=DATE:20261204/);
  assert.match(f, /X-WR-CALNAME:Bike\\\; blue/);
  assert.deepEqual(parseFeed(f), [{ uid: 'r1@ajar.rent', start: '2026-12-01', end: '2026-12-03', summary: 'Booked, on Ajar' }]);
});
test('timed, folded, cancelled and free events', () => {
  const f = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:a', 'DTSTART:20261205T150000Z', 'DTEND:20261205T170000Z', 'SUMMARY:Reser', ' ved', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:b', 'DTSTART;VALUE=DATE:20261210', 'DTEND;VALUE=DATE:20261211', 'STATUS:CANCELLED', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:c', 'DTSTART;VALUE=DATE:20261212', 'TRANSP:TRANSPARENT', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  assert.deepEqual(parseFeed(f), [{ uid: 'a', start: '2026-12-05', end: '2026-12-05', summary: 'Reserved' }]);
});
test('an all-day event without an end is one day', () => {
  assert.deepEqual(parseFeed('BEGIN:VEVENT\nUID:x\nDTSTART;VALUE=DATE:20270101\nEND:VEVENT\n'), [{ uid: 'x', start: '2027-01-01', end: '2027-01-01', summary: 'Busy' }]);
});

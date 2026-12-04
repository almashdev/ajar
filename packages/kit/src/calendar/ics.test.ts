import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, checkEvent, icsAttachment, icsEscape, icsFold, icsLocal, nextWeekly, torontoTime, type IcsEvent } from './ics.ts';

const base: IcsEvent = {
  method: 'REQUEST', uid: 'meeting-1@almash.ca', sequence: 0,
  start: new Date('2026-11-30T15:00:00Z'), end: new Date('2026-11-30T15:30:00Z'), weekly: 'MO',
  summary: 'Weekly staff meeting', description: 'Join from the hub, line one\nline two', location: 'https://hub.almash.ca/meeting/live',
  organizer: { name: 'Almash', email: 'team@almash.ca' }, attendee: { name: 'Sam Example', email: 'sam@example.test' }, stamp: new Date('2026-11-24T00:00:00Z')
};

test('an invite is a weekly REQUEST in Toronto time with its zone, organizer and attendee', () => {
  const s = buildIcs(base);
  assert.match(s, /^BEGIN:VCALENDAR\r\n/);
  assert.match(s, /METHOD:REQUEST\r\n/);
  assert.match(s, /BEGIN:VTIMEZONE\r\nTZID:America\/Toronto/);
  assert.match(s, /DTSTART;TZID=America\/Toronto:20261130T100000\r\n/);
  assert.match(s, /RRULE:FREQ=WEEKLY;BYDAY=MO\r\n/);
  assert.match(s, /ATTENDEE;CN="Sam Example";ROLE=REQ-PARTICIPANT/);
  assert.match(s, /DESCRIPTION:Join from the hub\\, line one\\nline two/);
  assert.match(s, /URL:https:\/\/hub.almash.ca\/meeting\/live/);
  assert.match(s, /BEGIN:VALARM/);
  assert.ok(s.endsWith('END:VCALENDAR\r\n'));
});

test('a cancel of one meeting names it and has no alarm', () => {
  const s = buildIcs({ ...base, method: 'CANCEL', sequence: 2, recurrenceId: new Date('2026-12-07T15:00:00Z') });
  assert.match(s, /RECURRENCE-ID;TZID=America\/Toronto:20261207T100000/);
  assert.match(s, /STATUS:CANCELLED/);
  assert.doesNotMatch(s, /VALARM|RRULE:FREQ=WEEKLY/);
});

test('a download has no attendee', () => {
  assert.doesNotMatch(buildIcs({ ...base, method: 'PUBLISH', attendee: undefined }), /ATTENDEE/);
});

test('bad events are refused in plain words', () => {
  assert.ok(checkEvent({ ...base, end: base.start }).includes('the end comes after the start'));
  assert.ok(checkEvent({ ...base, attendee: undefined }).length === 1);
  assert.throws(() => buildIcs({ ...base, uid: 'x' }));
  assert.ok(checkEvent({ ...base, recurrenceId: base.start }).length === 1);
});

test('escape and fold', () => {
  assert.equal(icsEscape('a;b,c\\d\ne'), 'a\\;b\\,c\\\\d\\ne');
  const long = `SUMMARY:${'é'.repeat(60)}`;
  const folded = icsFold(long);
  for (const line of folded.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75);
  assert.equal(folded.replace(/\r\n /g, ''), long);
});

test('Toronto times across daylight saving', () => {
  assert.equal(icsLocal(new Date('2026-07-06T14:00:00Z')), '20260706T100000');
  assert.equal(torontoTime(2026, 7, 6, 10, 0).toISOString(), '2026-07-06T14:00:00.000Z');
  assert.equal(torontoTime(2026, 12, 7, 10, 0).toISOString(), '2026-12-07T15:00:00.000Z');
  const n = nextWeekly(1, '10:00', new Date('2026-11-24T12:00:00Z'));
  assert.equal(n.toISOString(), '2026-11-30T15:00:00.000Z');
  assert.equal(nextWeekly(2, '10:00', new Date('2026-11-24T14:00:00Z')).toISOString(), '2026-11-24T15:00:00.000Z');
  assert.throws(() => nextWeekly(0, '10:00'));
});

test('the attachment is text/calendar with the method', () => {
  const a = icsAttachment(base);
  assert.equal(a.content_type, 'text/calendar; method=REQUEST; charset=UTF-8');
  assert.match(Buffer.from(a.content, 'base64').toString('utf8'), /UID:meeting-1@almash.ca/);
});

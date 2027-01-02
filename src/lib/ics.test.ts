import test from 'node:test';
import assert from 'node:assert/strict';
import { ics, rentalInvite, type RentalInvite } from './ics.ts';

const days: RentalInvite = { method: 'REQUEST', uid: 'r1-renter@ajar.rent', sequence: 0, start: '2027-03-12', end: '2027-03-14', all_day: true, summary: 'Rental: Tent, large', number: 'AJ-1', back_by: 'the end of Mar 14, 2027', url: 'https://ajar.rent/account/requests/r1' };
const read = (i: RentalInvite) => { const a = rentalInvite(i, 'Ajar <hello@example.test>', 'ray@example.test'); return { a, s: Buffer.from(a.content, 'base64').toString('utf8').replace(/\r\n /g, '') }; };

test('a rental of days is one event of whole days, the last day included, also over the clock change', () => {
  const { a, s } = read(days);
  assert.match(s, /\r\nDTSTART;VALUE=DATE:20270312\r\nDTEND;VALUE=DATE:20270315\r\n/);
  assert.match(s, /TRANSP:TRANSPARENT/); assert.match(s, /TRIGGER:-PT15H/);
  assert.match(s, /SUMMARY:Rental: Tent\\, large/); assert.match(s, /Back by the end of Mar 14\\, 2027\. Agree/);
  assert.match(s, /ORGANIZER;CN=Ajar:mailto:hello@example\.test/);
  assert.match(s, /PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:ray@example\.test/); assert.doesNotMatch(s, /RSVP=TRUE|DTSTART;TZID/);
  assert.equal(a.content_type, 'text/calendar; method=REQUEST; charset=UTF-8');
});
test('a rental of hours keeps its hours, in Toronto time', () => {
  const { s } = read({ ...days, all_day: false, start: '2027-07-10T14:00:00Z', end: '2027-07-10T18:00:00Z' });
  assert.match(s, /DTSTART;TZID=America\/Toronto:20270710T100000\r\nDTEND;TZID=America\/Toronto:20270710T140000/); assert.match(s, /TRANSP:OPAQUE/);
});
test('a cancellation has the same UID, a higher number and no reminder', () => {
  const { a, s } = read({ ...days, method: 'CANCEL', sequence: 2, back_by: null });
  assert.match(s, /METHOD:CANCEL/); assert.match(s, /UID:r1-renter@ajar\.rent\r\nSEQUENCE:2/); assert.match(s, /STATUS:CANCELLED/); assert.doesNotMatch(s, /VALARM/);
  assert.equal(a.filename, 'cancelled.ics');
});
test('a meeting of hours works through the same helper', () => {
  assert.match(ics({ method: 'REQUEST', uid: 'm1@ajar.rent', sequence: 0, start: new Date('2027-01-05T15:00:00Z'), end: new Date('2027-01-05T15:20:00Z'), summary: 'A call', organizer: { name: 'Ajar', email: 'a@example.test' }, attendee: { email: 'b@example.test' } }), /DTSTART;TZID=America\/Toronto:20270105T100000/);
});

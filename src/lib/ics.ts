// Calendar invites by email, for the whole site: the kit builds the file, this adds what it lacks (an event of whole days) and how
// Ajar sends one. The invite says it is already accepted and asks for no answer: an answer would arrive at our desk as an email.
import { buildIcs, icsFold, type IcsEvent, type IcsMethod } from '@almash/kit/calendar';
export type IcsInput = IcsEvent & { /** whole days: only the day of start and end counts, the end day included */ allDay?: boolean };
export type Attachment = { filename: string; content: string; content_type: string };

const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
export function ics(e: IcsInput): string {
  const next = new Date(e.end.getTime() + 86_400_000);
  // read with its long lines whole, and folded again at the end
  let out = buildIcs({ ...e, end: e.allDay ? next : e.end, prodId: e.prodId ?? '-//Ajar//Invites//EN' }).replace(/\r\n /g, '').replace(';PARTSTAT=NEEDS-ACTION;RSVP=TRUE', ';PARTSTAT=ACCEPTED;RSVP=FALSE');
  // whole days: dates in place of hours, the time itself stays open in the calendar, and the reminder comes at 9:00 the day before
  if (e.allDay) out = out.replace(/^DTSTART;TZID=.*$/m, `DTSTART;VALUE=DATE:${ymd(e.start)}`).replace(/^DTEND;TZID=.*$/m, `DTEND;VALUE=DATE:${ymd(next)}`)
    .replace('TRANSP:OPAQUE', 'TRANSP:TRANSPARENT').replace('TRIGGER:-PT15M', 'TRIGGER:-PT15H');
  return out.split('\r\n').map(icsFold).join('\r\n');
}
export const icsFile = (e: IcsInput): Attachment => ({ filename: e.method === 'CANCEL' ? 'cancelled.ics' : 'invite.ics', content: Buffer.from(ics(e), 'utf8').toString('base64'), content_type: `text/calendar; method=${e.method}; charset=UTF-8` });

/** What the database writes beside a rental email (app.rental_invite, 0292). */
export interface RentalInvite { method: IcsMethod; uid: string; sequence: number; start: string; end: string; all_day: boolean; summary: string; number: string; back_by: string | null; url: string | null }
/** `from` is the sender as in the email: Name <address>. */
export function rentalInvite(i: RentalInvite, from: string, to: string): Attachment {
  const m = /^(.*?)\s*<([^>]+)>$/.exec(from);
  const words = i.method === 'CANCEL' ? `Rental ${i.number} is cancelled.` : `Rental ${i.number}.${i.back_by ? ` Back by ${i.back_by.replace(/\.$/, '')}.` : ''} Agree the time in the rental messages.`;
  return icsFile({ method: i.method, uid: i.uid, sequence: i.sequence, allDay: i.all_day, start: new Date(i.all_day ? `${i.start}T12:00:00Z` : i.start), end: new Date(i.all_day ? `${i.end}T12:00:00Z` : i.end),
    summary: i.summary, description: i.url ? `${words}\n${i.url}` : words, organizer: { name: m?.[1] || 'Ajar', email: m?.[2] ?? from }, attendee: { email: to } });
}

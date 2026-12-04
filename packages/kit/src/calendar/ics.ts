// Calendar invites by email (reference platform release 50, migration 5000): one event as an iCalendar file (RFC 5545).
// METHOD:REQUEST is an invite or its update (same UID, a higher SEQUENCE), CANCEL withdraws the event (or one meeting of
// a weekly series with recurrenceId), PUBLISH is a plain "Add to calendar" download with no attendee. Times are written
// in Toronto time with its VTIMEZONE, so a weekly meeting stays at the same local hour across daylight saving. Pure:
// the server, the SQL sweep's sender and the unit tests share it.

export type IcsMethod = 'REQUEST' | 'CANCEL' | 'PUBLISH';
export const ICS_DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type IcsDay = (typeof ICS_DAYS)[number];

export interface IcsEvent {
  method: IcsMethod;
  uid: string;
  sequence: number;
  start: Date;
  end: Date;
  /** A weekly series on this day (the start is its first meeting). */
  weekly?: IcsDay;
  /** Meetings of the series that do not happen (cancelled one by one). */
  exdates?: Date[];
  /** With CANCEL: only this meeting of the series. */
  recurrenceId?: Date;
  summary: string;
  description?: string;
  /** The in-site call page (an https link) or a place. */
  location?: string;
  organizer: { name: string; email: string };
  attendee?: { name?: string; email: string };
  /** When the file is made (DTSTAMP); now by default. */
  stamp?: Date;
  prodId?: string;
}

export const TZID = 'America/Toronto';

/** Text as iCalendar escapes it (backslash, semicolon, comma, line breaks). */
export function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r/g, '').replace(/\n/g, '\\n');
}

/** A content line folded at 74 octets of UTF-8 (continuation lines start with one space), never inside a character. */
export function icsFold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > 74) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const pad = (n: number) => String(n).padStart(2, '0');
/** A UTC time as 20261124T150000Z. */
export function icsUtc(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}
/** A time as Toronto's wall clock, 20261124T100000 (written with TZID=America/Toronto). */
export function icsLocal(d: Date): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZID, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}${parts.month}${parts.day}T${parts.hour}${parts.minute}${parts.second}`;
}

/** Toronto's rules: EDT from the second Sunday of March, EST from the first Sunday of November. */
export const VTIMEZONE = ['BEGIN:VTIMEZONE', `TZID:${TZID}`, `X-LIC-LOCATION:${TZID}`,
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'TZNAME:EDT', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'TZNAME:EST', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD',
  'END:VTIMEZONE'];

const EMAIL = /^[^@\s"<>]+@[^@\s"<>]+\.[^@\s"<>]+$/;

/** Problems with an event, in plain words (none: it can be built). */
export function checkEvent(e: IcsEvent): string[] {
  const p: string[] = [];
  if (!/^[A-Za-z0-9@._-]{5,200}$/.test(e.uid)) p.push('the UID is 5 to 200 letters, digits, @ . _ or -');
  if (!Number.isInteger(e.sequence) || e.sequence < 0) p.push('the sequence is a whole number from 0');
  if (!(e.end.getTime() > e.start.getTime())) p.push('the end comes after the start');
  if (!e.summary.trim()) p.push('the event needs a title');
  if (!EMAIL.test(e.organizer.email)) p.push('the organizer needs an email address');
  if (e.method !== 'PUBLISH' && (!e.attendee || !EMAIL.test(e.attendee.email))) p.push('an invite or a cancellation names its attendee');
  if (e.recurrenceId && e.method !== 'CANCEL') p.push('one meeting of a series is only ever cancelled');
  if (e.weekly && !ICS_DAYS.includes(e.weekly)) p.push('the weekly day is MO to SU');
  return p;
}

/** The .ics text of one event (CRLF line ends, folded lines). Throws on an event checkEvent refuses. */
export function buildIcs(e: IcsEvent): string {
  const bad = checkEvent(e);
  if (bad.length) throw new Error(`calendar invite: ${bad.join('; ')}`);
  const cancel = e.method === 'CANCEL';
  const l: string[] = ['BEGIN:VCALENDAR', `PRODID:${e.prodId ?? '-//Almash//Calls//EN'}`, 'VERSION:2.0', 'CALSCALE:GREGORIAN', `METHOD:${e.method}`, ...VTIMEZONE,
    'BEGIN:VEVENT', `UID:${e.uid}`, `SEQUENCE:${e.sequence}`, `DTSTAMP:${icsUtc(e.stamp ?? new Date())}`];
  if (e.recurrenceId) {
    const len = e.end.getTime() - e.start.getTime();
    l.push(`RECURRENCE-ID;TZID=${TZID}:${icsLocal(e.recurrenceId)}`, `DTSTART;TZID=${TZID}:${icsLocal(e.recurrenceId)}`, `DTEND;TZID=${TZID}:${icsLocal(new Date(e.recurrenceId.getTime() + len))}`);
  } else {
    l.push(`DTSTART;TZID=${TZID}:${icsLocal(e.start)}`, `DTEND;TZID=${TZID}:${icsLocal(e.end)}`);
    if (e.weekly) l.push(`RRULE:FREQ=WEEKLY;BYDAY=${e.weekly}`);
    if (!cancel && e.exdates?.length) l.push(`EXDATE;TZID=${TZID}:${[...e.exdates].sort((a, b) => a.getTime() - b.getTime()).map(icsLocal).join(',')}`);
  }
  l.push(icsFold(`SUMMARY:${icsEscape(e.summary)}`));
  if (e.description?.trim()) l.push(icsFold(`DESCRIPTION:${icsEscape(e.description)}`));
  if (e.location?.trim()) {
    l.push(icsFold(`LOCATION:${icsEscape(e.location)}`));
    if (/^https:\/\/\S+$/.test(e.location)) l.push(icsFold(`URL:${e.location}`));
  }
  l.push(icsFold(`ORGANIZER;CN=${e.organizer.name.replace(/[";:,]/g, '')}:mailto:${e.organizer.email}`));
  if (e.method !== 'PUBLISH' && e.attendee) {
    const cn = (e.attendee.name?.trim() || e.attendee.email).replace(/"/g, '');
    l.push(icsFold(`ATTENDEE;CN="${cn}";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${e.attendee.email}`));
  }
  l.push(`STATUS:${cancel ? 'CANCELLED' : 'CONFIRMED'}`, 'TRANSP:OPAQUE');
  if (!cancel) l.push('BEGIN:VALARM', 'ACTION:DISPLAY', icsFold(`DESCRIPTION:${icsEscape(e.summary)}`), 'TRIGGER:-PT15M', 'END:VALARM');
  l.push('END:VEVENT', 'END:VCALENDAR');
  return `${l.join('\r\n')}\r\n`;
}

/** The email attachment of an .ics (kit email/ses attachments take base64 content). */
export function icsAttachment(e: IcsEvent, filename = 'invite.ics'): { filename: string; content: string; content_type: string } {
  const bytes = new TextEncoder().encode(buildIcs(e));
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return { filename, content: btoa(s), content_type: `text/calendar; method=${e.method}; charset=UTF-8` };
}

/** The next meeting of a weekly series at a Toronto wall time ("10:00") on an ISO weekday (1 Monday .. 7 Sunday), at or
 *  after `from`. Daylight saving is followed: 10:00 stays 10:00 local. */
export function nextWeekly(isoDow: number, hhmm: string, from: Date = new Date()): Date {
  if (!Number.isInteger(isoDow) || isoDow < 1 || isoDow > 7 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) throw new Error('weekly: a weekday 1 to 7 and a time HH:MM');
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  for (let i = 0; i <= 7; i++) {
    const day = new Date(from.getTime() + i * 86_400_000);
    const local = icsLocal(day);
    const y = Number(local.slice(0, 4)), mo = Number(local.slice(4, 6)), d = Number(local.slice(6, 8));
    const at = torontoTime(y, mo, d, h, m);
    const dow = ((new Date(Date.UTC(y, mo - 1, d)).getUTCDay() + 6) % 7) + 1;
    if (dow === isoDow && at.getTime() >= from.getTime()) return at;
  }
  return torontoTime(1970, 1, 1, h, m); // unreachable: a week always has the day
}

/** The instant of a Toronto wall time. */
export function torontoTime(y: number, mo: number, d: number, h: number, m: number): Date {
  const guess = Date.UTC(y, mo - 1, d, h, m);
  for (const off of [4, 5]) {
    const t = new Date(guess + off * 3_600_000);
    if (icsLocal(t) === `${y}${pad(mo)}${pad(d)}T${pad(h)}${pad(m)}00`) return t;
  }
  return new Date(guess + 5 * 3_600_000);
}

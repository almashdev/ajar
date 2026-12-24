// iCal for listing calendars (rows 66 and 68): build a feed of busy days and read busy days out of another site's feed.
// Only what a calendar sync needs: all-day and timed events, folded lines, escaped text. No recurrence rules.
export interface Busy { uid: string; start: string; end: string; summary: string }
const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/[;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const ymd = (d: string) => d.replace(/-/g, '');
const plusDay = (d: string) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
const fold = (line: string) => { const out: string[] = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ` ${s.slice(74)}`; } out.push(s); return out.join('\r\n'); };

/** A feed of busy days: each entry covers start to end inclusive (dates as YYYY-MM-DD). */
export function buildFeed(name: string, rows: Busy[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ajar//Listing calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`];
  for (const r of rows) lines.push('BEGIN:VEVENT', `UID:${r.uid}@ajar.rent`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(r.start)}`, `DTEND;VALUE=DATE:${ymd(plusDay(r.end))}`, `SUMMARY:${esc(r.summary)}`, 'TRANSP:OPAQUE', 'END:VEVENT');
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

const dateOf = (v: string, tzLocal: boolean): string | null => {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(v.trim());
  if (!m) return null;
  if (!m[4] || tzLocal || !m[7]) return `${m[1]}-${m[2]}-${m[3]}`;
  // a UTC time: the day in Toronto
  const n = m.slice(1, 7).map((x) => Number(x ?? 0));
  const d = new Date(Date.UTC(n[0]!, n[1]! - 1, n[2]!, n[3]!, n[4]!, n[5]!));
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};
const minusDay = (d: string) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };

// an event may give its length instead of its end: the end, in the same form as the start
const endOf = (start: string, length: string): string | undefined => {
  const m = /^\+?P(?:(\d{1,3})W)?(?:(\d{1,4})D)?(?:T(?:(\d{1,4})H)?(?:(\d{1,5})M)?(?:(\d{1,6})S)?)?$/.exec(length.trim()), d = /^(\d{4})(\d{2})(\d{2})(T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(start.trim());
  if (!m || !d) return undefined;
  const n = (x?: string) => Number(x ?? 0);
  const t = new Date(Date.UTC(n(d[1]), n(d[2]) - 1, n(d[3]) + n(m[1]) * 7 + n(m[2]), n(d[5]) + n(m[3]), n(d[6]) + n(m[4]), n(d[7]) + n(m[5]))).toISOString().replace(/[-:]/g, '');
  return d[4] ? `${t.slice(0, 15)}${d[8]}` : t.slice(0, 8);
};

/** Busy days in another calendar's feed, start to end inclusive. Cancelled and free (TRANSP:TRANSPARENT) events are
 *  skipped, and with `from` the events that ended before that day, so a long history never crowds out what is coming. */
export function parseFeed(text: string, from = '', max = 500): Busy[] {
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const out: Busy[] = [];
  let ev: Record<string, string> | null = null;
  for (const raw of lines) {
    if (raw === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (raw === 'END:VEVENT' && ev) {
      const allDay = /VALUE=DATE(?!-)/.test(ev.DTSTART_P ?? '') || /^\d{8}$/.test(ev.DTSTART ?? '');
      const s = ev.DTSTART ? dateOf(ev.DTSTART, false) : null;
      const until = ev.DTEND ?? (ev.DTSTART && ev.DURATION ? endOf(ev.DTSTART, ev.DURATION) : undefined);
      let e = until ? dateOf(until, false) : s;
      if (e && until && (allDay || /T000000$/.test(until))) e = minusDay(e); // the end is not part of the event
      if (s && e && e < s) e = s;
      if (s && e && e >= from && ev.STATUS !== 'CANCELLED' && ev.TRANSP !== 'TRANSPARENT') out.push({ uid: (ev.UID ?? `${s}-${e}`).slice(0, 200), start: s, end: e, summary: (ev.SUMMARY ?? 'Busy').replace(/\\([;,\\])/g, '$1').replace(/\\n/gi, ' ').slice(0, 120) });
      ev = null;
      if (out.length >= max) break;
      continue;
    }
    if (!ev) continue;
    const i = raw.indexOf(':'); if (i < 0) continue;
    const head = raw.slice(0, i), val = raw.slice(i + 1), [first, ...params] = head.split(';'), name = (first ?? '').toUpperCase();
    ev[name] = val;
    if (name === 'DTSTART') ev.DTSTART_P = params.join(';');
  }
  return out;
}

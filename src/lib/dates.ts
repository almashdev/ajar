// One way to write a date on the server and in the browser (from the reference platform's release 46): only Intl's
// numbers in Toronto time, the words are ours. Intl's own words differ between Node and browsers (a narrow no-break
// space before "a.m.", "Sept" or "Sep"), so a page rendered on the server and again in the browser showed two texts and
// React threw a hydration error. No imports: unit tested in Node.
const TZ = 'America/Toronto';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
type Parts = { y: number; m: number; d: number; h: number; min: string };
function parts(iso: string | number | Date): Parts | null {
  const t = typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  const p: Record<string, string> = {};
  for (const x of FMT.formatToParts(t)) p[x.type] = x.value;
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, min: p.minute ?? '00' };
}
const clock = (p: Parts) => `${p.h % 12 === 0 ? 12 : p.h % 12}:${p.min} ${p.h < 12 ? 'a.m.' : 'p.m.'}`;
/** Minutes after midnight as a time: 1080 is "6:00 p.m." */
export const clockWords = (m: number): string => clock({ y: 0, m: 0, d: 0, h: Math.floor(m / 60), min: String(m % 60).padStart(2, '0') });
/** "November 14, 2026" */
export const longDate = (iso: string | number | Date | null | undefined): string => { const p = iso == null ? null : parts(iso); return p ? `${MONTHS[p.m - 1]} ${p.d}, ${p.y}` : ''; };
/** "November 14" */
export const dayMonth = (iso: string | number | Date | null | undefined): string => { const p = iso == null ? null : parts(iso); return p ? `${MONTHS[p.m - 1]} ${p.d}` : ''; };
/** "Nov 14, 3:05 p.m." */
export const shortWhen = (iso: string | number | Date | null | undefined): string => { const p = iso == null ? null : parts(iso); return p ? `${SHORT[p.m - 1]} ${p.d}, ${clock(p)}` : ''; };
/** "November 14, 3:05 p.m." */
export const longWhen = (iso: string | number | Date | null | undefined): string => { const p = iso == null ? null : parts(iso); return p ? `${MONTHS[p.m - 1]} ${p.d}, ${clock(p)}` : ''; };
/** "Nov 14, 2026" */
export const shortDate = (iso: string | number | Date | null | undefined): string => { const p = iso == null ? null : parts(iso); return p ? `${SHORT[p.m - 1]} ${p.d}, ${p.y}` : ''; };
/** "2026-11-14", today in Toronto */
export const todayIso = (now: Date = new Date()): string => { const p = parts(now)!; return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
/** "14:15", the time now in Toronto */
export const torontoTime = (now: Date = new Date()): string => { const p = parts(now)!; return `${String(p.h).padStart(2, '0')}:${p.min}`; };
/** A first day that is today with a pickup time that has gone by. */
export const pickupPassed = (start: string, time: string, now: Date = new Date()): boolean => time !== '' && start === todayIso(now) && time <= torontoTime(now);
/** Minutes between Toronto and UTC at a moment: -300 in winter, -240 in summer. */
export function torontoOffsetMinutes(at: Date = new Date()): number {
  const name = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, timeZoneName: 'longOffset' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}
/** A "YYYY-MM-DDTHH:MM" picked in Toronto time (a datetime-local field) as an ISO instant, summer or winter. */
export function torontoLocalToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const guess = new Date(`${local}:00Z`);
  const name = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', timeZoneName: 'longOffset' }).formatToParts(guess).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT-05:00';
  const off = name === 'GMT' ? '+00:00' : name.replace('GMT', '');
  return new Date(`${local}:00${off}`).toISOString();
}
/** A day and a typed time ("18:00", "9:30") in Toronto as an ISO instant; null when one of them cannot be read. */
export const laterAt = (day: unknown, time: unknown): string | null => { const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(time ?? '').trim()); return m ? torontoLocalToIso(`${String(day ?? '')}T${m[1]!.padStart(2, '0')}:${m[2]}`) : null; };
/** A day that is some days after another one (both yyyy-mm-dd). */
export const inDays = (iso: string, days: number): string => new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

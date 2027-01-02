// The months of an availability calendar and what a day may be used for. Pure: the same on the server, in the browser and in the app.
export interface Range { from: string; to: string }
export interface Calendar { until: string; booked: Range[]; closed: Range[] }
export interface DaysChosen { start: string; end: string }
export type DayState = 'past' | 'booked' | 'closed' | 'free';
export const shift = (iso: string, n: number): string => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const within = (d: string, list: readonly Range[]): boolean => list.some((r) => r.from <= d && d <= r.to);
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** `ym` is "2026-12"; n months on. */
export const addMonths = (ym: string, n: number): string => { const m = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n; return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`; };
export const monthName = (ym: string): string => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** The weeks of a month, Sunday first; null is a day of another month. */
export function monthDays(ym: string): Array<string | null> {
  const first = `${ym}-01`, lead = new Date(`${first}T12:00:00Z`).getUTCDay(), out: Array<string | null> = Array.from({ length: lead }, () => null);
  for (let d = first; d.slice(0, 7) === ym; d = shift(d, 1)) out.push(d);
  return out;
}
export function dayState(d: string, cal: Calendar, today: string, from: string | null = null): DayState {
  if (d < today || d > cal.until || (from !== null && d < from)) return 'past';
  return within(d, cal.booked) ? 'booked' : within(d, cal.closed) ? 'closed' : 'free';
}
/** A press on a day: the first press starts, the second ends; a shorter rental than the shortest grows to it. Null: that press cannot be. */
export function pick(d: string, cur: DaysChosen, cal: Calendar, minDays: number): DaysChosen | null {
  const fits = (a: string, b: string) => b <= cal.until && !cal.booked.some((r) => r.from <= b && r.to >= a);
  const start = cur.start && !cur.end && d >= cur.start && fits(cur.start, d) ? cur.start : null;
  if (start === null) return fits(d, d) && !within(d, cal.closed) ? { start: d, end: '' } : null;
  const least = shift(start, minDays - 1), end = d < least ? least : d;
  return fits(start, end) && !within(end, cal.closed) ? { start, end } : null;
}
const short = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]!.slice(0, 3)} ${Number(iso.slice(8))}`;
export const rangeWords = (r: Range): string => (r.from === r.to ? short(r.from) : r.from.slice(0, 7) === r.to.slice(0, 7) ? `${short(r.from)} to ${Number(r.to.slice(8))}` : `${short(r.from)} to ${short(r.to)}`);
/** The calendar in words, for the app and for a screen reader: one line a month. */
export function monthLines(cal: Calendar, today: string, from: string | null = null, months = 3): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (let i = 0; i < months; i++) {
    const ym = addMonths(today.slice(0, 7), i), days = monthDays(ym).filter((d): d is string => d !== null && d >= today && d <= cal.until);
    if (!days.length) break;
    const taken = days.filter((d) => dayState(d, cal, today, from) === 'booked' || (from !== null && d < from)), rows: Range[] = [];
    for (const d of taken) { const last = rows.at(-1); if (last && shift(last.to, 1) === d) last.to = d; else rows.push({ from: d, to: d }); }
    out.push([monthName(ym), !taken.length ? 'Available' : taken.length === days.length ? 'Taken' : `Taken ${rows.map(rangeWords).join(', ')}`]);
  }
  return out;
}

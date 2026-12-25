import { shift } from './calendar.ts';

// What the published prices of a rental shop come to for some days. Pure, and only ever an estimate: the shop confirms it. Nothing is
// worked out from a price that does not say for how long, or from a period the shop does not name.
export interface ShopRates { day: number | null; weekend: number | null; week: number | null; flat: number | null }
export interface Estimate { cents: number; how: string }
const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const n = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`;
export function estimate(r: ShopRates, start: string, end: string): Estimate | null {
  if (!start || !end || end < start) return null;
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1, all: Estimate[] = [];
  if (days > 366) return null;
  if (r.day) all.push({ cents: days * r.day, how: `${n(days, 'day')} at the day price` });
  if (r.weekend && [5, 6, 0].includes(dow(start)) && days <= 3 && [6, 0, 1].includes(dow(end)) && shift(start, days - 1) === end) all.push({ cents: r.weekend, how: 'the weekend price' });
  if (r.week) {
    const weeks = Math.floor(days / 7), rest = days % 7;
    if (r.day && weeks && rest) all.push({ cents: weeks * r.week + rest * r.day, how: `${n(weeks, 'week')} and ${n(rest, 'day')}` });
    if (r.day ? days > 3 : days > 0) all.push({ cents: Math.ceil(days / 7) * r.week, how: weeks < 1 || (weeks === 1 && !rest) ? 'the week price' : `${n(Math.ceil(days / 7), 'week')} at the week price` });
  }
  return all.sort((a, b) => a.cents - b.cents)[0] ?? null;
}

import { clockTo, torontoAt } from '../time/clock.ts';

// Money is integer cents everywhere (spec 7.2); the currency code is shown by the page that knows it.
export function money(cents: number | null | undefined, opts: { cents?: boolean; currency?: string } = {}): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return '';
  const v = cents / 100;
  const show = opts.cents || cents % 100 !== 0;
  const s = Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: show ? 2 : 0, maximumFractionDigits: 2 });
  return (v < 0 ? '-$' : '$') + s;
}
export const pct = (bps: number) => `${+(bps / 100).toFixed(2)}%`;

const W_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const W_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Thu, Nov 12, 2026, 3:05 p.m." in the business time zone. Our own words, so the server and the browser agree. */
export function when(iso: string | null | undefined, withTime = true): string {
  if (!iso) return '';
  const p = torontoAt(iso);
  if (!p) return '';
  const date = `${W_DAY[p.weekday]}, ${W_MON[p.month - 1]} ${p.day}, ${p.year}`;
  return withTime ? `${date}, ${clockTo(iso)}` : date;
}

import { ontarioHolidays } from '@almash/kit/src/place-data/holidays.ts';

// Ontario's public holidays in the next months, with a code and dates ready for Promo codes. The dates come from the
// rule of each holiday; a code is only made when Marketing presses the button.
export interface HolidayPlan { name: string; code: string; date: string; from: string; to: string }
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
/** From four days before the holiday to two days after it, for holidays that start in the next `days` days. */
export function holidaysAhead(now: Date, days = 200): HolidayPlan[] {
  const today = new Date(iso(now)), y = today.getUTCFullYear();
  return [...ontarioHolidays(y), ...ontarioHolidays(y + 1)].filter((h) => h.date >= today && h.date <= plus(today, days) && h.name !== 'Boxing Day')
    .map((h) => { const from = plus(h.date, -4); return { name: h.name, code: `${h.name.toUpperCase().replace(/[^A-Z]/g, '').replace(/DAY$/, '').slice(0, 14)}${h.date.getUTCFullYear() % 100}`, date: iso(h.date), from: iso(from < today ? today : from), to: iso(plus(h.date, 2)) }; });
}

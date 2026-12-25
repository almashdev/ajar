// A lister's year. Pure: the database adds the money up; this lines it up into twelve months for the chart and the table.
export interface EarnMonth { month: number; currency: string; items: number; gross_cents: number; commission_cents: number; tips_cents: number; net_cents: number }
export interface Earnings { year: number; years: number[]; currency: string; months: EarnMonth[]; rows: Array<{ d: string; number: string; title: string; kind: string; currency: string; gross: number; commission: number; tip: number; net: number }> }
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export interface Bar { month: string; net: number; share: number }
/** Twelve bars in one currency; the tallest month is 100. */
export function bars(e: Pick<Earnings, 'months'>, currency: string): Bar[] {
  const net = MONTHS.map((_, i) => e.months.filter((m) => m.month === i + 1 && m.currency === currency).reduce((n, m) => n + m.net_cents, 0));
  const top = Math.max(...net, 1);
  return MONTHS.map((month, i) => ({ month, net: net[i]!, share: Math.round((net[i]! / top) * 100) }));
}
export const total = (e: Pick<Earnings, 'months'>, currency: string, k: 'gross_cents' | 'commission_cents' | 'tips_cents' | 'net_cents') => e.months.filter((m) => m.currency === currency).reduce((n, m) => n + m[k], 0);

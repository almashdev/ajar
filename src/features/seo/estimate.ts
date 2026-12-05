// Estimates on item pages: what renting costs, what buying costs, what an owner earns. Pure. Every number here is an
// estimate from the category model (percent of a typical purchase price) and is labelled as one on the page; a real
// figure (live listings near the visitor) is shown beside it when there is one and never mixed into it.
export interface RentModel { rent_day_pct: number; min_day_cents: number }
export interface Term { kind: 'duration' | 'occasion' | 'audience' | 'season'; slug: string; name: string; blurb: string; days: number | null; categories: string[] | null }

/** Round a price to a number a person would set: nearest $1 under $50, $5 under $500, then $25. */
export function tidy(cents: number): number {
  const d = cents / 100;
  const step = d < 50 ? 1 : d < 500 ? 5 : 25;
  return Math.max(step, Math.round(d / step) * step) * 100;
}
/** The estimated price of one day. Null when the item has no purchase estimate to start from. */
export function rentDayCents(buyCents: number | null, m: RentModel): number | null {
  if (!buyCents) return null;
  return Math.max(m.min_day_cents, tidy((buyCents * m.rent_day_pct) / 100));
}
/** The estimated price of a rental of a length, from its day-rate count (a weekend is 2, a week 5, a month 15). */
export const rentFor = (dayCents: number, days: number): number => tidy(dayCents * days);

export interface Row { label: string; days: number; rentCents: number; shareOfBuy: number | null }
/** One row per rental length with its cost and what share of a new purchase it is. */
export function ladder(dayCents: number, buyCents: number | null, terms: readonly Term[]): Row[] {
  return terms.filter((t) => t.kind === 'duration' && t.days).sort((a, b) => a.days! - b.days!).map((t) => {
    const rentCents = rentFor(dayCents, t.days!);
    return { label: t.name, days: t.days!, rentCents, shareOfBuy: buyCents ? Math.round((rentCents / buyCents) * 100) : null };
  });
}
/** How many single days of renting cost as much as buying. */
export const breakEvenDays = (buyCents: number, dayCents: number): number => Math.ceil(buyCents / dayCents);

export interface Earn { daysPerMonth: number; dayCents: number; commissionPercent: number }
export interface Earned { grossCents: number; feeCents: number; netCents: number; yearCents: number }
/** What a lister keeps in a month: rented days times the day price, less Ajar's commission (a setting). */
export function earned(e: Earn): Earned {
  const days = Math.min(30, Math.max(0, Math.round(e.daysPerMonth)));
  const grossCents = days * Math.max(0, Math.round(e.dayCents));
  const feeCents = Math.round((grossCents * e.commissionPercent) / 100);
  const netCents = grossCents - feeCents;
  return { grossCents, feeCents, netCents, yearCents: netCents * 12 };
}
/** Months of renting out at that pace until the item's purchase price is earned back; null when it never is. */
export const paybackMonths = (buyCents: number | null, netCentsPerMonth: number): number | null => (buyCents && netCentsPerMonth > 0 ? Math.ceil(buyCents / netCentsPerMonth) : null);
/** The days a month the calculator starts at: a quarter of the month, the same slow start CarmaCars uses, never a promise. */
export const START_DAYS = 6;

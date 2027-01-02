import { dayRange, money, plural, when } from '@/lib/format';
import type { ReadyLine } from '@almash/kit/ready/model';

/** A quote on a rent request before it is sent (app.d_request_quote): the website and the app read the same lines. */
export interface QuoteView { number: string; title: string; hourly: boolean; again: boolean; asked: { start_date: string; end_date: string; rental_cents: number; total_cents: number; currency: string };
  form: { start: string; end: string; price: string | null; note: string | null; agreed: string | null }; draft_id: string | null; saved_at: string | null; lines: ReadyLine[];
  quote: { problem?: string; start_date: string; end_date: string; days: number; rental_cents: number; addons_cents: number; delivery_cents: number; fee_cents: number; tax_cents: number; tip_cents: number; discount_cents: number; total_cents: number; deposit_cents: number | null; keep_cents: number; currency: string; expires_at: string } }
export const QUOTE_FIELDS = ['start', 'end', 'price', 'note', 'agreed'] as const;
/** What the renter will read, line by line; a line of nothing is left out. */
export function quoteRows(v: QuoteView): Array<[string, string]> {
  const x = v.quote, m = (c: number) => money(c, x.currency), some = (label: string, c: number | null, sign = ''): Array<[string, string]> => (c ? [[label, `${sign}${m(c)}`]] : []);
  return [['Days', `${dayRange(x.start_date, x.end_date)} (${plural(x.days, 'day')})`], ['Rental', m(x.rental_cents)], ...some('Add-ons', x.addons_cents), ...some('Delivery', x.delivery_cents), ...some('Service fee', x.fee_cents), ...some('Tax', x.tax_cents), ...some('Tip', x.tip_cents), ...some('Promo code', x.discount_cents, '-'),
    ['The renter pays', m(x.total_cents)], ...some('Deposit hold', x.deposit_cents), ['The lister keeps', m(x.keep_cents)], ['The offer waits until', when(x.expires_at)]];
}

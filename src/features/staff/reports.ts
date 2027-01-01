import { money } from '@/lib/format';

// Marketplace reports (YP-30): one database read per report, turned into titled tables. The staff page shows these
// tables and the export writes the very same rows to a spreadsheet, so the two never disagree.
export const REPORTS = { sales: 'Sales', listings: 'Listing performance', inventory: 'Inventory', listers: 'Listers', users: 'Members' } as const;
export type ReportKind = keyof typeof REPORTS;
export interface ReportTable { title: string; head: string[]; rows: Array<Array<string | number>> }
type R = Record<string, unknown>;
const list = (v: unknown): R[] => (Array.isArray(v) ? (v as R[]) : []);
const num = (v: unknown) => Number(v ?? 0);
const dollars = (v: unknown) => Math.round(num(v)) / 100;
const month = (v: string) => (/^\d{4}-\d{2}$/.test(v) ? new Date(`${v}-15T12:00:00Z`).toLocaleDateString('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : v);
const txt = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const date = (v: unknown) => txt(v).slice(0, 10);

/** The tables for one report. `cash` decides how money cells read: dollars as numbers (export) or formatted (page). */
export function reportTables(d: R, forSheet = false): ReportTable[] {
  const $ = (v: unknown): string | number => (forSheet ? dollars(v) : money(num(v)));
  const t = (title: string, head: string[], rows: Array<Array<string | number>>): ReportTable => ({ title, head, rows });
  switch (d.report) {
    case 'sales': {
      const s = (d.totals ?? {}) as R;
      return [
        t('Totals', ['Measure', 'Value'], [['Paid rentals', num(s.rentals)], ['Renters paid', $(s.total_cents)], ['Rental prices', $(s.rental_cents)], ['Service fees', $(s.fee_cents)], ['Tax', $(s.tax_cents)],
          ['Commission', $(s.commission_cents)], ['Listers keep', $(s.lister_cents)], ['Paid from wallets', $(s.wallet_cents)], ['Refunded', $(s.refund_cents)]]),
        t('By month', ['Month', 'Rentals', 'Renters paid', 'Commission'], list(d.by_month).map((r) => [month(txt(r.month)), num(r.rentals), $(r.total_cents), $(r.commission_cents)])),
        t('Top listers', ['Lister', 'Rentals', 'Rental prices', 'Commission'], list(d.top_listers).map((r) => [txt(r.name), num(r.rentals), $(r.rental_cents), $(r.commission_cents)])),
        t('Top categories', ['Category', 'Rentals', 'Rental prices'], list(d.top_categories).map((r) => [txt(r.name), num(r.rentals), $(r.rental_cents)]))];
    }
    case 'listings': return [
      t('Top listings', ['Listing', 'Rentals', 'Days rented', 'Rental prices'], list(d.top).map((r) => [txt(r.title), num(r.rentals), num(r.days), $(r.rental_cents)])),
      t('Not performing', ['Listing', 'Live since', 'Last rental'], list(d.idle).map((r) => [txt(r.title), date(r.published_at), date(r.last_rental) || 'Never'])),
      t('Most refunded', ['Listing', 'Refunds', 'Refunded'], list(d.refunded).map((r) => [txt(r.title), num(r.refunds), $(r.refund_cents)])),
      t('Most saved', ['Listing', 'Saved by'], list(d.saved).map((r) => [txt(r.title), num(r.saves)]))];
    case 'inventory': return [
      t('Listings by state', ['State', 'Listings'], Object.entries((d.by_status ?? {}) as R).map(([k, v]) => [k, num(v)])),
      t('By category', ['Category', 'Live listings', 'Items', 'Out now'], list(d.by_category).map((r) => [txt(r.name), num(r.listings), num(r.units), num(r.out_now)])),
      t('Out now, waiting to come back', ['Rental', 'Item', 'Due back', 'Late'], list(d.pending_returns).map((r) => [txt(r.number), txt(r.title), date(r.end_date), r.late ? 'Yes' : 'No'])),
      t('Low on items', ['Listing', 'Items', 'Alert at'], list(d.low_units).map((r) => [txt(r.title), num(r.units), num(r.alert_at)]))];
    case 'listers': return [
      t('Listers', ['Lister', 'Lister since', 'Live listings', 'Rentals', 'Rental prices', 'Rating', 'Cancelled by them', 'Refunded'],
        list(d.rows).map((r) => [txt(r.name), date(r.since), num(r.listings), num(r.rentals), $(r.rental_cents), r.rating === null || r.rating === undefined ? '' : num(r.rating), num(r.cancelled), $(r.refund_cents)]))];
    case 'users': {
      const s = (d.totals ?? {}) as R;
      return [
        t('Totals', ['Measure', 'Value'], [['New accounts', num(s.new_accounts)], ['Renters who paid', num(s.renters)], ['First-time renters', num(s.new_renters)], ['Wallet credit held', $(s.wallet_cents)]]),
        t('Renters', ['Member', 'Joined', 'Rentals', 'Paid', 'Returning', 'Wallet'], list(d.rows).map((r) => [txt(r.name), date(r.joined), num(r.rentals), $(r.spent_cents), r.returning ? 'Yes' : 'No', $(r.wallet_cents)]))];
    }
    default: return [];
  }
}
export const isReport = (k: string): k is ReportKind => Object.hasOwn(REPORTS, k);
export const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

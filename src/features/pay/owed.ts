import { dayRange, money } from '../../lib/format.ts';

// Still to pay: the rows of the list on My account and on a rental. The database works out what is open and how much
// (app.owed_rows); this gives each row its words. OwedRow is the kit's contract (@almash/kit/payments/owed, from 0.75.0):
// swap the import for it when the kit here has it.
export interface OwedRow { key: string; title: string; note?: string; cents: number; currency?: string; dueOn?: string | null; overdue?: boolean; href?: string | null; how?: string | null }
export interface OwedRaw { kind: 'rental' | 'cash' | 'instalment' | 'extension' | 'charge' | 'change' | 'invoice'; reference: string; id: string; title: string | null; words: string | null; cents: number; currency: string; due_on: string | null; overdue: boolean; sent: boolean }

const WHAT: Record<OwedRaw['kind'], (r: OwedRaw) => string> = {
  rental: () => 'Sign and pay to book it', cash: () => 'Cash at pickup', instalment: (r) => `Monthly payment ${r.words}`, extension: (r) => `Extra days, until ${dayRange(r.words ?? '', r.words ?? '')}`,
  charge: (r) => `${r.words} charge`, change: () => 'The price changed', invoice: () => 'Company invoice'
};
/** `email`: where an e-Transfer goes while cards are off; null when cards are on. */
export function owedRows(raw: OwedRaw[], email: string | null = null): OwedRow[] {
  return raw.map((r) => {
    const how = r.sent ? 'You told us your e-Transfer is on its way. We email you when it arrives.' : r.kind === 'cash' ? 'Pay the lister in cash at pickup.'
      : r.kind === 'invoice' ? `Pay by bank transfer or e-Transfer with ${r.reference} as the message.` : null;
    const off = email && !how && r.kind !== 'rental' ? ` Send an e-Transfer of ${money(r.cents, r.currency)} to ${email} with ${r.reference} as the message.` : '';
    return { key: r.reference, title: r.title ?? `Invoice ${r.reference}`, note: `${WHAT[r.kind](r)}.${off}`, cents: r.cents, currency: r.currency, dueOn: r.due_on, overdue: r.overdue, how,
      href: how ? null : r.kind === 'rental' ? `/account/requests/${r.id}#pay` : null };
  });
}
/** The total on top: only for two rows or more in one currency. */
export function owedTotal(rows: OwedRow[]): { cents: number; currency: string } | null {
  const c = new Set(rows.map((r) => r.currency ?? 'CAD'));
  return rows.length > 1 && c.size === 1 ? { cents: rows.reduce((n, r) => n + r.cents, 0), currency: [...c][0]! } : null;
}

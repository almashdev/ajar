import type { OwedRow } from '@almash/kit/payments/owed';
import { dayRange, money } from '../../lib/format.ts';

// Still to pay: Ajar's words for the rows of the list on My account, on a rental and in the app (drawn by @almash/kit/payments).
// The database works out what is open and how much (app.owed_rows).
export interface OwedRaw { kind: 'rental' | 'cash' | 'instalment' | 'extension' | 'charge' | 'change' | 'invoice' | 'again'; reference: string; id: string; title: string | null; words: string | null; cents: number; currency: string; due_on: string | null; overdue: boolean; sent: boolean }

/** An Interac e-Transfer is in Canadian dollars only: Finance cannot record one for an amount in another currency. */
export const takesETransfer = (currency?: string): boolean => (currency ?? 'CAD').toUpperCase() === 'CAD';

const WHAT: Record<OwedRaw['kind'], (r: OwedRaw) => string> = {
  rental: () => 'Sign and pay to book it', cash: () => 'Cash at pickup', instalment: (r) => `Monthly payment ${r.words}`, extension: (r) => `Extra days, until ${dayRange(r.words ?? '', r.words ?? '')}`,
  charge: (r) => `${r.words} charge`, change: () => 'The price changed', invoice: () => 'Company invoice',
  again: () => 'Your payment was taken back, so it is open again'
};
/** `email`: where an e-Transfer goes while cards are off; null when cards are on. */
export function owedRows(raw: OwedRaw[], email: string | null = null): OwedRow[] {
  return raw.map((r) => {
    const how = r.sent ? 'You told us your e-Transfer is on its way. We email you when it arrives.' : r.kind === 'cash' ? 'Pay the lister in cash at pickup.'
      : r.kind === 'invoice' ? `Pay by bank transfer or e-Transfer with ${r.reference} as the message.` : null;
    const off = email && !how && r.kind !== 'rental' ? (takesETransfer(r.currency) ? ` Send an e-Transfer of ${money(r.cents, r.currency)} to ${email} with ${r.reference} as the message.` : ` Write to us with ${r.reference} and we send you a way to pay.`) : '';
    return { key: r.reference, title: r.title ?? (r.kind === 'again' ? r.words : null) ?? `Invoice ${r.reference}`, note: `${WHAT[r.kind](r)}.${off}`, cents: r.cents, currency: r.currency, dueOn: r.due_on, overdue: r.overdue, how,
      href: how ? null : r.kind === 'rental' ? `/account/requests/${r.id}#pay` : null };
  });
}

import { money, plural } from '../../lib/format.ts';

// The words of a member's addresses, documents and program terms, for the website and the app alike (0293).
export interface Has { listings: number; rentals: number; orders: number; saved: number; wallet_cents: number; ad_cents: number; currency: string }
export interface Emails { main: string; verified: boolean; has_password: boolean; others: Array<{ email: string; added_at: string; remove_from: string; removable: boolean }> }
export interface EmailLook { ok: boolean; email: string; main: string; mine: boolean; other: { name: string; since: string; has: Has; second: boolean } | null; stop: string | null }
export interface ListerDoc { id: string; kind: string; note: string | null; status: string; sent_at: string; expires_on: string | null; reviewed_at: string | null; reason: string | null; type: string; file: boolean }
export interface ProgramTerms { on: boolean; lister: boolean; version: number; title: string; published_at: string; signed_version: number | null; signed_at: string | null; document_id: string | null; state: 'signed' | 'again' | 'never'; asked: boolean }

/** What an account holds, in one line: "2 listings, 5 rentals and $20.00 of credit". */
export function hasLine(h: Has): string {
  const l = [h.listings ? plural(h.listings, 'listing') : '', h.rentals ? plural(h.rentals, 'rental') : '', h.orders ? plural(h.orders, 'order') : '', h.saved ? plural(h.saved, 'saved item') : '',
    h.wallet_cents ? `${money(h.wallet_cents, h.currency)} of credit` : '', h.ad_cents ? `${money(h.ad_cents, h.currency)} to promote with` : ''].filter(Boolean);
  return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? 'nothing yet';
}
export const DOC_KIND: Record<string, string> = { ownership: 'Proof that an item is yours', insurance: 'Insurance', business: 'Business registration', other: 'Something else' };
/** The same kinds as our team names them. */
export const DOC_STAFF: Record<string, string> = { ownership: 'Proof of ownership', insurance: 'Insurance', business: 'Business registration', other: 'Other document' };
export const DOC_KINDS = Object.entries(DOC_KIND);
export const DOC_STATE: Record<string, string> = { sent: 'Waiting for a look', approved: 'Approved', returned: 'Sent back', expired: 'Ran out' };
export const DOC_TONE: Record<string, string> = { sent: 'warn', approved: 'ok', returned: 'bad', expired: 'bad' };
export const TERMS_STATE: Record<string, string> = { signed: 'Signed', again: 'Signed an earlier version', never: 'Not signed' };
export interface AdminTerms { on: boolean; reminders: boolean; fields: Record<string, string>; current: { version: number; title: string; body: string; published_at: string }; versions: Array<{ version: number; published_at: string; by: string | null; signed: number }>; counts: Record<'signed' | 'again' | 'never', number>;
  listers: Array<{ id: string; name: string; state: string; version: number | null; signed_at: string | null; document_id: string | null }> }
export interface StaffDoc extends ListerDoc { account_id: string; name: string; by: string | null }

// Plain words for the states the staff desks show, for the website and the phone app alike.
import { day, plural } from '../../lib/format.ts';
export const PAY_STATE: Record<string, string> = { pending: 'Waiting', authorized: 'Held on the card', succeeded: 'Paid', failed: 'Failed', canceled: 'Cancelled', released: 'Let go' };
export const PAYOUT_STATE: Record<string, string> = { pending: 'Waiting', held: 'On hold', sending: 'Sending', sent: 'Sent', failed: 'Failed', reversed: 'Sent back', canceled: 'Cancelled' };
export const LISTER_STATE: Record<string, string> = { none: 'Not a lister', pending: 'Waiting for approval', approved: 'Approved', rejected: 'Not approved' };
export const LISTER_TYPE: Record<string, string> = { individual: 'A person', business: 'A business', company: 'A business' };
export const LEAD_STATE: Record<string, string> = { new: 'New', contacted: 'Contacted', qualified: 'Good fit', quoted: 'Quoted', won: 'Won', lost: 'Lost', spam: 'Spam', merged: 'Merged' };
export const SIGNAL: Record<string, string> = { page_view: 'Looked around', search: 'Searched', contact_click: 'Pressed contact', listing_view: 'Opened a listing', request_start: 'Started a request', request_sent: 'Sent a request', form_start: 'Started a form', signup_start: 'Started an account' };
/** Any other code as words: "ends_soon" reads "Ends soon". */
export const plainWords = (code: string): string => { const s = code.replace(/[._]+/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
export const sayState = (map: Record<string, string>, code: string | null | undefined): string => (code ? map[code] ?? plainWords(code) : '');
/** A request that still takes messages (app.d_request_message refuses the others). */
export const talks = (status: string): boolean => ['new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned'].includes(status);
/** A payout's line: the state, why it waits and what went wrong. */
export const payoutLine = (o: { status: string; account_ready: boolean; error: string | null; hold_reason: string | null }): string => [sayState(PAYOUT_STATE, o.status), o.status === 'pending' && !o.account_ready ? 'no verified bank account yet' : '', o.error ?? '', o.hold_reason ?? ''].filter(Boolean).join(': ');
/** Why no email reaches a person at all (app.email_stopped): a page never says "they were emailed" without this beside it. */
export const EMAIL_STOPPED: Record<string, string> = { bounce: 'Emails to this address come back: call or text them.', complaint: 'They marked our email as spam, so none goes out: call or text them.' };
/** A rental with money owed, as the Money desk lists it. */
export interface Balance { id: string; number: string; name: string; cents: number; currency: string; late_since: string | null; sent: boolean; asked: number; asked_at: string | null }
export const owedLine = (b: Balance): string => [b.name, b.late_since ? `late since ${day(b.late_since)}` : '', b.sent ? 'says an e-Transfer was sent: check the bank' : b.asked ? `reminded ${plural(b.asked, 'time')}, last ${day(b.asked_at)}` : 'not reminded yet'].filter(Boolean).join(', ');

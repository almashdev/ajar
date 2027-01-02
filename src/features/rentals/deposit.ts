// The words of a deposit hold (REQ-112), one place for the website and the phone app. Pure, so a test covers them.
import type { ReadyLine } from '@almash/kit/ready/model';
import { money, when } from '../../lib/format.ts';

export interface Hold { amount_cents: number; refused: boolean; has_card: boolean; card_last4: string | null; by_hand: boolean; tries: number; state: 'later' | 'soon' | 'needed' | 'done' }
/** What the database answers for one side of a rental: the lines of Good to go, and the renter's own hold. */
export interface Ready { role: 'renter' | 'lister'; lines: ReadyLine[]; hold?: Hold | null }
/** Something that keeps a deposit from going back. With a source a person can read it and clear it. */
export interface HoldWait { kind: string; label: string; text?: string; at?: string; source?: string }

const card = (h: Hold) => (h.card_last4 ? `your card ending in ${h.card_last4}` : 'your card');
/** One or two sentences for the renter. */
export function holdWords(h: Hold, currency: string): string {
  const sum = money(h.amount_cents, currency);
  if (h.state === 'done') return `${sum} is held on ${card(h)}. It is a hold, never a charge, unless a claim is approved.`;
  if (h.state === 'later') return h.has_card ? `We hold ${sum} on ${card(h)} by ourselves before the pickup. You do not need to do anything.` : `A deposit of ${sum} is needed before the pickup. Add a card for it.`;
  if (h.state === 'soon') return `We are placing the hold of ${sum} on ${card(h)} now.`;
  if (h.refused) return `Your bank refused the hold of ${sum} on ${card(h)}. Check that the card has room for it and try again, or use another card.`;
  return h.has_card ? `The hold of ${sum} is not placed yet. You can place it now on ${card(h)}, or use another card.` : `A deposit of ${sum} is needed before the pickup, and we have no card for it.`;
}
/** Which buttons the renter gets: the card on file again, another card. */
export const holdButtons = (h: Hold): { same: boolean; other: boolean } => ({ same: h.state === 'needed' && h.has_card, other: h.state === 'needed' || (h.state === 'later' && !h.has_card) });
/** Why a deposit waits, in one line for staff. */
export const waitLine = (w: HoldWait): string => `${w.label}${w.at ? ` (${when(w.at)})` : ''}${w.text ? `: ${w.text}` : ''}`;
/** The invoice a deposit is kept for or was used on. */
export interface DepositInvoice { id: string; number: string; status: string; cents: number; collected: boolean }
export const depositInvoiceWords = (i: DepositInvoice, sum: (c: number) => string): string =>
  !i.collected ? `${sum(i.cents)} of it is kept for invoice ${i.number}, which is not sent yet.`
    : i.status === 'void' ? `${sum(i.cents)} of it was used for invoice ${i.number}. That invoice was cancelled, so the money goes back as a refund.` : `${sum(i.cents)} of it was used for invoice ${i.number}. The bank let the rest go.`;

// What an email about a rental says about it is read when the email is written, never guessed: when the item is due back,
// and the deposit that is really held. Pure, so the emails are checked without a database.
export interface RentalFacts { end_date: string; back_by: string; agreed: boolean; held_cents: number }
type D = Record<string, unknown>;
/** Emails about the return itself: they say the time that counts now, also when a later one was agreed. */
const RETURN = /^(rental_return_due|renter_late_return_|lister_late_return|staff_late_return_alert)/;
/** Emails that name the deposit as the place the money comes from or goes back to. */
const HELD = /^(lister_claim_decided|renter_claim_closed|renter_charge_approved|renter_late_return_)/;
/** Emails that say a deposit hold is placed later. With card payments off there is none. */
const HOLD_LATER = /^(renter_payment_receipt|renter_booked_pay_pickup|company_rental_booked)$/;
export const rentalId = (d: D): string | null => { const id = typeof d.request_id === 'string' ? d.request_id : typeof d.id === 'string' ? d.id : ''; return /^[0-9a-f-]{36}$/.test(id) ? id : null; };
export const needsFacts = (code: string, d: D): boolean => !!rentalId(d) && (typeof d.end_date === 'string' || RETURN.test(code) || HELD.test(code));
/** The email's own data with the facts added. Nothing known: no deposit is named, and the day stands without a time. */
export function withFacts(code: string, d: D, f: RentalFacts | null, cardsOff: boolean): D {
  const out: D = { ...d };
  if (HELD.test(code)) out.held_cents = f?.held_cents ?? 0;
  if (f && (RETURN.test(code) || f.end_date === d.end_date)) out.back_by = f.back_by;
  if (cardsOff && HOLD_LATER.test(code) && Number(d.deposit_cents ?? 0) > 0) { out.deposit_cents = 0; out.no_hold = true; }
  return out;
}

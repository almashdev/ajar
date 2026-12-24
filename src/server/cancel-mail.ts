import 'server-only';
import { sendEmail } from '@/server/mail';

// Kept out of the 'use server' files on purpose: every function exported there can be called by any visitor, and this one
// takes the addresses and the words to send (tests/lint/server-actions.test.mjs holds it).
export type Cancelled = { id: string; number: string; title: string; by: 'renter' | 'lister' | 'staff'; renter_email: string; lister_email: string; staff: string[] } & Record<string, unknown>;
/** The emails after a confirmed rental is cancelled, whoever cancelled it. Used by members here and by staff. */
export async function afterCancel(r: Cancelled): Promise<void> {
  await Promise.all([
    sendEmail(r.by === 'renter' ? 'renter_booking_cancelled' : 'renter_booking_cancelled_by_us', r.renter_email, r),
    sendEmail('lister_booking_cancelled', r.lister_email, r),
    r.by === 'staff' ? Promise.resolve() : sendEmail('staff_cancellation_received', r.staff, r)
  ]);
}

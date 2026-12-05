import type { Intent } from './adapter.ts';
import type { StripeEvent } from './stripe.ts';

// The decisions around a payment, pure (no network, no database), so each is unit tested.

/** What the database takes for an intent (app.payment_record, app.payreq_settle): ids and facts, never a card number. */
export function intentFacts(i: Intent): Record<string, unknown> {
  return { id: i.id, setup: i.setup, status: i.status, amount: i.amountCents, amount_capturable: i.amountCapturableCents, amount_received: i.amountReceivedCents, currency: i.currency,
    charge_id: i.chargeId, customer_id: i.customerId, method_id: i.paymentMethodId, error: i.lastError, error_code: i.lastErrorCode,
    capture_before: i.captureBefore ? new Date(i.captureBefore * 1000).toISOString() : null, extended: i.extendedAuth,
    card: i.card ? { brand: i.card.brand, last4: i.card.last4, exp_month: i.card.expMonth, exp_year: i.card.expYear, funding: i.card.funding, country: i.card.country } : null };
}

// A pay link's card once Stripe has authorized it. A charge is authorized first (manual capture) so a card the business
// does not take is never charged; a hold refused is voided. Saving a card is not concerned.
export type PayCardStep = 'refuse' | 'capture' | 'settle';
export function payCardStep(kind: 'charge' | 'hold' | 'setup', status: string, cardOk: boolean): PayCardStep {
  if (kind === 'setup') return 'settle';
  const authorized = status === 'requires_capture' || status === 'succeeded';
  if (authorized && !cardOk) return 'refuse';
  if (kind === 'charge' && status === 'requires_capture') return 'capture';
  return 'settle';
}
/** Which cards a business takes on a link: by funding. Unknown funding passes only when the business says so. */
export function cardAccepted(funding: string | null | undefined, accept: readonly string[] = ['credit', 'debit', 'prepaid'], unknownOk = false): boolean {
  if (!funding || funding === 'unknown') return unknownOk;
  return accept.includes(funding);
}
/** A hold authorized for another amount than this card needs is voided and asked again for the right amount (never two holds). */
export function holdAmountStep(authorizedCents: number, neededCents: number | null | undefined): { reask: false } | { reask: true; amountCents: number } {
  if (!neededCents || neededCents <= 0 || neededCents === authorizedCents) return { reask: false };
  return { reask: true, amountCents: neededCents };
}
/** The words Stripe gives the browser when it refuses the extended authorization of a hold as the card is confirmed.
 *  An ordinary decline never matches: only this makes the pay page ask for the same hold again as a standard one. */
export const extendedRefusedText = (message: string | null | undefined): boolean =>
  /not eligible for the requested card features|extended authori[sz]ation|request_extended_authorization/i.test(message ?? '');

// A hold placed off-session on the card on file. What Stripe's answer means: the hold is authorized (record it), or it
// failed (record why; the person gets a pay link and staff a task).
export type AutoHoldStep = { next: 'settle' } | { next: 'failed'; reason: string; cancel: boolean };
export function autoHoldStep(r: { status?: string | null; lastError?: string | null } | null, error?: unknown): AutoHoldStep {
  if (!r) {
    const m = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    const code = (error as { code?: string | null } | undefined)?.code ?? null;
    if (code === 'authentication_required' || /authenticat/i.test(m)) return { next: 'failed', reason: 'the bank wants the cardholder to approve the hold', cancel: false };
    return { next: 'failed', reason: m ? m.slice(0, 200) : 'Stripe could not be reached', cancel: false };
  }
  if (r.status === 'requires_capture' || r.status === 'succeeded') return { next: 'settle' };
  if (r.status === 'requires_action') return { next: 'failed', reason: 'the bank wants the cardholder to approve the hold', cancel: true };
  return { next: 'failed', reason: r.lastError || 'the card was declined', cancel: r.status !== 'canceled' && r.status !== 'requires_payment_method' };
}

// How long a hold lasts: Stripe's capture_before when it says, else 7 days less a safety margin for a standard hold.
const DAY_MS = 86_400_000;
export function holdExpiresAt(placedAt: number, captureBefore: number | null | undefined, marginMs = 6 * 3_600_000): number {
  return (captureBefore ? captureBefore * 1000 : placedAt + 7 * DAY_MS) - marginMs;
}
/** A hold that lapses before it is needed until (the return, plus the days a claim may take) must be placed again first. */
export const holdNeedsRenewal = (expiresAt: number, neededUntil: number, now: number, leadMs = DAY_MS): boolean => expiresAt < neededUntil && expiresAt - now <= leadMs;

// One charge of the card on file for several open parts (a balance and its fees): one Stripe charge, one receipt,
// split in the database across the parts in order (the first part is filled first).
export interface OpenPart { part: string; openCents: number }
export function splitCharge(parts: readonly OpenPart[], amountCents?: number): { totalCents: number; allocations: Array<{ part: string; amountCents: number }> } {
  const open = parts.filter((p) => Number.isInteger(p.openCents) && p.openCents > 0);
  const total = open.reduce((a, p) => a + p.openCents, 0);
  let left = amountCents ?? total;
  if (!Number.isInteger(left) || left <= 0) throw new Error('There is nothing open to charge.');
  if (left > total) throw new Error('The charge is more than what is open.');
  const allocations: Array<{ part: string; amountCents: number }> = [];
  for (const p of open) { const take = Math.min(left, p.openCents); if (take > 0) allocations.push({ part: p.part, amountCents: take }); left -= take; }
  return { totalCents: allocations.reduce((a, x) => a + x.amountCents, 0), allocations };
}

// A payment taken outside the processor (cash, e-transfer, a cheque), recorded by staff within their role's limit. The
// database decides (app.manual_payment_record); this is the same rule for the form, so staff see the limit before sending.
export const MANUAL_METHODS = ['cash', 'etransfer', 'cheque', 'bank', 'other'] as const;
export type ManualMethod = (typeof MANUAL_METHODS)[number];
export function manualPaymentCheck(i: { amountCents: number; method: string; owner: boolean; roleLimitCents: number | null | undefined }): { ok: true } | { ok: false; message: string } {
  if (!Number.isInteger(i.amountCents) || i.amountCents <= 0) return { ok: false, message: 'Enter an amount above zero.' };
  if (!(MANUAL_METHODS as readonly string[]).includes(i.method)) return { ok: false, message: 'Choose how the payment was made.' };
  if (i.owner) return { ok: true };
  if (i.roleLimitCents === null || i.roleLimitCents === undefined) return { ok: false, message: 'Your role cannot record payments.' };
  if (i.amountCents > i.roleLimitCents) return { ok: false, message: `Your role can record up to $${(i.roleLimitCents / 100).toFixed(2)} at a time. Ask an administrator for more.` };
  return { ok: true };
}

// ---------------------------------------------------------------- webhook events
// The database call each Stripe event makes (none: not one the kit records). The webhook route verifies the signature
// (readWebhook), records the event id once (app.payment_event_once) and then runs these through repo.rpc.
type Obj = Record<string, unknown>;
const sid = (v: unknown): string | null => (typeof v === 'string' && v ? v : v && typeof v === 'object' && typeof (v as Obj).id === 'string' ? String((v as Obj).id) : null);
const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const md = (o: Obj) => (o.metadata && typeof o.metadata === 'object' ? (o.metadata as Record<string, string>) : {});
export type PaymentEventFn = 'payment_intent_event' | 'refund_event' | 'dispute_event' | 'connect_account_sync' | 'payout_transfer_event';
export interface PaymentEventCall { fn: PaymentEventFn; args: { p: Record<string, unknown> } }

export function paymentEventCalls(e: Pick<StripeEvent, 'type' | 'data'> & { account?: string | null }): PaymentEventCall[] {
  const o = e.data.object, type = e.type;
  const call = (fn: PaymentEventFn, p: Record<string, unknown>): PaymentEventCall => ({ fn, args: { p } });
  if ((type.startsWith('payment_intent.') && o.object === 'payment_intent') || (type.startsWith('setup_intent.') && o.object === 'setup_intent')) {
    const err = (o.last_payment_error ?? o.last_setup_error) as Obj | null | undefined;
    return [call('payment_intent_event', { id: sid(o.id), setup: o.object === 'setup_intent', status: o.status, amount: n(o.amount) ?? 0, amount_capturable: n(o.amount_capturable) ?? 0, amount_received: n(o.amount_received) ?? 0,
      currency: o.currency ?? 'cad', charge_id: sid(o.latest_charge), customer_id: sid(o.customer), method_id: sid(o.payment_method), error: err?.message ?? null, error_code: err?.code ?? null,
      reference: md(o).reference ?? null, purpose: md(o).purpose ?? null, description: o.description ?? null, email: o.receipt_email ?? null })];
  }
  if ((type === 'refund.updated' || type === 'refund.created' || type === 'charge.refund.updated') && o.object === 'refund') {
    return [call('refund_event', { refund_id: sid(o.id), status: o.status, amount: n(o.amount), intent_id: sid(o.payment_intent), charge_id: sid(o.charge), failure_reason: o.failure_reason ?? null })];
  }
  if (type === 'charge.refunded' && o.object === 'charge') {
    const list = o.refunds && typeof o.refunds === 'object' && Array.isArray((o.refunds as Obj).data) ? ((o.refunds as Obj).data as Obj[]) : [];
    if (list.length) return list.map((r) => call('refund_event', { refund_id: sid(r.id), status: r.status, amount: n(r.amount), intent_id: sid(o.payment_intent), charge_id: sid(o.id), failure_reason: r.failure_reason ?? null }));
    // newer API versions leave the list out: the amount refunded so far stands for it, once per amount
    return [call('refund_event', { refund_id: `${sid(o.id)}:${n(o.amount_refunded) ?? 0}`, status: 'succeeded', amount: n(o.amount_refunded), intent_id: sid(o.payment_intent), charge_id: sid(o.id), total: true })];
  }
  if (type.startsWith('charge.dispute.') && o.object === 'dispute') {
    const due = o.evidence_details && typeof o.evidence_details === 'object' ? n((o.evidence_details as Obj).due_by) : null;
    return [call('dispute_event', { dispute_id: sid(o.id), status: o.status, amount: n(o.amount), reason: o.reason ?? null, intent_id: sid(o.payment_intent), charge_id: sid(o.charge), evidence_due_at: due ? new Date(due * 1000).toISOString() : null })];
  }
  if (type === 'account.updated' && o.object === 'account') {
    const req = (o.requirements ?? {}) as Obj;
    return [call('connect_account_sync', { account_id: sid(o.id), party_id: md(o).party_id ?? null, charges_enabled: o.charges_enabled === true, payouts_enabled: o.payouts_enabled === true,
      details_submitted: o.details_submitted === true, country: o.country ?? null, currently_due: Array.isArray(req.currently_due) ? req.currently_due : [], disabled_reason: req.disabled_reason ?? null })];
  }
  if ((type === 'transfer.reversed' || type === 'transfer.updated' || type === 'transfer.created') && o.object === 'transfer') {
    return [call('payout_transfer_event', { transfer_id: sid(o.id), amount: n(o.amount), amount_reversed: n(o.amount_reversed) ?? 0, reversed: o.reversed === true, payout_id: md(o).payout_id ?? null })];
  }
  return [];
}
/** The events the webhook endpoint subscribes to (Connect events come on the platform's Connect endpoint). */
export const STRIPE_EVENTS = ['payment_intent.amount_capturable_updated', 'payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.processing', 'payment_intent.canceled',
  'payment_intent.requires_action', 'setup_intent.succeeded', 'setup_intent.setup_failed', 'charge.refunded', 'refund.created', 'refund.updated',
  'charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed', 'account.updated', 'transfer.created', 'transfer.updated', 'transfer.reversed'] as const;

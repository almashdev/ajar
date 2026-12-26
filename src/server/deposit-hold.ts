import 'server-only';
import { holdCardOnFile, releaseHold, renewHold } from '@almash/kit/src/payments/flows.ts';
import type { PaymentsAdapter } from '@almash/kit/src/payments/adapter.ts';
import { cardIn, payDb, payments } from '@/integrations/payments';
import { api } from '@/lib/db/repo';
import { sendAll, type Notice } from '@/server/mail';
import { isOutage } from './outage';

// The deposit hold (REQ-112): placed by the job or by the renter's own button, renewed before the bank lets it go, replaced
// when the deposit changes. The database says which holds are due and what an answer means. Here is only the card
// processor: a processor that does not answer is not a refusal, and a hold that could not be let go is asked again.

export interface HoldDue { id: string; number: string; party_id: string; amount_cents: number; currency: string; try: number; customer_id: string; method_id: string }
interface Renewal extends Omit<HoldDue, 'try'> { intent_id: string; changed: boolean; key: string }
interface Answer { ok: boolean; notice?: Notice }

/** The adapter, and what went wrong at the processor while one hold was asked for. */
function watched(currency: string) {
  const a = cardIn(currency), seen = { outage: false, voided: false, undropped: null as string | null };
  const asked = <A extends unknown[], T>(f: (...x: A) => Promise<T>) => async (...x: A): Promise<T> => { try { return await f(...x); } catch (e) { if (isOutage(e)) seen.outage = true; throw e; } };
  const adapter: PaymentsAdapter = { ...a, chargeOffSession: asked((r) => a.chargeOffSession(r)), retrieveIntent: asked((i) => a.retrieveIntent(i)),
    cancelIntent: async (i, key) => { seen.voided = true; try { const r = await a.cancelIntent(i, key); if (seen.undropped === i) seen.undropped = null; return r; } catch (e) { seen.undropped = i; throw e; } } };
  return { adapter, seen };
}
const keepDrop = async (ref: string | null) => { if (ref) await api('hold_drops', { ref }); };

/** One hold on the card on file. True: it is in place. False: the bank refused. Null: no answer, it is asked again by itself. */
export async function placeHold(h: HoldDue, by: 'job' | 'renter' = 'job'): Promise<boolean | null> {
  const { adapter, seen } = watched(h.currency);
  const r = await holdCardOnFile(adapter, await payDb(), { reference: h.number, partyId: h.party_id, card: { customerId: h.customer_id, paymentMethodId: h.method_id }, amountCents: h.amount_cents, extendedHold: true, holdKey: `${h.id}:${h.try}` });
  await keepDrop(seen.undropped);
  // a hold our own books could not take is no refusal either
  const outage = !r.ok && (seen.outage || r.reason === 'not_recorded');
  const x = await api<Answer>('deposit_result', r.ok ? { id: h.id, payment_id: r.paymentId } : { id: h.id, error: r.message, outage, fresh: outage && seen.voided, by_renter: by === 'renter' });
  if (x.notice) await sendAll([x.notice]);
  return r.ok || x.ok ? true : outage ? null : false;
}

/** Holds that end within a day, and holds whose deposit was changed: the new one first, then the old one goes back. */
export async function renewHolds(): Promise<number> {
  const due = await api<Renewal[]>('holds_renew');
  for (const h of due) {
    const { adapter, seen } = watched(h.currency);
    const r = await renewHold(adapter, await payDb(), { reference: h.number, partyId: h.party_id, card: { customerId: h.customer_id, paymentMethodId: h.method_id }, amountCents: h.amount_cents, extendedHold: true, holdKey: h.key, oldIntentId: h.intent_id });
    await keepDrop(seen.undropped);
    const outage = !r.ok && (seen.outage || r.reason === 'not_recorded');
    await api('hold_renewed', { id: h.id, ok: r.ok, changed: h.changed, amount_cents: h.amount_cents, ...(r.ok ? {} : { error: r.message, outage, fresh: outage && seen.voided }) });
  }
  return due.length;
}

/** A closed rental with nothing open: its hold goes back and the renter hears it. */
export async function giveBack(id: string, intentId: string): Promise<void> {
  await releaseHold(payments().adapter, await payDb(), intentId);
  const x = await api<Answer>('deposit_result', { id, released: true });
  if (x.notice) await sendAll([x.notice]);
}

/** Holds the processor did not let go when it was asked: asked again. One it no longer knows, or that is not open any more, is done. */
export async function dropHolds(): Promise<number> {
  const refs = await api<string[]>('hold_drops');
  for (const ref of refs) {
    try { await payments().adapter.cancelIntent(ref, `void:${ref}`); } catch (e) {
      if (isOutage(e)) continue;
      const i = await payments().adapter.retrieveIntent(ref).catch(() => null);
      if (i?.status === 'requires_capture') continue;
    }
    await api('hold_drops', { ref, done: true });
  }
  return refs.length;
}

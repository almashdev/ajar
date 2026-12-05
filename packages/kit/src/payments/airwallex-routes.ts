import type { Intent } from './adapter.ts';
import type { AirwallexAdapter } from './airwallex.ts';
import { verifyAirwallexWebhook } from './airwallex-api.ts';
import { intentAsEvent, type RouteAnswer } from './helcim-routes.ts';

// The two Airwallex routes every business mounts, as pure handlers over the adapter (REQ-064, ported from CarmaCars REQ-741):
//   POST /api/payments/airwallex/confirm  what the Drop-in element reported in the browser (airwallex-browser.ts). Nothing
//        is trusted from the browser: the payment is read again from Airwallex before it is held or paid. Calling it again
//        for a settled payment returns it unchanged.
//   POST /api/webhooks/airwallex          the signature is checked on the raw body (x-timestamp, x-signature, HMAC-SHA256 with
//        the notification URL's secret, 10-minute tolerance), then the payment is read from Airwallex, never taken from the
//        event body. The answer is a Stripe-shaped event, so the business runs it through the same `paymentEventCalls`.
//        Refund and dispute events come back as `other` for the business to record once each (their own database step).
// The business's route checks its own same-origin guard and rate limit first, then calls these.

export async function airwallexConfirm(a: AirwallexAdapter, raw: string): Promise<RouteAnswer> {
  if (raw.length > 20_000) return { status: 413, body: { ok: false, error: 'Too large' } };
  let b: { intent?: unknown };
  try { b = JSON.parse(raw) as typeof b; } catch { return { status: 400, body: { ok: false, error: 'Not JSON' } }; }
  const id = typeof b.intent === 'string' && /^int_[A-Za-z0-9_-]{1,100}$/.test(b.intent) ? b.intent : '';
  if (!id) return { status: 400, body: { ok: false, error: 'No payment given' } };
  try {
    const i = await a.retrieveIntent(id);
    return { status: 200, body: { ok: i.status === 'requires_capture' || i.status === 'succeeded', id: i.id, status: i.status, error: i.lastError ?? undefined } };
  } catch (e) {
    return { status: 400, body: { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'The card could not be confirmed' } };
  }
}

export type AirwallexWebhook =
  | { ok: false; status: number; error: string }
  | { ok: true; eventId: string; event: ReturnType<typeof intentAsEvent> | null; other?: { name: string; object: Record<string, unknown> }; ignored?: string };

const INTENT_EVENTS = /^payment_intent\.(succeeded|cancelled|requires_capture|requires_payment_method|requires_customer_action)$/;

export async function airwallexWebhook(a: AirwallexAdapter, raw: string, headers: { timestamp: string | null; signature: string | null }, secret: string): Promise<AirwallexWebhook> {
  let ev;
  try { ev = await verifyAirwallexWebhook(raw, headers, secret); } catch { return { ok: false, status: 400, error: 'invalid signature' }; }
  const eventId = `airwallex:${ev.id}`;
  const obj = ev.data.object;
  // refund and dispute events carry only the event name and the object id: the business reads the object again from Airwallex (api.refunds, api.disputes) before it records anything
  if (/^(payment_attempt|refund|payment_dispute)\./.test(ev.name)) return { ok: true, eventId, event: null, other: { name: ev.name, object: { id: typeof obj.id === 'string' ? obj.id : null, payment_intent_id: typeof obj.payment_intent_id === 'string' ? obj.payment_intent_id : null } } };
  if (!INTENT_EVENTS.test(ev.name)) return { ok: true, eventId, event: null, ignored: ev.name };
  const id = typeof obj.id === 'string' ? obj.id : '';
  if (!id) return { ok: true, eventId, event: null, ignored: 'no payment id' };
  let i: Intent;
  try { i = (await a.lookup(id)).intent; } catch (e) {
    // a Stripe or Helcim id is not ours to settle; any other failure answers 500 on purpose so Airwallex retries
    if (/^(pi|seti|ch|hc)_/.test(id)) return { ok: true, eventId, event: null, ignored: 'not an Airwallex payment' };
    throw e;
  }
  if (!Object.keys(i.metadata).length) return { ok: true, eventId, event: null, ignored: 'not a payment of this site' };
  // a payment still waiting on the person or the bank is not a failure: nothing to settle yet
  if (i.status === 'requires_action' || i.status === 'processing' || i.status === 'requires_confirmation') return { ok: true, eventId, event: null, ignored: `still ${i.status}` };
  return { ok: true, eventId, event: intentAsEvent(i) };
}

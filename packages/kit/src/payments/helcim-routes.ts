import type { Intent } from './adapter.ts';
import type { HelcimAdapter } from './helcim.ts';
import { verifyHelcimWebhook } from './helcim-api.ts';

// The two Helcim routes every business mounts, as pure handlers over the adapter (reference platform release 50):
//   POST /api/payments/helcim/confirm  what the HelcimPay.js modal reported in the browser (helcim-browser.ts). Nothing is
//        trusted from the browser: the answer counts only when its hash matches the session's secret token, and the
//        transaction is read again from Helcim before the payment is held or paid. renew: a declined card used the session
//        up, so a new one is made for the next try. Calling it again for a settled payment returns it unchanged.
//   POST /api/webhooks/helcim          a cardTransaction event: the signature is checked on the raw body (HMAC-SHA256 with
//        the verifier token, 5-minute tolerance), the transaction is read from Helcim and tied to its payment. The answer
//        is a Stripe-shaped event, so the business runs it through the same `paymentEventCalls` as Stripe's webhook.
// The business's route checks its own same-origin guard and rate limit first, then calls these.

export interface RouteAnswer { status: number; body: Record<string, unknown> }

export async function helcimConfirm(h: HelcimAdapter, raw: string): Promise<RouteAnswer> {
  if (raw.length > 20_000) return { status: 413, body: { ok: false, error: 'Too large' } };
  let b: { checkoutToken?: unknown; message?: unknown; renew?: unknown };
  try { b = JSON.parse(raw) as typeof b; } catch { return { status: 400, body: { ok: false, error: 'Not JSON' } }; }
  const token = typeof b.checkoutToken === 'string' && /^[A-Za-z0-9_-]{4,200}$/.test(b.checkoutToken) ? b.checkoutToken : '';
  const id = token ? await h.idForCheckout(token) : null;
  if (!id) return { status: 404, body: { ok: false, error: 'This card window expired: reload the page' } };
  try {
    if (b.renew === true) { const i = await h.renewCheckout(id); return { status: 200, body: { ok: true, id: i.id, status: i.status, checkoutToken: i.clientSecret } }; }
    const i = await h.confirmCheckout(id, b.message);
    return { status: 200, body: { ok: i.status === 'requires_capture' || i.status === 'succeeded', id: i.id, status: i.status, error: i.lastError ?? undefined } };
  } catch (e) {
    return { status: 400, body: { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'The card could not be confirmed' } };
  }
}

/** The intent in Stripe's event shape, for `paymentEventCalls`. */
export function intentAsEvent(i: Intent): { type: string; data: { object: Record<string, unknown> } } {
  const type = i.setup ? (i.status === 'succeeded' ? 'setup_intent.succeeded' : 'setup_intent.setup_failed')
    : i.status === 'requires_capture' ? 'payment_intent.amount_capturable_updated' : i.status === 'succeeded' ? 'payment_intent.succeeded'
    : i.status === 'canceled' ? 'payment_intent.canceled' : 'payment_intent.payment_failed';
  return { type, data: { object: { id: i.id, object: i.setup ? 'setup_intent' : 'payment_intent', status: i.status, amount: i.amountCents, amount_capturable: i.amountCapturableCents,
    amount_received: i.amountReceivedCents, currency: i.currency, latest_charge: i.chargeId, customer: i.customerId, payment_method: i.paymentMethodId,
    last_payment_error: i.lastError ? { message: i.lastError, code: i.lastErrorCode } : null, metadata: i.metadata, description: null } } };
}

export type HelcimWebhook = { ok: false; status: number; error: string } | { ok: true; eventId: string; event: ReturnType<typeof intentAsEvent> | null; ignored?: string };

export async function helcimWebhook(h: HelcimAdapter, raw: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, verifierToken: string): Promise<HelcimWebhook> {
  try { await verifyHelcimWebhook(raw, headers, verifierToken); } catch { return { ok: false, status: 400, error: 'invalid signature' }; }
  let e: { id?: unknown; type?: unknown };
  try { e = JSON.parse(raw) as typeof e; } catch { return { ok: false, status: 400, error: 'not JSON' }; }
  const eventId = `helcim:${String(headers.id)}`;
  const txId = /^\d{1,15}$/.test(String(e.id ?? '')) ? Number(e.id) : null;
  if (String(e.type ?? '') !== 'cardTransaction' || !txId) return { ok: true, eventId, event: null, ignored: String(e.type ?? '') };
  const r = await h.reconcile(txId);
  if (!r.intent) return { ok: true, eventId, event: null, ignored: 'not a payment of this site' };
  return { ok: true, eventId, event: intentAsEvent(r.intent) };
}

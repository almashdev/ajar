import { signTimestamped, verifyTimestamped, type WebhookResult } from '../security/webhook.ts';

// Stripe over plain fetch (no SDK): a hosted Checkout session, a refund, and webhook verification. Money is integer
// cents everywhere. Webhooks verify on the raw body and fail closed. Idempotency keys make a retried call safe.
export interface StripeConfig { secretKey: string; webhookSecret?: string; baseUrl?: string }
export type StripeResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

const form = (o: Record<string, string | number | undefined>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString();

async function call<T>(c: StripeConfig, path: string, body: Record<string, string | number | undefined>, idem: string, fetcher: typeof fetch): Promise<StripeResult<T>> {
  const r = await fetcher(`${c.baseUrl ?? 'https://api.stripe.com'}${path}`, {
    method: 'POST', headers: { authorization: `Bearer ${c.secretKey}`, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': idem }, body: form(body)
  });
  const j = (await r.json().catch(() => ({}))) as T & { error?: { message?: string } };
  return r.ok ? { ok: true, data: j } : { ok: false, error: j.error?.message ?? `stripe answered ${r.status}`, status: r.status };
}

export interface CheckoutInput { amountCents: number; currency?: string; name: string; successUrl: string; cancelUrl: string; reference: string; email?: string }
export const checkoutSession = (c: StripeConfig, i: CheckoutInput, fetcher: typeof fetch = fetch) => {
  if (!Number.isInteger(i.amountCents) || i.amountCents <= 0) return Promise.resolve<StripeResult<never>>({ ok: false, error: 'The amount must be a positive whole number of cents.', status: 400 });
  return call<{ id: string; url: string }>(c, '/v1/checkout/sessions', {
    mode: 'payment', 'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': i.currency ?? 'cad',
    'line_items[0][price_data][unit_amount]': i.amountCents, 'line_items[0][price_data][product_data][name]': i.name,
    success_url: i.successUrl, cancel_url: i.cancelUrl, client_reference_id: i.reference, customer_email: i.email
  }, `checkout:${i.reference}`, fetcher);
};
export const refund = (c: StripeConfig, paymentIntent: string, amountCents: number | undefined, idem: string, fetcher: typeof fetch = fetch) =>
  call<{ id: string; status: string }>(c, '/v1/refunds', { payment_intent: paymentIntent, amount: amountCents }, `refund:${idem}`, fetcher);

export interface StripeEvent { id: string; type: string; data: { object: Record<string, unknown> } }
/** Verify then parse. Never parse before verifying. */
export function readWebhook(c: StripeConfig, rawBody: string, header: string | null, now?: number): { ok: true; event: StripeEvent } | Extract<WebhookResult, { ok: false }> | { ok: false; reason: 'bad_json' } {
  const v = verifyTimestamped({ secret: c.webhookSecret, header, rawBody, now });
  if (!v.ok) return v;
  try { const event = JSON.parse(rawBody) as StripeEvent; return event?.id && event.type ? { ok: true, event } : { ok: false, reason: 'bad_json' }; } catch { return { ok: false, reason: 'bad_json' }; }
}
export const signTestWebhook = signTimestamped;

/** Events seen before are skipped: keep ids in a table with a unique key and call this with the insert result. */
export const firstTime = (inserted: boolean) => inserted;

export class FakeStripe {
  sessions: CheckoutInput[] = [];
  async checkout(i: CheckoutInput): Promise<StripeResult<{ id: string; url: string }>> { this.sessions.push(i); return { ok: true, data: { id: `cs_fake_${this.sessions.length}`, url: `https://pay.example.test/cs_fake_${this.sessions.length}` } }; }
}

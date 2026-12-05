// The Airwallex adapter against a faked Airwallex API: no network, no key (REQ-064).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { airwallexAdapter, readDropInToken } from './airwallex.ts';
import { airwallexApi, signAirwallexWebhook, verifyAirwallexWebhook, type AirwallexApi, type AwxIntent } from './airwallex-api.ts';
import { airwallexConfirm, airwallexWebhook } from './airwallex-routes.ts';
import { cardProvider, cardSetupFromEnv, holdWindowDays } from './provider.ts';

function fakeApi() {
  const intents = new Map<string, AwxIntent>();
  const seen = new Map<string, AwxIntent>();
  const calls: string[] = [];
  const refunded: number[] = [];
  let n = 0;
  const api = {
    async createIntent(r: Record<string, unknown>) {
      calls.push('create');
      const rid = String(r.request_id);
      if (seen.has(rid)) return seen.get(rid)!;
      const i: AwxIntent = { id: `int_${++n}`, status: 'REQUIRES_PAYMENT_METHOD', amount: Number(r.amount), currency: String(r.currency), client_secret: `sec_${n}`, metadata: r.metadata as Record<string, string>, descriptor: String(r.descriptor), created_at: new Date().toISOString() };
      intents.set(i.id, i); seen.set(rid, i); return i;
    },
    async intent(id: string) { return intents.get(id)!; },
    async capture(id: string, r: { amount?: number }) { calls.push('capture'); const i = intents.get(id)!; i.status = 'SUCCEEDED'; i.captured_amount = r.amount ?? i.amount; return i; },
    async cancel(id: string) { calls.push('cancel'); const i = intents.get(id)!; i.status = 'CANCELLED'; return i; },
    async confirm(id: string, r: Record<string, unknown>) { calls.push('confirm'); const i = intents.get(id)!; const o = (r.payment_method_options as { card: { auto_capture: boolean } }).card; i.status = o.auto_capture ? 'SUCCEEDED' : 'REQUIRES_CAPTURE'; i.captured_amount = o.auto_capture ? i.amount : 0; return i; },
    async refund(r: { amount: number; payment_intent_id: string }) { calls.push('refund'); refunded.push(r.amount); return { id: 'rf_1', status: 'ACCEPTED', amount: r.amount }; },
    async refunds() { return { items: refunded.map((amount, k) => ({ id: `rf_${k}`, status: 'ACCEPTED', amount })), has_more: false }; },
    async findCustomer() { return null; },
    async createCustomer() { return { id: 'cus_1' }; }
  } as unknown as AirwallexApi;
  return { api, intents, calls };
}
const opts = { descriptor: 'ALMASH TEST', brand: 'Testbrand', customerPrefix: 'TB', env: 'demo' as const };
const base = { customerId: '', description: 'Order', metadata: { purpose: 'order', order_id: '9' } };

test('a charge is an intent with the brand descriptor, dollars at Airwallex and cents here; its token holds the secret', async () => {
  const f = fakeApi(); const a = airwallexAdapter(f.api, opts);
  const i = await a.createIntent({ ...base, amountCents: 1299, idempotencyKey: 'k1' });
  assert.equal(i.amountCents, 1299);
  assert.equal(f.intents.get(i.id)!.amount, 12.99);
  assert.equal(f.intents.get(i.id)!.descriptor, 'ALMASH TEST');
  assert.equal(readDropInToken(i.clientSecret!)!.mode, 'auto');
  assert.equal((await a.createIntent({ ...base, amountCents: 1299, idempotencyKey: 'k1' })).id, i.id, 'same key, same intent');
});

test('a hold is captured in part or released; a preauth hold lasts up to 30 days on Visa', async () => {
  const f = fakeApi(); const a = airwallexAdapter(f.api, opts);
  const h = await a.createIntent({ ...base, amountCents: 50_000, capture: 'manual', extendedHold: true, idempotencyKey: 'h1' });
  assert.equal(readDropInToken(h.clientSecret!)!.mode, 'preauth');
  f.intents.get(h.id)!.status = 'REQUIRES_CAPTURE';
  const c = await a.captureIntent(h.id, 'c1', 20_000);
  assert.equal(c.status, 'succeeded'); assert.equal(c.amountReceivedCents, 20_000);
  const h2 = await a.createIntent({ ...base, amountCents: 100, capture: 'manual', idempotencyKey: 'h2' });
  f.intents.get(h2.id)!.status = 'REQUIRES_CAPTURE';
  assert.equal((await a.cancelIntent(h2.id, 'x')).status, 'canceled');
  await assert.rejects(a.captureIntent(h2.id, 'y'), /could not be captured/);
  assert.equal(holdWindowDays('airwallex', true), 30);
  assert.equal(holdWindowDays('airwallex'), 7);
});

test('a refund is checked against what was taken; saved-card charge without a consent says send a pay link; Stripe and Helcim ids are refused', async () => {
  const f = fakeApi(); const a = airwallexAdapter(f.api, opts);
  const i = await a.createIntent({ ...base, amountCents: 1000, idempotencyKey: 'r1' });
  f.intents.get(i.id)!.status = 'SUCCEEDED'; f.intents.get(i.id)!.captured_amount = 10;
  await assert.rejects(a.refund({ paymentIntentId: i.id, chargeId: null, amountCents: 1001, idempotencyKey: 'f', metadata: {} }), /greater than the charge/);
  assert.equal((await a.refund({ paymentIntentId: i.id, chargeId: null, amountCents: 400, idempotencyKey: 'f2', metadata: { reason: 'Cancelled' } })).status, 'succeeded');
  await assert.rejects(a.refund({ paymentIntentId: i.id, chargeId: null, amountCents: 700, idempotencyKey: 'f3', metadata: {} }), /greater than the charge/, 'earlier refunds count');
  await assert.rejects(a.refund({ paymentIntentId: i.id, chargeId: null, amountCents: -5, idempotencyKey: 'f4', metadata: {} }), /above zero/);
  const off = await a.chargeOffSession({ ...base, amountCents: 500, paymentMethodId: '', idempotencyKey: 'o1' });
  assert.equal(off.lastErrorCode, 'no_saved_card'); assert.equal(off.clientSecret, null);
  const saved = await a.chargeOffSession({ ...base, amountCents: 500, paymentMethodId: 'cst_1', idempotencyKey: 'o2' });
  assert.equal(saved.status, 'succeeded');
  await assert.rejects(a.retrieveIntent('pi_123'), /Stripe/);
  await assert.rejects(a.retrieveIntent('hc_9'), /Helcim/);
  await assert.rejects(a.createTransfer({} as never), /not available/);
});

test('webhooks: signature on the raw body, stale and tampered refused; the payment is read again, never taken from the event', async () => {
  const f = fakeApi(); const a = airwallexAdapter(f.api, opts);
  const i = await a.createIntent({ ...base, amountCents: 700, idempotencyKey: 'w1' });
  f.intents.get(i.id)!.status = 'SUCCEEDED'; f.intents.get(i.id)!.captured_amount = 7;
  const body = JSON.stringify({ id: 'evt_1', name: 'payment_intent.succeeded', data: { object: { id: i.id, status: 'SUCCEEDED', amount: 99999 } } });
  const ts = String(Date.now()); const sig = await signAirwallexWebhook(body, ts, 'whsec');
  const ok = await airwallexWebhook(a, body, { timestamp: ts, signature: sig }, 'whsec');
  assert.ok(ok.ok && ok.event);
  assert.equal((ok as unknown as { event: { data: { object: { amount: number } } } }).event.data.object.amount, 700, 'amount from Airwallex, not the event');
  assert.equal((await airwallexWebhook(a, body + ' ', { timestamp: ts, signature: sig }, 'whsec')).ok, false);
  await assert.rejects(verifyAirwallexWebhook(body, { timestamp: ts, signature: sig }, 'whsec', Date.now() + 3_600_000), /Stale/);
  const refund = JSON.stringify({ id: 'evt_2', name: 'refund.accepted', data: { object: { id: 'rf_1' } } });
  const r = await airwallexWebhook(a, refund, { timestamp: ts, signature: await signAirwallexWebhook(refund, ts, 'whsec') }, 'whsec');
  assert.ok(r.ok && r.other?.name === 'refund.accepted');
  assert.deepEqual(await airwallexConfirm(a, 'not json').then((x) => x.status), 400);
  assert.equal((await airwallexConfirm(a, JSON.stringify({ intent: i.id }))).body.ok, true);
});

test('provider seam: on only with client id and key; production default is Airwallex; cards off says why', () => {
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'airwallex', AIRWALLEX_CLIENT_ID: 'a', AIRWALLEX_API_KEY: 'b' }), 'airwallex');
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'airwallex', AIRWALLEX_CLIENT_ID: 'a' }), 'off');
  assert.equal(cardProvider({ ALMASH_ENV: 'production', AIRWALLEX_CLIENT_ID: 'a', AIRWALLEX_API_KEY: 'b' }), 'airwallex');
  assert.equal(cardProvider({ ALMASH_ENV: 'production' }), 'off');
  const off = cardSetupFromEnv({ ALMASH_ENV: 'production' });
  assert.match(off.reason!, /AIRWALLEX_CLIENT_ID/);
  const on = cardSetupFromEnv({ ALMASH_ENV: 'production', AIRWALLEX_CLIENT_ID: 'a', AIRWALLEX_API_KEY: 'b', AIRWALLEX_WEBHOOK_SECRET: 's' }, undefined, undefined, (c) => airwallexAdapter(airwallexApi(c), opts));
  assert.equal(on.provider, 'airwallex'); assert.equal(on.mode, 'live'); assert.equal(on.webhookSecret, 's');
});

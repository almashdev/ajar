// The card processor seam and the Helcim adapter, against a faked Helcim (helcim-fake.ts) and a memory store: no
// network, no token. Ported from the reference platform (release 50).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardOf, helcimAdapter, helcimIntent, memoryHelcimStore } from './helcim.ts';
import { compactJson, dollars, helcimKey, rawMember, sha256Hex, signHelcimWebhook, verifyCheckoutHash, verifyHelcimWebhook } from './helcim-api.ts';
import { fakeHelcim, fakeHelcimState } from './helcim-fake.ts';
import { cardProvider, cardSetupFromEnv, CardsOffError, holdWindowDays } from './provider.ts';
import { helcimConfirm, helcimWebhook } from './helcim-routes.ts';
import { paymentEventCalls } from './steps.ts';
import { eTransferSteps } from './etransfer.ts';

function setup() {
  const state = fakeHelcimState(true);
  const fake = fakeHelcim(state);
  const store = memoryHelcimStore();
  let now = Date.parse('2026-11-24T15:00:00Z');
  const h = helcimAdapter('test-token', store, { now: () => now, customerPrefix: 'ZL' }, fake.fetch);
  return { h, fake, store, state, tick: (ms: number) => { now += ms; } };
}
const VISA = { number: '4242424242424242', name: 'Test Customer' };
const intent = (h: ReturnType<typeof setup>['h'], key: string, amountCents: number, capture: 'manual' | 'automatic' = 'automatic', metadata: Record<string, string> = {}) =>
  h.createIntent({ amountCents, customerId: '', capture, description: 'Order', metadata, idempotencyKey: key });

test('provider seam: a processor with a key missing is off, never half-configured; the fake never in production', () => {
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'helcim', HELCIM_API_TOKEN: 'x', HELCIM_VERIFIER_TOKEN: 'y' }), 'helcim');
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'helcim', HELCIM_API_TOKEN: 'x' }), 'off');
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_x' }), 'off');
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whs' + 'ec_' + '123' + '456' + '78' }), 'off', 'Stripe is no longer a payment option');
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'off', HELCIM_API_TOKEN: 'x', HELCIM_VERIFIER_TOKEN: 'y' }), 'off');
  assert.equal(cardProvider({}), 'fake');
  assert.equal(cardProvider({ ALMASH_ENV: 'production' }), 'off');
  assert.equal(cardProvider({ ALMASH_ENV: 'production', HELCIM_API_TOKEN: 'x', HELCIM_VERIFIER_TOKEN: 'y' }), 'off', 'production defaults to airwallex (REQ-064): Helcim keys alone leave cards off');
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'paypal' }), 'off');
  assert.equal(holdWindowDays('helcim'), 7);
  assert.equal(holdWindowDays('stripe', true), 30);
});

test('cardSetupFromEnv: off says why and every card call throws CardsOffError; helcim needs the business store', async () => {
  const off = cardSetupFromEnv({ PAYMENTS_PROVIDER: 'helcim', ALMASH_ENV: 'production' });
  assert.equal(off.provider, 'off');
  assert.match(off.reason ?? '', /HELCIM_API_TOKEN/);
  await assert.rejects(off.adapter.createIntent({ amountCents: 1, customerId: '', description: 'x', metadata: {}, idempotencyKey: 'k' }), CardsOffError);
  assert.equal(cardSetupFromEnv({ PAYMENTS_PROVIDER: 'helcim', HELCIM_API_TOKEN: 'x', HELCIM_VERIFIER_TOKEN: 'y' }).provider, 'off', 'not wired: off');
  const on = cardSetupFromEnv({ PAYMENTS_PROVIDER: 'helcim', HELCIM_API_TOKEN: 'x', HELCIM_VERIFIER_TOKEN: 'y' }, (t) => helcimAdapter(t, memoryHelcimStore()));
  assert.equal(on.adapter.name, 'helcim');
  assert.equal(on.webhookSecret, 'y');
  assert.equal(cardSetupFromEnv({}).adapter.name, 'fake');
  const st = cardSetupFromEnv({ PAYMENTS_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_live_' + 'abcde' + 'fgh12', STRIPE_WEBHOOK_SECRET: 'whs' + 'ec_' + '123' + '456' + '78' });
  assert.equal(st.provider, 'off'); assert.match(st.reason ?? '', /no longer a payment option/);
  assert.match(cardSetupFromEnv({ ALMASH_ENV: 'production' }).reason ?? '', /AIRWALLEX_CLIENT_ID/, 'production unset: airwallex, off until its keys exist');
});

test('idempotency keys are 32 hex characters (Helcim: 25 to 36), the same for the same call', async () => {
  const a = await helcimKey('capture:hc_abc');
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.equal(a, await helcimKey('capture:hc_abc'));
  assert.notEqual(a, await helcimKey('capture:hc_abd'));
  assert.equal(dollars(71190), 711.9);
});

test('a hold: a preauth checkout, confirmed by its hash, then captured once', async () => {
  const { h, fake, state } = setup();
  const cust = await h.createCustomer({ email: 'a@example.test', name: 'Test Customer', partyId: '6f1c2d3e-0000-4000-8000-000000000001', idempotencyKey: 'cust:1' });
  assert.match(cust.id, /^ZL6F1C2D3E/);
  const i = await h.createIntent({ amountCents: 71190, customerId: cust.id, capture: 'manual', description: 'Booking', metadata: { reference: 'B-1' }, idempotencyKey: 'payreq:1' });
  assert.equal(i.status, 'requires_payment_method');
  assert.match(i.id, /^hc_/);
  assert.equal([...state.sessions.values()].at(-1)!.paymentType, 'preauth');
  assert.equal((await h.createIntent({ amountCents: 71190, customerId: cust.id, capture: 'manual', description: 'Booking', metadata: {}, idempotencyKey: 'payreq:1' })).clientSecret, i.clientSecret);
  const modal = await fake.pay(i.clientSecret!, VISA);
  assert.equal(await h.idForCheckout(i.clientSecret!), i.id);
  const held = await h.confirmCheckout(i.id, modal.eventMessage);
  assert.equal(held.status, 'requires_capture');
  assert.equal(held.card?.last4, '4242');
  assert.ok(held.captureBefore && held.captureBefore * 1000 > Date.parse('2026-11-30T15:00:00Z'));
  assert.equal((await h.confirmCheckout(i.id, modal.eventMessage)).status, 'requires_capture', 'a second confirm is a repeat');
  assert.equal((await h.captureIntent(i.id, `capture:${i.id}`)).status, 'succeeded');
  assert.equal((await h.captureIntent(i.id, `capture:${i.id}`)).status, 'succeeded');
  assert.equal(state.calls.filter((c) => c.path === '/payment/capture').length, 1);
});

test('a forged answer is refused; the browser\'s amount is never trusted', async () => {
  const { h, fake } = setup();
  const a = await intent(h, 'a', 5000), b = await intent(h, 'b', 5000);
  const paid = await fake.pay(a.clientSecret!, VISA);
  await assert.rejects(h.confirmCheckout(b.id, paid.eventMessage), /did not come from Helcim/);
  const m = JSON.parse(paid.eventMessage) as { data: Record<string, string>; hash: string };
  await assert.rejects(h.confirmCheckout(a.id, JSON.stringify({ data: { ...m.data, amount: '1.00' }, hash: m.hash })), /did not come from Helcim/);
  assert.equal((await h.confirmCheckout(a.id, paid.eventMessage)).status, 'succeeded');
});

test('a declined card keeps the payment open and the confirm route renews the session', async () => {
  const { h, fake } = setup();
  const i = await intent(h, 'gift', 10000);
  assert.equal((await fake.pay(i.clientSecret!, { number: '4000000000000002' })).eventStatus, 'ABORTED');
  const r = await helcimConfirm(h, JSON.stringify({ checkoutToken: i.clientSecret, renew: true }));
  assert.equal(r.status, 200);
  const next = String(r.body.checkoutToken);
  assert.notEqual(next, i.clientSecret);
  const ok = await fake.pay(next, VISA);
  const c = await helcimConfirm(h, JSON.stringify({ checkoutToken: next, message: ok.eventMessage }));
  assert.deepEqual([c.status, c.body.ok, c.body.status], [200, true, 'succeeded']);
  assert.equal((await helcimConfirm(h, JSON.stringify({ checkoutToken: 'ct_nope' }))).status, 404);
  assert.equal((await helcimConfirm(h, 'x')).status, 400);
});

test('a checkout session older than 55 minutes is renewed when read', async () => {
  const { h, tick } = setup();
  const i = await h.createCardSetup({ customerId: '', description: 'Save the card', metadata: {}, idempotencyKey: 'setup:1' });
  tick(56 * 60_000);
  assert.notEqual((await h.retrieveCardSetup(i.id)).clientSecret, i.clientSecret);
});

test('hold released: the preauth is reversed and can never be captured', async () => {
  const { h, fake, state } = setup();
  const i = await intent(h, 'dep', 50000, 'manual');
  await h.confirmCheckout(i.id, (await fake.pay(i.clientSecret!, VISA)).eventMessage);
  assert.equal((await h.cancelIntent(i.id, `void:${i.id}`)).status, 'canceled');
  assert.equal(state.calls.filter((x) => x.path === '/payment/reverse').length, 1);
  await assert.rejects(h.captureIntent(i.id, 'capture:x'), /status of canceled/);
});

test('a hold longer than the window is charged; a partial capture refunds the rest, a release refunds it all', async () => {
  const { h, fake, state } = setup();
  const i = await intent(h, 'long', 50000, 'manual', { hold_days: '30' });
  assert.equal(i.metadata.held_as_charge, 'true');
  assert.equal([...state.sessions.values()].at(-1)!.paymentType, 'purchase');
  const held = await h.confirmCheckout(i.id, (await fake.pay(i.clientSecret!, VISA)).eventMessage);
  assert.equal(held.status, 'requires_capture');
  assert.equal(held.captureBefore, null);
  const kept = await h.captureIntent(i.id, `capture:${i.id}`, 12000);
  assert.deepEqual([kept.status, kept.amountCents], ['succeeded', 12000]);
  assert.equal((state.calls.filter((x) => x.path === '/payment/refund')[0]!.body as { amount: number }).amount, 380);
  const j = await intent(h, 'long2', 30000, 'manual', { hold_days: '14' });
  await h.confirmCheckout(j.id, (await fake.pay(j.clientSecret!, VISA)).eventMessage);
  assert.equal((await h.cancelIntent(j.id, `void:${j.id}`)).status, 'canceled');
  assert.equal(state.calls.filter((x) => x.path === '/payment/refund').length, 2);
});

test('card on file: off-session charge and hold on the saved token; a declined token is reported, not thrown', async () => {
  const { h, fake } = setup();
  const s = await h.createCardSetup({ customerId: '', description: 'Save', metadata: {}, idempotencyKey: 'setup:2' });
  const saved = await h.confirmCheckout(s.id, (await fake.pay(s.clientSecret!, VISA)).eventMessage);
  assert.equal(saved.setup, true);
  const c = await h.chargeOffSession({ customerId: '', paymentMethodId: saved.paymentMethodId!, amountCents: 1825, description: 'Fee', metadata: {}, idempotencyKey: 'fee:1' });
  assert.equal(c.status, 'succeeded');
  assert.equal((await h.chargeOffSession({ customerId: '', paymentMethodId: saved.paymentMethodId!, amountCents: 1825, description: 'Fee', metadata: {}, idempotencyKey: 'fee:1' })).id, c.id);
  assert.equal((await h.chargeOffSession({ customerId: '', paymentMethodId: saved.paymentMethodId!, amountCents: 50000, capture: 'manual', description: 'Hold', metadata: {}, idempotencyKey: 'h:1' })).status, 'requires_capture');
  const bad = await h.chargeOffSession({ customerId: '', paymentMethodId: 'tok_unknown', amountCents: 100, description: 'x', metadata: {}, idempotencyKey: 'bad:1' });
  assert.equal(bad.status, 'requires_payment_method');
  assert.ok(bad.lastError);
});

test('refunds: once per key, never more than was charged; a Stripe payment is refused; an open batch is reversed', async () => {
  const { h, fake, state } = setup();
  const i = await intent(h, 'r', 20000);
  await h.confirmCheckout(i.id, (await fake.pay(i.clientSecret!, VISA)).eventMessage);
  const r = await h.refund({ paymentIntentId: i.id, chargeId: null, amountCents: 5000, idempotencyKey: 'ref:1', metadata: {} });
  assert.match(r.id, /^hcr_\d+$/);
  assert.deepEqual(await h.refund({ paymentIntentId: i.id, chargeId: null, amountCents: 5000, idempotencyKey: 'ref:1', metadata: {} }), r);
  await assert.rejects(h.refund({ paymentIntentId: i.id, chargeId: null, amountCents: 16000, idempotencyKey: 'ref:2', metadata: {} }), /greater than the charge/);
  await assert.rejects(h.refund({ paymentIntentId: 'pi_3Abc', chargeId: null, amountCents: 100, idempotencyKey: 'ref:3', metadata: {} }), /Stripe payment/);
  const k = await intent(h, 'r2', 20000);
  await h.confirmCheckout(k.id, (await fake.pay(k.clientSecret!, VISA)).eventMessage);
  state.failNext.push({ path: /^\/payment\/refund$/, status: 400, errors: ['Transaction is in an open batch: reverse it'] });
  assert.equal((await h.refund({ paymentIntentId: k.id, chargeId: null, amountCents: 20000, idempotencyKey: 'ref:full', metadata: {} })).status, 'succeeded');
  assert.equal(state.calls.filter((x) => x.path === '/payment/reverse').length, 1);
});

test('webhook: signed, tied to its one open session, and the same database calls as Stripe\'s webhook', async () => {
  const { h, fake } = setup();
  const i = await intent(h, 'wh', 33300, 'manual', { reference: 'B-7' });
  const paid = await fake.pay(i.clientSecret!, VISA);
  const tx = (JSON.parse(paid.eventMessage) as { data: { transactionId: string } }).data.transactionId;
  const token = btoa('a-verifier-token-of-32-bytes-long!!');
  const body = JSON.stringify({ id: tx, type: 'cardTransaction' });
  const w = await helcimWebhook(h, body, await signHelcimWebhook(body, token, 'msg_1'), token);
  assert.ok(w.ok && w.event);
  const calls = paymentEventCalls(w.event!);
  assert.equal(calls[0]!.fn, 'payment_intent_event');
  assert.deepEqual([(calls[0]!.args.p as { status: string; reference: string }).status, (calls[0]!.args.p as { reference: string }).reference], ['requires_capture', 'B-7']);
  assert.equal((await helcimWebhook(h, body, await signHelcimWebhook(body, btoa('another-token-of-the-same-length!!!')), token)).ok, false);
  assert.equal((await h.confirmCheckout(i.id, paid.eventMessage)).status, 'requires_capture');
});

test('payouts are not on Helcim (no Connect)', async () => {
  const { h } = setup();
  await assert.rejects(h.createTransfer({ accountId: 'a', amountCents: 1, description: 'x', metadata: {}, idempotencyKey: 'k' }), /no Connect/);
});

test('HelcimPay.js hash: raw text, compact JSON, escaped unicode and slashes verify; a wrong secret does not', async () => {
  const data = { transactionId: '1', amount: '100.00', cardHolderName: 'Zoë Côté', warning: 'a/b' };
  const secret = 'st_secret';
  const pretty = `{ "data": { "transactionId": "1", "amount": "100.00", "cardHolderName": "Zoë Côté", "warning": "a/b" }, "hash": "${await sha256Hex(compactJson('{ "transactionId": "1", "amount": "100.00", "cardHolderName": "Zoë Côté", "warning": "a/b" }') + secret)}" }`;
  assert.ok(await verifyCheckoutHash(pretty, secret));
  const php = JSON.stringify(data).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).replace(/\//g, '\\/');
  assert.ok(await verifyCheckoutHash({ data, hash: await sha256Hex(php + secret) }, secret));
  assert.equal(await verifyCheckoutHash({ data, hash: await sha256Hex(php + secret) }, 'other'), null);
  assert.equal(rawMember('{"hash":"x","data":{"a":[1,{"b":"}"}]}}', 'data'), '{"a":[1,{"b":"}"}]}');
});

test('webhook signature: stale, wrong or missing is refused', async () => {
  const token = btoa('a-verifier-token-of-32-bytes-long!!');
  const body = '{"id":"25764674","type":"cardTransaction"}';
  const hdr = await signHelcimWebhook(body, token, 'msg_1', 1_800_000_000);
  await verifyHelcimWebhook(body, hdr, token, 1_800_000_010);
  await assert.rejects(verifyHelcimWebhook(body + ' ', hdr, token, 1_800_000_010), /does not match/);
  await assert.rejects(verifyHelcimWebhook(body, hdr, token, 1_800_001_000), /tolerance/);
  await assert.rejects(verifyHelcimWebhook(body, { ...hdr, id: null }, token), /Missing/);
});

test('cards: brand and last four only; Helcim\'s debit types count as debit', () => {
  assert.equal(cardOf({ cardNumber: '424242******4242', cardType: 'VI' })?.brand, 'visa');
  assert.equal(cardOf({ cardNumber: '4506******1234', cardType: 'DB' })?.funding, 'debit');
  assert.equal(cardOf({ cardNumber: '' }), null);
  assert.equal(helcimIntent({ id: 'hc_x', status: 'requires_payment_method', checkoutToken: 'ct_1', metadata: {}, capture: 'automatic' } as never).clientSecret, 'ct_1');
});

test('e-Transfer fallback: the email, the reference as the message and the exact amount', () => {
  const s = eTransferSteps({ email: 'pay@example.test', reference: 'ZL-1042', amountCents: 12345 });
  assert.deepEqual([s?.email, s?.message, s?.amount], ['pay@example.test', 'ZL-1042', '$123.45']);
  assert.equal(eTransferSteps({ email: '', reference: 'x', amountCents: 1 }), null);
});

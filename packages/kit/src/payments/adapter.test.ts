import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extendedRefused, formEncode, stripeAdapter, stripeKeyMode, StripeError, toIntent } from './adapter.ts';
import { fakePayments } from './fake.ts';
import { isProduction, paymentsFromEnv, PaymentsConfigError } from './provider.ts';
import { isLinkToken, linkTokenHash, newLinkToken } from './paylink.ts';
import { autoHoldStep, cardAccepted, extendedRefusedText, holdAmountStep, holdExpiresAt, holdNeedsRenewal, intentFacts, manualPaymentCheck, payCardStep, paymentEventCalls, splitCharge } from './steps.ts';
import { payoutSplit } from './flows.ts';

type Seen = { url: string; method: string; headers: Record<string, string>; body: URLSearchParams };
function mock(answers: Array<{ status?: number; json: unknown }>) {
  const seen: Seen[] = [];
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url, method: String(init.method), headers: init.headers as Record<string, string>, body: new URLSearchParams(String(init.body ?? '')) });
    const a = answers.shift() ?? { json: {} };
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, seen };
}
const KEY = 'sk_test_abc123';

test('stripe adapter: a hold asks for an extended authorization and falls back to a standard hold when Stripe refuses the request', async () => {
  const { f, seen } = mock([{ status: 400, json: { error: { message: 'This account is not eligible for the requested card features.', code: 'feature_not_enabled' } } }, { json: { id: 'pi_1', status: 'requires_payment_method', amount: 50000, client_secret: 'cs' } }]);
  const p = stripeAdapter(KEY, f);
  const i = await p.createIntent({ amountCents: 50000, customerId: 'cus_1', capture: 'manual', extendedHold: true, description: 'Deposit hold: ORD-1', metadata: { reference: 'ORD-1' }, idempotencyKey: 'payreq:1' });
  assert.equal(i.id, 'pi_1'); assert.equal(seen.length, 2);
  assert.equal(seen[0]!.body.get('payment_method_options[card][request_extended_authorization]'), 'if_available'); assert.equal(seen[0]!.headers['idempotency-key'], 'payreq:1:ext');
  assert.equal(seen[1]!.body.get('payment_method_options[card][request_extended_authorization]'), null); assert.equal(seen[1]!.headers['idempotency-key'], 'payreq:1');
  assert.equal(seen[1]!.body.get('capture_method'), 'manual'); assert.equal(seen[1]!.body.get('setup_future_usage'), 'off_session'); assert.equal(seen[1]!.body.get('metadata[reference]'), 'ORD-1');
  assert.equal(seen[1]!.headers.authorization, `Bearer ${KEY}`); assert.ok(seen[1]!.headers['stripe-version']);
});
test('stripe adapter: a charge never asks for an extended authorization, and a declined card is not retried as a standard hold', async () => {
  const a = mock([{ json: { id: 'pi_2', status: 'succeeded', amount: 100 } }]);
  await stripeAdapter(KEY, a.f).createIntent({ amountCents: 100, customerId: 'c', extendedHold: true, description: 'd', metadata: {}, idempotencyKey: 'k' });
  assert.equal(a.seen.length, 1); assert.equal(a.seen[0]!.body.get('payment_method_options[card][request_extended_authorization]'), null); assert.equal(a.seen[0]!.body.get('capture_method'), null);
  const b = mock([{ status: 402, json: { error: { message: 'Your card was declined.', code: 'card_declined', decline_code: 'generic_decline' } } }]);
  await assert.rejects(() => stripeAdapter(KEY, b.f).chargeOffSession({ amountCents: 100, customerId: 'c', paymentMethodId: 'pm', capture: 'manual', extendedHold: true, description: 'd', metadata: {}, idempotencyKey: 'k' }),
    (e: unknown) => e instanceof StripeError && e.code === 'card_declined' && !extendedRefused(e));
  assert.equal(b.seen.length, 1);
  assert.equal(b.seen[0]!.body.get('off_session'), 'true'); assert.equal(b.seen[0]!.body.get('confirm'), 'true');
});
test('stripe adapter: whole cents only, an idempotency key on every write, retries only on 429 and 5xx', async () => {
  const a = mock([]);
  const p = stripeAdapter(KEY, a.f);
  await assert.rejects(() => p.createIntent({ amountCents: 10.5, customerId: 'c', description: 'd', metadata: {}, idempotencyKey: 'k' }), /whole number of cents/);
  await assert.rejects(() => p.createTransfer({ accountId: 'acct_1', amountCents: 0, description: 'd', metadata: {}, idempotencyKey: 'k' }), /whole number of cents/);
  await assert.rejects(() => p.createIntent({ amountCents: 100, customerId: 'c', description: 'd', metadata: {}, idempotencyKey: '' }), /idempotency key/);
  await assert.rejects(() => p.refund({ paymentIntentId: null, chargeId: null, amountCents: 5, idempotencyKey: 'r', metadata: {} }), /no processor reference/);
  assert.equal(a.seen.length, 0, 'nothing reached Stripe');
  const b = mock([{ status: 500, json: {} }, { status: 429, json: {} }, { json: { id: 're_1', status: 'succeeded', amount: 5 } }]);
  assert.deepEqual(await stripeAdapter(KEY, b.f).refund({ paymentIntentId: 'pi_1', chargeId: null, amountCents: 5, idempotencyKey: 'refund:1', metadata: {} }), { id: 're_1', status: 'succeeded', amountCents: 5, failureReason: null });
  assert.deepEqual(b.seen.map((s) => s.headers['idempotency-key']), ['refund:1', 'refund:1', 'refund:1']);
  assert.throws(() => stripeAdapter('pk_test_public'), /not a secret key/); assert.throws(() => stripeAdapter(''), /missing/);
});
test('stripe adapter: Connect Express account, onboarding link and transfer', async () => {
  const a = mock([{ json: { id: 'acct_1', charges_enabled: false, payouts_enabled: false, details_submitted: false, country: 'CA', requirements: { currently_due: ['external_account'], disabled_reason: 'requirements.past_due' }, metadata: { party_id: 'p1' } } },
    { json: { url: 'https://connect.stripe.com/setup/x', expires_at: 1700000000 } }, { json: { id: 'tr_1', amount: 8500, amount_reversed: 0, currency: 'cad', destination: 'acct_1', reversed: false, metadata: { payout_id: 'po1' } } }]);
  const p = stripeAdapter(KEY, a.f);
  const acct = await p.createConnectAccount({ email: 'h@example.test', partyId: 'p1', idempotencyKey: 'connect:p1' });
  assert.deepEqual([acct.id, acct.payoutsEnabled, acct.currentlyDue], ['acct_1', false, ['external_account']]);
  assert.equal(a.seen[0]!.body.get('type'), 'express'); assert.equal(a.seen[0]!.body.get('capabilities[transfers][requested]'), 'true'); assert.equal(a.seen[0]!.body.get('metadata[party_id]'), 'p1');
  assert.equal((await p.createAccountLink({ accountId: 'acct_1', refreshUrl: 'https://s.test/r', returnUrl: 'https://s.test/done' })).url, 'https://connect.stripe.com/setup/x');
  const t = await p.createTransfer({ accountId: 'acct_1', amountCents: 8500, description: 'Payout BK-1', metadata: { payout_id: 'po1' }, idempotencyKey: 'payout:po1', sourceChargeId: 'ch_1', transferGroup: 'BK-1' });
  assert.deepEqual([t.id, t.amountCents, t.accountId], ['tr_1', 8500, 'acct_1']);
  assert.equal(a.seen[2]!.headers['idempotency-key'], 'payout:po1'); assert.equal(a.seen[2]!.body.get('destination'), 'acct_1'); assert.equal(a.seen[2]!.body.get('source_transaction'), 'ch_1');
});
test('stripe adapter: an intent is read with its card, expiry and the bank reason; never a card number', () => {
  const i = toIntent({ id: 'pi_1', status: 'requires_capture', amount: 50000, amount_capturable: 50000, currency: 'cad', customer: { id: 'cus_1' }, payment_method: { id: 'pm_1', card: { brand: 'visa', last4: '4242', exp_month: 4, exp_year: 2030, funding: 'credit', country: 'CA', fingerprint: 'fp' }, billing_details: { name: 'Pat Lee' } },
    latest_charge: { id: 'ch_1', failure_code: 'insufficient_funds', payment_method_details: { card: { capture_before: 1800000000, extended_authorization: { status: 'enabled' } } } }, last_payment_error: { code: 'payment_intent_payment_attempt_failed', message: 'failed' } });
  assert.deepEqual([i.customerId, i.paymentMethodId, i.chargeId, i.captureBefore, i.extendedAuth, i.lastErrorCode, i.card!.last4, i.card!.funding], ['cus_1', 'pm_1', 'ch_1', 1800000000, true, 'insufficient_funds', '4242', 'credit']);
  const facts = intentFacts(i);
  assert.equal(facts.capture_before, new Date(1800000000 * 1000).toISOString()); assert.ok(!JSON.stringify(facts).includes('fingerprint'));
  assert.equal(formEncode({ a: 1, b: ['x', 'y'], c: { k: 'v' }, d: undefined, e: null }), 'a=1&b%5B%5D=x&b%5B%5D=y&c%5Bk%5D=v');
});

test('provider: fail closed. Production takes only stripe with a live key and a webhook secret; a live key is refused elsewhere', () => {
  const live = { PAYMENTS_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_live_' + 'abcde' + 'fgh1234', STRIPE_WEBHOOK_SECRET: 'whse' + 'c_ab' + 'cdef' + 'gh12' + '34' };
  const prod = { ALMASH_ENV: 'production' };
  assert.equal(paymentsFromEnv({ ...prod, ...live }).mode, 'live');
  for (const [env, why] of [
    [{ ...prod }, /not set/], [{ ...prod, PAYMENTS_PROVIDER: 'fake' }, /fake payments provider is refused in production/], [{ NODE_ENV: 'production', PAYMENTS_PROVIDER: 'fake' }, /refused in production/],
    [{ ...prod, ...live, STRIPE_SECRET_KEY: 'sk_test_abc123' }, /test key is refused/], [{ ...prod, ...live, STRIPE_SECRET_KEY: '' }, /missing or is not/], [{ ...prod, ...live, STRIPE_SECRET_KEY: 'pk_li' + 've_ab' + 'cdefg' + 'h1234' }, /missing or is not/],
    [{ ...prod, ...live, STRIPE_WEBHOOK_SECRET: '' }, /STRIPE_WEBHOOK_SECRET is missing/], [{ ...prod, PAYMENTS_PROVIDER: 'paypal' }, /must be stripe or fake/],
    [{ ALMASH_ENV: 'staging', NODE_ENV: 'production', ...live }, /live Stripe key is refused outside production/], [{ ...live }, /refused outside production/]
  ] as Array<[Record<string, string>, RegExp]>) assert.throws(() => paymentsFromEnv(env), (e: unknown) => e instanceof PaymentsConfigError && why.test(e.message), JSON.stringify(env));
  assert.equal(paymentsFromEnv({}).mode, 'fake'); assert.equal(paymentsFromEnv({ PAYMENTS_PROVIDER: 'fake', ALMASH_ENV: 'staging', NODE_ENV: 'production' }).adapter.name, 'fake');
  assert.equal(paymentsFromEnv({ PAYMENTS_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_abc123', STRIPE_WEBHOOK_SECRET: 'whs' + 'ec_' + 'tes' + 't12' + '345' }).mode, 'test');
  assert.equal(isProduction({ NODE_ENV: 'production' }), true); assert.equal(isProduction({ NODE_ENV: 'production', ALMASH_ENV: 'staging' }), false);
  assert.deepEqual([stripeKeyMode('rk_live_' + 'abcde' + 'fgh12'), stripeKeyMode('sk_test_ab'), stripeKeyMode('sk_live_'), stripeKeyMode(undefined)], ['live', 'test', null, null]);
});

test('fake provider: holds, part capture, release, saved cards, off-session charges, refunds, idempotency', async () => {
  const p = fakePayments(() => Date.UTC(2026, 10, 13));
  const cus = (await p.createCustomer({ email: 'a@example.test', name: 'A', partyId: '11111111-1111-4111-8111-111111111111', idempotencyKey: 'c' })).id;
  const hold = await p.createIntent({ amountCents: 50000, customerId: cus, capture: 'manual', extendedHold: true, description: 'd', metadata: { reference: 'R1' }, idempotencyKey: 'h1' });
  assert.equal((await p.createIntent({ amountCents: 50000, customerId: cus, capture: 'manual', description: 'd', metadata: {}, idempotencyKey: 'h1' })).id, hold.id, 'same key, same intent');
  assert.equal((await p.confirm(hold.id, { number: '4000000000000002' })).lastErrorCode, 'card_declined');
  const held = await p.confirm(hold.id, { number: '4242424242424242', name: 'A' });
  assert.deepEqual([held.status, held.amountCapturableCents, held.extendedAuth, held.captureBefore], ['requires_capture', 50000, true, Date.UTC(2026, 10, 13) / 1000 + 30 * 86400]);
  await assert.rejects(() => p.captureIntent(hold.id, 'cap', 50001), /more than the amount held/);
  const cap = await p.captureIntent(hold.id, 'cap', 12000);
  assert.deepEqual([cap.status, cap.amountReceivedCents, cap.amountCapturableCents], ['succeeded', 12000, 0]);
  assert.equal((await p.captureIntent(hold.id, 'cap', 12000)).amountReceivedCents, 12000, 'a repeated capture is the same capture');
  await assert.rejects(() => p.cancelIntent(hold.id, 'v'), /Refund it/);
  await assert.rejects(() => p.refund({ paymentIntentId: hold.id, chargeId: null, amountCents: 12001, idempotencyKey: 'r1', metadata: {} }), /more than what is left/);
  const r = await p.refund({ paymentIntentId: hold.id, chargeId: null, amountCents: 2000, idempotencyKey: 'r1', metadata: {} });
  assert.equal((await p.refund({ paymentIntentId: hold.id, chargeId: null, amountCents: 2000, idempotencyKey: 'r1', metadata: {} })).id, r.id);
  // the saved card, charged and held with the person away
  const off = await p.chargeOffSession({ amountCents: 900, customerId: cus, paymentMethodId: held.paymentMethodId!, description: 'd', metadata: {}, idempotencyKey: 'o1' });
  assert.equal(off.status, 'succeeded');
  await assert.rejects(() => p.chargeOffSession({ amountCents: 900, customerId: 'cus_other', paymentMethodId: held.paymentMethodId!, description: 'd', metadata: {}, idempotencyKey: 'o2' }), /does not belong/);
  p.refuseExtended = true;
  const std = await p.chargeOffSession({ amountCents: 30000, customerId: cus, paymentMethodId: held.paymentMethodId!, capture: 'manual', extendedHold: true, description: 'd', metadata: {}, idempotencyKey: 'o3' });
  assert.deepEqual([std.status, std.extendedAuth, std.captureBefore], ['requires_capture', false, Date.UTC(2026, 10, 13) / 1000 + 7 * 86400]);
  assert.equal((await p.cancelIntent(std.id, 'v')).status, 'canceled');
  // a debit card gets no extended authorization; a setup saves a card with no money
  const setup = await p.createCardSetup({ customerId: cus, description: 'd', metadata: {}, idempotencyKey: 's1' });
  const saved = await p.confirm(setup.id, { number: '4000056655665556' });
  assert.deepEqual([saved.status, saved.amountCents, saved.setup, saved.card!.funding], ['succeeded', 0, true, 'debit']);
  // the browser confirms a hold whose extended authorization Stripe refuses: it stays unconfirmed until standardHold
  const h2 = await p.createIntent({ amountCents: 100, customerId: cus, capture: 'manual', extendedHold: true, description: 'd', metadata: {}, idempotencyKey: 'h2' });
  const refused = await p.confirm(h2.id, { number: '4242424242424242' });
  assert.ok(extendedRefusedText(refused.lastError)); assert.equal(refused.status, 'requires_payment_method');
  await p.standardHold(h2.id, 'std'); assert.equal((await p.confirm(h2.id, { number: '4242424242424242' })).status, 'requires_capture');
});
test('fake provider: Connect accounts are paid only once onboarded, once per key, within the balance', async () => {
  const p = fakePayments();
  const a = await p.createConnectAccount({ email: 'h@example.test', partyId: 'p1', idempotencyKey: 'connect:p1' });
  assert.equal((await p.createConnectAccount({ email: 'h@example.test', partyId: 'p1', idempotencyKey: 'connect:p1' })).id, a.id);
  await assert.rejects(() => p.createTransfer({ accountId: a.id, amountCents: 100, description: 'd', metadata: {}, idempotencyKey: 't1' }), /onboarding is not finished/);
  assert.match((await p.createAccountLink({ accountId: a.id, refreshUrl: 'https://s.test/r', returnUrl: 'https://s.test/d' })).url, /^https:\/\/connect\.example\.test\/setup\//);
  assert.equal((await p.completeOnboarding(a.id, { currentlyDue: ['external_account'] })).payoutsEnabled, false);
  assert.equal((await p.completeOnboarding(a.id)).payoutsEnabled, true);
  p.balanceCents = 150;
  const t = await p.createTransfer({ accountId: a.id, amountCents: 100, description: 'd', metadata: { payout_id: 'x' }, idempotencyKey: 't1' });
  assert.equal((await p.createTransfer({ accountId: a.id, amountCents: 100, description: 'd', metadata: {}, idempotencyKey: 't1' })).id, t.id);
  assert.equal(p.transfers().length, 1); assert.equal(p.balanceCents, 50);
  await assert.rejects(() => p.createTransfer({ accountId: a.id, amountCents: 100, description: 'd', metadata: {}, idempotencyKey: 't2' }), /insufficient available funds/);
  assert.equal((await p.reverseTransfer({ transferId: t.id, idempotencyKey: 'rev1' })).reversed, true); assert.equal(p.balanceCents, 150);
});

test('steps: card rules, hold steps, the split of one charge, manual limits, link tokens, payout split', async () => {
  assert.equal(payCardStep('charge', 'requires_capture', true), 'capture'); assert.equal(payCardStep('charge', 'requires_capture', false), 'refuse');
  assert.equal(payCardStep('hold', 'requires_capture', true), 'settle'); assert.equal(payCardStep('setup', 'succeeded', false), 'settle'); assert.equal(payCardStep('charge', 'requires_payment_method', false), 'settle');
  assert.equal(cardAccepted('debit', ['credit']), false); assert.equal(cardAccepted('credit', ['credit']), true); assert.equal(cardAccepted('unknown', ['credit']), false); assert.equal(cardAccepted(null), false);
  assert.deepEqual(holdAmountStep(50000, 100000), { reask: true, amountCents: 100000 }); assert.deepEqual(holdAmountStep(50000, 50000), { reask: false }); assert.deepEqual(holdAmountStep(50000, null), { reask: false });
  assert.deepEqual(autoHoldStep({ status: 'requires_capture' }), { next: 'settle' });
  assert.deepEqual(autoHoldStep({ status: 'requires_action' }), { next: 'failed', reason: 'the bank wants the cardholder to approve the hold', cancel: true });
  assert.deepEqual(autoHoldStep({ status: 'requires_payment_method', lastError: 'Your card has insufficient funds.' }), { next: 'failed', reason: 'Your card has insufficient funds.', cancel: false });
  assert.deepEqual(autoHoldStep(null, new StripeError('needs auth', 402, 'authentication_required', null)), { next: 'failed', reason: 'the bank wants the cardholder to approve the hold', cancel: false });
  assert.equal(autoHoldStep(null).next, 'failed');
  const placed = Date.UTC(2026, 10, 1);
  assert.equal(holdExpiresAt(placed, null), placed + 7 * 86_400_000 - 6 * 3_600_000); assert.equal(holdExpiresAt(placed, 1800000000, 0), 1800000000000);
  assert.equal(holdNeedsRenewal(placed + 86_400_000, placed + 10 * 86_400_000, placed + 3_600_000), true); assert.equal(holdNeedsRenewal(placed + 20 * 86_400_000, placed + 10 * 86_400_000, placed), false);
  assert.deepEqual(splitCharge([{ part: 'balance', openCents: 4000 }, { part: 'fees', openCents: 1000 }, { part: 'nothing', openCents: 0 }]), { totalCents: 5000, allocations: [{ part: 'balance', amountCents: 4000 }, { part: 'fees', amountCents: 1000 }] });
  assert.deepEqual(splitCharge([{ part: 'balance', openCents: 4000 }, { part: 'fees', openCents: 1000 }], 4500).allocations, [{ part: 'balance', amountCents: 4000 }, { part: 'fees', amountCents: 500 }]);
  assert.throws(() => splitCharge([{ part: 'a', openCents: 100 }], 101), /more than what is open/); assert.throws(() => splitCharge([]), /nothing open/);
  assert.equal(manualPaymentCheck({ amountCents: 100, method: 'cash', owner: false, roleLimitCents: null }).ok, false, 'no limit set: refused');
  assert.equal(manualPaymentCheck({ amountCents: 20001, method: 'cash', owner: false, roleLimitCents: 20000 }).ok, false); assert.equal(manualPaymentCheck({ amountCents: 20000, method: 'cash', owner: false, roleLimitCents: 20000 }).ok, true);
  assert.equal(manualPaymentCheck({ amountCents: 9e8, method: 'etransfer', owner: true, roleLimitCents: null }).ok, true); assert.equal(manualPaymentCheck({ amountCents: 5, method: 'card', owner: true, roleLimitCents: null }).ok, false);
  const t = newLinkToken(); assert.ok(isLinkToken(t)); assert.notEqual(newLinkToken(), t); assert.match(await linkTokenHash(t), /^[0-9a-f]{64}$/);
  for (const bad of ['', 'short', 'a'.repeat(65), '../../etc/passwd'.padEnd(24, 'x'), 12345, null]) assert.equal(isLinkToken(bad), false);
  assert.deepEqual(payoutSplit(10000, 1500), { payeeCents: 8500, platformCents: 1500 }); assert.deepEqual(payoutSplit(999, 1250, 30), { payeeCents: 845, platformCents: 154 });
  assert.deepEqual(payoutSplit(20, 0, 50), { payeeCents: 0, platformCents: 20 }); assert.throws(() => payoutSplit(100, 10001)); assert.throws(() => payoutSplit(10.5, 100));
});
test('webhook events map to the database calls; unknown events map to none', () => {
  const ev = (type: string, object: Record<string, unknown>) => paymentEventCalls({ type, data: { object } });
  assert.deepEqual(ev('payment_intent.succeeded', { object: 'payment_intent', id: 'pi_1', status: 'succeeded', amount: 500, amount_received: 500, latest_charge: 'ch_1', metadata: { reference: 'R1' } })[0]!.args.p,
    { id: 'pi_1', setup: false, status: 'succeeded', amount: 500, amount_capturable: 0, amount_received: 500, currency: 'cad', charge_id: 'ch_1', customer_id: null, method_id: null, error: null, error_code: null, reference: 'R1', purpose: null, description: null, email: null });
  assert.equal(ev('setup_intent.succeeded', { object: 'setup_intent', id: 'seti_1', status: 'succeeded' })[0]!.args.p.setup, true);
  assert.deepEqual(ev('charge.refunded', { object: 'charge', id: 'ch_1', payment_intent: 'pi_1', amount_refunded: 300 })[0], { fn: 'refund_event', args: { p: { refund_id: 'ch_1:300', status: 'succeeded', amount: 300, intent_id: 'pi_1', charge_id: 'ch_1', total: true } } });
  assert.equal(ev('charge.refunded', { object: 'charge', id: 'ch_1', refunds: { data: [{ id: 're_1', status: 'succeeded', amount: 100 }, { id: 're_2', status: 'pending', amount: 200 }] } }).length, 2);
  assert.equal(ev('charge.dispute.created', { object: 'dispute', id: 'dp_1', status: 'needs_response', amount: 500, charge: 'ch_1', evidence_details: { due_by: 1800000000 } })[0]!.args.p.evidence_due_at, new Date(1800000000000).toISOString());
  assert.deepEqual(ev('account.updated', { object: 'account', id: 'acct_1', payouts_enabled: true, metadata: { party_id: 'p1' }, requirements: { currently_due: [] } })[0]!.args.p,
    { account_id: 'acct_1', party_id: 'p1', charges_enabled: false, payouts_enabled: true, details_submitted: false, country: null, currently_due: [], disabled_reason: null });
  assert.equal(ev('transfer.reversed', { object: 'transfer', id: 'tr_1', amount: 100, amount_reversed: 100, reversed: true, metadata: { payout_id: 'po1' } })[0]!.fn, 'payout_transfer_event');
  assert.deepEqual(ev('customer.created', { object: 'customer', id: 'cus_1' }), []); assert.deepEqual(ev('payment_intent.succeeded', { object: 'charge' }), []);
});

test('capture re-check: a capture that fails because the payment was already captured reads as captured; a real failure still throws', async () => {
  const { captureChecked } = await import('./flows.ts');
  const p = fakePayments();
  const cus = (await p.createCustomer({ email: 'a@example.test', name: 'A', partyId: 'p1', idempotencyKey: 'c1' })).id;
  const i = await p.createIntent({ amountCents: 2500, customerId: cus, capture: 'manual', description: 'd', metadata: {}, idempotencyKey: 'cap-1' });
  await p.confirm(i.id, { number: '4242424242424242' });
  await p.captureIntent(i.id, 'first-settlement');
  const again = await captureChecked(p, i.id, 'second-settlement');
  assert.equal(again.status, 'succeeded', 'the other settlement captured it: never marked failed');
  const j = await p.createIntent({ amountCents: 2500, customerId: cus, capture: 'manual', description: 'd', metadata: {}, idempotencyKey: 'cap-2' });
  await assert.rejects(() => captureChecked(p, j.id, 'k'), /could not be captured/, 'not authorized, not captured: the error stands');
});

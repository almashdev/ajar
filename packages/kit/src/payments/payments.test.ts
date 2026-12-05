import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkoutSession, readWebhook, refund, signTestWebhook } from './stripe.ts';

const c = { secretKey: 'sk_test_x', webhookSecret: 'whsec_test' };
test('checkout: whole cents only, idempotency key from the reference, form body', async () => {
  let req: { init: RequestInit } | null = null;
  const f = (async (_u: string, init: RequestInit) => { req = { init }; return new Response(JSON.stringify({ id: 'cs_1', url: 'https://pay.example.test/cs_1' }), { status: 200 }); }) as unknown as typeof fetch;
  const r = await checkoutSession(c, { amountCents: 1299, name: 'Mug', successUrl: 'https://s.test/ok', cancelUrl: 'https://s.test/no', reference: 'order-9' }, f);
  assert.equal(r.ok, true); const h = req!.init.headers as Record<string, string>; assert.equal(h['idempotency-key'], 'checkout:order-9'); assert.match(String(req!.init.body), /unit_amount%5D=1299/);
  assert.equal((await checkoutSession(c, { amountCents: 12.5, name: 'x', successUrl: 'a', cancelUrl: 'b', reference: 'r' }, f)).ok, false);
  const e = (async () => new Response(JSON.stringify({ error: { message: 'No such payment' } }), { status: 404 })) as unknown as typeof fetch;
  assert.deepEqual(await refund(c, 'pi_1', 500, 'o9', e), { ok: false, error: 'No such payment', status: 404 });
});
test('webhooks: verified on the raw body, stale, tampered and unsigned are refused', () => {
  const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: {} } });
  const now = Date.now(); const sig = signTestWebhook(c.webhookSecret, body, now);
  assert.equal(readWebhook(c, body, sig, now).ok, true);
  assert.deepEqual(readWebhook(c, body + ' ', sig, now), { ok: false, reason: 'bad_signature' });
  assert.deepEqual(readWebhook(c, body, sig, now + 3600_000), { ok: false, reason: 'stale' });
  assert.deepEqual(readWebhook(c, body, null, now), { ok: false, reason: 'no_header' });
  assert.deepEqual(readWebhook({ secretKey: 'x' }, body, sig, now), { ok: false, reason: 'no_secret' });
  const junk = 'not json'; assert.deepEqual(readWebhook(c, junk, signTestWebhook(c.webhookSecret, junk, now), now), { ok: false, reason: 'bad_json' });
});

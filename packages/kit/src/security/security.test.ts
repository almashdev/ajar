import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cspHeader, newNonce, securityHeaders } from './csp.ts';
import { applySecurity } from './headers.ts';
import { crossSiteWriteRefused, unusedFrameworkPath } from './request-guard.ts';
import { safeNext } from './safe-next.ts';
import { signTimestamped, verifyPlain, verifyTimestamped } from './webhook.ts';
import { addressKey, rateCheck, RATE_CHECK_SQL, WindowLimiter } from './rate.ts';
import { verifyTurnstile } from './turnstile.ts';
import { checkUpload, storageKey, RULES } from './upload.ts';
import { createHmac } from 'node:crypto';

test('csp: nonce on scripts, no unsafe-eval, frames none, optional Stripe and Turnstile', () => {
  const n = newNonce();
  const base = cspHeader(n);
  assert.match(base, new RegExp(`script-src 'self' 'nonce-${n.replace(/[+/=]/g, '.')}'`));
  assert.ok(!/unsafe-eval|unsafe-inline.*script-src/.test(base));
  assert.match(base, /frame-ancestors 'none'/); assert.match(base, /frame-src 'none'/); assert.match(base, /base-uri 'none'/); assert.match(base, /object-src 'none'/);
  assert.ok(!/stripe|cloudflare/.test(base));
  const full = cspHeader(n, { stripe: true, turnstile: true, connectOrigins: ['https://api.biz.example.test'], upgrade: false });
  assert.match(full, /js\.stripe\.com/); assert.match(full, /challenges\.cloudflare\.com/); assert.match(full, /api\.biz\.example\.test/); assert.ok(!/upgrade-insecure/.test(full));
  assert.notEqual(newNonce(), newNonce());
});

test('applySecurity sets the full header set once per response', () => {
  const h = new Headers();
  const { nonce } = applySecurity(h);
  assert.equal(h.get('x-nonce'), nonce);
  for (const k of ['Strict-Transport-Security', 'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Content-Security-Policy']) assert.ok(h.get(k), k);
  assert.match(h.get('Strict-Transport-Security')!, /max-age=63072000/);
  const e = new Headers(); applySecurity(e, { embeddable: true });
  assert.equal(e.get('X-Frame-Options'), null); assert.match(e.get('Content-Security-Policy')!, /frame-ancestors \*/);
  assert.ok(securityHeaders()['X-Content-Type-Options'] === 'nosniff');
});

test('cross-site writes are refused; signed senders and reads are not', () => {
  const u = 'https://biz.example.test/orders';
  assert.equal(crossSiteWriteRefused('POST', u, 'https://evil.example.test', null), true);
  assert.equal(crossSiteWriteRefused('POST', u, 'https://biz.example.test', 'same-origin'), false);
  assert.equal(crossSiteWriteRefused('POST', u, 'https://www.biz.example.test', null), false, 'www counts as the same site');
  assert.equal(crossSiteWriteRefused('POST', u, null, 'cross-site'), true);
  assert.equal(crossSiteWriteRefused('POST', u, 'null', 'cross-site'), true);
  assert.equal(crossSiteWriteRefused('DELETE', u, 'not a url', null), true);
  assert.equal(crossSiteWriteRefused('GET', u, 'https://evil.example.test', 'cross-site'), false);
  assert.equal(crossSiteWriteRefused('POST', 'https://biz.example.test/api/webhooks/stripe', 'https://x.example.test', 'cross-site'), false);
  assert.equal(crossSiteWriteRefused('POST', 'https://biz.example.test/internal/v1/actions', null, 'cross-site'), false);
  assert.equal(crossSiteWriteRefused('POST', 'https://biz.example.test/api/hook', 'https://x.example.test', null, ['/api/hook']), false);
  assert.equal(unusedFrameworkPath('/_next/image'), true); assert.equal(unusedFrameworkPath('/images/a.png'), false);
});

test('safeNext keeps relative paths and refuses everything that can leave the site', () => {
  assert.equal(safeNext('/staff/orders?tab=open#top'), '/staff/orders?tab=open#top');
  for (const bad of ['//evil.example.test', 'https://evil.example.test', '/\\evil.example.test', 'javascript:alert(1)', '/%2F%2Fevil.example.test', '/a\nb', '', null, undefined, 'staff', '/%5Cevil.example.test', '/http:evil']) assert.equal(safeNext(bad as string, '/home'), '/home', String(bad));
  assert.equal(safeNext('/' + 'a'.repeat(3000), '/x'), '/x');
});

test('webhooks: timestamped and plain signatures on the raw body, failing closed', () => {
  const body = '{"id":"evt_1"}', secret = 'whsec_test';
  const header = signTimestamped(secret, body, 1_000_000_000_000);
  const v = (over = {}) => verifyTimestamped({ secret, header, rawBody: body, now: 1_000_000_000_000, ...over });
  assert.deepEqual(v(), { ok: true });
  assert.deepEqual(v({ rawBody: body + ' ' }), { ok: false, reason: 'bad_signature' });
  assert.deepEqual(v({ secret: 'other' }), { ok: false, reason: 'bad_signature' });
  assert.deepEqual(v({ secret: undefined }), { ok: false, reason: 'no_secret' });
  assert.deepEqual(v({ header: null }), { ok: false, reason: 'no_header' });
  assert.deepEqual(v({ header: 'garbage' }), { ok: false, reason: 'bad_format' });
  assert.deepEqual(v({ now: 1_000_000_000_000 + 301_000 }), { ok: false, reason: 'stale' });
  const plain = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
  assert.deepEqual(verifyPlain({ secret, header: plain, rawBody: body }), { ok: true });
  assert.equal(verifyPlain({ secret, header: plain, rawBody: 'x' }).ok, false);
  assert.equal(verifyPlain({ secret: '', header: plain, rawBody: body }).ok, false);
});

test('rate: address keys are salted and day-scoped; the limiter allows N then refuses; the SQL check fails closed', async () => {
  const a = await addressKey('203.0.113.7', 'salt', '2026-11-12'), b = await addressKey('203.0.113.7', 'salt', '2026-11-13'), c = await addressKey('203.0.113.7', 'other', '2026-11-12');
  assert.match(a!, /^[0-9a-f]{16}$/); assert.notEqual(a, b); assert.notEqual(a, c); assert.ok(!a!.includes('203'));
  assert.equal(await addressKey(null, 's'), null);
  const l = new WindowLimiter(3); const r = [1, 2, 3, 4].map(() => l.take('k', 1000));
  assert.deepEqual(r, [true, true, true, false]); assert.equal(l.take('other', 1000), true); assert.equal(l.take('k', 1000 + 60_001), true);
  assert.equal(await rateCheck({ query: async () => [{ ok: false }] } as never, 'k', 10, '1 hour'), false);
  assert.equal(await rateCheck({ query: async () => [{ ok: true }] } as never, 'k', 10, '1 hour'), true);
  // fails closed: an error (a missing grant, no such function), no row, or anything but a plain true refuses the call
  const seen: unknown[] = [];
  assert.equal(await rateCheck({ query: async () => { throw new Error('permission denied for function rate_check'); } } as never, 'k', 10, '1 hour', (e) => seen.push(e)), false);
  assert.equal(seen.length, 1);
  assert.equal(await rateCheck({ query: async () => { throw new Error('db'); } } as never, 'k', 10, '1 hour', () => { throw new Error('logger down'); }), false);
  assert.equal(await rateCheck({ query: async () => [] } as never, 'k', 10, '1 hour'), false);
  assert.equal(await rateCheck({ query: async () => [{ ok: null }] } as never, 'k', 10, '1 hour'), false);
  // the statement has no casts, so it matches the template's app.rate_check(text, integer, text) (sql/tests/02_rate_and_audit.sql runs it)
  let text = ''; let params: readonly unknown[] = [];
  await rateCheck({ query: async (t: string, p: readonly unknown[]) => { text = t; params = p; return [{ ok: true }]; } } as never, 'k', 10, '1 hour');
  assert.equal(text, 'select app.rate_check($1, $2, $3) as ok'); assert.equal(text, RATE_CHECK_SQL); assert.deepEqual(params, ['k', 10, '1 hour']);
});

test('turnstile fails closed with a secret and no valid answer', async () => {
  const yes = (async () => new Response(JSON.stringify({ success: true }))) as unknown as typeof fetch;
  const no = (async () => new Response(JSON.stringify({ success: false }))) as unknown as typeof fetch;
  const boom = (async () => { throw new Error('net'); }) as unknown as typeof fetch;
  assert.equal(await verifyTurnstile({ secret: 's', token: 't', fetcher: yes }), true);
  assert.equal(await verifyTurnstile({ secret: 's', token: 't', fetcher: no }), false);
  assert.equal(await verifyTurnstile({ secret: 's', token: 't', fetcher: boom }), false);
  assert.equal(await verifyTurnstile({ secret: 's', token: '', fetcher: yes }), false);
  assert.equal(await verifyTurnstile({ secret: undefined, token: 't' }), false);
  assert.equal(await verifyTurnstile({ secret: undefined, token: 't', allowMissingSecret: true }), true);
});

test('uploads: size cap, type from bytes not names, keys built by the server', () => {
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]); const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]); const pdf = new TextEncoder().encode('%PDF-1.7 x');
  assert.deepEqual(checkUpload(jpg, RULES.photo), { ok: true, ext: 'jpg', contentType: 'image/jpeg' });
  assert.equal(checkUpload(png, RULES.photo).ok, true);
  assert.equal(checkUpload(pdf, RULES.photo).ok, false, 'a PDF is not a photo');
  assert.equal(checkUpload(pdf, RULES.document).ok, true);
  assert.equal(checkUpload(new TextEncoder().encode('<script>alert(1)</script>'), RULES.document).ok, false, 'html named .jpg');
  assert.equal(checkUpload(new Uint8Array(0), RULES.photo).ok, false);
  assert.equal(checkUpload(new Uint8Array(RULES.photo.maxBytes + 1), RULES.photo).ok, false);
  const k = storageKey('zillions/artwork', 'png', new Date('2026-11-05T00:00:00Z'));
  assert.match(k, /^zillions\/artwork\/2026\/11\/[0-9a-f-]{36}\.png$/);
  assert.throws(() => storageKey('../etc', 'png')); assert.throws(() => storageKey('a//b', 'png'));
});

// reference-platform hotfix 3420: the Payment Element's frames and Link need these origins, and wallets need the Permissions-Policy grant.
test('csp: Stripe Payment Element subdomain frames, Link, and the wallet permission', () => {
  const p = Object.fromEntries(cspHeader('n', { stripe: true }).split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k!, v]; }));
  for (const o of ['https://js.stripe.com', 'https://*.js.stripe.com']) { assert.ok(p['script-src']!.includes(o), `script-src ${o}`); assert.ok(p['frame-src']!.includes(o), `frame-src ${o}`); }
  for (const o of ['https://hooks.stripe.com', 'https://link.com', 'https://*.link.com']) assert.ok(p['frame-src']!.includes(o), `frame-src ${o}`);
  assert.ok(p['connect-src']!.includes('https://api.stripe.com') && p['connect-src']!.includes('https://*.link.com'));
  assert.ok(!/link\.com|stripe/.test(cspHeader('n')), 'no Stripe origin unless stripe is on');
  assert.match(securityHeaders()['Permissions-Policy']!, /payment=\(self "https:\/\/js\.stripe\.com" "https:\/\/\*\.js\.stripe\.com" "https:\/\/secure\.helcim\.app"\)/);
});

test('csp: HelcimPay.js script, modal and API only when helcim is on', () => {
  const p = Object.fromEntries(cspHeader('n', { helcim: true }).split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k!, v]; }));
  for (const d of ['script-src', 'frame-src', 'connect-src']) assert.ok(p[d]!.includes('https://secure.helcim.app'), d);
  assert.ok(!/helcim/.test(cspHeader('n', { stripe: true })), 'no Helcim origin unless helcim is on');
});

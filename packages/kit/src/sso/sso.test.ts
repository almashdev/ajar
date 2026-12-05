import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeHub } from './fake-hub.ts';
import { HubKeys, MemoryJtiStore, verifyAssertion } from './verify.ts';
import { applyCheck, moneyAllowed, newSession, open, seal, standing, HUB_GRACE_S } from './session.ts';
import { beginSignIn, readFlowCookie } from './flow.ts';

const staff = { id: '5d0c6c1e-0000-4000-8000-000000000001', email: 'pat@example.test', name: 'Pat Example', role: 'finance', functions: ['refunds'] };
const ROLES = ['admin', 'finance', 'support'];

async function setup() {
  const hub = await FakeHub.create();
  const server = await hub.listen({ staff, redirects: { zillions: 'http://zillions.test/sso/callback' } });
  const keys = new HubKeys(server.url);
  return { hub, server, keys, jti: new MemoryJtiStore() };
}
const opts = (s: Awaited<ReturnType<typeof setup>>, nonce: string, extra = {}) => ({ slug: 'zillions', nonce, roles: ROLES, jti: s.jti, keys: s.keys, ...extra });

test('a good assertion verifies and its claims come back', async () => {
  const s = await setup();
  try {
    const t = await s.hub.assertion({ aud: 'zillions', nonce: 'n1', staff });
    const r = await verifyAssertion(t, opts(s, 'n1'));
    assert.equal(r.ok, true);
    if (r.ok) { assert.equal(r.claims.role, 'finance'); assert.deepEqual(r.claims.functions, ['refunds']); assert.equal(r.claims.aal, 'aal2'); }
  } finally { await s.server.close(); }
});

test('every refusal in spec 6.5, one by one', async () => {
  const s = await setup();
  try {
    const bad = async (name: string, reason: string, o: Parameters<FakeHub['assertion']>[0], extra = {}) => {
      const r = await verifyAssertion(await s.hub.assertion(o), opts(s, 'n1', extra));
      assert.deepEqual(r, { ok: false, reason }, name);
    };
    await bad('wrong alg', 'bad_alg', { aud: 'zillions', nonce: 'n1', staff, header: { alg: 'HS256' } });
    await bad('wrong typ', 'bad_typ', { aud: 'zillions', nonce: 'n1', staff, header: { typ: 'JWT' } });
    await bad('unknown kid', 'unknown_kid', { aud: 'zillions', nonce: 'n1', staff, header: { kid: 'nope' } });
    await bad('another business', 'bad_audience', { aud: 'cleanguys', nonce: 'n1', staff });
    await bad('issuer', 'bad_issuer', { aud: 'zillions', nonce: 'n1', staff, overrides: { iss: 'https://evil.example.test' } });
    await bad('expired', 'expired', { aud: 'zillions', nonce: 'n1', staff, now: Date.now() - 10 * 60_000 });
    await bad('not yet valid', 'not_yet_valid', { aud: 'zillions', nonce: 'n1', staff, now: Date.now() + 10 * 60_000 });
    await bad('too old but unexpired', 'too_old', { aud: 'zillions', nonce: 'n1', staff, overrides: { exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000) - 400 } });
    await bad('nonce', 'bad_nonce', { aud: 'zillions', nonce: 'other', staff });
    await bad('no second factor', 'no_second_factor', { aud: 'zillions', nonce: 'n1', staff: { ...staff, aal: 'aal1' } });
    await bad('unknown role', 'unknown_role', { aud: 'zillions', nonce: 'n1', staff: { ...staff, role: 'wizard' } });
    // tampered payload keeps a valid shape but fails the signature
    const t = await s.hub.assertion({ aud: 'zillions', nonce: 'n1', staff });
    const [h, p, sig] = t.split('.');
    const forged = JSON.parse(Buffer.from(p!, 'base64url').toString()); forged.role = 'admin';
    const r = await verifyAssertion(`${h}.${Buffer.from(JSON.stringify(forged)).toString('base64url')}.${sig}`, opts(s, 'n1'));
    assert.deepEqual(r, { ok: false, reason: 'bad_signature' });
    assert.deepEqual(await verifyAssertion('not.a.token', opts(s, 'n1')), { ok: false, reason: 'malformed' });
    // another hub's key signs a token with the right kid: refused
    const rogue = await FakeHub.create('hub-test-1');
    assert.deepEqual(await verifyAssertion(await rogue.assertion({ aud: 'zillions', nonce: 'n1', staff }), opts(s, 'n1')), { ok: false, reason: 'bad_signature' });
  } finally { await s.server.close(); }
});

test('a jti is accepted once; the key set is never taken from the token', async () => {
  const s = await setup();
  try {
    const t = await s.hub.assertion({ aud: 'zillions', nonce: 'n1', staff });
    assert.equal((await verifyAssertion(t, opts(s, 'n1'))).ok, true);
    assert.deepEqual(await verifyAssertion(t, opts(s, 'n1')), { ok: false, reason: 'replayed' });
    assert.throws(() => new HubKeys('not a url'));
  } finally { await s.server.close(); }
});

test('the full flow against the fake hub: authorize, code, exchange, verify, session, check, revoke', async () => {
  const s = await setup();
  try {
    const start = beginSignIn({ slug: 'zillions', hubPublicUrl: s.server.url, next: '//evil.example.test' });
    assert.equal(start.next, '/staff', 'an unsafe next falls back');
    const redirect = await fetch(start.url, { redirect: 'manual' });
    const loc = new URL(redirect.headers.get('location')!);
    assert.equal(loc.searchParams.get('state'), start.state);
    const cookieValue = start.cookie.split('=').slice(1).join('=').split(';')[0];
    const flow = readFlowCookie(cookieValue, loc.searchParams.get('state'));
    assert.ok(flow && flow.nonce === start.nonce);
    assert.equal(readFlowCookie(cookieValue, 'other-state'), null);
    const ex = await fetch(`${s.server.url}/internal/v1/sso/exchange`, { method: 'POST', body: JSON.stringify({ code: loc.searchParams.get('code') }) });
    const { assertion } = (await ex.json()) as { assertion: string };
    const v = await verifyAssertion(assertion, opts(s, flow!.nonce));
    assert.equal(v.ok, true);
    if (!v.ok) return;
    const secret = 'x'.repeat(40);
    const sess = newSession({ ...v.claims, sub: v.claims.sub });
    const sealed = await seal(sess, secret);
    assert.deepEqual((await open(sealed, secret))?.role, 'finance');
    assert.equal(await open(sealed, 'y'.repeat(40)), null, 'wrong secret');
    assert.equal(await open(sealed.slice(0, -2) + 'AA', secret), null, 'tampered');
    // the 5 minute check
    const now = sess.checked_at;
    assert.deepEqual(standing(sess, false, now + 60), { state: 'ok' });
    assert.deepEqual(standing(sess, false, now + 301), { state: 'check' });
    assert.deepEqual(standing(sess, true, now), { state: 'ended', why: 'revoked' });
    const chk = (await (await fetch(`${s.server.url}/internal/v1/sso/check`, { method: 'POST', body: JSON.stringify({ sid: sess.sid }) })).json()) as { active: boolean };
    assert.ok(applyCheck(sess, chk as never, now + 400)!.checked_at === now + 400);
    s.server.revoke(sess.sid);
    const chk2 = (await (await fetch(`${s.server.url}/internal/v1/sso/check`, { method: 'POST', body: JSON.stringify({ sid: sess.sid }) })).json()) as { active: boolean };
    assert.equal(applyCheck(sess, chk2 as never), null, 'inactive ends the session');
  } finally { await s.server.close(); }
});

test('hub unreachable: 30 minutes of grace, money refused, then the session ends', () => {
  const sess = newSession({ sid: 's', sub: 'u', role: 'finance', functions: [], aal: 'aal2', sfa: 1000, mv: 1 }, 1000);
  assert.deepEqual(standing(sess, false, 1000 + 600, false), { state: 'grace' });
  assert.deepEqual(moneyAllowed(sess, { state: 'grace' }, 1000 + 600), { allowed: false, reason: 'hub_unavailable' });
  assert.deepEqual(standing(sess, false, 1000 + HUB_GRACE_S + 1, false), { state: 'ended', why: 'hub_silent' });
  // step-up: a second factor older than 15 minutes is not enough for money
  assert.deepEqual(moneyAllowed(sess, { state: 'ok' }, 1000 + 16 * 60), { allowed: false, reason: 'step_up' });
  assert.deepEqual(moneyAllowed(sess, { state: 'ok' }, 1000 + 14 * 60), { allowed: true });
});

test('a changed membership version replaces the role', () => {
  const sess = newSession({ sid: 's', sub: 'u', role: 'support', functions: [], aal: 'aal2', sfa: 1, mv: 1 }, 1000);
  const next = applyCheck(sess, { active: true, role: 'admin', functions: ['x'], mv: 2 }, 1100)!;
  assert.equal(next.role, 'admin'); assert.equal(next.mv, 2);
});

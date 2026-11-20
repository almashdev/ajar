import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bearerToken, foldIdentity, matchRoute, MOBILE_ROUTES, readNotify, readSearch, readSignIn } from './contract.ts';

test('every route matches itself and nothing else', () => {
  for (const r of MOBILE_ROUTES) {
    const m = matchRoute(r.method, r.path.replace(':id', 'abc-123'));
    assert.ok(m, r.path);
    assert.equal(m.route, r);
  }
  assert.equal(matchRoute('DELETE', '/me'), null);
  assert.equal(matchRoute('GET', '/listings/../../etc'), null);
  assert.equal(matchRoute('GET', '/listings/a%2Fb'), null);
  assert.equal(matchRoute('GET', '/'), null);
  assert.equal(matchRoute('GET', '/a/b/c/d/e'), null);
  assert.equal(matchRoute('GET', `/listings/${'a'.repeat(121)}`), null);
});

test('every contract route has a handler, and every handler is in the contract', () => {
  const src = readFileSync(new URL('../../server/mobile.ts', import.meta.url), 'utf8');
  const handled = [...src.matchAll(/^  '((?:GET|POST) \/[^']*)':/gm)].map((m) => m[1]).sort();
  assert.deepEqual(handled, MOBILE_ROUTES.map((r) => `${r.method} ${r.path}`).sort());
});

test('only signed-in routes touch a member, and sign-in is rate limited tighter than reads', () => {
  for (const r of MOBILE_ROUTES) if (/^\/(me|home|requests|updates|notifications|terms|push|auth\/sign-out)(\/|$)/.test(r.path)) assert.equal(r.auth, 'member', r.path);
  const signIn = MOBILE_ROUTES.find((r) => r.path === '/auth/sign-in')!;
  assert.ok(signIn.perMinute <= 10);
});

test('bearer tokens are exactly 32 random bytes in base64url', () => {
  const t = 'A'.repeat(43);
  assert.equal(bearerToken(`Bearer ${t}`), t);
  assert.equal(bearerToken(`bearer ${t}`), null);
  assert.equal(bearerToken(`Bearer ${t}x`), null);
  assert.equal(bearerToken('Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.'), null);
  assert.equal(bearerToken(null), null);
});

test('identity text is NFKC folded, so look-alike forms of one address are one address', () => {
  assert.equal(foldIdentity('ＡDA@Example.TEST'), 'ada@example.test');
  assert.equal(foldIdentity('  Ada@example.test '), 'ada@example.test');
  assert.equal(foldIdentity(42), '');
});

test('sign-in caps lengths before anything reads them', () => {
  assert.deepEqual(readSignIn({}), { ok: false, message: 'Enter your email address and password.' });
  assert.equal(readSignIn({ email: 'a@example.test', password: 'x'.repeat(201) }).ok, false);
  const r = readSignIn({ email: 'A@Example.test', password: 'pw', platform: 'android', device: '<b>Pixel</b> 9' });
  assert.ok(r.ok);
  if (r.ok) { assert.equal(r.v.email, 'a@example.test'); assert.equal(r.v.platform, 'android'); assert.equal(r.v.device, 'bPixelb 9'); }
});

test('search input is bounded and cleaned', () => {
  const q = readSearch(new URLSearchParams({ q: 'x'.repeat(200), category: 'Tools; drop', lat: '43.65432', lng: '999', sort: 'distance' }));
  assert.equal(q.q.length, 80); assert.equal(q.category, 'oolsdrop'); assert.equal(q.lat, 43.654); assert.equal(q.lng, null); assert.equal(q.sort, 'distance');
});

test('notification choices block prototype keys and odd values', () => {
  const n = readNotify(JSON.parse('{"types":{"__proto__":{"email":true},"constructor":{"push":true},"rentals":{"email":true,"push":"yes"}},"frequency":"hourly","quiet_from":"25:00","quiet_until":"07:30","quiet_on":true}'));
  assert.deepEqual(Object.keys(n.types), ['rentals']);
  assert.deepEqual(n.types.rentals, { email: true, push: false, text: false });
  assert.equal(n.frequency, 'instant'); assert.equal(n.quiet_from, ''); assert.equal(n.quiet_until, '07:30');
  assert.equal(({} as Record<string, unknown>).email, undefined);
});

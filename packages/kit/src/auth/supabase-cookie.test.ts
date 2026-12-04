// The customer session cookie (@supabase/ssr's format) and the access token check, against a key made here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCookieHeader, readSession, sessionCookies, type StoredSession } from './supabase-cookie.ts';
import { resetJwksCache, verifyAccessToken } from './supabase-jwt.ts';

const NAME = 'sb-abcdref-auth-token';
const b64u = (s: string | Uint8Array) => Buffer.from(s).toString('base64url');
const session = (exp: number, extra = ''): StoredSession => ({ access_token: `h.${b64u(JSON.stringify({ exp }))}.s`, refresh_token: 'r-old', expires_at: exp, token_type: 'bearer', user: { id: 'u1', email: 'a@b.c', note: extra } });
const header = (s: StoredSession, other = 'cc-cookie=1') => [other, ...sessionCookies(NAME, s).map((c) => `${c.name}=${c.value}`)].join('; ');

test('the cookie is written and read as @supabase/ssr does, in chunks when long', () => {
  const short = sessionCookies(NAME, session(100));
  assert.equal(short.length, 1);
  assert.ok(short[0]!.value.startsWith('base64-'));
  const long = sessionCookies(NAME, session(100, 'x'.repeat(5000)));
  assert.deepEqual(long.map((c) => c.name), [`${NAME}.0`, `${NAME}.1`, `${NAME}.2`]);
  assert.ok(long.every((c) => c.value.length <= 3180));
  assert.equal(readSession(parseCookieHeader(header(session(100, 'x'.repeat(5000)))))?.session.user?.note, 'x'.repeat(5000));
  // the older, unencoded form
  assert.equal(readSession(new Map([[NAME, encodeURIComponent(JSON.stringify(session(7)))]]))?.session.expires_at, 7);
  assert.equal(readSession(new Map([[NAME, 'base64-!!!']])), null);
  assert.equal(readSession(new Map([[`${NAME}-code-verifier`, 'x']])), null);
});

function gotrue(status: number, body: unknown) {
  const calls: Array<{ url: string; body: string }> = [];
  const f = (async (u: string | URL | Request, init?: RequestInit) => { calls.push({ url: String(u), body: String(init?.body) }); return new Response(JSON.stringify(body), { status }); }) as typeof fetch;
  return { f, calls };
}
const now = () => 1_000_000 * 1000;


test('an access token is checked against the published key: signature, expiry, audience, issuer', async () => {
  resetJwksCache();
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1', alg: 'ES256', key_ops: ['verify'] };
  let fetched = 0;
  const f = (async () => { fetched++; return new Response(JSON.stringify({ keys: [jwk] })); }) as unknown as typeof fetch;
  const sign = async (claims: Record<string, unknown>, kid = 'k1') => {
    const h = b64u(JSON.stringify({ alg: 'ES256', kid, typ: 'JWT' })), p = b64u(JSON.stringify(claims));
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(`${h}.${p}`)));
    return `${h}.${p}.${b64u(sig)}`;
  };
  const url = 'https://p.supabase.co';
  const good = { sub: '9f1c2b7e-1111-4222-8333-944455556666', email: 'a@b.c', aud: 'authenticated', role: 'authenticated', iss: `${url}/auth/v1`, exp: Math.floor(Date.now() / 1000) + 600, aal: 'aal2' };
  const c = await verifyAccessToken(await sign(good), url, { fetch: f });
  assert.equal(c?.sub, good.sub);
  assert.equal(c?.aal, 'aal2');
  assert.equal(await verifyAccessToken(await sign({ ...good, exp: Math.floor(Date.now() / 1000) - 1 }), url, { fetch: f }), null, 'expired');
  assert.equal(await verifyAccessToken(await sign({ ...good, aud: 'other' }), url, { fetch: f }), null, 'audience');
  assert.equal(await verifyAccessToken(await sign({ ...good, iss: 'https://evil/auth/v1' }), url, { fetch: f }), null, 'issuer');
  const { iss: _iss, ...noIss } = good;
  assert.equal(await verifyAccessToken(await sign(noIss), url, { fetch: f }), null, 'a token with no issuer is refused');
  assert.equal(await verifyAccessToken(await sign({ ...good, iss: 42 }), url, { fetch: f }), null, 'an issuer that is not text is refused');
  assert.equal(await verifyAccessToken(await sign(good, 'k2'), url, { fetch: f }), null, 'unknown key');
  const t = await sign(good);
  assert.equal(await verifyAccessToken(t.slice(0, -4) + 'AAAA', url, { fetch: f }), null, 'signature');
  const hs = `${b64u(JSON.stringify({ alg: 'HS256' }))}.${b64u(JSON.stringify(good))}.x`;
  assert.equal(await verifyAccessToken(hs, url, { fetch: f }), null, 'HS256 goes to Supabase Auth instead');
  assert.equal(fetched, 1, 'the key set is fetched once');
});


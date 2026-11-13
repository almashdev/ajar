import { safeNext } from '../security/safe-next.ts';
import { b64uToText, bytesToB64u } from './jwt.ts';
import { constantTimeEqual } from './verify.ts';

// Steps 1 to 6 of the sign-in flow (spec 6.5), the parts that are not the token check.

export const rand = (bytes = 16): string => bytesToB64u(crypto.getRandomValues(new Uint8Array(bytes)));
export const STATE_COOKIE_MAX_AGE_S = 600;

export interface FlowStart { state: string; nonce: string; next: string; url: string; cookie: string }
/** Step 2: a random state and nonce in a short cookie, and the hub's authorize URL. `hubPublicUrl` is https://hub.almash.ca. */
export function beginSignIn(o: { slug: string; hubPublicUrl: string; next?: string | null }): FlowStart {
  const state = rand(), nonce = rand();
  const next = safeNext(o.next, '/staff');
  const url = new URL('/sso/authorize', o.hubPublicUrl);
  url.searchParams.set('biz', o.slug); url.searchParams.set('state', state); url.searchParams.set('nonce', nonce);
  const value = bytesToB64u(new TextEncoder().encode(JSON.stringify({ state, nonce, next })));
  return { state, nonce, next, url: url.toString(), cookie: `__Host-${o.slug.replace(/[^a-z0-9]/gi, '')}_sso=${value}; Path=/; Max-Age=${STATE_COOKIE_MAX_AGE_S}; HttpOnly; Secure; SameSite=Lax` };
}

/** Step 5: the cookie checked against the `state` the hub sent back. Null on any mismatch. */
export function readFlowCookie(cookieValue: string | undefined, stateFromQuery: string | null): { nonce: string; next: string } | null {
  if (!cookieValue || !stateFromQuery) return null;
  try {
    const o = JSON.parse(b64uToText(cookieValue)) as { state?: string; nonce?: string; next?: string };
    return typeof o.state === 'string' && constantTimeEqual(o.state, stateFromQuery) && typeof o.nonce === 'string' ? { nonce: o.nonce, next: safeNext(o.next, '/staff') } : null;
  } catch { return null; }
}

export interface ExchangeReply { assertion: string }
/** Step 5: trade the one-time code for the assertion, from the server, on the private network. `post` signs the call
 *  (internal/sign.ts signRequest) and returns the parsed JSON. */
export async function exchangeCode(post: (path: string, body: unknown) => Promise<unknown>, code: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(code)) return null;
  const r = (await post('/internal/v1/sso/exchange', { code }).catch(() => null)) as Partial<ExchangeReply> | null;
  return r && typeof r.assertion === 'string' ? r.assertion : null;
}

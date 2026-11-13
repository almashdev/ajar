import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

// Service-to-service signing (spec 7.1). Requests travel on the private Docker network and are still signed:
//   x-almash-key        key id, e.g. hub-to-zillions-2026a
//   x-almash-timestamp  seconds
//   x-almash-signature  v1=<hex HMAC-SHA256(secret, timestamp \n METHOD \n path-and-query \n sha256hex(body))>
//   x-almash-actor      optional 60 second hub-signed JWT (typ almash-actor+jwt)
//   x-almash-request-id uuid

export const SKEW_S = 300;
export const H = { key: 'x-almash-key', ts: 'x-almash-timestamp', sig: 'x-almash-signature', actor: 'x-almash-actor', req: 'x-almash-request-id' } as const;

export const sha256hex = (body: string | Uint8Array): string => createHash('sha256').update(body).digest('hex');

export function signature(secret: string, ts: number | string, method: string, pathAndQuery: string, body: string | Uint8Array = ''): string {
  return 'v1=' + createHmac('sha256', secret).update(`${ts}\n${method.toUpperCase()}\n${pathAndQuery}\n${sha256hex(body)}`).digest('hex');
}

export interface SignedHeaders { [k: string]: string }
export function signRequest(o: { keyId: string; secret: string; method: string; pathAndQuery: string; body?: string; actor?: string; requestId?: string; now?: number }): SignedHeaders {
  const ts = Math.floor((o.now ?? Date.now()) / 1000);
  const h: SignedHeaders = {
    [H.key]: o.keyId, [H.ts]: String(ts), [H.sig]: signature(o.secret, ts, o.method, o.pathAndQuery, o.body ?? ''),
    [H.req]: o.requestId ?? crypto.randomUUID()
  };
  if (o.actor) h[H.actor] = o.actor;
  return h;
}

/** key id -> secret(s). Two ids may be live at once during a rotation. */
export type KeyRing = Readonly<Record<string, string | undefined>>;

export type SignatureResult = { ok: true; keyId: string } | { ok: false; reason: 'missing_headers' | 'unknown_key' | 'stale_timestamp' | 'bad_signature' | 'no_secret' };

/** Verifies a request. Fails closed: a missing or empty secret is a refusal, never a pass. Constant-time compare. */
export function verifySignature(o: { headers: (name: string) => string | null | undefined; method: string; pathAndQuery: string; body?: string | Uint8Array; keys: KeyRing; now?: number }): SignatureResult {
  const keyId = o.headers(H.key), ts = o.headers(H.ts), sig = o.headers(H.sig);
  if (!keyId || !ts || !sig) return { ok: false, reason: 'missing_headers' };
  if (!Object.prototype.hasOwnProperty.call(o.keys, keyId)) return { ok: false, reason: 'unknown_key' };
  const secret = o.keys[keyId];
  if (!secret) return { ok: false, reason: 'no_secret' };
  const t = Number(ts);
  const nowS = Math.floor((o.now ?? Date.now()) / 1000);
  if (!Number.isFinite(t) || Math.abs(nowS - t) > SKEW_S) return { ok: false, reason: 'stale_timestamp' };
  const want = Buffer.from(signature(secret, ts, o.method, o.pathAndQuery, o.body ?? ''));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { ok: false, reason: 'bad_signature' };
  return { ok: true, keyId };
}

import { importEd25519Public, splitJws, type Jwk } from './jwt.ts';

// Hub SSO assertion verifier (spec 6.4 and 6.5). Every check is required and the order matters: cheap and key-free
// refusals first, so a forged token never reaches a key lookup.

export const SSO_TYP = 'almash-sso+jwt';
export const DEFAULT_ISSUER = 'https://hub.almash.ca';
export const MAX_TOKEN_AGE_S = 300;
export const CLOCK_SKEW_S = 30;
export const JWKS_TTL_MS = 10 * 60_000;

export interface SsoClaims {
  iss: string; aud: string; sub: string; sid: string; email: string; name: string; role: string; functions: string[];
  owner: boolean; aal: string; sfa: number; mv: number; nonce: string; iat: number; exp: number; jti: string;
}

export type Refusal =
  | 'malformed' | 'bad_alg' | 'bad_typ' | 'unknown_kid' | 'bad_signature' | 'bad_issuer' | 'bad_audience'
  | 'expired' | 'too_old' | 'not_yet_valid' | 'bad_nonce' | 'replayed' | 'no_second_factor' | 'unknown_role' | 'bad_claims';
export type Verified = { ok: true; claims: SsoClaims } | { ok: false; reason: Refusal };

/** Where seen `jti`s live (table app.sso_jti, rows deleted after 10 minutes). Returns false when the jti was already stored. */
export interface JtiStore { remember(jti: string, expiresAt: Date): Promise<boolean> }

export interface VerifyOptions {
  /** This app's own slug (env ALMASH_BIZ). The assertion's `aud` must equal it. */
  slug: string;
  /** The nonce in this browser's cookie. */
  nonce: string;
  /** The roles this business knows (its own role list). An unknown role is no access, never a default role. */
  roles: readonly string[];
  jti: JtiStore;
  keys: HubKeys;
  issuer?: string;
  now?: number; // ms
}

/** The hub's key set, fetched only from the fixed internal address (env HUB_INTERNAL_URL), never from a URL in a token. */
export class HubKeys {
  private set: { at: number; keys: Jwk[] } | null = null;
  private imported = new Map<string, CryptoKey | null>();
  private inflight: Promise<void> | null = null;
  private readonly internalUrl: string;
  private readonly fetcher: typeof fetch;
  constructor(internalUrl: string, fetcher: typeof fetch = fetch) {
    this.internalUrl = internalUrl; this.fetcher = fetcher;
    if (!/^https?:\/\/[^/]+/.test(internalUrl)) throw new Error('HubKeys: HUB_INTERNAL_URL must be an absolute http(s) address');
  }
  private async refresh(now: number): Promise<void> {
    this.inflight ??= (async () => {
      const r = await this.fetcher(`${this.internalUrl.replace(/\/$/, '')}/.well-known/jwks.json`, { signal: AbortSignal.timeout(3000) });
      if (!r.ok) throw new Error(`jwks ${r.status}`);
      const body = (await r.json()) as { keys?: Jwk[] };
      this.set = { at: now, keys: Array.isArray(body.keys) ? body.keys : [] };
      this.imported.clear();
    })().finally(() => { this.inflight = null; });
    await this.inflight;
  }
  /** The public key for a kid: cached 10 minutes, one refetch on an unknown kid. Null when it is not published. */
  async get(kid: string, now = Date.now()): Promise<CryptoKey | null> {
    if (!this.set || now - this.set.at >= JWKS_TTL_MS) await this.refresh(now);
    let jwk = this.set!.keys.find((k) => k.kid === kid);
    if (!jwk) { await this.refresh(now); jwk = this.set!.keys.find((k) => k.kid === kid); }
    if (!jwk) return null;
    if (!this.imported.has(kid)) this.imported.set(kid, await importEd25519Public(jwk));
    return this.imported.get(kid) ?? null;
  }
}

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 512;

export async function verifyAssertion(token: string, o: VerifyOptions): Promise<Verified> {
  const fail = (reason: Refusal): Verified => ({ ok: false, reason });
  const nowS = Math.floor((o.now ?? Date.now()) / 1000);
  const jws = splitJws(token);
  if (!jws) return fail('malformed');
  // 1. alg and typ, before any key lookup
  if (jws.header.alg !== 'EdDSA') return fail('bad_alg');
  if (jws.header.typ !== SSO_TYP) return fail('bad_typ');
  // 2. kid in the hub's key set
  if (!str(jws.header.kid)) return fail('unknown_kid');
  let key: CryptoKey | null;
  try { key = await o.keys.get(jws.header.kid, o.now); } catch { return fail('unknown_kid'); }
  if (!key) return fail('unknown_kid');
  // 3. signature
  const ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, jws.signature, new TextEncoder().encode(jws.signingInput)).catch(() => false);
  if (!ok) return fail('bad_signature');
  const c = jws.payload;
  // 4. issuer and audience (one slug, never a list)
  if (c.iss !== (o.issuer ?? DEFAULT_ISSUER)) return fail('bad_issuer');
  if (typeof c.aud !== 'string' || c.aud !== o.slug) return fail('bad_audience');
  // 5. times
  if (typeof c.exp !== 'number' || typeof c.iat !== 'number') return fail('bad_claims');
  if (c.exp + CLOCK_SKEW_S <= nowS) return fail('expired');
  if (c.iat - CLOCK_SKEW_S > nowS) return fail('not_yet_valid');
  if (nowS - c.iat > MAX_TOKEN_AGE_S + CLOCK_SKEW_S) return fail('too_old');
  // 6. nonce
  if (!str(c.nonce) || !str(o.nonce) || !constantTimeEqual(c.nonce, o.nonce)) return fail('bad_nonce');
  // shape of the rest
  if (!str(c.sub) || !str(c.sid) || !str(c.email) || !str(c.jti) || !str(c.role) || typeof c.sfa !== 'number' || typeof c.mv !== 'number') return fail('bad_claims');
  // 8. second factor (before the replay store: a refused token is not recorded)
  if (c.aal !== 'aal2') return fail('no_second_factor');
  // 9. role
  if (!o.roles.includes(c.role)) return fail('unknown_role');
  // 7. jti not seen before
  const fresh = await o.jti.remember(c.jti, new Date((o.now ?? Date.now()) + 10 * 60_000));
  if (!fresh) return fail('replayed');
  return { ok: true, claims: {
    iss: c.iss, aud: c.aud, sub: c.sub, sid: c.sid, email: c.email, name: typeof c.name === 'string' ? c.name : '', role: c.role,
    functions: Array.isArray(c.functions) ? c.functions.filter((f): f is string => typeof f === 'string').slice(0, 32) : [],
    owner: c.owner === true, aal: c.aal, sfa: c.sfa, mv: c.mv, nonce: c.nonce, iat: c.iat, exp: c.exp, jti: c.jti
  } };
}

export function constantTimeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

/** In-memory jti store for tests and single-process dev. Production uses app.sso_jti (see sql/). */
export class MemoryJtiStore implements JtiStore {
  private seen = new Map<string, number>();
  async remember(jti: string, expiresAt: Date): Promise<boolean> {
    const now = Date.now();
    for (const [k, t] of this.seen) if (t < now) this.seen.delete(k);
    if (this.seen.has(jti)) return false;
    this.seen.set(jti, expiresAt.getTime());
    return true;
  }
}

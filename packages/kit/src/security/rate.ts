import type { SqlClient } from '../db/repo.ts';

// Rate limits (spec 10.4). One SQL function per database, app.rate_check(p_key, p_limit, p_window) returns boolean,
// backed by app.rate_limit_hits and cleaned by the minute tick (sql/platform.sql.tmpl). Keys use a salted hash of the
// address, never the address itself. This file builds the keys and calls the function.

/** A short key for the rate limit only: a salted, day-scoped hash, so the address itself is never stored. */
export async function addressKey(ip: string | null | undefined, salt: string, day = new Date().toISOString().slice(0, 10)): Promise<string | null> {
  if (!ip) return null;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${day}|${ip}`)));
  return Array.from(h.slice(0, 8), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** The documented limits, as data (spec 10.4). Visitor-callable writes: 10 an hour per address per function. */
export const LIMITS = {
  visitorWrite: { limit: 10, window: '1 hour' },
  customerSignUp: { limit: 30, window: '1 hour' },
  customerSignIn: { limit: 10, window: '5 minutes' },
  hubSignInPerEmail: { limit: 5, window: '15 minutes' },
  hubSignInPerAddress: { limit: 20, window: '1 hour' },
  totpPerSession: { limit: 5, window: '15 minutes' },
  ssoAuthorizePerSession: { limit: 30, window: '1 minute' },
  internalApiPerKey: { limit: 600, window: '1 minute' },
  perAddressAllRequests: { limit: 600, window: '1 minute' },
  crawlerPages: { limit: 60, window: '1 minute' }
} as const;

/** The statement. The parameters carry no casts on purpose: the database takes their types from the function, so the
 *  template's app.rate_check(text, integer, text) and a business's own (text, integer, interval) both match. */
export const RATE_CHECK_SQL = 'select app.rate_check($1, $2, $3) as ok';

/** True only when the database said yes. Fails CLOSED: a missing grant, a missing function, a database error or an empty
 *  answer all refuse the call, so a limiter that cannot run never passes as "allowed". Pass `onError` to hear about it
 *  (log it, raise an alert); a caller that must stay up without the limiter decides that itself, on purpose. */
export async function rateCheck(sql: SqlClient, key: string, limit: number, window: string, onError?: (e: unknown) => void): Promise<boolean> {
  try {
    const rows = await sql.query<{ ok: boolean }>(RATE_CHECK_SQL, [key, limit, window]);
    return rows[0]?.ok === true;
  } catch (e) {
    try { onError?.(e); } catch { /* reporting never changes the answer */ }
    return false;
  }
}

/** The in-process limiter for the Node entry: per address, all requests to one app (600 a minute), crawlers paced. */
export class WindowLimiter {
  private hits = new Map<string, { start: number; n: number }>();
  readonly limit: number;
  readonly windowMs: number;
  constructor(limit: number, windowMs = 60_000) { this.limit = limit; this.windowMs = windowMs; }
  /** True when allowed. */
  take(key: string, now = Date.now()): boolean {
    const h = this.hits.get(key);
    if (!h || now - h.start >= this.windowMs) {
      if (this.hits.size > 50_000) this.hits.clear();
      this.hits.set(key, { start: now, n: 1 });
      return true;
    }
    return ++h.n <= this.limit;
  }
  retryAfterS(key: string, now = Date.now()): number { const h = this.hits.get(key); return h ? Math.max(1, Math.ceil((h.start + this.windowMs - now) / 1000)) : 1; }
}

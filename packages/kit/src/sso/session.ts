import { b64uToBytes, b64uToText, bytesToB64u, textToB64u } from './jwt.ts';
import { constantTimeEqual } from './verify.ts';

// The business session after hub sign-in (spec 6.5): cookie `__Host-<biz>_staff`, HttpOnly, Secure, SameSite=Lax,
// signed with the app's own secret, 12 hours. The hub is asked every 5 minutes whether the person is still active.

export interface StaffSession {
  sid: string; staff_id: string; role: string; functions: string[]; aal: string;
  /** when the second factor was last passed (seconds) */ sfa: number;
  /** membership version */ mv: number;
  /** last good hub check (seconds) */ checked_at: number;
  /** expiry (seconds) */ exp: number;
}

export const SESSION_LIFETIME_S = 12 * 3600;
export const CHECK_EVERY_S = 5 * 60;
export const HUB_GRACE_S = 30 * 60;
export const STEP_UP_WITHIN_S = 15 * 60;

export const cookieName = (slug: string) => `__Host-${slug.replace(/[^a-z0-9]/gi, '')}_staff`;

async function hmacKey(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < 32) throw new Error('session secret must be at least 32 characters');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function seal(session: StaffSession, secret: string): Promise<string> {
  const body = textToB64u(JSON.stringify(session));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), new TextEncoder().encode(body)));
  return `${body}.${bytesToB64u(sig)}`;
}
/** The session in a cookie value, or null when the signature fails, it has expired or it cannot be read. */
export async function open(value: string | undefined | null, secret: string, nowS = Math.floor(Date.now() / 1000)): Promise<StaffSession | null> {
  if (!value) return null;
  const [body, sig, extra] = value.split('.');
  if (!body || !sig || extra !== undefined) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), b64uToBytes(sig), new TextEncoder().encode(body));
    if (!ok) return null;
    const s = JSON.parse(b64uToText(body)) as StaffSession;
    if (typeof s.sid !== 'string' || typeof s.staff_id !== 'string' || typeof s.role !== 'string' || typeof s.exp !== 'number' || s.exp <= nowS) return null;
    return { ...s, functions: Array.isArray(s.functions) ? s.functions : [] };
  } catch { return null; }
}
export function newSession(a: { sid: string; sub: string; role: string; functions: string[]; aal: string; sfa: number; mv: number }, nowS = Math.floor(Date.now() / 1000)): StaffSession {
  return { sid: a.sid, staff_id: a.sub, role: a.role, functions: a.functions, aal: a.aal, sfa: a.sfa, mv: a.mv, checked_at: nowS, exp: nowS + SESSION_LIFETIME_S };
}
export function setCookieHeader(slug: string, value: string, maxAge = SESSION_LIFETIME_S): string {
  return `${cookieName(slug)}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}
export const clearCookieHeader = (slug: string) => `${cookieName(slug)}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** What the app should do with this session right now. */
export type Standing =
  | { state: 'ok' }
  | { state: 'check' }                      // ask the hub (POST /internal/v1/sso/check) before answering
  | { state: 'grace' }                      // hub unreachable, still inside 30 minutes: works, money calls refused
  | { state: 'ended'; why: 'expired' | 'hub_silent' | 'revoked' };

/** `hubReachable` is the outcome of the latest check attempt (undefined: none was needed yet). */
export function standing(s: StaffSession, revoked: boolean, nowS = Math.floor(Date.now() / 1000), hubReachable?: boolean): Standing {
  if (revoked) return { state: 'ended', why: 'revoked' };
  if (s.exp <= nowS) return { state: 'ended', why: 'expired' };
  const sinceCheck = nowS - s.checked_at;
  if (hubReachable === false) return sinceCheck > HUB_GRACE_S ? { state: 'ended', why: 'hub_silent' } : { state: 'grace' };
  return sinceCheck >= CHECK_EVERY_S ? { state: 'check' } : { state: 'ok' };
}

/** The hub's answer to POST /internal/v1/sso/check. */
export interface CheckReply { active: boolean; role?: string; functions?: string[]; mv?: number; sfa?: number }
/** Applies a hub check: inactive ends the session (null); a changed mv replaces the role. */
export function applyCheck(s: StaffSession, r: CheckReply, nowS = Math.floor(Date.now() / 1000)): StaffSession | null {
  if (!r.active) return null;
  const changed = typeof r.mv === 'number' && r.mv !== s.mv;
  return { ...s, checked_at: nowS, sfa: typeof r.sfa === 'number' ? r.sfa : s.sfa,
    ...(changed ? { role: r.role ?? s.role, functions: r.functions ?? s.functions, mv: r.mv! } : {}) };
}

export type MoneyDecision = { allowed: true } | { allowed: false; reason: 'hub_unavailable' | 'step_up' };
/** A call tagged "money": refused while the hub is unreachable, and needs a second factor within the last 15 minutes. */
export function moneyAllowed(s: StaffSession, st: Standing, nowS = Math.floor(Date.now() / 1000)): MoneyDecision {
  if (st.state === 'grace') return { allowed: false, reason: 'hub_unavailable' };
  if (nowS - s.sfa > STEP_UP_WITHIN_S) return { allowed: false, reason: 'step_up' };
  return { allowed: true };
}
export const HUB_UNAVAILABLE_MESSAGE = 'Sign-in service is unavailable; try again shortly.';

/** Revoked sessions (table app.revoked_sessions), checked on every request. */
export interface RevokedStore { isRevoked(sid: string, staffId: string): Promise<boolean> }

export { constantTimeEqual };

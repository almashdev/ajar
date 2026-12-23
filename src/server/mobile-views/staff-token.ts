import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Signed pieces of the app's staff sign-in (REQ-094). Pure: the secret and the clock are passed in, so it runs under
// node --test. HMAC SHA-256 with a different label for each kind, so one kind can never be read as another. No JWT.
//   flow: made by POST /auth/staff/start, rides through the browser in /sso/app?f=..., lives 10 minutes.
//   code: made by /sso/app after the hub sign-in, sent to the app in /app/staff-callback, lives 2 minutes, used once.
export const FLOW_S = 600;
export const CODE_S = 120;
export interface Flow { c: string; n: string; t: number; x: number }
const nowS = (now: number) => Math.floor(now / 1000);
const mac = (kind: string, payload: string, secret: string) => createHmac('sha256', secret).update(`mstaff-${kind}|${payload}`).digest('base64url');

export function seal(kind: string, o: object, secret: string): string {
  if (secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  const p = Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${p}.${mac(kind, p, secret)}`;
}
/** The object a signed value holds, or null: a bad signature, another kind, or past its time `x`. */
export function open<T extends { x: number }>(kind: string, value: unknown, secret: string, now = Date.now()): T | null {
  if (typeof value !== 'string' || value.length > 3000 || secret.length < 32) return null;
  const [p, m, more] = value.split('.');
  if (!p || !m || more !== undefined) return null;
  const a = Buffer.from(mac(kind, p, secret)), b = Buffer.from(m);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as T; return o && typeof o.x === 'number' && o.x > nowS(now) ? o : null; } catch { return null; }
}
/** The verifier only the app and the server know (it never goes through the browser), and its hash. */
export const newVerifier = () => randomBytes(32).toString('base64url');
export const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');
export const newId = () => randomBytes(16).toString('base64url');

export function sealFlow(verifier: string, secret: string, now = Date.now()): { f: string; state: string } {
  const state = newId();
  return { f: seal('flow', { c: challengeOf(verifier), n: state, t: nowS(now), x: nowS(now) + FLOW_S } satisfies Flow, secret), state };
}

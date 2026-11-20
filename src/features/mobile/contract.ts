// The native app's API, version 1 (/api/m/v1). One list of routes, shared by the route handler, the contract test and
// the app (apps/ajar-native/src/api.ts mirrors these names). Pure code: no server or database import, so it runs in
// unit tests and can be read by the app build.
//
// Auth: an opaque bearer token (32 random bytes, base64url), minted at sign-in. Only its SHA-256 lives in the database
// (the same session table as the site's cookie, so suspending a member or signing out ends both). There is no JWT, so
// there is no algorithm to confuse (security checklist 8). Cookies are never read on these routes, so a cross-site
// page cannot ride a member's browser session into them.

export const MOBILE_API_VERSION = 1;
/** The oldest app build this server still serves; an older app shows "Update Ajar" (the store link). */
export const MOBILE_MIN_BUILD = 1;

export type Method = 'GET' | 'POST';
export interface MobileRoute {
  method: Method;
  /** path under /api/m/v1, with :id for one segment */
  path: string;
  /** 'member' needs a bearer token; 'public' does not */
  auth: 'member' | 'public';
  /** calls a minute allowed per address (public) or per member */
  perMinute: number;
  what: string;
}

export const MOBILE_ROUTES: readonly MobileRoute[] = [
  { method: 'GET', path: '/meta', auth: 'public', perMinute: 60, what: 'API version, oldest supported build, support links' },
  { method: 'POST', path: '/auth/sign-in', auth: 'public', perMinute: 10, what: 'Email and password to a token' },
  { method: 'POST', path: '/auth/sign-out', auth: 'member', perMinute: 30, what: 'Ends this token' },
  { method: 'GET', path: '/me', auth: 'member', perMinute: 120, what: 'The member, unread count, data checks, pending terms' },
  { method: 'GET', path: '/search', auth: 'public', perMinute: 60, what: 'Listings by words, category and place' },
  { method: 'GET', path: '/listings/:id', auth: 'public', perMinute: 120, what: 'One listing by its slug' },
  { method: 'GET', path: '/home', auth: 'member', perMinute: 120, what: 'My listings, requests received and sent' },
  { method: 'GET', path: '/requests/:id', auth: 'member', perMinute: 120, what: 'One rental request (contact details masked until booked)' },
  { method: 'GET', path: '/updates', auth: 'member', perMinute: 120, what: 'Account updates, newest first' },
  { method: 'GET', path: '/notifications', auth: 'member', perMinute: 60, what: 'Notification choices' },
  { method: 'POST', path: '/notifications', auth: 'member', perMinute: 20, what: 'Save notification choices (locked types stay on)' },
  { method: 'POST', path: '/terms/ack', auth: 'member', perMinute: 20, what: 'One-click "I have read the updated terms"' },
  { method: 'POST', path: '/push', auth: 'member', perMinute: 20, what: 'Register this phone for alerts' },
  { method: 'POST', path: '/push/remove', auth: 'member', perMinute: 20, what: 'Stop alerts on this phone' }
] as const;

/** The route for a method and a path under /api/m/v1, and the :id it carried. */
export function matchRoute(method: string, path: string): { route: MobileRoute; id: string | null } | null {
  const segs = path.replace(/\/+$/, '').split('/').filter(Boolean);
  if (segs.length === 0 || segs.length > 4) return null;
  for (const r of MOBILE_ROUTES) {
    if (r.method !== method.toUpperCase()) continue;
    const want = r.path.split('/').filter(Boolean);
    if (want.length !== segs.length) continue;
    let id: string | null = null, ok = true;
    for (let i = 0; i < want.length; i++) {
      if (want[i] === ':id') { if (!ID.test(segs[i]!)) { ok = false; break; } id = segs[i]!; }
      else if (want[i] !== segs[i]) { ok = false; break; }
    }
    if (ok) return { route: r, id };
  }
  return null;
}
/** A slug or a uuid: letters, digits and dashes, at most 120 characters (no regex backtracking: one class, one bound). */
const ID = /^[A-Za-z0-9-]{1,120}$/;

/** The token from an Authorization header: exactly 43 base64url characters (32 bytes), else null. */
export function bearerToken(h: string | null | undefined): string | null {
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec((h ?? '').slice(0, 60));
  return m ? m[1]! : null;
}

/** Identity text as the site compares it: Unicode NFKC, then case folded, trimmed (security checklist 20). */
export const foldIdentity = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFKC').toLowerCase().trim() : '');

export interface SignInBody { email: string; password: string; device: string; platform: 'ios' | 'android' }
/** The sign-in body, or the words to show. Lengths are capped before anything else reads them (checklist 2). */
export function readSignIn(b: unknown): { ok: true; v: SignInBody } | { ok: false; message: string } {
  const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const email = foldIdentity(o.email).slice(0, 254);
  const password = typeof o.password === 'string' ? o.password : '';
  if (!email || !password) return { ok: false, message: 'Enter your email address and password.' };
  if (password.length > 200) return { ok: false, message: 'That email and password do not match. Try again or reset your password.' };
  const platform = o.platform === 'android' ? 'android' : 'ios';
  const device = typeof o.device === 'string' ? o.device.replace(/[^\p{L}\p{N} ._'-]/gu, '').slice(0, 80) : '';
  return { ok: true, v: { email, password, device: device || 'Phone', platform } };
}

export interface SearchQuery { q: string; category: string; near: string; sort: 'newest' | 'distance'; lat: number | null; lng: number | null }
export function readSearch(u: URLSearchParams): SearchQuery {
  const n = (k: string) => { const x = Number(u.get(k)); return u.get(k) !== null && Number.isFinite(x) && Math.abs(x) <= 180 ? Math.round(x * 1000) / 1000 : null; };
  return { q: (u.get('q') ?? '').slice(0, 80), category: (u.get('category') ?? '').replace(/[^a-z0-9-]/g, '').slice(0, 40), near: (u.get('near') ?? '').slice(0, 60), sort: u.get('sort') === 'distance' ? 'distance' : 'newest', lat: n('lat'), lng: n('lng') };
}

const BLOCKED_KEYS = new Set(['constructor', 'prototype']);
export type NotifyChoice = { email: boolean; push: boolean; text: boolean };
export interface NotifyBody { types: Record<string, NotifyChoice>; frequency: 'instant' | 'daily' | 'weekly'; quiet_on: boolean; quiet_from: string; quiet_until: string }
/** Notification choices from JSON. Keys are checked one by one into a map with no prototype (checklist 16). */
export function readNotify(b: unknown): NotifyBody {
  const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const types = Object.create(null) as Record<string, NotifyChoice>;
  const t = o.types && typeof o.types === 'object' ? (o.types as Record<string, unknown>) : {};
  for (const code of Object.keys(t).slice(0, 40)) {
    if (!/^[a-z]{3,20}$/.test(code) || BLOCKED_KEYS.has(code)) continue;
    const c = (t[code] && typeof t[code] === 'object' ? t[code] : {}) as Record<string, unknown>;
    types[code] = { email: c.email === true, push: c.push === true, text: c.text === true };
  }
  const time = (v: unknown) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '');
  const f = o.frequency === 'daily' || o.frequency === 'weekly' ? o.frequency : 'instant';
  return { types: { ...types }, frequency: f, quiet_on: o.quiet_on === true, quiet_from: time(o.quiet_from), quiet_until: time(o.quiet_until) };
}

/** Every answer is JSON with this shape: ok, then data or the words to show. */
export type MobileAnswer<T> = { ok: true; data: T } | { ok: false; error: string; code: 'auth' | 'not_found' | 'refused' | 'rate' | 'bad_request' | 'update_app' };

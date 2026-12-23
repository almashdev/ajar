import 'server-only';
import { randomToken, sha256 } from '@almash/kit/src/auth/crypto.ts';
import { normaliseEmail } from '@almash/kit/src/track/leads.ts';
import { api, said } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { verifyPassword } from '@/lib/auth/password';
import { withinLimit } from '@/server/account';
import { bearerToken, matchRoute, MOBILE_API_VERSION, MOBILE_MIN_BUILD, readNotify, readSearch, readSignIn, type MobileAnswer, type MobileRoute } from '@/features/mobile/contract';
import type { Account } from '@/server/account';
import { handleViews } from '@/server/mobile-views/handle';

// The native app's API (/api/m/v1, contract in src/features/mobile/contract.ts). Every answer is JSON and no-store.
// The member always comes from the bearer token; a member id in a body or a query is never read.
const DAYS = 30;
const MAX_BODY = 16 * 1024;
const json = <T,>(a: MobileAnswer<T>, status = 200) => Response.json(a, { status, headers: { 'cache-control': 'no-store', 'x-ajar-mobile-api': String(MOBILE_API_VERSION) } });
const fail = (code: Extract<MobileAnswer<never>, { ok: false }>['code'], error: string, status: number) => json({ ok: false, code, error }, status);

async function body(req: Request): Promise<unknown> {
  const len = Number(req.headers.get('content-length') ?? '0');
  if (len > MAX_BODY) throw new RangeError('too big');
  const t = await req.text();
  if (t.length > MAX_BODY) throw new RangeError('too big');
  return t ? JSON.parse(t) : {};
}

type Ctx = { req: Request; url: URL; id: string | null; member: Account | null; token: string | null };
type Handler = (c: Ctx) => Promise<Response>;
const HANDLERS: Record<string, Handler> = {
  'GET /meta': async () => json({ ok: true, data: { version: MOBILE_API_VERSION, min_build: MOBILE_MIN_BUILD, site: appUrl(), help: `${appUrl()}/help`, privacy: `${appUrl()}/privacy`, terms: `${appUrl()}/terms`, delete_account: `${appUrl()}/account/privacy` } }),
  'POST /auth/sign-in': async ({ req }) => {
    const r = readSignIn(await body(req));
    if (!r.ok) return fail('bad_request', r.message, 400);
    const email = normaliseEmail(r.v.email); // already NFKC folded by readSignIn
    if (!email) return fail('refused', 'That email and password do not match. Try again or reset your password.', 401);
    if (!(await withinLimit('signin-email', 10, '15 minutes', email))) return fail('rate', 'Too many tries. Wait a few minutes, or use a sign-in link.', 429);
    const a = await api<{ id: string; password_hash: string | null; suspended: boolean } | null>('account_lookup', { email });
    const good = await verifyPassword(r.v.password, a?.password_hash);
    if (!a || !good) return fail('refused', 'That email and password do not match. Try again or reset your password.', 401);
    if (a.suspended) return fail('refused', 'This account is suspended. Contact support.', 403);
    const token = randomToken(32);
    await api('session_create', { account_id: a.id, token_hash: sha256(token), days: DAYS });
    return json({ ok: true, data: { token, expires_in_days: DAYS } });
  },
  'POST /auth/sign-out': async ({ token }) => { await api('session_delete', { token_hash: sha256(token!) }); return json({ ok: true, data: {} }); },
  'GET /me': async ({ member: m }) => {
    const [u, t, c] = await Promise.all([api<{ unread: number }>('updates', { account_id: m!.id, limit: 1 }), api<{ notice: unknown }>('terms_pending', { account_id: m!.id }).catch(() => ({ notice: null })), api<{ checks: unknown[] }>('data_checks', { account_id: m!.id }).catch(() => ({ checks: [] }))]);
    return json({ ok: true, data: { id: m!.id, name: m!.name, first: m!.first, email: m!.email, verified: m!.verified, lister_status: m!.lister_status, unread: u.unread ?? 0, terms_notice: t.notice, data_checks: c.checks } });
  },
  'GET /search': async ({ url }) => {
    const q = readSearch(url.searchParams);
    const r = await api<{ rows: unknown[] }>('map_search', { category: q.category, q: q.q, near: q.near, lat: q.lat === null ? '' : String(q.lat), lng: q.lng === null ? '' : String(q.lng), sort: q.sort, bounds: null });
    return json({ ok: true, data: { rows: r.rows ?? [] } });
  },
  'GET /listings/:id': async ({ id, member }) => {
    const l = await api<Record<string, unknown> | null>('listing_get', { slug: id, account_id: member?.id ?? null });
    return l ? json({ ok: true, data: l }) : fail('not_found', 'This listing is not available.', 404);
  },
  'GET /home': async ({ member: m }) => json({ ok: true, data: await api('account_home', { account_id: m!.id }) }),
  'GET /requests/:id': async ({ id, member: m }) => {
    const v = await api<Record<string, unknown> | null>('request_view', { account_id: m!.id, id });
    return v ? json({ ok: true, data: v }) : fail('not_found', 'This request is not yours or no longer exists.', 404);
  },
  'GET /updates': async ({ member: m, url }) => json({ ok: true, data: await api('updates', { account_id: m!.id, limit: Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 30)), mark_read: url.searchParams.get('mark_read') === '1' }) }),
  'GET /notifications': async ({ member: m }) => json({ ok: true, data: await api('notify_prefs', { account_id: m!.id }) }),
  'POST /notifications': async ({ req, member: m }) => { await api('notify_prefs_save', { account_id: m!.id, ...readNotify(await body(req)) }); return json({ ok: true, data: {} }); },
  'POST /terms/ack': async ({ req, member: m }) => {
    const b = (await body(req)) as { id?: unknown };
    const id = Number(b?.id);
    if (!Number.isInteger(id) || id <= 0) return fail('bad_request', 'Which notice? Refresh and try again.', 400);
    await api('terms_ack', { account_id: m!.id, id }); return json({ ok: true, data: {} });
  },
  'POST /push': async ({ req, member: m }) => {
    const b = (await body(req)) as { token?: unknown; platform?: unknown; device?: unknown };
    if (typeof b?.token !== 'string' || b.token.length < 20) return fail('bad_request', 'This phone did not give an alert address. Try again.', 400);
    await api('push_register', { account_id: m!.id, token: b.token.slice(0, 4096), platform: b.platform === 'android' ? 'android' : 'ios', device: String(b.device ?? 'Phone').slice(0, 80) });
    return json({ ok: true, data: {} });
  },
  'POST /push/remove': async ({ req, member: m }) => {
    const b = (await body(req)) as { token?: unknown };
    await api('push_unregister', { account_id: m!.id, token: typeof b?.token === 'string' ? b.token.slice(0, 4096) : null, id: null });
    return json({ ok: true, data: {} });
  }
};

const key = (r: MobileRoute) => `${r.method} ${r.path}`;

export async function handleMobile(req: Request, segments: string[]): Promise<Response> {
  const url = new URL(req.url);
  // the view documents, the session's roles and staff sign-in (REQ-094)
  if (segments[0] === 'v' || segments[0] === 'session' || (segments[0] === 'auth' && segments[1] === 'staff')) {
    const old = Number(req.headers.get('x-ajar-build') ?? '0');
    if (old && old < MOBILE_MIN_BUILD) return fail('update_app', 'Update Ajar to keep going.', 426);
    const r = await handleViews(req, url, segments);
    return json(r.body as MobileAnswer<unknown>, r.status);
  }
  const m = matchRoute(req.method, `/${segments.join('/')}`);
  if (!m || !Object.hasOwn(HANDLERS, key(m.route))) return fail('not_found', 'Not found.', 404);
  const build = Number(req.headers.get('x-ajar-build') ?? '0');
  if (build && build < MOBILE_MIN_BUILD) return fail('update_app', 'Update Ajar to keep going.', 426);
  const token = bearerToken(req.headers.get('authorization'));
  let member: Account | null = null;
  if (token) member = (await api<Account | null>('session_get', { token_hash: sha256(token) }).catch(() => null)) ?? null;
  if (m.route.auth === 'member' && !member) return fail('auth', 'Sign in again to continue.', 401);
  // one limit per operation (not per request), per member when signed in, else per address (checklist 5)
  if (!(await withinLimit(`m:${key(m.route)}`, m.route.perMinute, '1 minute', member?.id))) return fail('rate', 'Too many requests. Wait a moment.', 429);
  try { return await HANDLERS[key(m.route)]!({ req, url, id: m.id, member, token }); }
  catch (e) {
    if (e instanceof SyntaxError || e instanceof RangeError) return fail('bad_request', 'That request could not be read.', 400);
    return fail('refused', said(e), 422);
  }
}

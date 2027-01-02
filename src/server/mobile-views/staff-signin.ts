import 'server-only';
import { cookies } from 'next/headers';
import { clearCookieHeader, cookieName, open as openSession, seal as sealSession, SESSION_LIFETIME_S, type StaffSession } from '@almash/kit/src/sso/session.ts';
import { api } from '@/lib/db/repo';
import { appUrl, required, SLUG } from '@/lib/env';
import { currentStaff, startedAt } from '@/server/staff';
import { ApiRefusal } from './registry';
import { challengeOf, CODE_S, newId, newVerifier, open, seal, sealFlow, type Flow } from './staff-token';

// Staff sign-in in the app (REQ-094). The hub's own two-step sign-in is the only way in; the app never sees a password.
// 1. App: POST /auth/staff/start. It gets a verifier to keep and the address to open: /sso/start?next=/sso/app?f=<flow>.
// 2. The phone's browser runs the website's own hub sign-in, unchanged.
// 3. /sso/app asks "sign in the app?", then signs a 2 minute one-time code bound to the verifier's hash and to the session
//    this flow made, removes the browser's staff cookie and returns to https://ajar.rent/app/staff-callback.
// 4. App: POST /auth/staff/exchange { code, verifier }. The answer is the token: "s." and the same sealed staff session
//    the website keeps in its cookie, so currentStaff checks it the same way (revoked list, active person, hub check).
// 5. App: POST /auth/staff/sign-out revokes the hub session id.
interface Code { s: StaffSession; c: string; j: string; x: number }
const secret = () => required('SESSION_SECRET');
const nowS = () => Math.floor(Date.now() / 1000);
const bad = (): never => { throw new ApiRefusal('refused', 'That sign-in did not finish. Start again.', 400); };

export function staffStart(): { url: string; verifier: string; state: string } {
  const verifier = newVerifier();
  const { f, state } = sealFlow(verifier, secret());
  return { url: `${appUrl()}/sso/start?next=${encodeURIComponent(`/sso/app?f=${f}`)}`, verifier, state };
}

export async function staffExchange(body: Record<string, unknown>): Promise<{ token: string }> {
  const code = open<Code>('code', body.code, secret());
  if (!code || typeof body.verifier !== 'string' || body.verifier.length > 100 || challengeOf(body.verifier) !== code.c) return bad();
  const once = await api<{ fresh: boolean }>('jti', { jti: `app:${code.j}`, expires: new Date(Date.now() + 10 * 60_000).toISOString() });
  const gate = await api<{ revoked: boolean; active: boolean }>('staff_gate', { sid: code.s.sid, staff_id: code.s.staff_id, started: startedAt(code.s) });
  if (!once.fresh || gate.revoked || !gate.active) return bad();
  return { token: `s.${await sealSession(code.s, secret())}` };
}

export async function staffSignOut(token: string | null): Promise<Record<string, never>> {
  const s = token ? await openSession(token, secret()) : null;
  if (!s) throw new ApiRefusal('auth', 'Sign in again.', 401);
  await api('int_revoke', { sid: s.sid });
  return {};
}

const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
/** GET /sso/app?f=<flow>: nothing is signed or cleared until the person presses the button. */
export function confirmPage(req: Request): Response {
  const f = (new URL(req.url).searchParams.get('f') ?? '').replace(/[^A-Za-z0-9_.-]/g, '');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in to the Ajar app</title></head><body style="font-family:system-ui;background:#FBF6EC;color:#1F2A27;padding:24px"><h1 style="font-size:22px">Sign in to the Ajar app on this phone?</h1><p>Only continue if you just pressed Sign in in the Ajar app.</p><form method="post" action="/sso/app?f=${f}"><button style="font-size:18px;padding:14px 20px;border-radius:12px;border:0;background:#12322B;color:#fff">Continue to the app</button></form></body></html>`;
  return new Response(html, { status: 200, headers });
}

/** POST /sso/app?f=<flow>: hands the fresh hub sign-in to the app. */
export async function appHandoff(req: Request): Promise<Response> {
  const to = (q: Record<string, string>, clear = false) => {
    const h = new Headers({ 'cache-control': 'no-store', location: `${appUrl()}/app/staff-callback?${new URLSearchParams(q)}` });
    if (clear) h.append('set-cookie', clearCookieHeader(SLUG));
    return new Response(null, { status: 303, headers: h });
  };
  const flow = open<Flow>('flow', new URL(req.url).searchParams.get('f'), secret());
  if (!flow) return to({ problem: 'state' });
  const staff = await currentStaff();
  const session = staff ? await openSession((await cookies()).get(cookieName(SLUG))?.value, secret()) : null;
  // the session must be the one this flow just made, not an older cookie
  if (!session || session.exp - SESSION_LIFETIME_S < flow.t - 5) return to({ problem: 'state', state: flow.n });
  return to({ code: seal('code', { s: session, c: flow.c, j: newId(), x: nowS() + CODE_S } satisfies Code, secret()), state: flow.n }, true);
}

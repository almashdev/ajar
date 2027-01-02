import { readFlowCookie, exchangeCode } from '@almash/kit/src/sso/flow.ts';
import { verifyAssertion } from '@almash/kit/src/sso/verify.ts';
import { newSession, seal, setCookieHeader } from '@almash/kit/src/sso/session.ts';
import { api } from '@/lib/db/repo';
import { appUrl, env, required, SLUG } from '@/lib/env';
import { hubKeys, hubPost } from '@/integrations/hub';
import { HUB_ROLE_MAP, ROLES } from '@/server/staff';

// Step 2: trade the code for the hub's assertion on the private network, verify it (signature, audience, age, nonce,
// single use, second step, known role), then start the business session.
export const dynamic = 'force-dynamic';
const refuse = (why: string) => new Response(`Sign-in did not complete (${why}). Start again from the hub.`, { status: 403, headers: { 'cache-control': 'no-store', 'set-cookie': `__Host-${SLUG}_sso=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });
export async function GET(req: Request) {
  const url = new URL(req.url);
  const cookie = (req.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`__Host-${SLUG}_sso=`))?.split('=').slice(1).join('=');
  const flow = readFlowCookie(cookie, url.searchParams.get('state'));
  if (!flow) return refuse('state');
  const assertion = await exchangeCode((path, body) => hubPost(path, body), url.searchParams.get('code') ?? '');
  if (!assertion) return refuse('code');
  const v = await verifyAssertion(assertion, { slug: SLUG, nonce: flow.nonce, roles: [...ROLES, ...Object.keys(HUB_ROLE_MAP)], keys: hubKeys(), issuer: env('HUB_ISSUER'),
    jti: { remember: async (jti, exp) => (await api<{ fresh: boolean }>('jti', { jti, expires: exp.toISOString() })).fresh } });
  if (!v.ok) return refuse(v.reason);
  const c = v.claims;
  const role = (ROLES as readonly string[]).includes(c.role) ? c.role : HUB_ROLE_MAP[c.role];
  if (!role) return refuse('role');
  // before the sign-in is kept: an end that lands in between is later than this start (0297)
  const session = newSession({ sid: c.sid, sub: c.sub, role, functions: c.functions, aal: c.aal, sfa: c.sfa, mv: c.mv });
  try { await api('staff_signin', { sub: c.sub, email: c.email, name: c.name, role, owner: c.owner, functions: c.functions, mv: c.mv, sid: c.sid }); } catch { return refuse('access'); }
  const headers = new Headers({ location: `${appUrl()}${flow.next}`, 'cache-control': 'no-store' });
  headers.append('set-cookie', setCookieHeader(SLUG, await seal(session, required('SESSION_SECRET'))));
  headers.append('set-cookie', `__Host-${SLUG}_sso=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  return new Response(null, { status: 302, headers });
}

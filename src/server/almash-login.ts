import 'server-only';
import { customerLoginRoutes } from '@almash/kit/customer-login';
import { api } from '@/lib/db/repo';
import { appUrl, env, SLUG } from '@/lib/env';
import { startSession } from '@/server/account';

// One Almash login for customers (REQ-114): the hub proves an email address, Ajar opens its own session for the account of
// that address (migration 0146). Ajar's own host only: a store host answers 404. An Admin setting (almash_login_on, off by
// default) shows the button; while it is off both addresses answer as if they were not there.
export const almashOn = async (): Promise<boolean> => (await api<{ almash: boolean }>('signin_options').catch(() => null))?.almash === true;
const routes = customerLoginRoutes({
  slug: SLUG,
  env: { hubPublicUrl: env('HUB_PUBLIC_URL'), hubInternalUrl: env('HUB_INTERNAL_URL'), hubIssuer: env('HUB_ISSUER'), keyId: env('BIZ_TO_HUB_KEY_ID'), keySecret: env('BIZ_TO_HUB_KEY_SECRET') },
  jti: { remember: async (jti, exp) => (await api<{ fresh: boolean }>('jti', { jti, expires: exp.toISOString() })).fresh },
  hosts: [new URL(appUrl()).host],
  signInPath: '/sign-in',
  openCustomerSession: async ({ email }) => {
    const a = await api<{ id: string | null; closed: boolean }>('almash_signin', { email });
    if (a.closed) return { ok: false, reason: 'closed' };
    if (!a.id) return { ok: false, reason: 'no_account' };
    await startSession(a.id, { tell: {} });
    return { ok: true, setCookies: [] };
  }
});
const whenOn = (f: (req: Request) => Promise<Response>) => async (req: Request): Promise<Response> => ((await almashOn()) ? f(req) : new Response('Not found', { status: 404, headers: { 'x-robots-tag': 'noindex' } }));
export const almash = { start: whenOn(routes.start), callback: whenOn(routes.callback) };

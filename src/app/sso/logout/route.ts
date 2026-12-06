import { cookies } from 'next/headers';
import { clearCookieHeader, cookieName, open } from '@almash/kit/src/sso/session.ts';
import { api } from '@/lib/db/repo';
import { appUrl, required, SLUG } from '@/lib/env';

// Sign out: the session id is revoked here (so a copied cookie stops working at once, not when it expires) and the
// cookie is cleared. POST only, from the portal's Sign out button (the proxy refuses a cross-site POST), so another
// site cannot sign staff out with a link or an image.
export const dynamic = 'force-dynamic';
export async function POST(): Promise<Response> {
  const s = await open((await cookies()).get(cookieName(SLUG))?.value, required('SESSION_SECRET')).catch(() => null);
  if (s) await api('int_revoke', { sid: s.sid });
  return new Response(null, { status: 303, headers: { location: `${appUrl()}/`, 'set-cookie': clearCookieHeader(SLUG), 'cache-control': 'no-store' } });
}

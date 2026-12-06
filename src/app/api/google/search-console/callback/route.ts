import { cookies } from 'next/headers';
import { safeEqual } from '@almash/kit/src/auth/crypto.ts';
import { gscExchange } from '@almash/kit/src/seo/gsc-google.ts';
import { currentStaff } from '@/server/staff';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { gscConfig, gscMode } from '@/integrations/gsc';

// Back from Google: the state must match the cookie, the person must still be an Admin; the refresh token goes to the
// database's vault and is never logged or shown.
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const u = new URL(req.url);
  const back = (e?: string) => Response.redirect(`${appUrl()}/staff/search-console${e ? `?e=${e}` : '?ok=1'}`, 302);
  const s = await currentStaff();
  if (!s || s.role !== 'admin') return Response.redirect(`${appUrl()}/staff`, 302);
  const jar = await cookies();
  const state = jar.get('ajar_gsc_state')?.value ?? '';
  jar.delete({ name: 'ajar_gsc_state', path: '/api/google/search-console' });
  const given = u.searchParams.get('state') ?? '';
  if (!state || !given || !safeEqual(state, given)) return back('state');
  const code = u.searchParams.get('code');
  if (!code) return back('declined');
  try {
    if (gscMode() === 'fake') await api('gsc_connect', { staff_id: s.id, email: 'search-console@example.test', fake: true });
    else {
      const r = await gscExchange(gscConfig(), code);
      if (!r.scopeOk || !r.refreshToken) return back('scope');
      await api('gsc_connect', { staff_id: s.id, email: r.email, refresh_token: r.refreshToken });
    }
  } catch { return back('failed'); }
  return back();
}

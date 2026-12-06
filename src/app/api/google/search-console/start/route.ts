import { cookies } from 'next/headers';
import { randomToken } from '@almash/kit/src/auth/crypto.ts';
import { gscConsentUrl } from '@almash/kit/src/seo/gsc-google.ts';
import { currentStaff } from '@/server/staff';
import { appUrl } from '@/lib/env';
import { gscConfig, gscMode } from '@/integrations/gsc';

// An Admin connects Search Console: Google's consent screen (or, with the fake adapter, straight back to the callback).
export const dynamic = 'force-dynamic';
export async function GET() {
  const s = await currentStaff();
  if (!s || s.role !== 'admin') return Response.redirect(`${appUrl()}/staff`, 302);
  const mode = gscMode();
  if (mode === 'off') return Response.redirect(`${appUrl()}/staff/search-console?e=keys`, 302);
  const state = randomToken(24);
  (await cookies()).set('ajar_gsc_state', state, { httpOnly: true, secure: appUrl().startsWith('https://'), sameSite: 'lax', path: '/api/google/search-console', maxAge: 600 });
  const to = mode === 'fake' ? `${appUrl()}/api/google/search-console/callback?code=fake&state=${state}` : gscConsentUrl(gscConfig(), state)!;
  return Response.redirect(to, 302);
}

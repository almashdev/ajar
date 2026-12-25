import { cookies } from 'next/headers';
import { findTowns, NEAR_COOKIE, pointCookie } from '@/features/feed/near';
import { appUrl } from '@/lib/env';
import { readShops } from '@/server/shops';
import { boot } from '@/server/site';

// Keeps the town a visitor chose, or the point their browser gave after they tapped, and goes back to the page. The point is
// rounded to about a kilometre before it is kept, and it stays in this browser's cookie.
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const f = await req.formData().catch(() => new FormData()), said = (k: string) => String(f.get(k) ?? '').trim().slice(0, 200);
  const [b, r] = await Promise.all([boot(), readShops()]);
  const m = /^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(said('at')), t = findTowns(r, b.places, said('town'), 1)[0];
  const keep = m && Math.abs(Number(m[1])) <= 90 && Math.abs(Number(m[2])) <= 180 ? pointCookie(Number(m[1]), Number(m[2])) : t?.id;
  let back = /^\/[a-z0-9]?[a-z0-9/_[\]-]*(\?[\w=&%+.,-]*)?$/i.test(said('back')) && !said('back').startsWith('//') ? said('back') : '/';
  if (back.includes('[place]')) back = t && !m ? back.replace('[place]', t.id) : back.includes('/rent/') ? back.replace('/[place]', '') : back.replace(/^\/in\/\[place\]/, '/rent');
  if (keep) (await cookies()).set(NEAR_COOKIE, keep, { path: '/', maxAge: 31_536_000, sameSite: 'lax', httpOnly: true, secure: appUrl().startsWith('https://') });
  else if (said('town')) back = `${back}${back.includes('?') ? '&' : '?'}town=unknown`;
  return new Response(null, { status: 303, headers: { location: back } });
}

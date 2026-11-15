import { NextResponse } from 'next/server';
import { api } from '@/lib/db/repo';
import { currentAccount, visitorKey, withinLimit } from '@/server/account';
import { isBotAgent } from '@/lib/bots';

// A click on a promoted listing (YP-34): counted on the server, charged once per visitor within the window, never for
// a bot or the lister's own click, then on to the listing. Never indexed; a link that is not a live promotion goes home.
export const dynamic = 'force-dynamic';
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const home = new URL('/', req.url);
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.redirect(home, 302);
  const ua = req.headers.get('user-agent');
  const visitor = await visitorKey();
  const bot = isBotAgent(ua) || !(await withinLimit('promo-click', 30, '1 hour', visitor));
  const a = await currentAccount().catch(() => null);
  const r = await api<{ slug: string } | null>('promo_click', { campaign: id, visitor, bot, account_id: a?.id ?? null }).catch(() => null);
  const res = NextResponse.redirect(r?.slug ? new URL(`/listing/${r.slug}`, req.url) : home, 302);
  res.headers.set('x-robots-tag', 'noindex, nofollow');
  res.headers.set('cache-control', 'private, no-store');
  return res;
}

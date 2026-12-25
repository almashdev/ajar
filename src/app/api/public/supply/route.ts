import { api } from '@/lib/db/repo';
import { SITE } from '@/lib/site-seo';
import { withinLimit } from '@/server/account';
import { feedItem, type OwnFeed } from '@/features/supply/items';

// Our feed for the other Almash sites (REQ-031, kit supply): the stays, boats, jet skis and chauffeurs members posted here.
// Published listings only, the town instead of an address, no names of people beyond what the listing page shows.
export const dynamic = 'force-dynamic';
const no = (status: number, message: string) => Response.json({ error: message }, { status, headers: { 'cache-control': 'no-store' } });
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, cursor = q.get('cursor') ?? '';
  if ((q.get('v') ?? '1') !== '1') return no(400, 'This feed has version 1 only.');
  if (cursor && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(cursor)) return no(400, 'The cursor is not one of ours.');
  if (!(await withinLimit('supply-feed', 120, '10 minutes'))) return no(429, 'Too many reads. Wait a few minutes.');
  const r = await api<OwnFeed>('supply_feed', { cursor });
  return Response.json({ v: 1, items: r.items.map((x) => feedItem(x, SITE.origin)), next: r.next }, { headers: { 'cache-control': 'public, max-age=60, s-maxage=300' } });
}

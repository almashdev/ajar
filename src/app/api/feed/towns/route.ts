import { findTowns } from '@/features/feed/near';
import { readShops } from '@/server/shops';
import { boot } from '@/server/site';

// The towns of Canada that fit what somebody types in "Near", from the lists this site holds in memory.
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get('q') ?? '').slice(0, 80), [b, r] = await Promise.all([boot(), readShops()]);
  return Response.json(findTowns(r, b.places, q).map((t) => ({ id: t.id, name: t.name, region: t.region })), { headers: { 'cache-control': 'public, max-age=3600' } });
}

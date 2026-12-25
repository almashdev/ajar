import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, setting } from '@/server/site';
import { Feed } from '@/features/feed/Feed';
import { hrefOf, one, readQuery, type SP } from '@/features/feed/query';
import { pickShops, pointOf } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { mapSearch, type MapResult } from '@/server/actions/search';
import { MapSearch } from '@/features/search/MapSearch';
import { Crumbs, JsonLd } from '@/features/site/parts';

// Search: the feed for the words, and the same things on a map (YP-13). The plain page opens on the map, words open on the items.
export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  return pageMeta(SITE, { title: 'Search rentals on a map', description: 'Find things to rent near you on a map: tools, cameras, camping and party gear from people nearby, sorted by distance from your place.', path: '/search', noindex: Object.keys(sp).length > 0 });
}
export default async function Search({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, b, sr] = await Promise.all([searchParams, boot(), readShops()]);
  const q = readQuery({ ...sp, place: one(sp.place) || one(sp.near) }), map = one(sp.view) === 'map' || (!q.q && one(sp.view) !== 'list');
  const ask = { category: q.category ?? '', q: q.q ?? '', near: q.place ?? '', sort: one(sp.sort) === 'distance' || q.place ? 'distance' : 'newest' };
  const r = map ? await mapSearch(ask).catch(() => ({ error: 'The search did not answer. Try again in a moment.' })) : null;
  const initial: MapResult = !r || 'error' in r ? { rows: [], near: null } : r, near = pointOf(sr, q.place);
  const shops = map ? pickShops(sr, { category: q.category, q: q.q, near }).filter((s) => !near || (s.km !== null && s.km <= 40)).length : 0;
  const trail = [['Home', '/'], ['Search on a map']] as const, view = (v: string) => { const h = hrefOf('/search', { ...q, page: 1 }); return `${h}${h.includes('?') ? '&' : '?'}view=${v}`; };
  return (
    <div className="wrap wrap--feed">
      <JsonLd trail={trail} path="/search" />
      <Crumbs trail={trail} />
      {map ? <section className="feed-map" aria-label="Map"><p className="muted small">Every pin is the area an item is picked up from. The exact place is shared once a rental is confirmed. <Link href={view('list')}>Hide the map</Link></p>
        <MapSearch shops={shops} problem={r && 'error' in r ? r.error : null} key={JSON.stringify(ask)} initial={initial} query={ask} tiles={setting(b, 'map_tiles_url', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png')} /></section> : null}
      <Feed base="/search" boot={b} sr={sr} q={q} h1={map ? 'Search on a map' : 'Search'} map={map ? undefined : view('map')} />
    </div>
  );
}

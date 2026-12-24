import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { boot, setting } from '@/server/site';
import { ShopSection } from '@/features/shops/ShopCards';
import { pickShops, pointOf } from '@/features/shops/match';
import { WantedForm } from '@/features/wanted/WantedForm';
import { SupplySection } from '@/features/supply/SupplyCards';
import { kindsOfCategory, PATH } from '@/features/supply/items';
import { supplyItems } from '@/server/supply';
import { readShops } from '@/server/shops';
import { mapSearch, type MapResult } from '@/server/actions/search';
import { MapSearch } from '@/features/search/MapSearch';

// Search with a map (YP-13): pick a category and a place, sort by distance, move the map to see what is there.
type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return pageMeta(SITE, { title: 'Search rentals on a map', description: 'Find things to rent near you on a map: tools, cameras, camping and party gear from people nearby, sorted by distance from your place.', path: '/search', noindex: Object.keys(sp).length > 0 });
}
export default async function Search({ searchParams }: { searchParams: SP }) {
  const [sp, b, sr] = await Promise.all([searchParams, boot(), readShops()]);
  const q = { category: one(sp.category).slice(0, 40), q: one(sp.q).slice(0, 80), near: one(sp.near).slice(0, 60), sort: one(sp.sort) === 'distance' || one(sp.near) ? 'distance' : 'newest' };
  const r = await mapSearch(q).catch(() => ({ error: 'The search did not answer. Try again in a moment.' }));
  const stays = await supplyItems({ per: 8, home: 'boook', ...(q.q ? { q: q.q } : {}), ...(q.near ? { place_id: q.near } : {}), ...(q.category === 'stays' ? { kind: 'stay' } : q.category === 'chauffeur' ? { kind: 'chauffeur' } : q.category === 'boats-watercraft' ? { kind: 'boat,jet_ski' } : {}) });
  const initial: MapResult = 'error' in r ? { rows: [], near: null } : r;
  const near = pointOf(sr, q.near || undefined);
  const shops = pickShops(sr, { category: q.category || undefined, q: q.q || undefined, near }).filter((s) => !near || (s.km !== null && s.km <= 40));
  return (
    <Page title="Search on a map" path="/search" wide lead="Every pin is the area an item is picked up from. The exact place is shared once a rental is confirmed.">
      <form className="toolbar" action="/search" method="get" role="search">
        <label className="field"><span>Search</span><input type="search" name="q" defaultValue={q.q} /></label>
        <label className="field"><span>Category</span><select name="category" defaultValue={q.category}><option value="">All categories</option>{b.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field"><span>Near</span><select name="near" defaultValue={q.near}><option value="">Anywhere</option>{b.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <button className="btn btn--primary">Show</button>
      </form>
      <MapSearch shops={shops.length} problem={'error' in r ? r.error : null} key={JSON.stringify(q)} initial={initial} query={q} tiles={setting(b, 'map_tiles_url', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png')} />
      {!q.category || kindsOfCategory(q.category) ? <SupplySection r={stays} title="Stays, boats, jet skis and chauffeurs on Boook.ca" more={q.q ? `${PATH}?q=${encodeURIComponent(q.q)}` : PATH} /> : null}
      <ShopSection r={sr} title={q.q ? `Rental shops for “${q.q}”` : 'Rental shops you can ask'} shops={shops} all="/shops" />
      {initial.rows.length ? null : <WantedForm boot={b} start={{ title: q.q || undefined, category: q.category || undefined, place: q.near || undefined }} />}
    </Page>
  );
}

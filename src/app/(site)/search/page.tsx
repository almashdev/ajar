import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { boot, setting } from '@/server/site';
import { CarRow, carsFor } from '@/features/cars/CarCards';
import { ShopSection } from '@/features/shops/ShopCards';
import { allTowns, countIn, pickShops, pointOf, townGroups } from '@/features/shops/match';
import { StockSection } from '@/features/shops/StockList';
import { withItems } from '@/features/shops/stock';
import { WantedForm } from '@/features/wanted/WantedForm';
import { itemsPage, readShops, readStock } from '@/server/shops';
import { SupplySection } from '@/features/supply/SupplyCards';
import { kindsOfCategory, PATH } from '@/features/supply/items';
import { supplyItems } from '@/server/supply';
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
  const cars = await carsFor({ q: q.q, category: q.category, gta: !q.near || !!b.places.find((p) => p.id === q.near)?.gta });
  const stays = await supplyItems({ per: 8, home: 'boook', ...(q.q ? { q: q.q } : {}), ...(q.near ? { place_id: q.near } : {}), ...(q.category === 'stays' ? { kind: 'stay' } : q.category === 'chauffeur' ? { kind: 'chauffeur' } : q.category === 'boats-watercraft' ? { kind: 'boat,jet_ski' } : {}) });
  const initial: MapResult = 'error' in r ? { rows: [], near: null } : r;
  const near = pointOf(sr, q.near || undefined), ip = itemsPage(sp.items);
  const stock = await readStock({ near, category: q.category || undefined, q: q.q || undefined, page: ip });
  const towns = townGroups(allTowns(sr, b.places).filter((t) => !t.shopsOnly || countIn(sr, t.id)));
  const self = `/search?${new URLSearchParams(Object.entries({ q: q.q, category: q.category, near: q.near }).filter(([, v]) => v))}`;
  const shops = pickShops(sr, { category: q.category || undefined, q: q.q || undefined, near }).filter((s) => !near || (s.km !== null && s.km <= 40));
  return (
    <Page title="Search on a map" path="/search" wide lead="Every pin is the area an item is picked up from. The exact place is shared once a rental is confirmed.">
      <form className="toolbar" action="/search" method="get" role="search">
        <label className="field"><span>Search</span><input type="search" name="q" defaultValue={q.q} /></label>
        <label className="field"><span>Category</span><select name="category" defaultValue={q.category}><option value="">All categories</option>{b.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field"><span>Near</span><select name="near" defaultValue={q.near}><option value="">Anywhere</option>{towns.map((g) => <optgroup key={g.region} label={g.region}>{g.towns.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}</select></label>
        <button className="btn btn--primary">Show</button>
      </form>
      <MapSearch shops={shops.length} problem={'error' in r ? r.error : null} key={JSON.stringify(q)} initial={initial} query={q} tiles={setting(b, 'map_tiles_url', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png')} />
      <StockSection s={stock} title={q.q ? `“${q.q}” from rental shops` : 'Items from rental shops'} page={ip} href={(n) => withItems(self, n)} />
      <CarRow cars={cars} q={q.q} />
      {!q.category || kindsOfCategory(q.category) ? <SupplySection r={stays} title="Stays, boats, jet skis and chauffeurs on Boook.ca" more={q.q ? `${PATH}?q=${encodeURIComponent(q.q)}` : PATH} /> : null}
      <ShopSection r={sr} title={q.q ? `Rental shops for “${q.q}”` : 'Rental shops you can ask'} shops={shops} all="/shops" />
      {initial.rows.length ? null : <WantedForm boot={b} start={{ title: q.q || undefined, category: q.category || undefined, place: q.near || undefined }} />}
    </Page>
  );
}

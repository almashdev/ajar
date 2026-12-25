import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot } from '@/server/site';
import { readShops } from '@/server/shops';
import { allTowns, countIn, pickShops, townGroups, townOf } from '@/features/shops/match';
import { ShopCard, ShopsCredit, ShopsHonest } from '@/features/shops/ShopCards';
import { WantedForm } from '@/features/wanted/WantedForm';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { plural } from '@/lib/format';

// The rental shops of open data by town and category. The plain page is indexed; a filtered one is for people, because
// the town and category pages hold the same shops with more around them.
type SP = Promise<Record<string, string | string[] | undefined>>;
const PER = 24;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.slice(0, 80) || undefined;
export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  const [sp, r] = await Promise.all([searchParams, readShops()]);
  return pageMeta(SITE, { title: 'Rental shops across Canada, by town', description: 'Find a rental shop near you by town and by what it rents: tools, party gear, bikes, skis, formal wear and more. See each shop and ask for free.', path: '/shops', noindex: Object.keys(sp).length > 0 || r.shops.length < r.min_shops });
}
export default async function Shops({ searchParams }: { searchParams: SP }) {
  const [sp, b, r] = await Promise.all([searchParams, boot(), readShops()]);
  const q = one(sp.q), place = townOf(r, b.places, one(sp.place)), cat = b.categories.find((c) => c.id === one(sp.category));
  const list = pickShops(r, { q, place: place?.id, category: cat?.id });
  const pages = Math.max(1, Math.ceil(list.length / PER)), page = Math.min(Math.max(Number(one(sp.page)) || 1, 1), pages);
  const href = (n: number) => { const p = new URLSearchParams({ ...(q ? { q } : {}), ...(place ? { place: place.id } : {}), ...(cat ? { category: cat.id } : {}), ...(n > 1 ? { page: String(n) } : {}) }).toString(); return p ? `/shops?${p}` : '/shops'; };
  const towns = allTowns(r, b.places).map((p) => ({ ...p, n: countIn(r, p.id) })).filter((p) => p.n).sort((a, z) => z.n - a.n || a.name.localeCompare(z.name));
  const cats = b.categories.map((c) => ({ ...c, n: r.shops.filter((s) => s.items.some((i) => i.category_id === c.id)).length })).filter((c) => c.n).sort((a, z) => z.n - a.n);
  const plain = !q && !place && !cat, trail = [['Home', '/'], ['Rental shops']] as const;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path="/shops" />
      <Crumbs trail={trail} />
      <h1>Rental shops near you</h1>
      <p className="muted">{r.shops.length ? `${plural(r.shops.length, 'rental shop')} in ${plural(towns.length, 'town')}. Open a shop to see what it rents and how to reach it, or ask through Ajar.` : 'No rental shops are listed right now.'}</p>
      <ShopsHonest />
      <form className="toolbar" action="/shops" method="get" role="search">
        <label className="field"><span>Item or shop name</span><input type="search" name="q" defaultValue={q ?? ''} placeholder="Party tent" /></label>
        <label className="field"><span>Town</span><select name="place" defaultValue={place?.id ?? ''}><option value="">Every town</option>{townGroups(towns).map((g) => <optgroup key={g.region} label={g.region}>{g.towns.map((p) => <option key={p.id} value={p.id}>{p.name} ({countIn(r, p.id)})</option>)}</optgroup>)}</select></label>
        <label className="field"><span>What it rents</span><select name="category" defaultValue={cat?.id ?? ''}><option value="">Everything</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.n})</option>)}</select></label>
        <button className="btn btn--primary">Show</button>
      </form>
      <h2 aria-live="polite">{plain ? 'All rental shops' : `${plural(list.length, 'rental shop')}${cat ? ` for ${cat.name.toLowerCase()}` : ''}${place ? ` in ${place.name}` : ''}`}{pages > 1 ? <span className="small muted">{' '}Page {page} of {pages}</span> : null}</h2>
      {list.length ? <ul className="shop-cards" data-testid="shops">{list.slice((page - 1) * PER, page * PER).map((s) => <ShopCard key={s.slug} r={r} s={s} />)}</ul> : <p className="card center">No shop matches. Try another town, or tell us what you need.</p>}
      {pages > 1 ? <nav className="pager" aria-label="Pages">
        {page > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={href(page - 1)} rel="prev">Previous page</Link> : null}
        {page < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={href(page + 1)} rel="next">Next page</Link> : null}</nav> : null}
      {list.length ? null : <WantedForm boot={b} start={{ title: q, place: place?.id, category: cat?.id }} />}
      {plain && page === 1 ? <>
        <h2>Shops by town</h2>
        {townGroups(towns).map((g, i) => <details key={g.region} className="town-group" open={i === 0}><summary>{g.region} ({plural(g.towns.length, 'town')})</summary><ul className="chips">{g.towns.map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>{p.name} ({countIn(r, p.id)})</Link></li>)}</ul></details>)}
        <h2>Shops by what they rent</h2>
        <ul className="chips">{cats.map((c) => <li key={c.id}><Link href={`/rent/${c.id}`}>{c.name} ({c.n})</Link></li>)}</ul></> : null}
      {r.shops.length ? <ShopsCredit /> : null}
    </div>
  );
}

import { RegionNotice } from '@/features/regions/RegionNotice';
import Link from 'next/link';
import { CarRow, carsFor } from '@/features/cars/CarCards';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search, seoPages } from '@/server/site';
import { seoCatalogue } from '@/server/seo';
import { Browse, href, readQuery } from '@/features/browse/Browse';
import { VizBoard } from '@almash/kit/seo-viz';
import { searchSection } from '@/features/seo/viz';
import { ShopSection } from '@/features/shops/ShopCards';
import { allTowns, countIn, pickShops } from '@/features/shops/match';
import { StockSection } from '@/features/shops/StockList';
import { withItems } from '@/features/shops/stock';
import { itemsPage, readShops, readStock } from '@/server/shops';
import { fitDescription } from '@/features/seo/copy';
import { count, rentalsOf } from '@/lib/format';
import { kindsOfCategory, NONE, PATH } from '@/features/supply/items';
import { SupplySection } from '@/features/supply/SupplyCards';
import { supplyItems } from '@/server/supply';
import { Crumbs, JsonLd } from '@/features/site/parts';

type P = { params: Promise<{ category: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params, searchParams }: P) {
  const [{ category }, sp, b] = await Promise.all([params, searchParams, boot()]);
  const c = b.categories.find((x) => x.id === category);
  if (!c) return {};
  return pageMeta(SITE, { title: `${rentalsOf(c)} near you`, description: fitDescription(`Rent ${c.examples} and more from people nearby on Ajar.`, [c.blurb, 'Sending a request is free.']), path: `/rent/${c.id}`, noindex: !!readQuery(sp).q || !!readQuery(sp).attrs });
}
export default async function CategoryPage({ params, searchParams }: P) {
  const [{ category }, sp, b] = await Promise.all([params, searchParams, boot()]);
  const c = b.categories.find((x) => x.id === category);
  if (!c) notFound();
  const q = readQuery(sp, { category: c.id }), ip = itemsPage(sp.items);
  const kinds = kindsOfCategory(c.id), words = q.q ? { q: q.q } : {};
  const [r, sr, seo, cat, stock, other] = await Promise.all([search(q), readShops(), seoPages(), seoCatalogue({ category: c.id, limit: 12 }).catch(() => null), readStock({ place: q.place, category: c.id, q: q.q, page: ip }), kinds ? supplyItems({ per: 8, home: 'boook', kind: kinds.join(','), ...words }) : NONE]);
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [c.name]] as const;
  const shops = pickShops(sr, q), pairs = seo.pairs.filter((p) => p.category === c.id);
  // the towns worth a visit: live listings first, then rental shops
  const towns = allTowns(sr, b.places), here = towns.map((p) => ({ place: p.id, count: pairs.find((x) => x.place === p.id)?.count ?? 0, shops: countIn(sr, p.id, c.id) })).filter((x) => x.count || x.shops).sort((a, z) => z.count - a.count || z.shops - a.shops).slice(0, 24);
  const cars = await carsFor({ q: q.q, category: c.id, gta: !q.place || !!b.places.find((p) => p.id === q.place)?.gta });
  const name = (id: string) => towns.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={`/rent/${c.id}`} />
      <Crumbs trail={trail} />
      <h1>{rentalsOf(c)}</h1>
      <p className="muted">{c.blurb}</p>
      <RegionNotice category={c.id} />
      {cat?.items.length ? <nav aria-label={`${c.name} items`}><ul className="chips">{cat.items.map((x) => <li key={x.slug}><Link href={`/rent-a/${x.slug}`}>{x.name}</Link></li>)}{cat.total > cat.items.length ? <li><Link href={`/catalogue/${c.id}`}>All {count(cat.total)} items to rent</Link></li> : null}</ul></nav> : null}
      <VizBoard sections={searchSection(r.facts, `Rental facts for ${c.name}`, c.id)} />
      <Browse base={`/rent/${c.id}`} boot={b} q={q} r={r} fixed={{ category: c.id }} empty={<p>No {c.name.toLowerCase()} listings yet. Tell us what you need, or be the first to list.</p>} shopCount={shops.length} carCount={cars.length} stockCount={stock.total} boookCount={other.total}
        shops={<><CarRow cars={cars} q={q.q} title="Cars" max={12} />{kinds ? <SupplySection r={other} title={`${c.name} on Boook.ca`} more={`${PATH}?kind=${kinds[0]}`} /> : null}<StockSection s={stock} title={`${c.name} from rental shops`} page={ip} href={(n) => withItems(href(`/rent/${c.id}`, q, {}, { category: c.id }), n)} />
          <ShopSection r={sr} title={`${c.name}: rental shops`} shops={shops} all={`/shops?category=${c.id}`} /></>} />
      {here.length ? <><h2>{rentalsOf(c)} by area</h2><ul className="chips">{here.map((p) => <li key={p.place}><Link href={`/rent/${c.id}/${p.place}`}><span className="sr-only">{rentalsOf(c)} in </span>{name(p.place)}</Link></li>)}</ul></> : null}
      <h2>Other categories</h2>
      <ul className="chips">{b.categories.filter((x) => x.id !== c.id).map((x) => <li key={x.id}><Link href={`/rent/${x.id}`}>{x.name}<span className="sr-only">{rentalsOf(x).slice(x.name.length)}</span></Link></li>)}</ul>
    </div>
  );
}

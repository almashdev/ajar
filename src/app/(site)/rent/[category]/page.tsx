import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search, seoPages } from '@/server/site';
import { seoCatalogue } from '@/server/seo';
import { Feed } from '@/features/feed/Feed';
import { readQuery, type SP } from '@/features/feed/query';
import { VizBoard } from '@almash/kit/seo-viz';
import { searchSection } from '@/features/seo/viz';
import { allTowns, countIn } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { fitDescription } from '@/features/seo/copy';
import { count, rentalsOf } from '@/lib/format';
import { Crumbs, JsonLd } from '@/features/site/parts';

type P = { params: Promise<{ category: string }>; searchParams: Promise<SP> };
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
  const q = readQuery(sp, { category: c.id });
  const [r, sr, seo, cat] = await Promise.all([search({ category: c.id, per: 1 }), readShops(), seoPages(), seoCatalogue({ category: c.id, limit: 12 }).catch(() => null)]);
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [c.name]] as const;
  const pairs = seo.pairs.filter((p) => p.category === c.id);
  // the towns worth a visit: live listings first, then rental shops
  const towns = allTowns(sr, b.places), here = towns.map((p) => ({ place: p.id, count: pairs.find((x) => x.place === p.id)?.count ?? 0, shops: countIn(sr, p.id, c.id) })).filter((x) => x.count || x.shops).sort((a, z) => z.count - a.count || z.shops - a.shops).slice(0, 24);
  const name = (id: string) => towns.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="wrap wrap--feed">
      <JsonLd trail={trail} path={`/rent/${c.id}`} />
      <Crumbs trail={trail} />
      <Feed base={`/rent/${c.id}`} boot={b} sr={sr} q={q} fixed={{ category: c.id }} h1={rentalsOf(c)} filters={r.filters}>
        <p>{c.blurb}</p>
        <VizBoard sections={searchSection(r.facts, `Rental facts for ${c.name}`, c.id)} />
        {cat?.items.length ? <nav aria-label={`${c.name} items`}><h2>What people rent</h2><ul className="chips">{cat.items.map((x) => <li key={x.slug}><Link href={`/rent-a/${x.slug}`}>{x.name}</Link></li>)}{cat.total > cat.items.length ? <li><Link href={`/catalogue/${c.id}`}>All {count(cat.total)} items to rent</Link></li> : null}</ul></nav> : null}
        {here.length ? <><h2>{rentalsOf(c)} by area</h2><ul className="chips">{here.map((p) => <li key={p.place}><Link href={`/rent/${c.id}/${p.place}`}><span className="sr-only">{rentalsOf(c)} in </span>{name(p.place)}</Link></li>)}</ul></> : null}
      </Feed>
    </div>
  );
}

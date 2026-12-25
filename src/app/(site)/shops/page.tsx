import Link from 'next/link';
import { permanentRedirect } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot } from '@/server/site';
import { readShops } from '@/server/shops';
import { Feed } from '@/features/feed/Feed';
import { one, readQuery, type SP } from '@/features/feed/query';
import { allTowns, countIn, provincesOf } from '@/features/shops/match';
import { ShopsCredit, ShopsHonest } from '@/features/shops/ShopCards';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { count, plural } from '@/lib/format';

// Everything the rental shops rent, in the same feed. The shops themselves, by province and town, are at /shops/towns.
export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, r] = await Promise.all([searchParams, readShops()]);
  return pageMeta(SITE, { title: 'Rental shops across Canada, by town', description: 'Find a rental shop near you by town and by what it rents: tools, party gear, bikes, skis, formal wear and more. See each shop and ask for free.', path: '/shops', noindex: Object.keys(sp).length > 0 || r.shops.length < r.min_shops });
}
export default async function Shops({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, b, r] = await Promise.all([searchParams, boot(), readShops()]);
  const said = one(sp.province).toUpperCase();
  if (/^[A-Z]{2}$/.test(said)) permanentRedirect(`/shops/towns?${new URLSearchParams(Object.entries({ q: one(sp.q), province: said, place: one(sp.place), category: one(sp.category) }).filter(([, v]) => v))}`);
  const towns = allTowns(r, b.places).filter((p) => countIn(r, p.id)), trail = [['Home', '/'], ['Rental shops']] as const;
  return (
    <div className="wrap wrap--feed">
      <JsonLd trail={trail} path="/shops" />
      <Crumbs trail={trail} />
      <Feed base="/shops" boot={b} sr={r} q={readQuery(sp)} src="shop" side={false} h1="Rental shops near you" lead={r.shops.length ? <>What {plural(r.shops.length, 'rental shop')} in {plural(towns.length, 'town')} rent out. <Link href="/shops/towns">See the shops by town</Link></> : null}
        pills={<ul className="feed-pills" aria-label="Categories">{b.categories.filter((c) => r.shops.some((s) => s.items.some((i) => i.category_id === c.id))).map((c) => <li key={c.id}><Link href={`/shops?category=${c.id}`} aria-current={one(sp.category) === c.id ? 'page' : undefined} prefetch={false}>{c.name}</Link></li>)}</ul>}>
        <ShopsHonest />
        <h2>Shops by province</h2>
        <ul className="chips">{provincesOf(r, towns).map((p) => <li key={p.code}><Link href={`/shops/towns?province=${p.code}`} rel="nofollow">{p.name} ({count(p.shops)})</Link></li>)}</ul>
        {r.shops.length ? <ShopsCredit /> : null}
      </Feed>
    </div>
  );
}

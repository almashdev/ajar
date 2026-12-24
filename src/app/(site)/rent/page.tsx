import { RegionNotice } from '@/features/regions/RegionNotice';
import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search } from '@/server/site';
import { Browse, Facts, href, readQuery } from '@/features/browse/Browse';
import { ShopSection } from '@/features/shops/ShopCards';
import { pickShops } from '@/features/shops/match';
import { withItems } from '@/features/shops/stock';
import { StockSection } from '@/features/shops/StockList';
import { itemsPage, readShops, readStock } from '@/server/shops';
import { Crumbs, JsonLd } from '@/features/site/parts';

type SP = Promise<Record<string, string | string[] | undefined>>;
export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  const q = readQuery(await searchParams);
  return pageMeta(SITE, { title: 'Browse rentals near you', description: 'Browse tools, cameras, camping gear, party supplies and more to rent from people nearby. See the price of a day and the pickup area before you ask.', path: '/rent', noindex: !!q.q });
}
export default async function RentPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, q = readQuery(sp), ip = itemsPage(sp.items);
  const [b, r, sr, stock] = await Promise.all([boot(), search(q), readShops(), readStock({ place: q.place, category: q.category, q: q.q, page: ip })]);
  const shops = pickShops(sr, q);
  const trail = [['Home', '/'], ['Browse rentals']] as const;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path="/rent" />
      <Crumbs trail={trail} />
      <h1>Browse rentals near you</h1>
      <p className="muted">Everything here belongs to a person or a small business nearby. Send a rent request with your dates; the lister answers. In the GTA, <Link href="/cars-for-rent">car rentals</Link> are booked through CarmaCars.ca.</p>
      <RegionNotice />
      <ul className="chips" aria-label="Categories">{b.categories.map((c) => <li key={c.id}><Link href={`/rent/${c.id}`}>{c.name}</Link></li>)}</ul>
      <Facts r={r} where="all listings" />
      <Browse base="/rent" boot={b} q={q} r={r} shopCount={shops.length} stockCount={stock.total}
        shops={<><StockSection s={stock} title={q.q ? `“${q.q}” from rental shops` : 'Items from rental shops'} page={ip} href={(n) => withItems(href('/rent', q, {}, {}), n)} />
          <ShopSection r={sr} title={q.q ? `Rental shops for “${q.q}”` : 'Rental shops you can ask'} shops={shops} all="/shops" /></>} />
    </div>
  );
}

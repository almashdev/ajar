import { RegionNotice } from '@/features/regions/RegionNotice';
import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search } from '@/server/site';
import { Browse, Facts, readQuery } from '@/features/browse/Browse';
import { ShopSection } from '@/features/shops/ShopCards';
import { pickShops } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { PATH } from '@/features/supply/items';
import { SupplySection } from '@/features/supply/SupplyCards';
import { supplyItems } from '@/server/supply';
import { Crumbs, JsonLd } from '@/features/site/parts';

type SP = Promise<Record<string, string | string[] | undefined>>;
export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  const q = readQuery(await searchParams);
  return pageMeta(SITE, { title: 'Browse rentals near you', description: 'Browse tools, cameras, camping gear, party supplies and more to rent from people nearby. See the price of a day and the pickup area before you ask.', path: '/rent', noindex: !!q.q });
}
export default async function RentPage({ searchParams }: { searchParams: SP }) {
  const q = readQuery(await searchParams);
  const [b, r, sr, stays] = await Promise.all([boot(), search(q), readShops(), supplyItems({ per: 8, home: 'boook', ...(q.q ? { q: q.q } : {}), ...(q.place ? { place_id: q.place } : {}) })]);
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
      <Browse base="/rent" boot={b} q={q} r={r} shopCount={shops.length}
        shops={<><SupplySection r={stays} title="Stays, boats, jet skis and chauffeurs on Boook.ca" more={q.q ? `${PATH}?q=${encodeURIComponent(q.q)}` : PATH} /><ShopSection r={sr} title={q.q ? `Rental shops for “${q.q}”` : 'Rental shops you can ask'} shops={shops} all="/shops" /></>} />
    </div>
  );
}

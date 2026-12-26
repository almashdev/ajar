import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { CARS_PATH, CLASSES } from '@/features/cars/pick';
import { Feed } from '@/features/feed/Feed';
import { one, readQuery, type SP } from '@/features/feed/query';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { readCars } from '@/server/cars';
import { readShops } from '@/server/shops';
import { boot } from '@/server/site';

// REQ-030 and REQ-032: every car on Ajar is a CarmaCars.ca car, and is booked there.
const TITLE = 'Cars for rent in Toronto and the GTA';
export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }) {
  return pageMeta(SITE, { title: TITLE, description: 'Rent a car in Toronto and the GTA. Every car is booked through CarmaCars.ca, with the price and photos shown before you book.', path: CARS_PATH, noindex: Object.keys(await searchParams).length > 0 });
}
export default async function CarsForRent({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, b, sr, all] = await Promise.all([searchParams, boot(), readShops(), readCars()]);
  // the kinds of car are words of the search; an old address with class, max or sort=low still means the same
  const old = CLASSES.find(([k]) => k === one(sp.class))?.[0], q = readQuery({ ...sp, q: one(sp.q) || old, price_max: one(sp.price_max) || one(sp.max), sort: ({ low: 'price_asc', high: 'price_desc' } as Record<string, string>)[one(sp.sort)] ?? one(sp.sort) });
  const trail = [['Home', '/'], [TITLE]] as const;
  return (
    <div className="wrap wrap--feed">
      <JsonLd trail={trail} path={CARS_PATH} />
      <Crumbs trail={trail} />
      <Feed base={CARS_PATH} boot={b} sr={sr} q={q} src="car" side={false} h1={TITLE} lead={all.length ? 'Every car here is real and is booked through CarmaCars.ca. Pick one and finish the booking there.' : 'The car list did not load. Try again in a minute, or see every car on CarmaCars.ca.'}
        pills={<ul className="feed-pills" aria-label="Kind of car"><li><Link href={CARS_PATH} aria-current={q.q ? undefined : 'page'} prefetch={false}>All cars</Link></li>{CLASSES.filter(([k]) => all.some((c) => c.class === k)).map(([k, name]) => <li key={k}><Link href={`${CARS_PATH}?q=${k}`} aria-current={q.q === k ? 'page' : undefined} prefetch={false}>{name}</Link></li>)}</ul>}>
        <p>Own a car you want to rent out? <a href="https://carmacars.ca/list-your-car" rel="noopener">CarmaCars.ca takes it from there</a>. For tools, party gear and everything else, <Link href="/rent">browse all rentals</Link>.</p>
      </Feed>
    </div>
  );
}

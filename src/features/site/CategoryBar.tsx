import Link from 'next/link';
import { boot } from '@/server/site';
import { storeHost } from '@/server/store';
import { OFFERS } from './offers';

/** Everything Ajar offers in one line that scrolls: every category, then cars, shops, buying and listing. On the pages that are not
    the feed: a town, an item, what one earns, an info page. A store's own address shows that store only. */
export async function CategoryBar() {
  if (await storeHost()) return null;
  const { categories } = await boot();
  return <nav className="cat-bar" aria-label="Everything on Ajar"><ul>{[...categories.map((c) => [c.name, `/rent/${c.id}`] as const), ...OFFERS].map(([name, href]) => <li key={href}><Link href={href} prefetch={false}>{name}</Link></li>)}</ul></nav>;
}

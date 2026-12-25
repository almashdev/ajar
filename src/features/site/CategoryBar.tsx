import Link from 'next/link';
import { boot } from '@/server/site';

/** Every category in one line that scrolls, on the pages that are not the feed: a town, an item, what one earns, an info page. */
export async function CategoryBar() {
  const { categories } = await boot();
  return <nav className="cat-bar" aria-label="Rent by category"><ul>{categories.map((c) => <li key={c.id}><Link href={`/rent/${c.id}`} prefetch={false}>{c.name}</Link></li>)}</ul></nav>;
}

import Link from 'next/link';
import { count } from '@/lib/format';
import { kmText, type Picked } from '@/features/shops/match';

/** The shops of a town as a short row of links under the grid: each opens the shop with all its items. */
export function ShopLinks({ title, shops, all, testId = 'shops', n = 16 }: { title: string; shops: Picked[]; /** the page with every one of them */ all?: string; testId?: string; n?: number }) {
  if (!shops.length) return null;
  return (
    <section data-testid={testId}><h2>{title}</h2>
      <ul className="chips">{shops.slice(0, n).map((s) => <li key={s.slug}><Link href={`/shops/${s.slug}`} prefetch={false}>{s.name}{testId === 'shops-around' && s.km !== null ? `, ${kmText(s.km)}` : ''}</Link></li>)}
        {all && shops.length > n ? <li><Link href={all} rel="nofollow" prefetch={false}>All {count(shops.length)} shops</Link></li> : null}</ul></section>
  );
}

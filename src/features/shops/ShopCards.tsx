import { Children } from 'react';
import Link from 'next/link';
import { count, plural } from '@/lib/format';
import { kindLabel, kindsOf, kmText, listWords, whereOf, type Picked, type ShopsRead } from './match';

// The one way a rental shop from open data is shown: on the home page, every browse, place and item page, in search and
// on the shop pages. Name, what it rents, the town, how far, and one Ask button.
const lower = (s: string) => (/^[A-Z][a-z-]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** "a party tent", "an excavator", "folding chairs" */
const aWord = (w: string) => { const n = w.replace(/\s*\(.*?\)/g, '').toLowerCase(); return /[^s]s$/.test(n) ? n : `${/^[aeiou]/.test(n) ? 'an' : 'a'} ${n}`; };
export function ShopCard({ r, s, want }: { r: ShopsRead; s: Picked; /** the thing this page is about; without it the button names the kind */ want?: string }) {
  const kinds = kindsOf(r, s), about = want ? `Ask about ${aWord(want)}` : `Ask about ${lower(kindLabel(r, s.ask.tag))}`;
  return (
    <li className="shop-card">
      <h3><Link href={`/shops/${s.slug}`}>{s.name}</Link></h3>
      <p className="small muted">{whereOf(s)}{s.km !== null ? `, ${kmText(s.km)}` : ''}</p>
      <p className="shop-kinds">{kinds.slice(0, 3).map((k) => <span key={k} className="badge">{k}</span>)}{kinds.length > 3 ? <span className="small muted">and {kinds.length - 3} more</span> : null}</p>
      <p className="shop-ask"><Link className="btn btn--ghost btn--sm ghost sm" href={`/ask/${s.ask.id}`} rel="nofollow" aria-label={`${about} at ${s.name}`}>{about}</Link></p>
    </li>
  );
}
/** Shops in a grid: a short first set, the rest behind one tap, and a link to all of them when there are very many. */
export function ShopCards({ r, shops, first = 6, max = 24, all, total = shops.length, want, testId = 'shops' }: { r: ShopsRead; shops: Picked[]; first?: number; max?: number; all?: string; /** how many the page behind the link shows */ total?: number; want?: string; testId?: string }) {
  const cut = shops.length <= first + 1 ? shops.length : first, more = shops.slice(cut, max);
  return (
    <>
      <ul className="shop-cards" data-testid={testId}>{shops.slice(0, cut).map((s) => <ShopCard key={s.slug} r={r} s={s} want={want} />)}</ul>
      {more.length ? <details className="more-shops" data-all={all}><summary>Show {more.length} more</summary><ul className="shop-cards">{more.map((s) => <ShopCard key={s.slug} r={r} s={s} want={want} />)}</ul></details> : null}
      {all && total > Math.max(max, cut) ? <p><Link href={all}>See all {count(total)} rental shops</Link></p> : null}
    </>
  );
}
export const ShopsHonest = () => <p className="muted small">Real shops, from open data. Most have not joined Ajar yet, so an answer is not certain. Asking is free, and our team sees every request.</p>;
export const ShopsCredit = () => <p className="muted small" data-testid="shops-credit">Shop details are open data: &copy; <a href="https://www.openstreetmap.org/copyright" rel="nofollow noopener">OpenStreetMap contributors</a>, and Overture Maps Foundation (overturemaps.org), with data &copy; Foursquare Labs, Inc.</p>;

/** A titled block of shops with the honest line and the credit. Nothing at all when there are none. */
export function ShopSection({ r, title, shops, first, max, all, want, id = 'shops-h', lead, children }: { r: ShopsRead; title: string; shops: Picked[]; first?: number; max?: number; all?: string; want?: string; id?: string; lead?: React.ReactNode; children?: React.ReactNode }) {
  if (!shops.length && !Children.toArray(children).length) return null;
  return (
    <section aria-labelledby={id} className="shops">
      <h2 id={id}>{title}</h2>
      {lead ? <p>{lead}</p> : null}
      <ShopsHonest />
      {shops.length ? <ShopCards r={r} shops={shops} first={first} max={max} all={all} want={want} /> : null}
      {children}
      <ShopsCredit />
    </section>
  );
}
/** "3 listings, 156 cars, 2,100 shop items and 41 rental shops": what there is, and "0 listings" only when there is nothing. */
export function countLine(listings: number, shops: number, cars = 0, items = 0, boook = 0): string {
  const all = ([[listings, 'listing'], [cars, 'car'], [items, 'shop item'], [shops, 'rental shop']] as Array<[number, string]>).filter(([n]) => n).map(([n, w]) => plural(n, w));
  if (boook) all.push(`${count(boook)} on Boook.ca`);
  return all.length ? listWords(all) : plural(0, 'listing');
}

import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Feed } from '@/features/feed/Feed';
import { findTowns } from '@/features/feed/near';
import { hrefOf, one, readQuery, type SP } from '@/features/feed/query';
import { kindOf, PATH } from '@/features/supply/items';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { readShops } from '@/server/shops';
import { boot } from '@/server/site';

// REQ-031: small stays, boats, jet skis and chauffeurs from Ajar's own members and from Boook.ca, in the one feed.
const TITLE = 'Stays, boats, jet skis and chauffeurs', CATS = ['stays', 'boats-watercraft', 'chauffeur'];
const OLD: Record<string, { category: string; q?: string }> = { stay: { category: 'stays' }, boat: { category: 'boats-watercraft' }, jet_ski: { category: 'boats-watercraft', q: 'jet ski' }, chauffeur: { category: 'chauffeur' } };
const PILLS: Array<[string, string, string?]> = [['Small stays', 'stays'], ['Boats', 'boats-watercraft'], ['Jet skis', 'boats-watercraft', 'jet ski'], ['Chauffeurs', 'chauffeur']];
export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }) {
  return pageMeta(SITE, { title: TITLE, description: 'Small stays, boats, jet skis and chauffeurs from local people and companies. Filter by kind, town and price, then open one to see its days and book it.', path: PATH, noindex: Object.keys(await searchParams).length > 0 });
}
export default async function Supply({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, b, sr] = await Promise.all([searchParams, boot(), readShops()]);
  // an address from before (kind, town, max) still means the same
  const kind = kindOf(one(sp.kind)), was = kind ? OLD[kind]! : null, town = one(sp.town) ? findTowns(sr, b.places, one(sp.town), 1)[0]?.id : undefined;
  const q = readQuery({ ...sp, category: was?.category ?? (CATS.includes(one(sp.category)) ? one(sp.category) : undefined), q: one(sp.q) || was?.q, place: town ?? one(sp.place), price_max: one(sp.price_max) || one(sp.max) });
  const trail = [['Home', '/'], [TITLE]] as const, plain = { sort: 'near', page: 1, place: q.place } as const;
  return (
    <div className="wrap wrap--feed">
      <JsonLd trail={trail} path={PATH} />
      <Crumbs trail={trail} />
      <Feed base={PATH} boot={b} sr={sr} q={q} cats={CATS} side={false} h1={TITLE} lead="From local people and companies. The ones posted on Ajar are booked here. The others open on Boook.ca, our sister site, where you see their days and book."
        pills={<ul className="feed-pills" aria-label="Kind"><li><Link href={hrefOf(PATH, plain)} aria-current={q.category ? undefined : 'page'} prefetch={false}>Everything</Link></li>{PILLS.map(([name, category, words]) => <li key={name}><Link href={hrefOf(PATH, { ...plain, category, q: words })} aria-current={q.category === category && q.q === words ? 'page' : undefined} prefetch={false}>{name}</Link></li>)}</ul>}>
        <section aria-labelledby="own-h"><h2 id="own-h">Have one of these?</h2><p>Post your cottage, boat, jet ski or driving service on Ajar. You set the price and say yes or no to every request. <Link href="/list-your-items/stays-and-boats">How to list yours</Link></p></section>
      </Feed>
    </div>
  );
}

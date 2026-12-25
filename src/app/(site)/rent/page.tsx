import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import Link from 'next/link';
import { SITE } from '@/lib/site-seo';
import { boot, search } from '@/server/site';
import { Facts } from '@/features/browse/Browse';
import { Feed } from '@/features/feed/Feed';
import { filtered, readQuery, type SP } from '@/features/feed/query';
import { readShops } from '@/server/shops';
import { Crumbs, JsonLd } from '@/features/site/parts';

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }) {
  const q = readQuery(await searchParams);
  return pageMeta(SITE, { title: 'Browse rentals near you', description: 'Browse tools, cameras, camping gear, party supplies and more to rent from people nearby. See the price of a day and the pickup area before you ask.', path: '/rent', noindex: !!q.q || filtered(q) });
}
export default async function RentPage({ searchParams }: { searchParams: Promise<SP> }) {
  const q = readQuery(await searchParams);
  const [b, r, sr] = await Promise.all([boot(), search({ per: 1 }), readShops()]);
  const trail = [['Home', '/'], ['Browse rentals']] as const;
  return (
    <div className="wrap wrap--feed">
      <JsonLd trail={trail} path="/rent" />
      <Crumbs trail={trail} />
      <Feed base="/rent" boot={b} sr={sr} q={q} h1="Browse rentals near you">
        <Facts r={r} where="all listings" />
        <p className="muted small">People and rental shops nearby list what they rent out. Send a request with your dates and they answer you. <Link href="/how-it-works">How renting works</Link></p>
      </Feed>
    </div>
  );
}

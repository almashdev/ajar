import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search, setting } from '@/server/site';
import { Browse, Facts, readQuery } from '@/features/browse/Browse';
import { Crumbs, JsonLd, itemList } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';

// Items for sale (YP-36): gear listers sell outright, and clearance at a marked-down price. Bought on Ajar, handed
// over or shipped by the seller, with a return window except on clearance.
type P = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ searchParams }: P) {
  const q = readQuery(await searchParams);
  return pageMeta(SITE, { title: 'Buy used gear and clearance near you', description: 'Buy tools, gear and party supplies outright from listers near you on Ajar, with clearance deals and a return window on regular sales.', path: '/buy', noindex: !!q.q || !!q.attrs || q.sale === 'clearance' || !!q.price_min || !!q.price_max });
}
export default async function Buy({ searchParams }: P) {
  const [sp, b] = await Promise.all([searchParams, boot()]);
  const q = { ...readQuery(sp), sale: readQuery(sp).sale ?? 'buy' };
  const r = await search(q);
  const trail = [['Home', '/'], ['Buy']] as const;
  const clearance = q.sale === 'clearance';
  return (
    <div className="wrap">
      <JsonLd trail={trail} path="/buy" nodes={[r.rows.length ? itemList('Items for sale on Ajar', r.rows) : null]} />
      <Crumbs trail={trail} /><CategoryBar />
      <h1>Buy from listers near you</h1>
      <p className="lead">Some things are worth keeping. Listers sell gear they no longer rent out, spare stock and clearance. Pay on Ajar, pick it up or have it shipped, and send regular sales back within {setting(b, 'sale_return_days', 14)} days of handover for a full refund.</p>
      <p className="row"><Link className={`btn btn--primary ${clearance ? 'ghost' : ''} sm`} href="/buy">Everything for sale</Link><Link className={`btn btn--primary ${clearance ? '' : 'ghost'} sm`} href="/buy?sale=clearance">Clearance only</Link></p>
      <Facts r={r} where="items for sale" />
      <Browse base="/buy" boot={b} q={q} r={r} title={clearance ? 'Clearance' : 'For sale'} empty={<p>Nothing for sale right now. Rent instead, or check back soon.</p>} />
      <h2>Rather rent it?</h2>
      <p><Link href="/rent">Browse every rental</Link> or read <Link href="/how-it-works">how renting on Ajar works</Link>.</p>
    </div>
  );
}

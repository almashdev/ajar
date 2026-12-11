import { notFound } from 'next/navigation';
import { redirectIfRetired } from '@almash/kit/src/seo/removed-pages-next.ts';
import { retiredSlug } from '@/lib/retired';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { seoItem } from '@/server/seo';
import { JsonLd } from '@/features/site/parts';
import { OwnerCalc } from '@/features/seo/OwnerCalc';
import { rentDayCents } from '@/features/seo/estimate';
import { itemIndexable, itemInPlace } from '@/features/seo/gate';
import { itemPath, SLUG } from '@/features/seo/grammar';
import { fitTitle, fitDescription } from '@/features/seo/copy';
import { ListYours, Trail } from '@/features/seo/Blocks';
import { VizBoard } from '@almash/kit/seo-viz';
import { priceSection, liveSection } from '@/features/seo/viz';
import { boot } from '@/server/site';

// What an owner can earn listing one of these (the supply side). Indexed with the same facts gate as the item page; in
// a place it also needs real demand there (live listings in range, so there are renters looking).
type P = { params: Promise<{ item: string; place?: string[] }> };
async function load(p: P) {
  const { item, place } = await p.params;
  if (!SLUG.test(item) || (place && (place.length !== 1 || !SLUG.test(place[0]!)))) return null;
  const [d, b] = await Promise.all([seoItem(item, place?.[0]), boot()]);
  if (!d || !d.model) return null;
  const ctx = { factCount: d.item.fact_count, minFacts: d.min_facts, popular: d.item.popular, categoryLive: b.categories.find((c) => c.id === d.item.category_id)?.count ?? 0, minListings: d.min_listings };
  const decision = d.place ? itemInPlace({ ...ctx, placeOpen: d.place.open && d.place.indexable, placeLive: d.live.count }) : itemIndexable(ctx);
  return { d, decision, day: rentDayCents(d.item.buy_cents, d.model) };
}
export async function generateMetadata(p: P) {
  const r = await load(p);
  if (!r) return {};
  const n = r.d.item.name.toLowerCase(), at = r.d.place ? ` in ${r.d.place.name}` : '';
  return pageMeta(SITE, { title: fitTitle(`Earn from renting out your ${n}${at}`), description: fitDescription(`See what you could earn renting out your ${n}${at} on Ajar.`, [r.day ? `Estimated ${money(r.day)} a day.` : '', 'Listing is free and you set the price.']),
    path: `/earn/${r.d.item.slug}${r.d.place ? `/${r.d.place.slug}` : ''}`, noindex: !r.decision.index });
}
export default async function Earn(p: P) {
  const { item, place } = await p.params;
  redirectIfRetired(`/earn/${item}/${(place ?? []).join('/')}`, retiredSlug);
  const r = await load(p);
  if (!r) notFound();
  const { d, day } = r, n = d.item.name;
  const trail = [['Home', '/'], ['Catalogue', '/catalogue'], [d.category.name, `/catalogue/${d.category.id}`], [n, itemPath(d.item.slug)], ['Earn']] as const;
  return (
    <div className="wrap seo-body">
      <JsonLd trail={trail} path={`/earn/${d.item.slug}${d.place ? `/${d.place.slug}` : ''}`} />
      <Trail trail={trail} />
      <h1>Earn from renting out your {n.toLowerCase()}{d.place ? ` in ${d.place.name}` : ''}</h1>
      <p className="muted">Things you own earn nothing while they sit in storage. List yours on Ajar, set your price, and keep the rental price less Ajar&rsquo;s {d.commission_percent}% commission.</p>
      {d.place && !d.place.open ? <p className="note warn"><b>Coming soon.</b> Ajar is not open in {d.place.name} yet. Listing now puts you first in line.</p> : null}
      {day ? <OwnerCalc name={n} dayCents={day} buyCents={d.item.buy_cents} commissionPercent={d.commission_percent} liveMedianCents={d.live.count ? d.live.median_cents : null} /> : <p className="note">We have no price estimate for this item yet.</p>}
      <VizBoard sections={[
        ...(day ? [priceSection({ day, buy: d.item.buy_cents, be: null, rows: [], basis: d.model!.basis, heading: 'Estimated rental price' })] : []),
        liveSection({ heading: `Demand ${d.place ? `near ${d.place.name}` : 'on Ajar'} today`, live: d.live, where: d.place ? `near ${d.place.name}` : 'on Ajar', min: d.min_listings })
      ]} />
      <ListYours name={n} href={itemPath(d.item.slug)} />
    </div>
  );
}

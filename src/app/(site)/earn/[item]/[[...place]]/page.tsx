import { notFound } from 'next/navigation';
import { redirectIfRetired } from '@almash/kit/src/seo/removed-pages-next.ts';
import { retiredSlug } from '@/lib/retired';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { seoItem, redirectIfHidden } from '@/server/seo';
import { JsonLd } from '@/features/site/parts';
import { OwnerCalc } from '@/features/seo/OwnerCalc';
import { rentDayCents, earned, START_DAYS } from '@/features/seo/estimate';
import { itemIndexable, itemInPlace } from '@/features/seo/gate';
import { itemPath, SLUG } from '@/features/seo/grammar';
import { fitTitle, fitDescription, basisText, type QA } from '@/features/seo/copy';
import { words } from '@/features/seo/words';
import { placeCards } from '@/features/seo/place-cards';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import { ListYours, PlaceSources, Trail } from '@/features/seo/Blocks';
import { VizBoard, VizFaq } from '@almash/kit/seo-viz';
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
  const { n } = words(r.d.item.name, r.d.item.kind), at = r.d.place ? ` in ${r.d.place.name}` : '';
  return pageMeta(SITE, { title: fitTitle(`Earn from renting out your ${n}${at}`), description: fitDescription(`See what you could earn renting out your ${n}${at} on Ajar.`, [r.day ? `Estimated ${money(r.day)} a day.` : '', 'Listing is free and you set the price.']),
    path: `/earn/${r.d.item.slug}${r.d.place ? `/${r.d.place.slug}` : ''}`, noindex: !r.decision.index });
}
export default async function Earn(p: P) {
  const { item, place } = await p.params;
  await redirectIfHidden(item, (to) => `/earn/${to}${place?.[0] ? `/${place[0]}` : ''}`);
  redirectIfRetired(`/earn/${item}/${(place ?? []).join('/')}`, retiredSlug);
  const r = await load(p);
  if (!r) notFound();
  const { d, day } = r, n = d.item.name, w = words(n, d.item.kind), where = d.place ? `near ${d.place.name}` : 'on Ajar';
  const six = day ? earned({ daysPerMonth: START_DAYS, dayCents: day, commissionPercent: d.commission_percent }) : null;
  const cards = d.place?.open ? placeCards({ slug: d.place.slug, name: d.place.name, kind: d.place.feature }, { side: 'own', category: d.category.id, seasons: d.item.facts.season ?? [] }) : { sections: [], sources: [] };
  const qa: QA[] = [
    ...(day && six ? [{ question: `How much can ${w.a} earn?`, answer: `We estimate a price of about ${money(day)} a day. At ${START_DAYS} rented days a month you would keep about ${money(six.netCents)} after Ajar’s ${d.commission_percent}% commission. It is an estimate, not a promise.` }] : []),
    { question: `What does it cost to list ${w.a}?`, answer: `Nothing. Listing is free. Ajar keeps a ${d.commission_percent}% commission when a rental is paid.` },
    { question: 'Who decides who rents it?', answer: 'You do. A renter sends a request with dates, and you accept it, decline it or ask a question.' }
  ];
  const trail = [['Home', '/'], ['Catalogue', '/catalogue'], [d.category.name, `/catalogue/${d.category.id}`], [n, itemPath(d.item.slug)], ['Earn']] as const;
  return (
    <div className="wrap seo-body">
      <JsonLd trail={trail} path={`/earn/${d.item.slug}${d.place ? `/${d.place.slug}` : ''}`} nodes={[r.decision.index ? faqLd(qa) : null]} />
      <Trail trail={trail} />
      <h1>Earn from renting out your {w.n}{d.place ? ` in ${d.place.name}` : ''}</h1>
      {day && six ? <p className="lead" data-testid="answer">Rented out {START_DAYS} days a month at an estimated {money(day)} a day, {w.a} would leave you about {money(six.netCents)} a month after commission.</p> : null}
      <p className="muted">Things you own earn nothing while they sit in storage. List yours on Ajar, set your price, and keep the rental price less Ajar&rsquo;s {d.commission_percent}% commission.</p>
      {d.place && !d.place.open ? <p className="note warn"><b>Coming soon.</b> Ajar is not open in {d.place.name} yet. Listing now puts you first in line.</p> : null}
      {day ? <OwnerCalc n={w.n} dayCents={day} buyCents={d.item.buy_cents} commissionPercent={d.commission_percent} liveMedianCents={d.live.count ? d.live.median_cents : null} /> : <p className="note">We have no price estimate for this item yet.</p>}
      <VizBoard sections={[
        ...(day ? [priceSection({ day, buy: d.item.buy_cents, be: null, rows: [], basis: basisText(d.model!.basis), heading: 'Estimated rental price' })] : []),
        liveSection({ heading: `Demand ${d.place ? `near ${d.place.name}` : 'on Ajar'} today`, live: d.live, where, min: d.min_listings }),
        ...cards.sections
      ]} />
      <PlaceSources sources={cards.sources} />
      <VizFaq items={qa} title={`Questions about renting out ${w.a}`} />
      <ListYours w={w} href={itemPath(d.item.slug)} />
    </div>
  );
}

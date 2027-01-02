import { notFound } from 'next/navigation';
import { redirectIfRetired } from '@almash/kit/src/seo/removed-pages-next.ts';
import { namesOf, retiredSlug } from '@/lib/retired';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { seoItem, redirectIfHidden } from '@/server/seo';
import { JsonLd } from '@/features/site/parts';
import { OwnerCalc } from '@/features/seo/OwnerCalc';
import { rentDayCents, earned, START_DAYS } from '@/features/seo/estimate';
import { earnTitle } from '@/features/seo/titles';
import { earnPath, itemPath, lendPath, LEND_ANGLES, SLUG } from '@/features/seo/grammar';
import { fitTitle, fitDescription, basisText, type QA } from '@/features/seo/copy';
import { words } from '@/features/seo/words';
import { placeCards } from '@/features/seo/place-cards';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import { inPool } from '@/features/seo/gate';
import { ListYours, PlaceSources, Related, Trail } from '@/features/seo/Blocks';
import { VizBoard, VizFaq } from '@almash/kit/seo-viz';
import { itemSection, priceSection, liveSection } from '@/features/seo/viz';
import { boot } from '@/server/site';

// What an owner can earn listing one of these (the supply side). Every one is offered to
// search (almash REQ-134).
const LEND_LABEL = { earnings: (a: string) => `What ${a} can earn`, 'how-to-list': (a: string) => `How to list ${a}`, rules: (a: string) => `Rules for renting out ${a}`, safety: (a: string) => `Renting out ${a} safely` };
type P = { params: Promise<{ item: string; place?: string[] }> };
async function load(p: P) {
  const { item, place } = await p.params;
  if (!SLUG.test(item) || (place && (place.length !== 1 || !SLUG.test(place[0]!)))) return null;
  const d = await seoItem(item, place?.[0]);
  if (!d || !d.model) return null;
  return { d, day: rentDayCents(d.item.buy_cents, d.model) };
}
export async function generateMetadata(p: P) {
  const r = await load(p);
  if (!r) return {};
  const { n } = words(r.d.item.name, r.d.item.kind), at = r.d.place ? ` in ${r.d.place.name}` : '';
  const path = earnPath(r.d.item.slug, r.d.place?.slug);
  return pageMeta(SITE, { title: earnTitle(r.d.item, r.d.place && namesOf(r.d.place)), rawTitle: true, description: fitDescription(`See what you could earn renting out your ${n}${at} on Ajar.`, [r.day ? `Estimated ${money(r.day)} a day.` : '', 'Listing is free and you set the price.']), path });
}
export default async function Earn(p: P) {
  const { item, place } = await p.params;
  await redirectIfHidden(item, (to) => `/earn/${to}${place?.[0] ? `/${place[0]}` : ''}`);
  redirectIfRetired(`/earn/${item}/${(place ?? []).join('/')}`, retiredSlug);
  const r = await load(p);
  if (!r) notFound();
  const { d, day } = r, n = d.item.name, w = words(n, d.item.kind), where = d.place ? `near ${d.place.name}` : 'on Ajar';
  const six = day ? earned({ daysPerMonth: START_DAYS, dayCents: day, commissionPercent: d.commission_percent }) : null;
  const cards = d.place?.open ? placeCards({ slug: d.place.slug, name: d.place.name, kind: d.place.feature, lat: d.place.lat, lng: d.place.lng }, { side: 'own', category: d.category.id, seasons: d.item.facts.season ?? [] }) : { sections: [], sources: [] };
  const qa: QA[] = [
    ...(day && six ? [{ question: `How much can ${w.a} earn?`, answer: `We estimate a price of about ${money(day)} a day. At ${START_DAYS} rented days a month you would keep about ${money(six.netCents)} after Ajar’s ${d.commission_percent}% commission. It is an estimate, not a promise.` }] : []),
    { question: `What does it cost to list ${w.a}?`, answer: `Nothing. Listing is free. Ajar keeps a ${d.commission_percent}% commission when a rental is paid. You accept or decline each request.` }
  ];
  const trail = [['Home', '/'], ['Catalogue', '/catalogue'], [d.category.name, `/catalogue/${d.category.id}`], [n, itemPath(d.item.slug)], ['Earn']] as const;
  return (
    <div className="wrap seo-body">
      <JsonLd trail={trail} path={`/earn/${d.item.slug}${d.place ? `/${d.place.slug}` : ''}`} nodes={[faqLd(qa)]} />
      <Trail trail={trail} />
      <h1>Earn from renting out your {w.n}{d.place ? ` in ${d.place.name}` : ''}</h1>
      {day && six ? <p className="lead" data-testid="answer">Rented out {START_DAYS} days a month at an estimated {money(day)} a day, {w.a} would leave you about {money(six.netCents)} a month after commission.</p> : null}
      {d.place && !d.place.open ? <p className="note warn"><b>Coming soon.</b> Ajar is not open in {d.place.name} yet. Listing now puts you first in line.</p> : null}
      {day ? <OwnerCalc n={w.n} dayCents={day} buyCents={d.item.buy_cents} commissionPercent={d.commission_percent} liveMedianCents={d.live.count ? d.live.median_cents : null} /> : <p className="note">We have no price estimate for this item yet.</p>}
      <VizBoard sections={[
        ...(day ? [priceSection({ day, buy: d.item.buy_cents, be: null, rows: [], basis: basisText(d.model!.basis), heading: 'Estimated rental price' })] : []),
        liveSection({ heading: `Demand ${d.place ? `near ${d.place.name}` : 'on Ajar'} today`, live: d.live, where, min: d.min_listings }),
        ...itemSection(d.item.facts, d.related, { heading: `Who rents ${w.a}`, links: (x) => earnPath(x, d.place?.open ? d.place.slug : undefined) }),
        ...cards.sections
      ]} />
      <PlaceSources sources={cards.sources} />
      <VizFaq items={qa} title={`Questions about renting out ${w.a}`} />
      <ListYours w={w} href={itemPath(d.item.slug)} />
      {d.item.kind !== 'book' && inPool(d.item.vs_rank, d.lend_pool) ? <Related title={`Before you list ${w.a}`} links={LEND_ANGLES.map((a) => ({ href: lendPath(d.item.slug, a, inPool(d.item.vs_rank, d.vs_pool) ? d.place?.slug : undefined), label: LEND_LABEL[a](w.a) }))} /> : null}
    </div>
  );
}

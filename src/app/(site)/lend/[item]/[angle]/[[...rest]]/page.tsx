import Link from 'next/link';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { redirectIfRetired } from '@almash/kit/src/seo/removed-pages-next.ts';
import { retiredSlug } from '@/lib/retired';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import type { Trail } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { boot } from '@/server/site';
import { foundPages } from '@/server/found';
import { seoItem, seoTerms, redirectIfHidden } from '@/server/seo';
import { JsonLd } from '@/features/site/parts';
import { OwnerCalc } from '@/features/seo/OwnerCalc';
import { rentDayCents, ladder } from '@/features/seo/estimate';
import { lendIndexable } from '@/features/seo/gate';
import { isLendAngle, lendPath, parseLendRest, itemPath, earnPath, SLUG, LEND_ANGLES, type LendAngle } from '@/features/seo/grammar';
import { fitTitle, fitDescription, basisText } from '@/features/seo/copy';
import { words } from '@/features/seo/words';
import { placeCards } from '@/features/seo/place-cards';
import { VizBoard, VizFaq } from '@almash/kit/seo-viz';
import { EstimateNote, LiveFacts, ListYours, PlaceSources, Related, Trail as Crumb } from '@/features/seo/Blocks';

// Pages for people who want to post an item (the supply side): what it earns, how to list it, the rules and how to hand it over safely.
// Ajar shows both sides openly, so every page links to renting the same item. Four angles an item, alone and in a place (REQ-082).
type P = { params: Promise<{ item: string; angle: string; rest?: string[] }> };
const ANGLE: Record<LendAngle, { title: (a: string) => string; lead: (a: string) => string; h1: (a: string) => string }> = {
  earnings: { title: (a) => `Earn renting out ${a}`, lead: (a) => `What ${a} can earn when you rent it out on Ajar, with a calculator.`, h1: (a) => `What ${a} can earn when you rent it out` },
  'how-to-list': { title: (a) => `How to list ${a} for rent`, lead: (a) => `How to list ${a} for rent on Ajar: photos, price, calendar and pickup.`, h1: (a) => `How to list ${a} for rent` },
  rules: { title: (a) => `Rules for renting out ${a}`, lead: (a) => `The rules for renting out ${a} on Ajar: fees, requests, cancellations and claims.`, h1: (a) => `The rules for renting out ${a}` },
  safety: { title: (a) => `Renting out ${a} safely`, lead: (a) => `How to rent out ${a} safely: checks at handover, condition photos and what protects you.`, h1: (a) => `Renting out ${a} safely` }
};
const SOURCE_OF: Record<string, RegExp> = { 'long-weekends': /holidays/, noise: /by-law/, season: /Climate/, homes: /Census/ };
const load = cache(async (item: string, angle: string, rest: string[] | undefined) => {
  const r = parseLendRest(rest);
  if (!r || !SLUG.test(item) || !isLendAngle(angle)) return null;
  const [d, b, terms] = await Promise.all([seoItem(item, r.place), boot(), seoTerms()]);
  if (!d || !d.model || d.item.kind === 'book') return null;
  const ctx = { factCount: d.item.fact_count, minFacts: d.min_facts, popular: d.item.popular, categoryLive: b.categories.find((c) => c.id === d.item.category_id)?.count ?? 0, minListings: d.min_listings, rank: d.item.vs_rank, pool: d.lend_pool };
  if (ctx.rank === null || ctx.rank > ctx.pool) return null; // the supply pages exist only for the best-ranked items of a category
  const decision = lendIndexable({ ...ctx, ...(d.place ? { place: { open: d.place.open && d.place.indexable, live: d.live.count } } : {}) });
  return { d, angle, decision, terms, day: rentDayCents(d.item.buy_cents, d.model) };
});
const where = (r: NonNullable<Awaited<ReturnType<typeof load>>>) => (r.d.place ? ` in ${r.d.place.name}` : '');

export async function generateMetadata({ params }: P) {
  const { item, angle, rest } = await params;
  const r = await load(item, angle, rest);
  if (!r) return {};
  const { a: one } = words(r.d.item.name, r.d.item.kind), a = ANGLE[r.angle as LendAngle];
  const extras = [r.day ? `Estimated ${money(r.day)} a day.` : '', r.d.live.count ? `${r.d.live.count} live ${r.d.live.count === 1 ? 'listing' : 'listings'} nearby.` : '', 'Listing is free.'].filter(Boolean);
  const path = lendPath(item, r.angle as LendAngle, r.d.place?.slug);
  return pageMeta(SITE, { title: fitTitle(`${a.title(one)}${where(r)}`), description: fitDescription(`${a.lead(one)}${where(r) ? ` In ${r.d.place!.name}.` : ''}`, extras), path, noindex: !r.decision.index && !((!r.d.place || r.d.place.open) && await foundPages.has(path)) });
}

export default async function Lend({ params }: P) {
  const { item, angle, rest } = await params;
  await redirectIfHidden(item, (to) => `/lend/${to}/${angle}${(rest ?? []).map((x) => `/${x}`).join('')}`);
  redirectIfRetired(`/lend/${item}/${angle}/${(rest ?? []).join('/')}`, retiredSlug);
  const r = await load(item, angle, rest);
  if (!r) notFound();
  const { d, day, terms } = r, a = ANGLE[r.angle as LendAngle], name = d.item.name, w = words(name, d.item.kind), { a: one, n, it } = w, f = d.item.facts, cat = d.category, place = d.place;
  const path = lendPath(item, r.angle as LendAngle, place?.slug);
  const trail: Trail = [['Home', '/'], ['Lend', '/list-your-items'], [name, itemPath(item)], [a.title(one)]];
  const near = place ? `near ${place.name}` : 'on Ajar';
  const rows = day ? ladder(day, d.item.buy_cents, terms) : [];
  const qa = [
    { question: `Is it free to list ${one}?`, answer: `Yes. Listing is free. You set the price and keep the rental price less Ajar's ${d.commission_percent}% commission when a rental is paid.` },
    ...(day ? [{ question: `How much can ${one} earn?`, answer: `We estimate about ${money(day)} a day, based on typical peer-to-peer rental prices for this kind of item. Each lister sets their own price, and nothing here is a promise of income.` }] : [])
  ];
  const links = [
    { href: itemPath(item, place ? { kind: 'place', place: place.slug } : { kind: 'item' }), label: `Rent ${one}${place ? ` in ${place.name}` : ''}` },
    { href: earnPath(item, place?.slug), label: `Earnings calculator for ${one}` },
    ...LEND_ANGLES.filter((x) => x !== r.angle).map((x) => ({ href: lendPath(item, x, place?.slug), label: ANGLE[x].title(one) })),
    { href: `/rent/${cat.id}`, label: `${cat.name} listings` }
  ];
  const all = place?.open ? placeCards({ slug: place.slug, name: place.name, kind: place.feature }, { side: 'own', category: cat.id, seasons: f.season ?? [] }) : { sections: [], sources: [] };
  // each angle shows only the cards that bear on it: the calendar and the season with the earnings, the noise rules with the rules
  const pick: Record<LendAngle, string[]> = { earnings: ['long-weekends', 'season', 'homes'], 'how-to-list': ['long-weekends', 'season'], rules: ['noise'], safety: ['noise'] };
  const shown = all.sections.filter((x) => pick[r.angle as LendAngle].includes(x.id));
  const cards = { sections: shown, sources: shown.length ? all.sources.filter((x) => shown.some((y) => SOURCE_OF[y.id]?.test(x.name))) : [] };
  return (
    <div className="wrap seo-body">
      <JsonLd trail={trail} path={path} nodes={[r.decision.index ? faqLd(qa) : null]} />
      <Crumb trail={trail} />
      <h1>{a.h1(one)}{place ? ` in ${place.name}` : ''}</h1>
      <p className="lead" data-testid="answer">{day ? `Listing is free, and ${one} rents for an estimated ${money(day)} a day.` : `Listing ${one} is free.`} You set the price and decide who rents {it}.</p>
      <p className="muted">Things you own earn nothing while they sit in storage. List yours on Ajar, set your price, and keep the rental price less Ajar&rsquo;s {d.commission_percent}% commission.</p>
      {place && !place.open ? <p className="note warn" data-testid="coming-soon"><b>Coming soon.</b> Ajar is not open in {place.name} yet. Listing now puts you first in line.</p> : null}

      {cards.sections.length ? <><VizBoard sections={cards.sections} /><PlaceSources sources={cards.sources} /></> : null}

      {r.angle === 'earnings' ? (
        <>
          {day ? <OwnerCalc n={n} dayCents={day} buyCents={d.item.buy_cents} commissionPercent={d.commission_percent} liveMedianCents={d.live.count ? d.live.median_cents : null} /> : <p className="note">We have no price estimate for this item yet. Live listings below show real prices.</p>}
          <EstimateNote basis={basisText(d.model!.basis)} />
          <section aria-labelledby="demand-h"><h2 id="demand-h">Demand {near} today</h2><LiveFacts live={d.live} where={near} min={d.min_listings} /></section>
          {f.season?.length ? <section><h2>When it is busiest</h2><p>Renters look for {one} most in {f.season.join(', ')}. This comes from our editorial notes, not from rental data.</p></section> : null}
        </>
      ) : null}

      {r.angle === 'how-to-list' ? (
        <section aria-labelledby="steps-h"><h2 id="steps-h">List {one} in five steps</h2>
          <ol className="steps">
            <li><b>Take clear photos</b>Show the whole {n}, the model or label, and any wear. Honest photos mean fewer questions and fewer disputes.</li>
            <li><b>Write what it is and what it is for</b>{f.uses?.length ? `People rent ${one} for ${f.uses.map((u) => u.toLowerCase()).join(', ')}. Say which of these yours suits.` : 'Say its make, size and condition, and what it comes with.'}</li>
            <li><b>Set your price</b>{day ? `Estimated rental prices start near ${money(day)} a day for this kind of item. ` : ''}Add a lower price for longer rentals if you like.</li>
            <li><b>Mark when it is free and where to pick it up</b>Choose a pickup area. Renters see only the area until a rental is booked.</li>
            <li><b>Answer requests</b>Accept, decline or ask a question. You decide who rents it.</li>
          </ol>
          {f.options?.length ? <><h3>What to describe</h3><p className="muted small">The choices listings in this group usually state. Mention the ones that apply to yours.</p><ul>{f.options.map((o) => <li key={o}>{o}</li>)}</ul></> : null}
          {f.tip ? <p><b>Tip:</b> {f.tip}</p> : null}
          {rows.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Estimated cost to a renter by rental length"><table className="data">
            <thead><tr><th scope="col">Rental length</th><th scope="col">Estimated cost to a renter</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.label}><th scope="row">{x.label[0]!.toUpperCase() + x.label.slice(1)}</th><td>{money(x.rentCents)}</td></tr>)}</tbody></table></div> : null}
          {rows.length ? <EstimateNote basis={basisText(d.model!.basis)} /> : null}
          <h3>Listings {near} now</h3>
          <LiveFacts live={d.live} where={near} min={d.min_listings} />
        </section>
      ) : null}

      {r.angle === 'rules' ? (
        <section aria-labelledby="rules-h"><h2 id="rules-h">How renting out {one} works on Ajar</h2>
          <ul>
            <li><b>Fees.</b> Listing is free. Ajar keeps a {d.commission_percent}% commission when a rental is paid, and you keep the rest. <Link href="/how-it-works">Fees and payouts in full</Link>.</li>
            <li><b>Requests.</b> A renter sends a request and you accept or decline. Nothing is booked until you accept and the renter signs the rental terms and pays.</li>
            <li><b>Privacy.</b> You and the renter do not see each other&rsquo;s phone or email until a rental is booked. Messages go through Ajar.</li>
            <li><b>Verified people.</b> Renters verify their account, and a renter&rsquo;s ID image is never shown to you.</li>
            <li><b>Condition photos.</b> Both sides take condition photos at handover and return. They are the evidence if there is a claim.</li>
            <li><b>Cancellations.</b> The <Link href="/cancellation-policy">cancellation policy</Link> says what happens to the money when a rental is cancelled.</li>
            <li><b>Claims.</b> If something is damaged or not returned, you open a claim with your photos. <Link href="/trust-and-safety">Trust and safety</Link> explains the steps.</li>
            <li><b>Your own rules.</b> Local laws and any building or insurance rules still apply to what you rent out. Check them for {one} before you list {it}.</li>
          </ul>
          <p className="small">The full <Link href="/terms">terms of use</Link> apply.</p>
        </section>
      ) : null}

      {r.angle === 'safety' ? (
        <section aria-labelledby="safety-h"><h2 id="safety-h">A safe handover of {one}</h2>
          <ol className="steps">
            <li><b>Check the account</b>Rent only to a verified account that sent a request through Ajar. Keep every message on Ajar.</li>
            <li><b>Test it together</b>Show the renter how it works and how to switch it off. Check that it works before it leaves.</li>
            <li><b>Take condition photos</b>Photograph all sides of the {n} with the renter present, and do the same at return.</li>
            <li><b>Agree the return</b>Confirm the time and place, and what condition it must come back in.</li>
            <li><b>Report problems at once</b>If something is wrong, open a claim from your photos within the claim window.</li>
          </ol>
          {f.tip ? <p><b>For {one}:</b> {f.tip}</p> : null}
          {f.uses?.length ? <p>Think about each way it will be used before you hand it over: {f.uses.map((u) => u.toLowerCase()).join('; ')}.</p> : null}
          <p className="small"><Link href="/trust-and-safety">Trust and safety</Link> lists what protects both sides.</p>
        </section>
      ) : null}

      <ListYours w={w} href={earnPath(item, place?.slug)} />
      <section><h2>Looking to rent instead?</h2><p><Link className="btn btn--ghost ghost" href={itemPath(item, place ? { kind: 'place', place: place.slug } : { kind: 'item' })}>Rent {one}{place ? ` in ${place.name}` : ''}</Link></p></section>
      <VizFaq items={qa} title={`Questions about renting out ${one}`} />
      <Related title="More from this page" links={links} />
    </div>
  );
}

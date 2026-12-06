import Link from 'next/link';
import { cache } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { boot } from '@/server/site';
import { seoItem, seoTerms } from '@/server/seo';
import { JsonLd } from '@/features/site/parts';
import { parseItemRest, itemPath, vsPath, earnPath, rentVsBuyPath, SLUG } from '@/features/seo/grammar';
import { rentDayCents, ladder, breakEvenDays } from '@/features/seo/estimate';
import { itemIndexable, itemInPlace, itemForTerm, vsIndexable, vsInPlace, inVsPool, termApplies } from '@/features/seo/gate';
import { fitTitle, fitDescription, itemFaq } from '@/features/seo/copy';
import { EstimateNote, LiveFacts, HowRenting, ListYours, Related, Trail as Crumb } from '@/features/seo/Blocks';
import type { Trail } from '@almash/kit/src/seo/jsonld.ts';

// One item to rent, and its few real variants: in a place, for an occasion, audience or season, or against another item.
// Rental length is a price table here, never a page. Indexed only when the gate in features/seo/gate.ts passes.
type P = { params: Promise<{ item: string; rest?: string[] }> };
const load = cache(async (item: string, rest: string[] | undefined) => {
  const route = parseItemRest(rest);
  if (!route || !SLUG.test(item)) return null;
  const [d, terms] = await Promise.all([seoItem(item, route.kind === 'place' || route.kind === 'termplace' || route.kind === 'vsplace' ? route.place : undefined), seoTerms()]);
  if (!d) return null;
  const term = route.kind === 'term' || route.kind === 'termplace' ? terms.find((t) => t.slug === route.term && t.kind !== 'duration') : undefined;
  if ((route.kind === 'term' || route.kind === 'termplace') && !term) return null;
  const isVs = route.kind === 'vs' || route.kind === 'vsplace';
  const other = isVs ? await seoItem(route.other, route.kind === 'vsplace' ? route.place : undefined) : null;
  // a comparison exists only inside its category's pool of best-ranked items (setting seo_vs_pool); anything else is a 404
  if (isVs && (!other || other.item.category_id !== d.item.category_id || other.item.slug === d.item.slug || other.item.kind === 'book' || d.item.kind === 'book' || !inVsPool(d.item.vs_rank, d.vs_pool) || !inVsPool(other.item.vs_rank, d.vs_pool))) return null;
  const b = await boot();
  const catLive = b.categories.find((c) => c.id === d.item.category_id)?.count ?? 0;
  const ctx = { factCount: d.item.fact_count, minFacts: d.min_facts, popular: d.item.popular, categoryLive: catLive, minListings: d.min_listings };
  const seasons = d.item.facts.season ?? [];
  const decision = route.kind === 'item' ? itemIndexable(ctx)
    : route.kind === 'place' ? itemInPlace({ ...ctx, placeOpen: !!d.place?.open && !!d.place?.indexable, placeLive: d.live.count })
    : route.kind === 'term' ? itemForTerm({ ...ctx, term: term!, category: d.item.category_id, itemSeasons: seasons })
    : route.kind === 'termplace' ? (!d.place?.open ? { index: false, reason: 'coming soon' } : itemForTerm({ ...ctx, categoryLive: d.live.count, term: term!, category: d.item.category_id, itemSeasons: seasons }))
    : route.kind === 'vsplace' ? vsInPlace(vsIndexable(ctx, { ...ctx, factCount: other!.item.fact_count, popular: other!.item.popular }, true), { placeOpen: !!d.place?.open && !!d.place?.indexable, placeLive: d.live.count, minListings: d.min_listings })
    : vsIndexable(ctx, { ...ctx, factCount: other!.item.fact_count, popular: other!.item.popular }, true);
  const day = d.model ? rentDayCents(d.item.buy_cents, d.model) : null;
  return { d, route, terms, term, other, decision, day, seasons, catLive };
});
const heading = (name: string, r: NonNullable<Awaited<ReturnType<typeof load>>>) =>
  r.route.kind === 'place' ? `${name} rental in ${r.d.place!.name}`
  : r.route.kind === 'term' || r.route.kind === 'termplace' ? `${name} rental ${r.term!.kind === 'season' ? 'in' : 'for'} ${r.term!.name}${r.route.kind === 'termplace' ? ` in ${r.d.place!.name}` : ''}`
  : r.route.kind === 'vsplace' ? `${name} or ${r.other!.item.name} in ${r.d.place!.name}`
  : r.route.kind === 'vs' ? `${name} or ${r.other!.item.name}: which to rent?` : `${name} rental`;

export async function generateMetadata({ params }: P) {
  const { item, rest } = await params;
  const r = await load(item, rest);
  if (!r) return {};
  const name = r.d.item.name, path = r.route.kind === 'vs' || r.route.kind === 'vsplace' ? vsPath(item, r.route.other, r.route.kind === 'vsplace' ? r.route.place : undefined) : itemPath(item, r.route);
  const lead = r.d.place ? `Rent a ${name.toLowerCase()} in ${r.d.place!.name} from people nearby.` : `Rent a ${name.toLowerCase()} from people nearby on Ajar.`;
  const extras = [r.day ? `Estimated ${money(r.day)} a day.` : '', r.d.live.count ? `${r.d.live.count} live ${r.d.live.count === 1 ? 'listing' : 'listings'}.` : '', r.d.item.facts.uses?.[0] ? `Good for ${r.d.item.facts.uses[0].toLowerCase()}.` : ''].filter(Boolean);
  return pageMeta(SITE, { title: fitTitle(r.route.kind === 'item' ? `Rent a ${name.toLowerCase()}: prices and how it works` : heading(name, r)), description: fitDescription(lead, extras), path, noindex: !r.decision.index });
}

export default async function ItemPage({ params }: P) {
  const { item, rest } = await params;
  const r = await load(item, rest);
  if (!r) notFound();
  const { d, route, terms, term, other, decision, day, seasons } = r;
  const isVs = route.kind === 'vs' || route.kind === 'vsplace';
  if (isVs && item > route.other) permanentRedirect(vsPath(item, route.other, route.kind === 'vsplace' ? route.place : undefined));
  const name = d.item.name, cat = d.category;
  const last = route.kind === 'place' ? d.place!.name : route.kind === 'term' || route.kind === 'termplace' ? `${term?.name ?? ''}${route.kind === 'termplace' ? ` in ${d.place!.name}` : ''}` : isVs ? `or ${other!.item.name}${route.kind === 'vsplace' ? ` in ${d.place!.name}` : ''}` : '';
  const trail: Trail = [['Home', '/'], ['Catalogue', '/catalogue'], [cat.name, `/catalogue/${cat.id}`], ...(route.kind === 'item' ? [[name] as const] : [[name, `/rent-a/${item}`] as const, [last] as const])];
  const path = isVs ? vsPath(item, route.other, route.kind === 'vsplace' ? route.place : undefined) : itemPath(item, route);
  const where = d.place ? `near ${d.place!.name}` : 'on Ajar';
  const be = d.item.buy_cents && day ? breakEvenDays(d.item.buy_cents, day) : null;
  const qa = itemFaq({ name, dayCents: day, buyCents: d.item.buy_cents, breakEven: be, count: d.live.count, medianCents: d.live.median_cents, where });
  const rows = day ? ladder(day, d.item.buy_cents, terms) : [];
  const f = d.item.facts;
  const base = { factCount: d.item.fact_count, minFacts: d.min_facts, popular: d.item.popular, categoryLive: r.catLive, minListings: d.min_listings };
  const links = [
    { href: rentVsBuyPath(item), label: `Rent or buy a ${name.toLowerCase()}?` },
    { href: earnPath(item), label: `Earn from your ${name.toLowerCase()}` },
    { href: `/rent/${cat.id}`, label: `${cat.name} listings` },
    ...terms.filter((t) => t.kind !== 'duration' && termApplies(t, cat.id, seasons) && itemForTerm({ ...base, term: t, category: cat.id, itemSeasons: seasons }).index)
      .map((t) => ({ href: itemPath(item, { kind: 'term', term: t.slug }), label: `${name} for ${t.name}` })),
    ...d.related.filter((x) => vsIndexable({ ...base }, { ...base, factCount: x.fact_count, popular: x.popular }, true).index).slice(0, 3).map((x) => ({ href: vsPath(item, x.slug), label: `${name} or ${x.name}` }))
  ];
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={path} nodes={[decision.index ? faqLd(qa) : null]} />
      <Crumb trail={trail} />
      <h1>{heading(name, r)}</h1>
      <p className="muted">{term ? term.blurb : cat.blurb} {d.place ? `Pick up in ${d.place!.name} from a person or a small business nearby.` : ''}</p>
      {d.place && !d.place.open ? <p className="note warn" data-testid="coming-soon"><b>Coming soon.</b> Ajar is not open in {d.place!.name} yet. You can still read how it works, and list your {name.toLowerCase()} to be ready when we open.</p> : null}

      {isVs ? (
        <section aria-labelledby="vs-h"><h2 id="vs-h">{name} and {other!.item.name} side by side</h2>
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="vs-h"><table className="data">
            <thead><tr><td></td><th scope="col"><Link href={`/rent-a/${item}`}>{name}</Link></th><th scope="col"><Link href={`/rent-a/${other!.item.slug}`}>{other!.item.name}</Link></th></tr></thead>
            <tbody>
              <tr><th scope="row">Estimated price a day</th><td>{day ? money(day) : 'No estimate'}</td><td>{other!.model && rentDayCents(other!.item.buy_cents, other!.model) ? money(rentDayCents(other!.item.buy_cents, other!.model)) : 'No estimate'}</td></tr>
              <tr><th scope="row">Estimated new price</th><td>{money(d.item.buy_cents) || 'No estimate'}</td><td>{money(other!.item.buy_cents) || 'No estimate'}</td></tr>
              <tr><th scope="row">Good for</th><td>{(f.uses ?? []).join(', ') || 'See the item page'}</td><td>{(other!.item.facts.uses ?? []).join(', ') || 'See the item page'}</td></tr>
              <tr><th scope="row">Live listings</th><td>{d.live.count}</td><td>{other!.live.count}</td></tr>
            </tbody></table></div>
          <EstimateNote basis={d.model?.basis ?? 'Ajar estimate'} />
        </section>
      ) : (
        <>
          <section aria-labelledby="est-h"><h2 id="est-h">Estimated rental price and purchase price</h2>
            {day ? (
              <ul className="facts">
                <li><b data-testid="est-day">{money(day)}</b>estimated rental price a day</li>
                {d.item.buy_cents ? <li><b>{money(d.item.buy_cents)}</b>estimated price to buy new</li> : null}
                {be ? <li><b>{be} days</b>of renting cost as much as buying</li> : null}
              </ul>
            ) : <p className="note">We have no price estimate for this item yet. Live listings below show real prices.</p>}
            {rows.length ? (
              <div className="table-scroll" tabIndex={0} role="region" aria-label="Estimated cost by rental length"><table className="data">
                <thead><tr><th scope="col">Rental length</th><th scope="col">Estimated cost</th>{d.item.buy_cents ? <th scope="col">Share of a new one</th> : null}</tr></thead>
                <tbody>{rows.map((x) => <tr key={x.label}><th scope="row">{x.label[0]!.toUpperCase() + x.label.slice(1)}</th><td>{money(x.rentCents)}</td>{x.shareOfBuy !== null ? <td>{x.shareOfBuy}%</td> : null}</tr>)}</tbody>
              </table></div>
            ) : null}
            <EstimateNote basis={`${d.model?.basis ?? 'Ajar estimate'}; the new price is ${d.item.buy_basis.toLowerCase()}`} />
          </section>
          <section aria-labelledby="live-h"><h2 id="live-h">Live {cat.name.toLowerCase()} listings {where}</h2>
            <LiveFacts live={d.live} where={where} min={d.min_listings} />
            <p><Link className="btn btn--primary" href={d.place ? `/where/${d.place.slug}` : `/rent/${cat.id}`}>{d.place ? 'Browse places nearby' : `Browse ${cat.name.toLowerCase()} listings`}</Link></p>
          </section>
        </>
      )}

      {!isVs ? (
        <section aria-labelledby="facts-h"><h2 id="facts-h">About {name.toLowerCase()} rentals</h2>
          {f.uses?.length ? <><h3>{term?.kind === 'occasion' ? `Why rent one for ${term!.name}` : 'What people rent one for'}</h3><ul>{f.uses.map((u) => <li key={u}>{u}</li>)}</ul></> : null}
          {f.tip ? <p><b>Tip:</b> {f.tip}</p> : null}
          {f.options?.length ? <><h3>What to look for in a listing</h3><p className="muted small">The choices listings in this group usually describe. A lister may offer some of them, not all.</p><ul>{f.options.map((o) => <li key={o}>{o}</li>)}</ul></> : null}
          {f.also_called?.length ? <p><b>Also called:</b> {f.also_called.join(', ')}.</p> : null}
          {f.group ? <p className="muted small">Group: {f.group}.</p> : null}
          {seasons.length ? <p><b>Busiest in:</b> {seasons.join(', ')}. This comes from our editorial notes, not from rental data.</p> : null}
          {d.item.source !== 'ajar' ? <p className="muted small">Item details from {d.item.source_url ? <a href={d.item.source_url} rel="nofollow noopener">{d.item.source}</a> : d.item.source}{d.item.license ? `, licence ${d.item.license}` : ''}.</p> : null}
        </section>
      ) : null}

      <HowRenting item={name} />
      <ListYours name={name} href={earnPath(item)} />
      {qa.length ? <section><h2>Questions about renting a {name.toLowerCase()}</h2>{qa.map((x) => <div key={x.question}><h3>{x.question}</h3><p>{x.answer}</p></div>)}</section> : null}
      <Related title="More from this page" links={links} />
      {d.related.length ? <Related title={`Other ${cat.name.toLowerCase()} to rent`} links={d.related.slice(0, 8).map((x) => ({ href: `/rent-a/${x.slug}`, label: x.name }))} /> : null}
    </div>
  );
}

import Link from 'next/link';
import { cache } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { redirectIfRetired } from '@almash/kit/src/seo/removed-pages-next.ts';
import { namesOf, retiredSlug } from '@/lib/retired';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { boot } from '@/server/site';
import { seoItem, seoTerms, redirectIfHidden, isGone } from '@/server/seo';
import { JsonLd } from '@/features/site/parts';
import { parseItemRest, itemPath, vsPath, earnPath, lendPath, rentVsBuyPath, SLUG } from '@/features/seo/grammar';
import { rentDayCents, rentFor, ladder, breakEvenDays, type Term } from '@/features/seo/estimate';
import { inPool, termApplies } from '@/features/seo/gate';
import { itemTitle, termTitle, versusTitle } from '@/features/seo/titles';
import { ShopSection } from '@/features/shops/ShopCards';
import { pickShops } from '@/features/shops/match';
import { NO_STOCK } from '@/features/shops/stock';
import { StockSection } from '@/features/shops/StockList';
import { WantedForm } from '@/features/wanted/WantedForm';
import { readShops, readStock } from '@/server/shops';
import { fitDescription, itemFaq, itemAnswer, basisText } from '@/features/seo/copy';
import { words } from '@/features/seo/words';
import { placeCards } from '@/features/seo/place-cards';
import { HowRenting, ListYours, PlaceSources, Related, Trail as Crumb } from '@/features/seo/Blocks';
import { VizBoard, VizFaq, type VizSection } from '@almash/kit/seo-viz';
import { priceSection, liveSection } from '@/features/seo/viz';
import type { Trail } from '@almash/kit/src/seo/jsonld.ts';

// One item to rent, and its few real variants: in a place, for an occasion, audience or season, or against another item.
// Rental length is a price table here, never a page. Every one is offered to search
// (almash REQ-134); the limits in features/seo/gate.ts say which addresses are a page.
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
  if (isVs && (!other || other.item.category_id !== d.item.category_id || other.item.slug === d.item.slug || other.item.kind === 'book' || d.item.kind === 'book' || !inPool(d.item.vs_rank, d.vs_pool) || !inPool(other.item.vs_rank, d.vs_pool))) return null;
  const [b, sr] = await Promise.all([boot(), readShops()]);
  const seasons = d.item.facts.season ?? [];
  const day = d.model ? rentDayCents(d.item.buy_cents, d.model) : null;
  // the rental shops that have this item, or whose kind of shop may have it; in a place, those within reach of it
  const at = d.place?.lat && d.place.lng ? { lat: Number(d.place.lat), lng: Number(d.place.lng) } : null;
  const shops = isVs || (d.place && !at) ? [] : pickShops(sr, { item: { names: [d.item.name, ...(d.item.facts.also_called ?? [])], category: d.item.category_id }, near: at }).filter((s) => !at || (s.km !== null && s.km <= 40));
  // the thing itself by name, in its own category; near the place when the page has one
  const stock = isVs || (d.place && !at) ? NO_STOCK : await readStock({ q: d.item.name, category: d.item.category_id, near: at, per: 12 });
  return { b, sr, shops, stock, d, route, terms, term, other, day, seasons, vs: d.item.kind !== 'book' && inPool(d.item.vs_rank, d.vs_pool) };
});
/** The estimate for a week, from the same table as the price list. */
const weekCents = (day: number | null, terms: Term[]): number | null => { const days = terms.find((t) => t.kind === 'duration' && t.slug === 'week')?.days; return day && days ? rentFor(day, days) : null; };
const heading = (name: string, r: NonNullable<Awaited<ReturnType<typeof load>>>) =>
  r.route.kind === 'place' ? `${name} rental in ${r.d.place!.name}`
  : r.route.kind === 'term' || r.route.kind === 'termplace' ? `${name} rental ${r.term!.kind === 'season' ? 'in' : 'for'} ${r.term!.name}${r.route.kind === 'termplace' ? ` in ${r.d.place!.name}` : ''}`
  : r.route.kind === 'vsplace' ? `${name} or ${r.other!.item.name} in ${r.d.place!.name}`
  : r.route.kind === 'vs' ? `${name} or ${r.other!.item.name}: which to rent?` : `${name} rental`;

export async function generateMetadata({ params }: P) {
  const { item, rest } = await params;
  const r = await load(item, rest);
  if (!r) return {};
  const name = r.d.item.name, w = words(name, r.d.item.kind), path = r.route.kind === 'vs' || r.route.kind === 'vsplace' ? vsPath(item, r.route.other, r.route.kind === 'vsplace' ? r.route.place : undefined) : itemPath(item, r.route);
  // the use and the other item are said, so no two pages of an item share a description
  const near = r.d.place ? ` in ${r.d.place.name}` : '', use = r.term ? ` ${r.term.kind === 'season' ? 'in' : 'for'} ${r.term.name}` : '';
  const lead = r.other ? `${words(name, r.d.item.kind).name} or ${words(r.other.item.name, r.other.item.kind).n}: which to rent${near}?` : `Rent ${w.a}${use}${near} from people nearby${near ? '' : ' on Ajar'}.`;
  const week = r.other ? null : weekCents(r.day, r.terms);
  const otherDay = r.other?.model ? rentDayCents(r.other.item.buy_cents, r.other.model) : null;
  const extras = r.other ? [r.day && otherDay ? `Estimated ${money(r.day)} against ${money(otherDay)} a day.` : '', 'Compare the price, what each is good for and what is listed.'].filter(Boolean) : [r.day ? `Estimated ${money(r.day)} a day${week ? `, ${money(week)} a week` : ''}.` : '', r.d.live.count ? `${r.d.live.count} live ${r.d.live.count === 1 ? 'listing' : 'listings'}.` : '', r.d.item.facts.uses?.[0] ? `Good for ${r.d.item.facts.uses[0].toLowerCase()}.` : ''].filter(Boolean);
  const x = r.d.item, at = r.d.place && namesOf(r.d.place);
  const title = r.other ? versusTitle(x, r.other.item, at) : r.term ? termTitle(x, r.term, at) : itemTitle(x, at);
  return pageMeta(SITE, { title, rawTitle: true, description: fitDescription(lead, extras), path });
}

export default async function ItemPage({ params }: P) {
  const { item, rest } = await params;
  const tail = (rest ?? []).map((x) => `/${x}`).join('');
  await redirectIfHidden(item, (to) => `/rent-a/${to}${tail}`);
  redirectIfRetired(`/rent-a/${item}/${(rest ?? []).join('/')}`, retiredSlug);
  const r = await load(item, rest);
  if (!r) {
    // a comparison with an item that is no longer shown goes back to the item itself
    const shape = parseItemRest(rest);
    if ((shape?.kind === 'vs' || shape?.kind === 'vsplace') && await isGone(shape.other) && await seoItem(item)) permanentRedirect(itemPath(item));
    notFound();
  }
  const { b, sr, shops, stock, d, route, terms, term, other, day, seasons } = r;
  // a use that does not fit the item has no page: it goes to the item, in the same place
  if (term && !termApplies(term, d.item.category_id, seasons)) permanentRedirect(itemPath(item, d.place ? { kind: 'place', place: d.place.slug } : { kind: 'item' }));
  const isVs = route.kind === 'vs' || route.kind === 'vsplace';
  if (isVs && item > route.other) permanentRedirect(vsPath(item, route.other, route.kind === 'vsplace' ? route.place : undefined));
  const name = d.item.name, cat = d.category, w = words(name, d.item.kind);
  const last = route.kind === 'place' ? d.place!.name : route.kind === 'term' || route.kind === 'termplace' ? `${term?.name ?? ''}${route.kind === 'termplace' ? ` in ${d.place!.name}` : ''}` : isVs ? `or ${other!.item.name}${route.kind === 'vsplace' ? ` in ${d.place!.name}` : ''}` : '';
  const trail: Trail = [['Home', '/'], ['Catalogue', '/catalogue'], [cat.name, `/catalogue/${cat.id}`], ...(route.kind === 'item' ? [[name] as const] : [[name, `/rent-a/${item}`] as const, [last] as const])];
  const path = isVs ? vsPath(item, route.other, route.kind === 'vsplace' ? route.place : undefined) : itemPath(item, route);
  const where = d.place ? `near ${d.place!.name}` : 'on Ajar';
  const be = d.item.buy_cents && day ? breakEvenDays(d.item.buy_cents, day) : null;
  const qa = itemFaq({ w, dayCents: day, buyCents: d.item.buy_cents, breakEven: be, count: d.live.count, shops: stock.total, medianCents: d.live.median_cents, where: `${where} in ${cat.name.toLowerCase()}` });
  const rows = day ? ladder(day, d.item.buy_cents, terms) : [];
  const f = d.item.facts;
  // an item of the pool has all its pages in this place too, so a place page links to its own versions and not to the national ones
  const here = r.vs ? d.place?.slug : undefined, lend = day && d.item.kind !== 'book' && inPool(d.item.vs_rank, d.lend_pool);
  const links = [
    ...(be ? [{ href: rentVsBuyPath(item), label: `Rent or buy ${w.a}?` }] : []),
    ...(d.model ? [{ href: earnPath(item, here), label: `Earn from your ${w.n}` }] : []),
    ...(lend ? [{ href: lendPath(item, 'how-to-list', here), label: `How to list ${w.a}` }] : []),
    ...(d.place && route.kind !== 'place' ? [{ href: itemPath(item, { kind: 'place', place: d.place.slug }), label: `${name} rental in ${d.place.name}` }] : []),
    { href: `/rent/${cat.id}`, label: `${cat.name} listings` },
    ...terms.filter((t) => t.kind !== 'duration' && termApplies(t, cat.id, seasons))
      .map((t) => ({ href: itemPath(item, here ? { kind: 'termplace', term: t.slug, place: here } : { kind: 'term', term: t.slug }), label: `${name} for ${t.name}` })),
    ...(r.vs ? d.related.filter((x) => inPool(x.vs_rank, d.vs_pool)) : []).slice(0, 3).map((x) => ({ href: vsPath(item, x.slug, here), label: `${name} or ${x.name}` }))
  ];
  const otherDay = other?.model && other.item.buy_cents ? rentDayCents(other.item.buy_cents, other.model) : null;
  const sections: VizSection[] = isVs ? [{
    id: 'compare', heading: `${name} and ${other!.item.name} side by side`, icon: 'chart', paras: [`Estimates, not quotes. ${basisText(d.model?.basis, d.item.buy_basis)} Real prices are set by each lister and shown on their listing.`],
    chart: day && otherDay ? { caption: 'Estimated price a day', bars: [{ label: name, value: day, text: money(day) }, { label: other!.item.name, value: otherDay, text: money(otherDay) }] } : undefined,
    table: { head: ['Measure', name, other!.item.name], rows: [
      ['Estimated price a day', day ? money(day) : 'No estimate', otherDay ? money(otherDay) : 'No estimate'],
      ['Estimated new price', money(d.item.buy_cents) || 'No estimate', money(other!.item.buy_cents) || 'No estimate'],
      ['Good for', (f.uses ?? []).join(', ') || 'See the item page', (other!.item.facts.uses ?? []).join(', ') || 'See the item page'],
      ['Live listings', String(d.live.count), String(other!.live.count)]] },
    links: [{ href: `/rent-a/${item}`, label: name }, { href: `/rent-a/${other!.item.slug}`, label: other!.item.name }]
  }] : [
    priceSection({ day, buy: d.item.buy_cents, be, rows, basis: basisText(d.model?.basis, d.item.buy_cents ? d.item.buy_basis : null), empty: 'We have no price estimate for this item yet. Live listings below show real prices.' }),
    liveSection({ heading: `Live ${cat.name.toLowerCase()} listings ${where}`, live: d.live, where, min: d.min_listings, links: [{ href: d.place ? `/where/${d.place.slug}` : `/rent/${cat.id}`, label: d.place ? 'Browse places nearby' : `Browse ${cat.name.toLowerCase()} listings` }] })
  ];
  // what the place itself changes about the plan (long weekends, noise rules, the season), for every page of the item in an open place
  const cards = d.place?.open ? placeCards({ slug: d.place.slug, name: d.place.name, kind: d.place.feature, lat: d.place.lat, lng: d.place.lng }, { side: 'rent', category: cat.id, seasons: [...seasons, ...(other?.item.facts.season ?? [])] }) : { sections: [], sources: [] };
  return (
    <div className="wrap seo-body">
      <JsonLd trail={trail} path={path} nodes={[faqLd(qa)]} />
      <Crumb trail={trail} />
      <h1>{heading(name, r)}</h1>
      <p className="lead" data-testid="answer">{isVs ? `${day && otherDay && day !== otherDay ? `${day < otherDay ? name : other!.item.name} is the cheaper one to rent, at an estimated ${money(Math.min(day, otherDay))} a day against ${money(Math.max(day, otherDay))}.` : `${name} and ${words(other!.item.name, other!.item.kind).n}: compare what each is good for, the price and what is listed.`}` : itemAnswer({ w, dayCents: day, weekCents: weekCents(day, terms), buyCents: d.item.buy_cents, breakEven: be, count: d.live.count, shops: stock.total, minCents: d.live.min_cents, where, category: cat.name.toLowerCase() })}</p>
      <p className="muted">{term ? term.blurb : cat.blurb} {d.place ? `Pick up in ${d.place!.name} from a person or a small business nearby.` : ''}</p>
      {d.place && !d.place.open ? <p className="note warn" data-testid="coming-soon"><b>Coming soon.</b> Ajar is not open in {d.place!.name} yet. You can still read how it works, and list your {w.n} to be ready when we open.</p> : null}

      <VizBoard sections={[...sections, ...cards.sections]} />
      <PlaceSources sources={cards.sources} />

      <StockSection s={stock} title={`${name} from rental shops${d.place ? ` near ${d.place.name}` : ''}`} />
      {stock.total > stock.rows.length ? <p><Link href={`/search?q=${encodeURIComponent(name)}`} rel="nofollow">See all {stock.total} from rental shops</Link></p> : null}
      <ShopSection r={sr} title={`${name}: rental shops${d.place ? ` near ${d.place.name}` : ''}`} shops={shops} want={name} all={`/shops?category=${cat.id}`} />
      {isVs ? null : <WantedForm boot={b} open={!d.live.count} start={{ title: name, item, category: cat.id, place: b.places.find((x) => x.id === d.place?.slug || x.name === d.place?.name)?.id }} />}

      {!isVs ? (
        <section aria-labelledby="facts-h"><h2 id="facts-h">About renting {w.a}</h2>
          {f.uses?.length ? <><h3>{term?.kind === 'occasion' ? `Why rent one for ${term!.name}` : 'What people use it for'}</h3><ul>{f.uses.map((u) => <li key={u}>{u}</li>)}</ul></> : null}
          {f.tip ? <p><b>Tip:</b> {f.tip}</p> : null}
          {f.options?.length ? <><h3>What to look for in a listing</h3><p className="muted small">The choices listings in this group usually describe. A lister may offer some of them, not all.</p><ul>{f.options.map((o) => <li key={o}>{o}</li>)}</ul></> : null}
          {f.also_called?.length ? <p><b>Also called:</b> {f.also_called.join(', ')}.</p> : null}
          {f.group ? <p className="muted small">Group: {f.group}.</p> : null}
          {seasons.length ? <p><b>Busiest in:</b> {seasons.join(', ')}. This comes from our editorial notes, not from rental data.</p> : null}
          {d.item.source !== 'ajar' ? <p className="muted small">Item details from {d.item.source_url ? <a href={d.item.source_url} rel="nofollow noopener">{d.item.source}</a> : d.item.source}{d.item.license ? `, licence ${d.item.license}` : ''}.</p> : null}
        </section>
      ) : null}

      <HowRenting w={w} />
      <ListYours w={w} href={earnPath(item)} />
      <VizFaq items={qa} title={`Questions about renting ${w.a}`} />
      <Related title="More from this page" links={links} />
      {d.related.length ? <Related title={`Other ${cat.name.toLowerCase()} to rent`} links={d.related.slice(0, 8).map((x) => ({ href: itemPath(x.slug, here && inPool(x.vs_rank, d.vs_pool) ? { kind: 'place', place: here } : { kind: 'item' }), label: x.name }))} /> : null}
    </div>
  );
}

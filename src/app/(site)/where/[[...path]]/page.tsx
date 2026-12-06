import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { seoGeo, seoCatalogue, type PlaceData, type RegionList, type CountryData, type CountriesData } from '@/server/seo';
import { whereSlug, itemPath, letterOf } from '@/features/seo/grammar';
import { itemInPlace } from '@/features/seo/gate';
import { fitTitle, fitDescription } from '@/features/seo/copy';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { LiveFacts, Related } from '@/features/seo/Blocks';
import { placeSections } from '@/features/seo/blocks';
import { VizBoard } from '@almash/kit/src/seo-viz/index.ts';
import '@almash/kit/seo-viz/viz.css';

// Places: /where (countries) and /where/<slug> for a country, region, city or neighbourhood (the shared world-places
// slugs). Canada is open; every other country, state or province is shown as coming soon, never indexed, never in a
// sitemap. A place page is indexed only when real listings are in range.
const PER = 120;
type P = { params: Promise<{ path?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const load = cache(async (path: string[] | undefined, q: Record<string, string | string[] | undefined>) => {
  const slug = whereSlug(path);
  if (slug === null) return null;
  const letter = letterOf(one(q.letter)?.toLowerCase() ?? '') ?? undefined;
  const page = Math.min(Math.max(Number(one(q.page)) || 1, 1), 5000);
  const d = await seoGeo(slug ? { slug, letter, limit: PER, offset: (page - 1) * PER } : {});
  if (!d) return null;
  if (d.kind === 'countries') return { d, noindex: false, letter, page };
  if (d.kind === 'country') return { d, noindex: !d.open, letter, page };
  if (d.kind === 'region') return { d, noindex: !d.open || !!letter || page > 1 || d.total === 0, letter, page };
  const gate = itemInPlace({ factCount: 1, minFacts: 1, popular: true, categoryLive: 1, minListings: d.min_listings, placeOpen: d.open && d.indexable, placeLive: d.live?.count ?? 0 });
  return { d, noindex: !gate.index, letter, page };
});
export async function generateMetadata(p: P) {
  const r = await load((await p.params).path, await p.searchParams);
  if (!r) return {};
  const d = r.d;
  if (d.kind === 'countries') return pageMeta(SITE, { title: 'Where you can rent on Ajar', description: 'Ajar is open across Canada. See every province, city and neighbourhood, and the countries and states where Ajar is coming soon.', path: '/where' });
  if (d.kind === 'country') return pageMeta(SITE, { title: fitTitle(`Rent anything in ${d.country.name}${d.open ? '' : ': coming soon'}`), description: fitDescription(d.open ? `Rent tools, cameras, camping gear and more from people nearby in ${d.country.name}.` : `Ajar is coming soon to ${d.country.name}. See where it is open now.`, ['Browse every region.']), path: `/where/${d.country.slug}`, noindex: r.noindex });
  if (d.kind === 'region') return pageMeta(SITE, { title: fitTitle(`Rent anything in ${d.region.name}${d.open ? '' : ': coming soon'}`), description: fitDescription(d.open ? `Cities and neighbourhoods in ${d.region.name} where you can rent from people nearby.` : `Ajar is coming soon to ${d.region.name}.`, ['Find your neighbourhood.']), path: `/where/${d.region.slug}`, noindex: r.noindex });
  return pageMeta(SITE, { title: fitTitle(`Rent anything in ${d.place.name}${d.open ? '' : ': coming soon'}`), description: fitDescription(d.open ? `Rent tools, cameras, camping gear and more in ${d.place.name}${d.place.region ? `, ${d.place.region}` : ''} from people nearby.` : `Ajar is coming soon to ${d.place.name}${d.place.region ? `, ${d.place.region}` : ''}.`, [d.live?.count ? `${d.live.count} live listings nearby.` : '']), path: `/where/${d.place.slug}`, noindex: r.noindex });
}
const Soon = ({ name }: { name: string }) => <p className="note warn" data-testid="coming-soon"><b>Coming soon.</b> Ajar is not open in {name} yet. You can list your items now to be ready when we open, and we will tell you the day it does.</p>;

export default async function Where(p: P) {
  const r = await load((await p.params).path, await p.searchParams);
  if (!r) notFound();
  const d = r.d;
  if (d.kind === 'countries') {
    const t = [['Home', '/'], ['Where']] as const;
    return (
      <div className="wrap"><JsonLd trail={t} path="/where" /><Crumbs trail={t} />
        <h1>Where you can rent on Ajar</h1>
        <p className="muted">Ajar is open across Canada. Other countries are coming soon, shown here by state or province so you can see what is next.</p>
        <h2>Open now</h2><ul className="chips">{d.countries.filter((c) => c.open).map((c) => <li key={c.code}><Link href={`/where/${c.slug}`}>{c.name}</Link></li>)}</ul>
        {d.countries.some((c) => !c.open) ? <><h2>Coming soon</h2><ul className="chips">{d.countries.filter((c) => !c.open).map((c) => <li key={c.code}><Link href={`/where/${c.slug}`}>{c.name} (coming soon)</Link></li>)}</ul></> : null}
      </div>
    );
  }
  if (d.kind === 'country') {
    const t = [['Home', '/'], ['Where', '/where'], [d.country.name]] as const;
    return (
      <div className="wrap"><JsonLd trail={t} path={`/where/${d.country.slug}`} /><Crumbs trail={t} />
        <h1>Rent anything in {d.country.name}{d.open ? '' : ': coming soon'}</h1>
        {d.open ? <p className="muted">Pick a province or territory to find your city or neighbourhood.</p> : <Soon name={d.country.name} />}
        <ul className="chips">{d.regions.map((x) => <li key={x.slug}><Link href={`/where/${x.slug}`}>{x.name}{d.open && x.places ? ` (${x.places})` : d.open ? '' : ' (coming soon)'}</Link></li>)}</ul>
      </div>
    );
  }
  if (d.kind === 'region') {
    const t = [['Home', '/'], ['Where', '/where'], ...(d.country ? [[d.country.name, `/where/${d.country.slug}`] as const] : []), [d.region.name]] as const;
    const pages = Math.max(1, Math.ceil(d.total / PER)), base = `/where/${d.region.slug}`;
    const q = (n: number, l?: string) => `${base}?${new URLSearchParams({ ...(l ? { letter: l } : {}), ...(n > 1 ? { page: String(n) } : {}) }).toString()}`.replace(/\?$/, '');
    return (
      <div className="wrap"><JsonLd trail={t} path={base} /><Crumbs trail={t} />
        <h1>Rent anything in {d.region.name}{d.open ? '' : ': coming soon'}</h1>
        {d.open ? <p className="muted">{d.total} cities and neighbourhoods. Pick yours to see what people nearby are renting out.</p> : <Soon name={d.region.name} />}
        {d.letters.length > 1 ? <nav aria-label="Places by first letter"><ul className="chips">{d.letters.map((l) => <li key={l.letter}><Link href={q(1, l.letter)}>{l.letter} ({l.n})</Link></li>)}</ul></nav> : null}
        <ul className="chips" data-testid="place-list">{d.places.map((pl) => <li key={pl.slug}><Link href={`/where/${pl.slug}`}>{pl.name}</Link></li>)}</ul>
        {pages > 1 ? <nav className="pager" aria-label="Pages">{r.page > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={q(r.page - 1, r.letter)} rel="prev">Previous page</Link> : null}{r.page < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={q(r.page + 1, r.letter)} rel="next">Next page</Link> : null}</nav> : null}
      </div>
    );
  }
  const pl = d.place;
  const gated = d.by_category.filter((c) => d.open && c.live.count >= d.min_listings);
  const items = await Promise.all(gated.slice(0, 6).map((c) => seoCatalogue({ category: c.id, limit: 6 })));
  const board = placeSections(d);
  const t = [['Home', '/'], ['Where', '/where'], ...(d.region ? [[d.region.name, `/where/${d.region.slug}`] as const] : []), [pl.name]] as const;
  return (
    <div className="wrap">
      <JsonLd trail={t} path={`/where/${pl.slug}`} /><Crumbs trail={t} />
      <h1>Rent anything in {pl.name}{d.open ? '' : ': coming soon'}</h1>
      <p className="muted">{pl.feature === 'neighbourhood' ? 'A neighbourhood' : 'A place'} in {pl.name}{pl.region ? `, ${pl.region}` : ''}{pl.population ? `, population about ${pl.population.toLocaleString('en-CA')}` : ''}. Place data from {pl.source === 'geonames' ? <a href="https://www.geonames.org" rel="noopener">GeoNames</a> : pl.source}.</p>
      {!d.open ? <Soon name={pl.name} /> : null}
      {d.live ? <LiveFacts live={d.live} where={`within ${d.km} km of ${pl.name}`} min={d.min_listings} /> : null}
      {gated.length ? <section><h2>What people rent near {pl.name}</h2>
        <ul className="facts">{gated.map((c) => <li key={c.id}><b>{c.live.count}</b><Link href={`/catalogue/${c.id}`}>{c.name}</Link> from {money(c.live.min_cents)} a day</li>)}</ul>
        <ul className="chips">{items.flatMap((l) => l.items.filter((x) => x.popular && x.fact_count >= l.min_facts).slice(0, 4)).map((x) => <li key={x.slug}><Link href={itemPath(x.slug, { kind: 'place', place: pl.slug })}>{x.name} rental in {pl.name}</Link></li>)}</ul></section> : null}
      {board.sections.length ? <><VizBoard sections={board.sections} /><p className="muted small" data-testid="place-sources">Sources: {board.sources.map((x, i) => <span key={x.name}>{i ? ', ' : ''}<a href={x.url} rel="noopener">{x.name}</a></span>)}.</p></> : null}
      <p className="row"><Link className="btn btn--primary amber" href="/list-your-items">List your items{d.open ? '' : ' to be first when we open'}</Link><Link className="btn btn--ghost ghost" href="/catalogue">Browse the catalogue</Link></p>
      {d.nearby.length && d.open && r.noindex ? <Related title={`Near ${pl.name}`} links={d.nearby.map((n) => ({ href: `/where/${n.slug}`, label: `${n.name} (${n.km} km)` }))} /> : null}
    </div>
  );
}

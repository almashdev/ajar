import Link from 'next/link';
import { redirectIfRetired } from '@almash/kit/src/seo/removed-pages-next.ts';
import { retiredSlug } from '@/lib/retired';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { seoGeo, seoCatalogue, type PlaceData, type RegionList, type CountryData, type CountriesData } from '@/server/seo';
import { whereSlug, itemPath, letterOf } from '@/features/seo/grammar';
import { itemInPlace } from '@/features/seo/gate';
import { ShopSection } from '@/features/shops/ShopCards';
import { shopsAround } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { fitTitle, fitDescription } from '@/features/seo/copy';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { Related } from '@/features/seo/Blocks';
import { VizBoard, type VizSection } from '@almash/kit/seo-viz';
import { liveSection } from '@/features/seo/viz';
import { placeSections } from '@/features/seo/blocks';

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
  redirectIfRetired(`/where/${((await p.params).path ?? []).join('/')}`, retiredSlug);
  const r = await load((await p.params).path, await p.searchParams);
  if (!r) notFound();
  const d = r.d;
  if (d.kind === 'countries') {
    const t = [['Home', '/'], ['Where']] as const;
    return (
      <div className="wrap seo-body"><JsonLd trail={t} path="/where" /><Crumbs trail={t} />
        <h1>Where you can rent on Ajar</h1>
        <p className="muted">Ajar is open across Canada. Other countries are coming soon, shown here by state or province so you can see what is next.</p>
        <VizBoard sections={[
          { id: 'open', heading: 'Open now', icon: 'pin', paras: [], stats: [{ value: String(d.countries.filter((c) => c.open).length), label: d.countries.filter((c) => c.open).length === 1 ? 'country open' : 'countries open', icon: 'pin' }], links: d.countries.filter((c) => c.open).map((c) => ({ href: `/where/${c.slug}`, label: c.name })) },
          ...(d.countries.some((c) => !c.open) ? [{ id: 'soon', heading: 'Coming soon', icon: 'globe', paras: [], stats: [{ value: String(d.countries.filter((c) => !c.open).length), label: 'countries coming soon', icon: 'globe' }], links: d.countries.filter((c) => !c.open).map((c) => ({ href: `/where/${c.slug}`, label: `${c.name} (coming soon)` })) } satisfies VizSection] : [])
        ]} />
      </div>
    );
  }
  if (d.kind === 'country') {
    const t = [['Home', '/'], ['Where', '/where'], [d.country.name]] as const;
    return (
      <div className="wrap seo-body"><JsonLd trail={t} path={`/where/${d.country.slug}`} /><Crumbs trail={t} />
        <h1>Rent anything in {d.country.name}{d.open ? '' : ': coming soon'}</h1>
        {d.open ? <p className="muted">Pick a province or territory to find your city or neighbourhood.</p> : <Soon name={d.country.name} />}
        <VizBoard sections={[{ id: 'regions', heading: `Regions of ${d.country.name}`, icon: 'pin', paras: [], stats: [{ value: String(d.regions.length), label: d.regions.length === 1 ? 'region' : 'regions', icon: 'globe' }], links: d.regions.map((x) => ({ href: `/where/${x.slug}`, label: `${x.name}${d.open && x.places ? ` (${x.places})` : d.open ? '' : ' (coming soon)'}` })) }]} />
      </div>
    );
  }
  if (d.kind === 'region') {
    const t = [['Home', '/'], ['Where', '/where'], ...(d.country ? [[d.country.name, `/where/${d.country.slug}`] as const] : []), [d.region.name]] as const;
    const pages = Math.max(1, Math.ceil(d.total / PER)), base = `/where/${d.region.slug}`;
    const q = (n: number, l?: string) => `${base}?${new URLSearchParams({ ...(l ? { letter: l } : {}), ...(n > 1 ? { page: String(n) } : {}) }).toString()}`.replace(/\?$/, '');
    return (
      <div className="wrap seo-body"><JsonLd trail={t} path={base} /><Crumbs trail={t} />
        <h1>Rent anything in {d.region.name}{d.open ? '' : ': coming soon'}</h1>
        {d.open ? <p className="muted">{d.total} cities and neighbourhoods. Pick yours to see what people nearby are renting out.</p> : <Soon name={d.region.name} />}
        {d.letters.length > 1 ? <nav aria-label="Places by first letter"><ul className="chips">{d.letters.map((l) => <li key={l.letter}><Link href={q(1, l.letter)}>{l.letter} ({l.n})</Link></li>)}</ul></nav> : null}
        <VizBoard sections={[{ id: 'places', heading: `Places in ${d.region.name}`, icon: 'pin', paras: [], stats: d.open ? [{ value: String(d.total), label: 'cities and neighbourhoods', icon: 'building' }] : undefined, links: d.places.map((pl) => ({ href: `/where/${pl.slug}`, label: pl.name })) }]} />
        {pages > 1 ? <nav className="pager" aria-label="Pages">{r.page > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={q(r.page - 1, r.letter)} rel="prev">Previous page</Link> : null}{r.page < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={q(r.page + 1, r.letter)} rel="next">Next page</Link> : null}</nav> : null}
      </div>
    );
  }
  const pl = d.place;
  const gated = d.by_category.filter((c) => d.open && c.live.count >= d.min_listings);
  const items = await Promise.all(gated.slice(0, 6).map((c) => seoCatalogue({ category: c.id, limit: 6 })));
  const sr = await readShops();
  const shops = d.open && pl.lat !== null && pl.lng !== null ? shopsAround(sr, { lat: Number(pl.lat), lng: Number(pl.lng) }, d.km) : [];
  const board = placeSections(d);
  const t = [['Home', '/'], ['Where', '/where'], ...(d.region ? [[d.region.name, `/where/${d.region.slug}`] as const] : []), [pl.name]] as const;
  return (
    <div className="wrap seo-body">
      <JsonLd trail={t} path={`/where/${pl.slug}`} /><Crumbs trail={t} />
      <h1>Rent anything in {pl.name}{d.open ? '' : ': coming soon'}</h1>
      <p className="muted">{pl.feature === 'neighbourhood' ? 'A neighbourhood' : 'A place'} in {pl.name}{pl.region ? `, ${pl.region}` : ''}{pl.population ? `, population about ${pl.population.toLocaleString('en-CA')}` : ''}. Place data from {pl.source === 'geonames' ? <a href="https://www.geonames.org" rel="noopener">GeoNames</a> : pl.source}.</p>
      {!d.open ? <Soon name={pl.name} /> : null}
      <VizBoard sections={[
        ...(d.live ? [liveSection({ heading: `Live listings within ${d.km} km of ${pl.name}`, live: d.live, where: `within ${d.km} km of ${pl.name}`, min: d.min_listings })] : []),
        ...(gated.length ? [{ id: 'rent-near', heading: `What people rent near ${pl.name}`, icon: 'box', paras: [],
          chart: { caption: 'Live listings by category', bars: gated.map((c) => ({ label: c.name, value: c.live.count, text: `${c.live.count} from ${money(c.live.min_cents)} a day` })) },
          links: [...gated.map((c) => ({ href: `/catalogue/${c.id}`, label: c.name })), ...items.flatMap((l) => l.items.filter((x) => x.popular && x.fact_count >= l.min_facts).slice(0, 4)).map((x) => ({ href: itemPath(x.slug, { kind: 'place', place: pl.slug }), label: `${x.name} rental in ${pl.name}` }))] } satisfies VizSection] : []),
        ...board.sections,
        ...(pl.population ? [{ id: 'place', heading: `About ${pl.name}`, icon: 'building', paras: [], stats: [{ value: pl.population.toLocaleString('en-CA'), label: 'population, about', icon: 'users' }] } satisfies VizSection] : [])
      ]} />
      <ShopSection r={sr} title={`Rental shops within ${d.km} km of ${pl.name}`} shops={shops} all="/shops" />
      {board.sections.length ? <p className="muted small" data-testid="place-sources">Sources: {board.sources.map((x, i) => <span key={x.name}>{i ? ', ' : ''}<a href={x.url} rel="noopener">{x.name}</a></span>)}.</p> : null}
      <p className="row"><Link className="btn btn--primary amber" href="/list-your-items">List your items{d.open ? '' : ' to be first when we open'}</Link><Link className="btn btn--ghost ghost" href="/catalogue">Browse the catalogue</Link></p>
      {d.nearby.length && d.open && r.noindex ? <Related title={`Near ${pl.name}`} links={d.nearby.map((n) => ({ href: `/where/${n.slug}`, label: `${n.name} (${n.km} km)` }))} /> : null}
    </div>
  );
}

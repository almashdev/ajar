import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { money } from '@/lib/format';
import { seoGeo, seoCatalogue, type PlaceData, type RegionList, type CountryData, type CountriesData } from '@/server/seo';
import { whereSegments, itemPath, earnPath, letterOf } from '@/features/seo/grammar';
import { itemInPlace } from '@/features/seo/gate';
import { fitTitle, fitDescription } from '@/features/seo/copy';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { LiveFacts, Related } from '@/features/seo/Blocks';

// Places: /where (countries), /where/<country>, /where/<country>/<region> and /where/<place>. Canada is open; every
// other country, state or province is shown as coming soon, never indexed, never in a sitemap. A place page is indexed
// only when real listings are in range.
const PER = 120;
type P = { params: Promise<{ path?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
async function load(p: P) {
  const [{ path }, sp] = await Promise.all([p.params, p.searchParams]);
  const seg = whereSegments(path);
  if (!seg) return null;
  const letter = letterOf(one(sp.letter)?.toLowerCase() ?? '') ?? undefined;
  const page = Math.min(Math.max(Number(one(sp.page)) || 1, 1), 5000);
  if (seg.kind === 'countries') { const d = await seoGeo<CountriesData>({}); return d ? { seg, d, hub: true, noindex: false } : null; }
  if (seg.kind === 'country') { const d = await seoGeo<CountryData>({ country: seg.country }); return d?.country ? { seg, d, hub: true, noindex: !d.open } : null; }
  if (seg.kind === 'region') {
    const d = await seoGeo<RegionList>({ country: seg.country, admin1: seg.admin1, letter, limit: PER, offset: (page - 1) * PER });
    return d?.region ? { seg, d, hub: true, noindex: !d.open || !!letter || page > 1 || d.total === 0, letter, page } : null;
  }
  const d = await seoGeo<PlaceData>({ slug: seg.slug });
  if (!d) return null;
  const live = d.live?.count ?? 0;
  const gate = itemInPlace({ factCount: 1, minFacts: 1, popular: true, categoryLive: 1, minListings: d.min_listings, placeOpen: d.open, placeLive: live });
  return { seg, d, hub: false, noindex: !gate.index };
}
export async function generateMetadata(p: P) {
  const r = await load(p);
  if (!r) return {};
  const s = r.seg;
  if (s.kind === 'countries') return pageMeta(SITE, { title: 'Where you can rent on Ajar', description: 'Ajar is open across Canada. See every province, city and neighbourhood, and the countries and states where Ajar is coming soon.', path: '/where' });
  if (s.kind === 'country') { const d = r.d as CountryData; return pageMeta(SITE, { title: fitTitle(`Rent anything in ${d.country!.name}${d.open ? '' : ': coming soon'}`), description: fitDescription(d.open ? `Rent tools, cameras, camping gear and more from people nearby in ${d.country!.name}.` : `Ajar is coming soon to ${d.country!.name}. See where it is open now.`, ['Browse every region.']), path: `/where/${s.country}`, noindex: r.noindex }); }
  if (s.kind === 'region') { const d = r.d as RegionList; return pageMeta(SITE, { title: fitTitle(`Rent anything in ${d.region!.name}${d.open ? '' : ': coming soon'}`), description: fitDescription(d.open ? `Cities and neighbourhoods in ${d.region!.name} where you can rent from people nearby.` : `Ajar is coming soon to ${d.region!.name}.`, ['Find your neighbourhood.']), path: `/where/${s.country}/${s.admin1}`, noindex: r.noindex }); }
  const d = r.d as PlaceData;
  return pageMeta(SITE, { title: fitTitle(`Rent anything in ${d.place.name}${d.open ? '' : ': coming soon'}`), description: fitDescription(d.open ? `Rent tools, cameras, camping gear and more in ${d.place.name}${d.place.region ? `, ${d.place.region}` : ''} from people nearby.` : `Ajar is coming soon to ${d.place.name}${d.place.region ? `, ${d.place.region}` : ''}.`, [d.live?.count ? `${d.live.count} live listings nearby.` : '']), path: `/where/${d.place.slug}`, noindex: r.noindex });
}
const Soon = ({ name }: { name: string }) => <p className="note warn" data-testid="coming-soon"><b>Coming soon.</b> Ajar is not open in {name} yet. You can list your items now to be ready when we open, and we will tell you the day it does.</p>;

export default async function Where(p: P) {
  const r = await load(p);
  if (!r) notFound();
  const s = r.seg;
  if (s.kind === 'countries') {
    const d = r.d as CountriesData;
    return (
      <div className="wrap"><JsonLd trail={[['Home', '/'], ['Where']]} path="/where" /><Crumbs trail={[['Home', '/'], ['Where']]} />
        <h1>Where you can rent on Ajar</h1>
        <p className="muted">Ajar is open across Canada. Other countries are coming soon, shown here by state or province so you can see what is next.</p>
        <h2>Open now</h2><ul className="chips">{d.countries.filter((c) => c.open).map((c) => <li key={c.code}><Link href={`/where/${c.code.toLowerCase()}`}>{c.name}</Link></li>)}</ul>
        {d.countries.some((c) => !c.open) ? <><h2>Coming soon</h2><ul className="chips">{d.countries.filter((c) => !c.open).map((c) => <li key={c.code}><Link href={`/where/${c.code.toLowerCase()}`}>{c.name} (coming soon)</Link></li>)}</ul></> : null}
      </div>
    );
  }
  if (s.kind === 'country') {
    const d = r.d as CountryData; const trail = [['Home', '/'], ['Where', '/where'], [d.country!.name]] as const;
    return (
      <div className="wrap"><JsonLd trail={trail} path={`/where/${s.country}`} /><Crumbs trail={trail} />
        <h1>Rent anything in {d.country!.name}{d.open ? '' : ': coming soon'}</h1>
        {d.open ? <p className="muted">Pick a province or territory to find your city or neighbourhood.</p> : <Soon name={d.country!.name} />}
        <ul className="chips">{d.regions.map((x) => <li key={x.slug}><Link href={`/where/${s.country}/${x.admin1.toLowerCase()}`}>{x.name}{d.open && x.places ? ` (${x.places})` : d.open ? '' : ' (coming soon)'}</Link></li>)}</ul>
      </div>
    );
  }
  if (s.kind === 'region') {
    const d = r.d as RegionList; const x = r as typeof r & { letter?: string; page?: number };
    const trail = [['Home', '/'], ['Where', '/where'], [s.country.toUpperCase(), `/where/${s.country}`], [d.region!.name]] as const;
    const pages = Math.max(1, Math.ceil(d.total / PER)), base = `/where/${s.country}/${s.admin1}`;
    const q = (n: number, l?: string) => `${base}?${new URLSearchParams({ ...(l ? { letter: l } : {}), ...(n > 1 ? { page: String(n) } : {}) }).toString()}`.replace(/\?$/, '');
    return (
      <div className="wrap"><JsonLd trail={trail} path={base} /><Crumbs trail={trail} />
        <h1>Rent anything in {d.region!.name}{d.open ? '' : ': coming soon'}</h1>
        {d.open ? <p className="muted">{d.total} cities and neighbourhoods. Pick yours to see what people nearby are renting out.</p> : <Soon name={d.region!.name} />}
        {d.letters.length > 1 ? <nav aria-label="Places by first letter"><ul className="chips">{d.letters.map((l) => <li key={l.letter}><Link href={q(1, l.letter)}>{l.letter} ({l.n})</Link></li>)}</ul></nav> : null}
        <ul className="chips" data-testid="place-list">{d.places.map((pl) => <li key={pl.slug}><Link href={`/where/${pl.slug}`}>{pl.name}</Link></li>)}</ul>
        {pages > 1 ? <nav className="pager" aria-label="Pages">{(x.page ?? 1) > 1 ? <Link className="btn ghost sm" href={q((x.page ?? 1) - 1, x.letter)} rel="prev">Previous page</Link> : null}{(x.page ?? 1) < pages ? <Link className="btn ghost sm" href={q((x.page ?? 1) + 1, x.letter)} rel="next">Next page</Link> : null}</nav> : null}
      </div>
    );
  }
  const d = r.d as PlaceData, pl = d.place;
  const gated = d.by_category.filter((c) => d.open && c.live.count >= d.min_listings);
  const items = await Promise.all(gated.slice(0, 6).map((c) => seoCatalogue({ category: c.id, limit: 6 })));
  const trail = [['Home', '/'], ['Where', '/where'], [pl.country, `/where/${pl.country.toLowerCase()}`], ...(d.region ? [[d.region.name, `/where/${pl.country.toLowerCase()}/${(pl.admin1 ?? '').toLowerCase()}`] as const] : []), [pl.name]] as const;
  const places = `${pl.name}${pl.region ? `, ${pl.region}` : ''}`;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={`/where/${pl.slug}`} /><Crumbs trail={trail} />
      <h1>Rent anything in {pl.name}{d.open ? '' : ': coming soon'}</h1>
      <p className="muted">{pl.feature === 'neighbourhood' ? 'A neighbourhood' : 'A place'} in {places}{pl.population ? `, population about ${pl.population.toLocaleString('en-CA')}` : ''}. Place data from {pl.source}.</p>
      {!d.open ? <Soon name={pl.name} /> : null}
      {d.live ? <LiveFacts live={d.live} where={`within ${d.km} km of ${pl.name}`} min={d.min_listings} /> : null}
      {gated.length ? <section><h2>What people rent near {pl.name}</h2>
        <ul className="facts">{gated.map((c) => <li key={c.id}><b>{c.live.count}</b><Link href={`/catalogue/${c.id}`}>{c.name}</Link> from {money(c.live.min_cents)} a day</li>)}</ul>
        <ul className="chips">{items.flatMap((l, i) => l.items.filter((x) => x.popular && x.fact_count >= l.min_facts).slice(0, 4).map((x) => ({ x, c: gated[i]! }))).map(({ x }) => <li key={x.slug}><Link href={itemPath(x.slug, { kind: 'place', place: pl.slug })}>{x.name} rental in {pl.name}</Link></li>)}</ul></section> : null}
      <p className="row"><Link className="btn amber" href="/list-your-items">List your items{d.open ? '' : ' to be first when we open'}</Link><Link className="btn ghost" href="/catalogue">Browse the catalogue</Link></p>
      {d.nearby.length && d.open && r.noindex ? <Related title={`Near ${pl.name}`} links={d.nearby.map((n) => ({ href: `/where/${n.slug}`, label: `${n.name} (${n.km} km)` }))} /> : null}
    </div>
  );
}

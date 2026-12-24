import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search, seoPages } from '@/server/site';
import { Browse, readQuery } from '@/features/browse/Browse';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { VizBoard } from '@almash/kit/seo-viz';
import { searchSection } from '@/features/seo/viz';
import { fitDescription, fitTitle } from '@/features/seo/copy';
import { money } from '@/lib/format';
import { placeCards } from '@/features/seo/place-cards';
import { PlaceSources } from '@/features/seo/Blocks';
import { api } from '@/lib/db/repo';

// A place page: everything to rent in one municipality. Indexable when the place passes the inventory gate.
type P = { params: Promise<{ place: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params, searchParams }: P) {
  const [{ place }, sp, b, seo] = await Promise.all([params, searchParams, boot(), seoPages()]);
  const pl = b.places.find((x) => x.id === place);
  if (!pl) return {};
  const n = seo.places.find((x) => x.id === pl.id)?.count ?? 0;
  return pageMeta(SITE, { title: fitTitle(`Rent anything in ${pl.name}, Ontario`), description: fitDescription(`Tools, cameras, camping gear and party supplies to rent in ${pl.name} from people nearby.`, [n ? `${n} live ${n === 1 ? 'listing' : 'listings'} with day prices.` : 'See what is listed near you.']), path: `/in/${pl.id}`, noindex: n < seo.min || !!readQuery(sp).q });
}
export default async function PlacePage({ params, searchParams }: P) {
  const [{ place }, sp, b, seo] = await Promise.all([params, searchParams, boot(), seoPages()]);
  const pl = b.places.find((x) => x.id === place);
  if (!pl) notFound();
  const q = readQuery(sp, { place: pl.id });
  const [r, biz] = await Promise.all([search(q), api<Array<{ id: string; title: string; business: string; category: string }>>('source_items', { place_id: pl.id }).catch(() => [])]);
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [pl.name]] as const;
  const cats = seo.pairs.filter((x) => x.place === pl.id);
  // Ajar's own place ids are the last part of the shared place slug; a municipality the kit has no facts for shows no card
  const cards = placeCards({ slug: `canada-ontario-${pl.id}`, name: pl.name }, { side: 'rent' });
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={`/in/${pl.id}`} />
      <Crumbs trail={trail} />
      <h1>Rent anything in {pl.name}</h1>
      <p className="lead" data-testid="answer">{r.facts.count ? `${r.facts.count} ${r.facts.count === 1 ? 'listing is' : 'listings are'} live in ${pl.name}, from ${money(r.facts.min_cents)} a day.` : `Nothing is listed in ${pl.name} yet.`}</p>
      <p className="muted">Listings with a pickup area in {pl.name}. The lister&rsquo;s exact address is shown to you once a rental is booked.</p>
      <VizBoard sections={searchSection(r.facts, `Rental facts for ${pl.name}`)} />
      {cats.length ? <ul className="chips" aria-label={`Categories in ${pl.name}`}>{cats.map((x) => <li key={x.category}><Link href={`/rent/${x.category}/${pl.id}`}>{b.categories.find((k) => k.id === x.category)?.name} rentals in {pl.name}</Link></li>)}</ul> : null}
      {biz.length ? <section aria-labelledby="biz-h"><h2 id="biz-h">Rental businesses in {pl.name}</h2>
        <p className="muted small">Ask a local rental business for an item. Most have not joined Ajar yet, so an answer is not certain. Our support team sees your request. Business details are open data: &copy; OpenStreetMap contributors, and Overture Maps Foundation (overturemaps.org), with data &copy; Foursquare Labs, Inc.</p>
        <ul className="chips" data-testid="rental-businesses">{biz.slice(0, 200).map((x) => <li key={x.id}><Link href={`/ask/${x.id}`} rel="nofollow">Ask {x.business} about {x.title.toLowerCase()}{/s$/i.test(x.title) ? '' : 's'}</Link></li>)}</ul></section> : null}
      <Browse base={`/in/${pl.id}`} boot={b} q={q} r={r} fixed={{ place: pl.id }} empty={<p>Nothing is listed in {pl.name} yet. Live in {pl.name}? List what you own.</p>} />
      {cards.sections.length ? <section aria-labelledby="plan-h"><h2 id="plan-h">Plan around {pl.name}</h2><VizBoard sections={cards.sections} /><PlaceSources sources={cards.sources} /></section> : null}
    </div>
  );
}

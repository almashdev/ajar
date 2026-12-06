import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search, seoPages } from '@/server/site';
import { Browse, readQuery } from '@/features/browse/Browse';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { VizBoard } from '@almash/kit/seo-viz';
import { searchSection } from '@/features/seo/viz';

// A place page: everything to rent in one municipality. Indexable when the place passes the inventory gate.
type P = { params: Promise<{ place: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params, searchParams }: P) {
  const [{ place }, sp, b, seo] = await Promise.all([params, searchParams, boot(), seoPages()]);
  const pl = b.places.find((x) => x.id === place);
  if (!pl) return {};
  const n = seo.places.find((x) => x.id === pl.id)?.count ?? 0;
  return pageMeta(SITE, { title: `Rent anything in ${pl.name}, Ontario`, description: `Tools, cameras, camping gear and party supplies to rent in ${pl.name} from people nearby. Live listings and real day prices.`, path: `/in/${pl.id}`, noindex: n < seo.min || !!readQuery(sp).q });
}
export default async function PlacePage({ params, searchParams }: P) {
  const [{ place }, sp, b, seo] = await Promise.all([params, searchParams, boot(), seoPages()]);
  const pl = b.places.find((x) => x.id === place);
  if (!pl) notFound();
  const q = readQuery(sp, { place: pl.id });
  const r = await search(q);
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [pl.name]] as const;
  const cats = seo.pairs.filter((x) => x.place === pl.id);
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={`/in/${pl.id}`} />
      <Crumbs trail={trail} />
      <h1>Rent anything in {pl.name}</h1>
      <p className="muted">Listings with a pickup area in {pl.name}. The lister&rsquo;s exact address is shown to you once a rental is booked.</p>
      <VizBoard sections={searchSection(r.facts, `Rental facts for ${pl.name}`)} />
      {cats.length ? <ul className="chips" aria-label={`Categories in ${pl.name}`}>{cats.map((x) => <li key={x.category}><Link href={`/rent/${x.category}/${pl.id}`}>{b.categories.find((k) => k.id === x.category)?.name} rentals in {pl.name}</Link></li>)}</ul> : null}
      <Browse base={`/in/${pl.id}`} boot={b} q={q} r={r} fixed={{ place: pl.id }} empty={<p>Nothing is listed in {pl.name} yet. Live in {pl.name}? List what you own.</p>} />
    </div>
  );
}

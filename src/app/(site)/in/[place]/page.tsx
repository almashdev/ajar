import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search, seoPages } from '@/server/site';
import { Browse, readQuery } from '@/features/browse/Browse';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { VizBoard } from '@almash/kit/seo-viz';
import { searchSection } from '@/features/seo/viz';
import { ShopCards, ShopSection } from '@/features/shops/ShopCards';
import { countIn, groupShops, placeOpen, townAndNear } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { fitDescription, fitTitle } from '@/features/seo/copy';
import { money } from '@/lib/format';
import { placeCards } from '@/features/seo/place-cards';
import { PlaceSources } from '@/features/seo/Blocks';

// A place page: everything to rent in one municipality. The rental shops of the town stand here by
// kind. Indexable when the place passes the inventory gate: enough live listings or enough shops.
type P = { params: Promise<{ place: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params, searchParams }: P) {
  const [{ place }, sp, b, seo, sr] = await Promise.all([params, searchParams, boot(), seoPages(), readShops()]);
  const pl = b.places.find((x) => x.id === place);
  if (!pl) return {};
  const n = seo.places.find((x) => x.id === pl.id)?.count ?? 0;
  const m = countIn(sr, pl.id);
  return pageMeta(SITE, { title: fitTitle(`Rent anything in ${pl.name}, Ontario`), description: m ? `Rent in ${pl.name}: ${m} rental ${m === 1 ? 'shop' : 'shops'} for tools, party gear, bikes and more, and items from people nearby. Ask for free on Ajar.` : fitDescription(`Tools, cameras, camping gear and party supplies to rent in ${pl.name} from people nearby.`, [n ? `${n} live ${n === 1 ? 'listing' : 'listings'} with day prices.` : 'See what is listed near you.']), path: `/in/${pl.id}`, noindex: !placeOpen(sr, n, seo.min, pl.id) || !!readQuery(sp).q });
}
export default async function PlacePage({ params, searchParams }: P) {
  const [{ place }, sp, b, seo, sr] = await Promise.all([params, searchParams, boot(), seoPages(), readShops()]);
  const pl = b.places.find((x) => x.id === place);
  if (!pl) notFound();
  const q = readQuery(sp, { place: pl.id });
  const r = await search(q);
  const { here: shops, around } = townAndNear(sr, { ...q, place: pl.id });
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [pl.name]] as const;
  const cats = b.categories.filter((c) => seo.pairs.some((x) => x.place === pl.id && x.category === c.id) || countIn(sr, pl.id, c.id));
  const groups = groupShops(shops, b.categories);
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
      {cats.length ? <ul className="chips" aria-label={`Categories in ${pl.name}`}>{cats.map((x) => <li key={x.id}><Link href={`/rent/${x.id}/${pl.id}`}>{x.name} rentals in {pl.name}</Link></li>)}</ul> : null}
      <Browse base={`/in/${pl.id}`} boot={b} q={q} r={r} fixed={{ place: pl.id }} empty={<p>Nothing is listed in {pl.name} yet. Tell us what you need, or list what you own.</p>} shopCount={shops.length}
        shops={<ShopSection r={sr} title={`Rental shops in ${pl.name}`} shops={groups.length > 1 ? [] : shops} all={`/shops?place=${pl.id}`}>
          {groups.length > 1 ? groups.map((g) => <div key={g.id ?? 'rest'}><h3>{g.name} ({g.shops.length})</h3><ShopCards r={sr} shops={g.shops} first={g.id ? 3 : 6} all={`/shops?place=${pl.id}${g.id ? `&category=${g.id}` : ''}`} testId={`shops-${g.id ?? 'rest'}`} /></div>) : null}
          {around.length ? <><h3>Nearest shops outside {pl.name}</h3><ShopCards r={sr} shops={around} first={3} testId="shops-around" /></> : null}</ShopSection>} />
      {cards.sections.length ? <section aria-labelledby="plan-h"><h2 id="plan-h">Plan around {pl.name}</h2><VizBoard sections={cards.sections} /><PlaceSources sources={cards.sources} /></section> : null}
    </div>
  );
}

import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search, seoPages } from '@/server/site';
import { Feed } from '@/features/feed/Feed';
import { filtered, readQuery, type SP } from '@/features/feed/query';
import { ShopLinks } from '@/features/feed/ShopLinks';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { VizBoard } from '@almash/kit/seo-viz';
import { searchSection } from '@/features/seo/viz';
import { countIn, townAndNear, townByName, townOf } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { fitDescription, fitTitle } from '@/features/seo/copy';
import { money, plural, rentalsOf } from '@/lib/format';
import { placeCards } from '@/features/seo/place-cards';
import { PlaceSources, Related } from '@/features/seo/Blocks';
import { itemPath } from '@/features/seo/grammar';
import { isPlace } from '@/lib/retired';
import { onePerCategory, popularItems } from '@/server/popular';

// A place page: everything to rent in one municipality. The town's own items come first, then
// the nearest around it. Every town is offered to search (almash REQ-134), also with nothing listed there yet: the page says so.
type P = { params: Promise<{ place: string }>; searchParams: Promise<SP> };
export async function generateMetadata({ params, searchParams }: P) {
  const [{ place }, sp, b, seo, sr] = await Promise.all([params, searchParams, boot(), seoPages(), readShops()]);
  const pl = townOf(sr, b.places, place);
  if (!pl) return {};
  const n = seo.places.find((x) => x.id === pl.id)?.count ?? 0;
  const m = countIn(sr, pl.id);
  return pageMeta(SITE, { title: fitTitle(`Rent anything in ${pl.name}, ${pl.region}`), description: m && pl.shopsOnly ? fitDescription(`${m} rental ${m === 1 ? 'shop' : 'shops'} in ${pl.name}, ${pl.region}: see what each one rents and ask for free on Ajar.`, ['Tools, party gear, bikes and more.']) : m ? `Rent in ${pl.name}: ${m} rental ${m === 1 ? 'shop' : 'shops'} for tools, party gear, bikes and more, and items from people nearby. Ask for free on Ajar.` : fitDescription(`Tools, cameras, camping gear and party supplies to rent in ${pl.name} from people nearby.`, [n ? `${n} live ${n === 1 ? 'listing' : 'listings'} with day prices.` : 'See what is listed near you.']), path: `/in/${pl.id}`, noindex: !!readQuery(sp).q || filtered(readQuery(sp)) });
}
export default async function PlacePage({ params, searchParams }: P) {
  const [{ place }, sp, b, seo, sr] = await Promise.all([params, searchParams, boot(), seoPages(), readShops()]);
  const pl = townOf(sr, b.places, place);
  if (!pl) { const t = townByName(sr, place); if (t) permanentRedirect(`/in/${t}`); notFound(); }
  const q = readQuery(sp, { place: pl.id });
  const r = await search({ place: pl.id, per: 1 });
  const { here: shops, around, far } = townAndNear(sr, { place: pl.id });
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [pl.name]] as const;
  const cats = b.categories.filter((c) => seo.pairs.some((x) => x.place === pl.id && x.category === c.id) || countIn(sr, pl.id, c.id));
  // Ajar's own place ids are the last part of the shared place slug; a municipality the kit has no facts for shows no card
  const cards = placeCards({ slug: pl.slug, name: pl.name }, { side: 'rent' });
  const items = isPlace(pl.slug) ? onePerCategory(popularItems()) : [];
  return (
    <div className="wrap wrap--feed">
      <JsonLd trail={trail} path={`/in/${pl.id}`} />
      <Crumbs trail={trail} />
      <Feed base={`/in/${pl.id}`} boot={b} sr={sr} q={q} fixed={{ place: pl.id }} h1={<>Rent anything in {pl.name}</>}>
        <p data-testid="answer">{r.facts.count ? `${r.facts.count} ${r.facts.count === 1 ? 'listing is' : 'listings are'} live in ${pl.name}, from ${money(r.facts.min_cents)} a day${shops.length ? `, and ${plural(shops.length, 'rental shop')}` : ''}.` : shops.length ? `${plural(shops.length, 'rental shop')} in ${pl.name}, ${pl.region}.` : around.length && !far ? `Nothing is listed in ${pl.name} yet. The nearest rental shop is about ${Math.round(around[0]!.km!)} km away, in ${around[0]!.place}.` : `Nothing is listed in ${pl.name} yet.`}</p>
        <VizBoard sections={searchSection(r.facts, `Rental facts for ${pl.name}`)} />
        {cats.length ? <><h2>By category in {pl.name}</h2><ul className="chips">{cats.map((x) => <li key={x.id}><Link href={`/rent/${x.id}/${pl.id}`}>{rentalsOf(x)}<span className="sr-only"> in {pl.name}</span></Link></li>)}</ul></> : null}
        <ShopLinks title={`Rental shops in ${pl.name}`} shops={shops} all={`/shops/towns?place=${pl.id}`} />
        <ShopLinks title={far ? `Rental shops elsewhere in ${pl.region}` : `Nearest shops outside ${pl.name}`} shops={around} testId="shops-around" />
        {cards.sections.length ? <section aria-labelledby="plan-h"><h2 id="plan-h">Plan around {pl.name}</h2><VizBoard sections={cards.sections} /><PlaceSources sources={cards.sources} /></section> : null}
        <Related title={`Things to rent in ${pl.name}`} links={items.map((x) => ({ href: itemPath(x.slug, { kind: 'place', place: pl.slug }), label: x.name }))} />
      </Feed>
    </div>
  );
}

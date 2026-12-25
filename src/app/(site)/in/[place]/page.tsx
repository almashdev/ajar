import Link from 'next/link';
import { CarRow, carsFor } from '@/features/cars/CarCards';
import { notFound, permanentRedirect } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot, search, seoPages } from '@/server/site';
import { Browse, href, readQuery } from '@/features/browse/Browse';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { VizBoard } from '@almash/kit/seo-viz';
import { searchSection } from '@/features/seo/viz';
import { ShopCards, ShopSection } from '@/features/shops/ShopCards';
import { countIn, groupShops, placeOpen, townAndNear, townByName, townOf } from '@/features/shops/match';
import { StockSection } from '@/features/shops/StockList';
import { withItems } from '@/features/shops/stock';
import { itemsPage, readShops, readStock } from '@/server/shops';
import { fitDescription, fitTitle } from '@/features/seo/copy';
import { count, money, plural, rentalsOf } from '@/lib/format';
import { placeCards } from '@/features/seo/place-cards';
import { PlaceSources } from '@/features/seo/Blocks';

// A place page: everything to rent in one municipality. The rental shops of the town stand here by
// kind. Indexable when the place passes the inventory gate: enough live listings or enough shops.
const PER = 12, /** kinds of shops shown, the biggest first; the chips on top hold every kind */ GROUPS = 4;
type P = { params: Promise<{ place: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params, searchParams }: P) {
  const [{ place }, sp, b, seo, sr] = await Promise.all([params, searchParams, boot(), seoPages(), readShops()]);
  const pl = townOf(sr, b.places, place);
  if (!pl) return {};
  const n = seo.places.find((x) => x.id === pl.id)?.count ?? 0;
  const m = countIn(sr, pl.id);
  return pageMeta(SITE, { title: fitTitle(`Rent anything in ${pl.name}, ${pl.region}`), description: m && pl.shopsOnly ? fitDescription(`${m} rental ${m === 1 ? 'shop' : 'shops'} in ${pl.name}, ${pl.region}: see what each one rents and ask for free on Ajar.`, ['Tools, party gear, bikes and more.']) : m ? `Rent in ${pl.name}: ${m} rental ${m === 1 ? 'shop' : 'shops'} for tools, party gear, bikes and more, and items from people nearby. Ask for free on Ajar.` : fitDescription(`Tools, cameras, camping gear and party supplies to rent in ${pl.name} from people nearby.`, [n ? `${n} live ${n === 1 ? 'listing' : 'listings'} with day prices.` : 'See what is listed near you.']), path: `/in/${pl.id}`, noindex: !placeOpen(sr, n, seo.min, pl.id) || !!readQuery(sp).q });
}
export default async function PlacePage({ params, searchParams }: P) {
  const [{ place }, sp, b, seo, sr] = await Promise.all([params, searchParams, boot(), seoPages(), readShops()]);
  const pl = townOf(sr, b.places, place);
  if (!pl) { const t = townByName(sr, place); if (t) permanentRedirect(`/in/${t}`); notFound(); }
  const q = readQuery(sp, { place: pl.id });
  const ip = itemsPage(sp.items), [r, stock] = await Promise.all([search(q), readStock({ place: pl.id, category: q.category, q: q.q, page: ip, per: PER })]);
  const { here: shops, around, far } = townAndNear(sr, { ...q, place: pl.id });
  const cars = await carsFor({ q: q.q, category: q.category, gta: pl.gta });
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [pl.name]] as const;
  const cats = b.categories.filter((c) => seo.pairs.some((x) => x.place === pl.id && x.category === c.id) || countIn(sr, pl.id, c.id));
  const groups = groupShops(shops, b.categories);
  // Ajar's own place ids are the last part of the shared place slug; a municipality the kit has no facts for shows no card
  const cards = placeCards({ slug: pl.slug, name: pl.name }, { side: 'rent' });
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={`/in/${pl.id}`} />
      <Crumbs trail={trail} />
      <h1>Rent anything in {pl.name}</h1>
      <p className="lead" data-testid="answer">{r.facts.count ? `${r.facts.count} ${r.facts.count === 1 ? 'listing is' : 'listings are'} live in ${pl.name}, from ${money(r.facts.min_cents)} a day${shops.length ? `, and ${plural(shops.length, 'rental shop')} you can ask today` : ''}.` : shops.length ? `${plural(shops.length, 'rental shop')} in ${pl.name}, ${pl.region}, you can ask today.` : around.length && !far ? `Nothing is listed in ${pl.name} yet. The nearest rental shop is about ${Math.round(around[0]!.km!)} km away, in ${around[0]!.place}.` : `Nothing is listed in ${pl.name} yet.`}</p>
      <p className="muted">{pl.shopsOnly ? `Members do not list items in ${pl.name} yet. Ask a rental shop, or tell us what you need.` : !r.facts.count ? 'Ask a rental shop, or tell us what you need and we email you when a match is listed.' : <>Listings with a pickup area in {pl.name}. The lister&rsquo;s exact address is shown to you once a rental is booked.</>}</p>
      <VizBoard sections={searchSection(r.facts, `Rental facts for ${pl.name}`)} />
      {cats.length ? <ul className="chips" aria-label={`Categories in ${pl.name}`}>{cats.map((x) => <li key={x.id}><Link href={`/rent/${x.id}/${pl.id}`}>{rentalsOf(x)}<span className="sr-only"> in {pl.name}</span></Link></li>)}</ul> : null}
      <Browse base={`/in/${pl.id}`} boot={b} q={q} r={r} fixed={{ place: pl.id }} empty={<p>Nothing is listed in {pl.name} yet. Tell us what you need, or list what you own.</p>} shopsOnly={pl.shopsOnly} shopCount={shops.length} carCount={cars.length} stockCount={stock.total}
        shops={<><CarRow cars={cars} q={q.q} title={`Cars for rent near ${pl.name}`} max={4} /><StockSection s={stock} title={`Items from rental shops in ${pl.name}`} here={pl.id} page={ip} per={PER} href={(n) => withItems(href(`/in/${pl.id}`, q, {}, { place: pl.id }), n)} />
          <ShopSection r={sr} title={shops.length ? `Rental shops in ${pl.name}` : 'Rental shops you can ask'} shops={groups.length > 1 ? [] : shops} all={`/shops?place=${pl.id}`}>
          {groups.length > 1 ? groups.slice(0, GROUPS).map((g) => <div key={g.id ?? 'rest'}><h3>{g.name} ({g.n})</h3><ShopCards r={sr} shops={g.shops} first={4} max={g.id ? 4 : 24} total={g.n} all={`/shops?place=${pl.id}${g.id ? `&category=${g.id}` : ''}${q.q ? `&q=${encodeURIComponent(q.q)}` : ''}`} testId={`shops-${g.id ?? 'rest'}`} /></div>) : null}
          {groups.length > GROUPS ? <p><Link className="btn btn--ghost ghost" href={`/shops?place=${pl.id}`}>See all {count(shops.length)} rental shops in {pl.name}</Link></p> : null}
          {around.length ? <><h3>{far ? `Rental shops elsewhere in ${pl.region}` : `Nearest shops outside ${pl.name}`}</h3><ShopCards r={sr} shops={around} first={4} testId="shops-around" /></> : null}</ShopSection></>} />
      {cards.sections.length ? <section aria-labelledby="plan-h"><h2 id="plan-h">Plan around {pl.name}</h2><VizBoard sections={cards.sections} /><PlaceSources sources={cards.sources} /></section> : null}
    </div>
  );
}

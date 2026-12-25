import { RegionNotice } from '@/features/regions/RegionNotice';
import Link from 'next/link';
import { CarRow, carsFor } from '@/features/cars/CarCards';
import { notFound, permanentRedirect } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { clip } from '@/features/seo/copy';
import { dayWord, money, rentalsOf } from '@/lib/format';
import { boot, search, seoPages } from '@/server/site';
import { Browse, href, readQuery } from '@/features/browse/Browse';
import { ShopCards, ShopSection } from '@/features/shops/ShopCards';
import { allTowns, countIn, placeOpen, townAndNear, townByName, townOf } from '@/features/shops/match';
import { StockSection } from '@/features/shops/StockList';
import { withItems } from '@/features/shops/stock';
import { itemsPage, readShops, readStock } from '@/server/shops';
import { Crumbs, JsonLd, itemList } from '@/features/site/parts';
import { VizBoard, VizFaq } from '@almash/kit/seo-viz';
import { searchSection } from '@/features/seo/viz';
import { fitDescription, fitTitle } from '@/features/seo/copy';

// Category in place (SEO_PAGES family AJ2). The page is built from the live inventory. Quality gate: it is indexable
// only with at least the setting's number of live listings (3) or of rental shops (3); below that it is noindex, out of the sitemap, and
// shows the category's listings from everywhere so the visitor still finds something.
type P = { params: Promise<{ category: string; place: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function load(p: P) {
  const [{ category, place }, sp, b, seo, sr] = await Promise.all([p.params, p.searchParams, boot(), seoPages(), readShops()]);
  const c = b.categories.find((x) => x.id === category), pl = townOf(sr, b.places, place);
  if (!c || !pl) return null;
  const pair = seo.pairs.find((x) => x.category === c.id && x.place === pl.id);
  return { c, pl, sp, b, seo, sr, count: pair?.count ?? 0, gate: placeOpen(sr, pair?.count ?? 0, seo.min, pl.id, c.id) };
}
const describe = ({ c, pl, sr }: NonNullable<Awaited<ReturnType<typeof load>>>) => {
  const n = countIn(sr, pl.id, c.id);
  return clip(n ? `${rentalsOf(c)} in ${pl.name}: ask ${n} rental ${n === 1 ? 'shop' : 'shops'}${pl.shopsOnly ? '' : ' and people nearby'}. Rent ${c.examples}, with free requests on Ajar.` : `Rent ${c.examples} in ${pl.name} from people nearby. See live listings, real prices and pickup areas on Ajar.`, 158);
};
export async function generateMetadata(p: P) {
  const d = await load(p);
  if (!d) return {};
  return pageMeta(SITE, { title: fitTitle(`${rentalsOf(d.c)} in ${d.pl.name}`), description: fitDescription(describe(d), []), path: `/rent/${d.c.id}/${d.pl.id}`, noindex: !d.gate || !!readQuery(d.sp).q });
}
export default async function CategoryPlacePage(p: P) {
  const d = await load(p);
  if (!d) { const { category, place } = await p.params, t = townByName(await readShops(), place); if (t) permanentRedirect(`/rent/${category}/${t}`); notFound(); }
  const { c, pl, b, seo, sr } = d;
  const path = `/rent/${c.id}/${pl.id}`;
  const q = readQuery(d.sp, { category: c.id, place: pl.id });
  const ip = itemsPage(d.sp.items), [r, stock] = await Promise.all([search(q), readStock({ place: pl.id, category: c.id, q: q.q, page: ip })]);
  const { here: shops, around, far } = townAndNear(sr, { category: c.id, place: pl.id, q: q.q });
  const wide = r.facts.count === 0 ? await search({ category: c.id, sort: q.sort, per: 12 }) : null;
  const cars = await carsFor({ q: q.q, category: c.id, gta: pl.gta });
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [c.name, `/rent/${c.id}`], [pl.name]] as const;
  const f = r.facts;
  const qa = f.count ? [
    { question: `How much does it cost to rent ${c.name.toLowerCase()} in ${pl.name}?`, answer: `Right now prices in ${pl.name} run from ${money(f.min_cents)} to ${money(f.max_cents)} a ${dayWord(c.id)}, and a typical listing is ${money(f.median_cents)} a ${dayWord(c.id)}.` },
    { question: `How many ${c.name.toLowerCase()} listings are there in ${pl.name}?`, answer: `${f.count} live ${f.count === 1 ? 'listing' : 'listings'} from ${f.listers} ${f.listers === 1 ? 'lister' : 'listers'} today. The count changes as people list and rent.` },
    { question: 'How do I rent one?', answer: 'Open a listing, choose your days and send a rent request. The lister answers, and you book by signing the rental terms and paying on Ajar.' }
  ] : [];
  const live = (cat: string, place: string) => seo.pairs.find((x) => x.category === cat && x.place === place)?.count ?? 0;
  const towns = allTowns(sr, b.places), nearby = towns.filter((x) => x.region === pl.region).filter((x) => x.id !== pl.id).map((x) => ({ place: x.id, count: live(c.id, x.id), shops: countIn(sr, x.id, c.id) })).filter((x) => x.count || x.shops).sort((a, z) => z.count - a.count || z.shops - a.shops).slice(0, 8);
  const others = b.categories.filter((x) => x.id !== c.id && (live(x.id, pl.id) || countIn(sr, pl.id, x.id))).map((x) => ({ category: x.id }));
  const nameOf = (id: string) => towns.find((x) => x.id === id)?.name ?? id;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={path} nodes={[d.gate && r.rows.length ? itemList(`${rentalsOf(c)} in ${pl.name}`, r.rows) : null, d.gate ? faqLd(qa) : null]} />
      <Crumbs trail={trail} />
      <h1>{rentalsOf(c)} in {pl.name}</h1>
      <p className="muted">{c.blurb} Pick up in {pl.name} from {pl.shopsOnly ? 'a rental shop' : 'a person or a small business'} nearby.</p>
      <RegionNotice category={c.id} />
      <VizBoard sections={searchSection(f, `Rental facts for ${c.name} in ${pl.name}`, c.id)} />
      {wide?.rows.length ? <p className="note">No {c.name.toLowerCase()} listings in {pl.name} yet. Here are {c.name.toLowerCase()} listings from other areas.</p> : null}
      <Browse base={path} boot={b} q={q} r={wide ?? r} fixed={{ category: c.id, place: pl.id }} shopsOnly={pl.shopsOnly} shopCount={shops.length} carCount={cars.length} stockCount={stock.total} wanted={f.count === 0}
        shops={<><CarRow cars={cars} q={q.q} title={`Cars near ${pl.name}`} max={4} /><StockSection s={stock} title={`${c.name} from rental shops in ${pl.name}`} here={pl.id} page={ip} href={(n) => withItems(href(path, q, {}, { category: c.id, place: pl.id }), n)} />
          <ShopSection r={sr} title={`${c.name}: rental shops in ${pl.name}`} shops={shops} all={`/shops?category=${c.id}&place=${pl.id}`}>
          {around.length ? <><h3>{far ? `Rental shops elsewhere in ${pl.region}` : `Nearest shops outside ${pl.name}`}</h3><ShopCards r={sr} shops={around} first={4} testId="shops-around" /></> : null}</ShopSection></>} />
      <VizFaq items={qa} title={`Questions about ${rentalsOf(c).toLowerCase()} in ${pl.name}`} />
      {nearby.length ? <><h2>{rentalsOf(c)} in other areas</h2><ul className="chips">{nearby.map((x) => <li key={x.place}><Link href={`/rent/${c.id}/${x.place}`}><span className="sr-only">{rentalsOf(c)} in </span>{nameOf(x.place)}</Link></li>)}</ul></> : null}
      {others.length ? <><h2>More to rent in {pl.name}</h2><ul className="chips">{others.map((x) => <li key={x.category}><Link href={`/rent/${x.category}/${pl.id}`}>{rentalsOf(b.categories.find((k) => k.id === x.category)!)}<span className="sr-only"> in {pl.name}</span></Link></li>)}</ul></> : null}
      <p><Link href={`/in/${pl.id}`}>Everything to rent in {pl.name}</Link></p>
    </div>
  );
}

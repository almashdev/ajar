import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { dayWord, money, rentalsOf } from '@/lib/format';
import { foundPages } from '@/server/found';
import { boot, search, seoPages } from '@/server/site';
import { Feed } from '@/features/feed/Feed';
import { filtered, readQuery, type SP } from '@/features/feed/query';
import { ShopLinks } from '@/features/feed/ShopLinks';
import { allTowns, countIn, placeOpen, townAndNear, townByName, townOf } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { Crumbs, JsonLd, itemList } from '@/features/site/parts';
import { VizBoard, VizFaq } from '@almash/kit/seo-viz';
import { searchSection } from '@/features/seo/viz';
import { clip, fitDescription, fitTitle } from '@/features/seo/copy';

// Category in place (SEO_PAGES family AJ2). The page is built from the live inventory. Quality gate: it is indexable
// only with at least the setting's number of live listings (3) or of rental shops (3); below that it is noindex and out of the
// sitemap. The items start with the town's own and go on with the nearest around it.
type P = { params: Promise<{ category: string; place: string }>; searchParams: Promise<SP> };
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
  return pageMeta(SITE, { title: fitTitle(`${rentalsOf(d.c)} in ${d.pl.name}`), description: fitDescription(describe(d), []), path: `/rent/${d.c.id}/${d.pl.id}`, noindex: (!d.gate && !(await foundPages.has(`/rent/${d.c.id}/${d.pl.id}`))) || !!readQuery(d.sp).q || filtered(readQuery(d.sp)) });
}
export default async function CategoryPlacePage(p: P) {
  const d = await load(p);
  if (!d) { const { category, place } = await p.params, t = townByName(await readShops(), place); if (t) permanentRedirect(`/rent/${category}/${t}`); notFound(); }
  const { c, pl, b, seo, sr } = d;
  const path = `/rent/${c.id}/${pl.id}`;
  const q = readQuery(d.sp, { category: c.id, place: pl.id });
  const r = await search({ category: c.id, place: pl.id, per: 24 });
  const { here: shops, around, far } = townAndNear(sr, { category: c.id, place: pl.id });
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
    <div className="wrap wrap--feed">
      <JsonLd trail={trail} path={path} nodes={[d.gate && r.rows.length ? itemList(`${rentalsOf(c)} in ${pl.name}`, r.rows) : null, d.gate ? faqLd(qa) : null]} />
      <Crumbs trail={trail} />
      <Feed base={path} boot={b} sr={sr} q={q} fixed={{ category: c.id, place: pl.id }} h1={<>{rentalsOf(c)} in {pl.name}</>}>
        <p>{c.blurb} Pick up in {pl.name} from {pl.shopsOnly ? 'a rental shop' : 'a person or a small business'} nearby.</p>
        <VizBoard sections={searchSection(f, `Rental facts for ${c.name} in ${pl.name}`, c.id)} />
        <ShopLinks title={`${c.name}: rental shops in ${pl.name}`} shops={shops} all={`/shops/towns?category=${c.id}&place=${pl.id}`} />
        <ShopLinks title={far ? `Rental shops elsewhere in ${pl.region}` : `Nearest shops outside ${pl.name}`} shops={around} testId="shops-around" />
        <VizFaq items={qa} title={`Questions about ${rentalsOf(c).toLowerCase()} in ${pl.name}`} />
        {nearby.length ? <><h2>{rentalsOf(c)} in other areas</h2><ul className="chips">{nearby.map((x) => <li key={x.place}><Link href={`/rent/${c.id}/${x.place}`}><span className="sr-only">{rentalsOf(c)} in </span>{nameOf(x.place)}</Link></li>)}</ul></> : null}
        {others.length ? <><h2>More to rent in {pl.name}</h2><ul className="chips">{others.map((x) => <li key={x.category}><Link href={`/rent/${x.category}/${pl.id}`}>{rentalsOf(b.categories.find((k) => k.id === x.category)!)}<span className="sr-only"> in {pl.name}</span></Link></li>)}</ul></> : null}
        <p><Link href={`/in/${pl.id}`}>Everything to rent in {pl.name}</Link></p>
      </Feed>
    </div>
  );
}

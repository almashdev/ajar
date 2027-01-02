import Link from 'next/link';
import { count, dayRange } from '@/lib/format';
import { todayIso } from '@/lib/dates';
import { ViewToggle } from '@/features/browse/ViewToggle';
import { WantedForm } from '@/features/wanted/WantedForm';
import type { ShopsRead } from '@/features/shops/match';
import { ShopsCredit } from '@/features/shops/ShopCards';
import { StockNote } from '@/features/shops/StockList';
import { paidRow, readFacets, readFeed, whereNow } from '@/server/feed';
import { promoted, type Boot, type Card } from '@/server/site';
import { CategoryBar } from '@/features/site/CategoryBar';
import { OFFERS } from '@/features/site/offers';
import { AutoSubmit } from './AutoSubmit';
import { FeedCard } from './FeedCard';
import { chipsOf, filtersOf, freeOf, keptAcross, mixed, priceBands } from './filters';
import { FilterPanel } from './FilterPanel';
import { FeedMore } from './FeedMore';
import { NearPicker } from './NearPicker';
import { DISTANCES, filtered, hrefOf, PER, SORTS, type FeedQuery, type Fixed } from './query';
import type { FeedAsk, FeedRow, FeedSource } from './types';

// The marketplace: one grid of everything there is to rent, used by the home page, every browse, town and category page, search,
// shops, cars, and stays. Search on top, categories at the side (a row on a phone), the filters in one line, then the items.
export interface FeedProps {
  /** the address of the page, for its forms and links */ base: string; boot: Boot; sr: ShopsRead; q: FeedQuery; h1: React.ReactNode;
  fixed?: Fixed; src?: FeedSource; /** more than one category at once (stays, boats and drivers) */ cats?: string[];
  /** one short line under the title */ lead?: React.ReactNode; /** links of the page itself, before the grid */ pills?: React.ReactNode;
  /** listings somebody pays to show, before the others */ paid?: Card[]; /** a way to see the same things on a map */ map?: string; /** the map itself, above the grid */ above?: React.ReactNode; /** false: no category list */ side?: boolean;
  /** what stands under the grid */ children?: React.ReactNode;
}
const key = (r: FeedRow) => `${r.src}:${r.id}`;

const withKind = (a: Record<string, string> | undefined, kind?: string) => { const n = { ...a }; if (kind) n.kind = kind; else delete n.kind; return Object.keys(n).length ? n : undefined; };

export async function Feed({ base, boot, sr, q, h1, fixed = {}, src, cats, lead, pills, paid = [], map, above, side = true, children }: FeedProps) {
  const where = await whereNow(sr, boot, q.place), at = where.place ? { place: where.place } : { lat: where.lat, lng: where.lng };
  const inCat = q.category ?? (src === 'car' ? 'vehicles-trailers' : cats?.join(','));
  const ask: FeedAsk = { ...at, ...(q.q ? { q: q.q } : {}), ...(inCat ? { category: inCat } : {}), ...(src ? { src } : {}), ...(q.km ? { km: q.km } : {}), ...(q.min !== undefined ? { min: q.min * 100 } : {}), ...(q.max !== undefined ? { max: q.max * 100 } : {}),
    ...(q.sort !== 'near' ? { sort: q.sort } : {}), ...(q.start ? { start: q.start, end: q.end } : {}), ...(q.attrs ? { attrs: q.attrs } : {}), page: q.page, per: PER };
  const [f, facets, spots] = await Promise.all([readFeed(ask), readFacets(ask), q.page === 1 && !src ? promoted({ category: q.category, place: q.place, q: q.q }, []) : []]);
  // nothing: what is near in the same category, then whatever is near
  let near: FeedRow[] = [];
  if (!f.rows.length) {
    if (q.category) near = (await readFeed({ ...at, category: q.category, per: 12 })).rows;
    if (!near.length) near = (await readFeed({ ...at, per: 12 })).rows;
  }
  const seen = new Set<string>(), ads = f.rows.length && q.page === 1 ? [...spots, ...paid].slice(0, 4).map(paidRow).filter((r) => !seen.has(key(r)) && !!seen.add(key(r))) : [], own = f.rows.filter((r) => !seen.has(key(r))), rows = q.page === 1 && q.sort === 'near' ? mixed([...ads, ...own], ads.length) : [...ads, ...own];
  const n = new Map(f.cats.map((c) => [c.id, c.n])), cat = boot.categories.find((c) => c.id === q.category), all = f.cats.reduce((s, c) => s + c.n, 0);
  // a category keeps the words and the town, and drops what belongs to the last one
  const catHref = (id?: string) => { const town = fixed.place, path = !id ? (town ? `/in/${town}` : '/rent') : town ? `/rent/${id}/${town}` : `/rent/${id}`; return hrefOf(path, { ...q, page: 1, attrs: keptAcross(q.attrs) }, {}, { category: id ?? 'all', place: town }); };
  const back = fixed.place ? base.replace(new RegExp(`/${fixed.place}$`), '/[place]') : hrefOf(base, q, { page: 1, place: undefined }, fixed);
  const shownCats = boot.categories.filter((c) => n.get(c.id) || c.id === q.category), rest = boot.categories.filter((c) => !shownCats.includes(c));
  // a page that is about one category or town changes it by its own list, the others in the panel
  const pick = !fixed.category && !cats && src !== 'car';
  const spot = where.me ? 'near you' : `near ${where.name}`, far = q.page === 1 && q.sort === 'near' && src !== 'car' && f.rows.length > 0 && f.rows.every((r) => (r.km ?? 0) > 60);
  const cars = src === 'car', filters = filtersOf(facets, q.attrs, !!inCat), bands = priceBands(facets, q.attrs, q.min, q.max), chips = chipsOf(q.attrs, facets.labels);
  const go = (over: Partial<FeedQuery>) => hrefOf(base, { ...q, page: 1 }, over, fixed), free = q.start ? freeOf(facets, q.attrs) : 0;
  const priceChip = q.min !== undefined || q.max !== undefined ? (q.max === undefined ? `$${count(q.min!)} a day or more` : q.min === undefined ? `Up to $${count(q.max)} a day` : `$${count(q.min)} to $${count(q.max)} a day`) : null;
  const on: Array<{ label: string; href: string }> = [...(q.start ? [{ label: dayRange(q.start, q.end ?? q.start), href: go({ start: undefined, end: undefined }) }] : []), ...(priceChip ? [{ label: priceChip, href: go({ min: undefined, max: undefined }) }] : []),
    ...(q.km ? [{ label: DISTANCES.find(([k]) => k === q.km)![1], href: go({ km: undefined }) }] : []), ...chips.map((c) => ({ label: c.label, href: go({ attrs: c.left }) }))];
  // the kinds of a category as a row of their own, when the page has no row
  const kinds = !pills && q.category ? filters.find((x) => x.key === 'kind')?.options.slice(0, 14) ?? [] : [];
  return (
    <div className={side ? 'feed' : 'feed feed--wide'}>
      <div className="feed-top">
        <h1>{h1}</h1>
        <form className="feed-search" action={base} method="get" role="search" aria-label="Search rentals">
          {!fixed.category && q.category ? <input type="hidden" name="category" value={q.category} /> : null}{!fixed.place && q.place ? <input type="hidden" name="place" value={q.place} /> : null}
          <input type="search" name="q" defaultValue={q.q ?? ''} maxLength={80} placeholder={cars ? 'Make or model' : 'What do you need?'} aria-label={cars ? 'Make or model' : 'What do you need?'} />
          <button className="btn btn--primary">Search</button>
        </form>
        <p className="feed-list">Have things others could rent? <Link className="btn btn--ghost btn--sm ghost sm" href="/list-your-items">List your item</Link></p>
      </div>
      {above ? <div className="feed-above">{above}</div> : null}
      {side ? <nav className="feed-side" aria-label="Categories"><ul>
        <li><Link href={catHref()} aria-current={q.category ? undefined : 'page'} prefetch={false}>Everything{all ? <span>{count(all)}</span> : null}</Link></li>
        {[...shownCats, ...rest].map((c) => <li key={c.id}><Link href={catHref(c.id)} aria-current={c.id === q.category ? 'page' : undefined} prefetch={false}>{c.name}{n.get(c.id) ? <span>{count(n.get(c.id)!)}</span> : null}</Link></li>)}
        {OFFERS.map(([name, href]) => <li key={href}><Link href={href} prefetch={false}>{name}</Link></li>)}
      </ul></nav> : null}
      <section className="feed-main" aria-labelledby="feed-h">
        {lead ? <p className="feed-lead muted small">{lead}</p> : null}
        {pills}
        {kinds.length > 1 ? <ul className="feed-pills" aria-label="Kinds" data-testid="kinds"><li><Link href={go({ attrs: withKind(q.attrs) })} aria-current={q.attrs?.kind ? undefined : 'page'} prefetch={false}>All kinds</Link></li>{kinds.map((o) => <li key={o.value}><Link href={go({ attrs: withKind(q.attrs, o.value) })} aria-current={o.on ? 'page' : undefined} rel="nofollow" prefetch={false}>{o.label} <small>{count(o.count)}</small></Link></li>)}</ul> : null}
        <div className="feed-bar">
          <NearPicker name={where.name} me={where.me} back={back} />
          <form id="feed-filters" className="feed-filters" action={base} method="get" aria-label="Filters">
            {q.q ? <input type="hidden" name="q" value={q.q} /> : null}{!fixed.category && q.category && !pick ? <input type="hidden" name="category" value={q.category} /> : null}{!fixed.place && q.place ? <input type="hidden" name="place" value={q.place} /> : null}
            <FilterPanel q={q} filters={filters} bands={bands} categories={pick ? shownCats.map((c) => ({ id: c.id, name: c.name, n: n.get(c.id) ?? 0 })) : undefined} today={todayIso()} distance={!cars} dates={!src} on={on.length} bandHref={(b) => go(b.on ? { min: undefined, max: undefined } : { min: b.min || undefined, max: b.max ?? undefined })} />
            <label data-on={q.sort !== 'near' || undefined}><span className="sr-only">Sort</span><select name="sort" defaultValue={q.sort}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <noscript><button className="btn btn--sm sm">Apply</button></noscript>
          </form>
          <AutoSubmit form="feed-filters" />
          {map ? <Link className="feed-clear" href={map} prefetch={false}>Map</Link> : null}
          <ViewToggle target="results" />
        </div>
        {filtered(q) || q.q ? <ul className="feed-on" aria-label="Filters that are on" data-testid="filters-on">{on.map((c) => <li key={c.label}><Link href={c.href} rel="nofollow" prefetch={false}>{c.label}<span aria-hidden="true">{'\u00d7'}</span><span className="sr-only">, take off</span></Link></li>)}<li><Link className="feed-clear" href={hrefOf(base, { sort: 'near', page: 1 }, {}, fixed)} rel="nofollow" prefetch={false}>Clear</Link></li></ul> : null}
        <h2 id="feed-h" className="feed-count" aria-live="polite">{f.rows.length ? `${count(f.total)} ${f.total === 1 ? 'result' : 'results'}${q.q ? ` for \u201c${q.q}\u201d` : cat ? ` in ${cat.name.toLowerCase()}` : ''} ${spot}` : q.q ? `Nothing matches \u201c${q.q}\u201d ${spot}` : `Nothing here yet ${spot}`}</h2>
        {q.start && f.rows.length ? <p className="muted small" data-testid="feed-days">{free ? `${count(free)} ${free === 1 ? 'is' : 'are'} available on ${dayRange(q.start, q.end ?? q.start)} and ${free === 1 ? 'stands' : 'stand'} first.` : `No listing with a calendar is available on ${dayRange(q.start, q.end ?? q.start)}.`}{f.total > free ? ` The other ${count(f.total - free)} have not told us their days: send your dates.` : ''}</p> : null}
        {far ? <p className="muted small">Nothing is close by, so this looks farther out. The nearest comes first.</p> : null}
        {rows.length ? <>
          <ul className="fgrid" id="results" data-testid="results">{rows.map((r, i) => <FeedCard key={key(r)} r={r} eager={i < 4} />)}
            {f.more ? <FeedMore key={JSON.stringify(ask)} ask={ask} next={hrefOf(base, q, { page: q.page + 1 }, fixed)} shown={rows.map(key)} /> : null}</ul>
          {q.page > 1 ? <nav className="pager" aria-label="Pages"><Link className="btn btn--ghost btn--sm ghost sm" href={hrefOf(base, q, { page: q.page - 1 }, fixed)} rel="prev">Previous page</Link></nav> : null}
          {f.rows.length < 12 && q.page === 1 && !cars ? <WantedForm boot={boot} open={false} start={{ title: q.q, category: q.category, place: q.place }} /> : null}
        </> : <>
          <p className="muted" data-testid="feed-empty">{filtered(q) || q.q ? <>Try fewer words, a longer distance or <Link href={hrefOf(base, { sort: 'near', page: 1 }, {}, fixed)}>clear the filters</Link>.</> : <>Be the first: <Link href="/list-your-items">list yours</Link>.</>} {near.length ? 'Meanwhile, this is near you.' : ''}</p>
          {near.length ? <ul className="fgrid" data-testid="feed-near" aria-label="Near you">{near.map((r, i) => <FeedCard key={key(r)} r={r} eager={i < 4} />)}</ul> : null}
          <WantedForm boot={boot} start={{ title: q.q, category: q.category, place: q.place }} />
        </>}
        {children ? <div className="feed-foot">{children}</div> : null}
        {side ? null : <CategoryBar />}
        {[...rows, ...near].some((r) => r.src === 'shop') ? <div className="feed-note"><StockNote /><ShopsCredit /></div> : null}
      </section>
    </div>
  );
}

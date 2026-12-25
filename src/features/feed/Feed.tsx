import Link from 'next/link';
import { count } from '@/lib/format';
import { ViewToggle } from '@/features/browse/ViewToggle';
import { WantedForm } from '@/features/wanted/WantedForm';
import type { ShopsRead } from '@/features/shops/match';
import { ShopsCredit } from '@/features/shops/ShopCards';
import { StockNote } from '@/features/shops/StockList';
import { paidRow, readFeed, whereNow } from '@/server/feed';
import { promoted, type Boot, type Card, type SearchResult } from '@/server/site';
import { AutoSubmit } from './AutoSubmit';
import { FeedCard } from './FeedCard';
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
  /** the filters a category has for members' listings */ filters?: SearchResult['filters'];
  /** listings somebody pays to show, before the others */ paid?: Card[]; /** a way to see the same things on a map */ map?: string; /** the map itself, above the grid */ above?: React.ReactNode; /** false: no category list */ side?: boolean;
  /** what stands under the grid */ children?: React.ReactNode;
}
const key = (r: FeedRow) => `${r.src}:${r.id}`;

export async function Feed({ base, boot, sr, q, h1, fixed = {}, src, cats, lead, pills, filters = [], paid = [], map, above, side = true, children }: FeedProps) {
  const where = await whereNow(sr, boot, q.place), at = where.place ? { place: where.place } : { lat: where.lat, lng: where.lng };
  const ask: FeedAsk = { ...at, ...(q.q ? { q: q.q } : {}), ...(q.category ?? cats ? { category: q.category ?? cats!.join(',') } : {}), ...(src ? { src } : {}), ...(q.km ? { km: q.km } : {}), ...(q.min !== undefined ? { min: q.min * 100 } : {}), ...(q.max !== undefined ? { max: q.max * 100 } : {}),
    ...(q.sort !== 'near' ? { sort: q.sort } : {}), ...(q.attrs ? { attrs: q.attrs } : {}), page: q.page, per: PER };
  const [f, spots] = await Promise.all([readFeed(ask), q.page === 1 && !src ? promoted({ category: q.category, place: q.place, q: q.q }, []) : []]);
  // nothing: what is near in the same category, then whatever is near
  let near: FeedRow[] = [];
  if (!f.rows.length) {
    if (q.category) near = (await readFeed({ ...at, category: q.category, per: 12 })).rows;
    if (!near.length) near = (await readFeed({ ...at, per: 12 })).rows;
  }
  const seen = new Set<string>(), ads = f.rows.length && q.page === 1 ? [...spots, ...paid].slice(0, 4).map(paidRow).filter((r) => !seen.has(key(r)) && !!seen.add(key(r))) : [], rows = [...ads, ...f.rows.filter((r) => !seen.has(key(r)))];
  const n = new Map(f.cats.map((c) => [c.id, c.n])), cat = boot.categories.find((c) => c.id === q.category), all = f.cats.reduce((s, c) => s + c.n, 0);
  // a category keeps the words and the town, and drops what belongs to the last one
  const catHref = (id?: string) => { const town = fixed.place, path = !id ? (town ? `/in/${town}` : '/rent') : town ? `/rent/${id}/${town}` : `/rent/${id}`; return hrefOf(path, { ...q, page: 1, attrs: undefined }, {}, { category: id ?? 'all', place: town }); };
  const back = fixed.place ? base.replace(new RegExp(`/${fixed.place}$`), '/[place]') : hrefOf(base, q, { page: 1, place: undefined }, fixed);
  const shownCats = boot.categories.filter((c) => n.get(c.id) || c.id === q.category), rest = boot.categories.filter((c) => !shownCats.includes(c));
  const spot = where.me ? 'near you' : `near ${where.name}`, far = q.page === 1 && q.sort === 'near' && src !== 'car' && f.rows.length > 0 && f.rows.every((r) => (r.km ?? 0) > 60);
  const cars = src === 'car';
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
      </ul></nav> : null}
      <section className="feed-main" aria-labelledby="feed-h">
        {lead ? <p className="feed-lead muted small">{lead}</p> : null}
        {pills}
        <div className="feed-bar">
          <NearPicker name={where.name} me={where.me} back={back} />
          <form id="feed-filters" className="feed-filters" action={base} method="get" aria-label="Filters">
            {q.q ? <input type="hidden" name="q" value={q.q} /> : null}{!fixed.category && q.category ? <input type="hidden" name="category" value={q.category} /> : null}{!fixed.place && q.place ? <input type="hidden" name="place" value={q.place} /> : null}
            <details className="feed-price" data-on={q.min !== undefined || q.max !== undefined || undefined}><summary>Price</summary><div className="near-box"><div className="grid2">
              <label className="field"><span>From ($ a day)</span><input name="price_min" inputMode="numeric" pattern="[0-9]*" maxLength={6} defaultValue={q.min ?? ''} data-testid="price-min" /></label>
              <label className="field"><span>To ($ a day)</span><input name="price_max" inputMode="numeric" pattern="[0-9]*" maxLength={6} defaultValue={q.max ?? ''} /></label></div>
              <button className="btn btn--primary btn--sm sm">Show</button></div></details>
            {cars ? null : <label data-on={q.km ? true : undefined}><span className="sr-only">Distance</span><select name="km" defaultValue={q.km ?? ''}><option value="">Any distance</option>{DISTANCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
            <label data-on={q.sort !== 'near' || undefined}><span className="sr-only">Sort</span><select name="sort" defaultValue={q.sort}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            {filters.map((x) => <label key={x.key} data-on={q.attrs?.[x.key] ? true : undefined}><span className="sr-only">{x.label}</span><select name={`a_${x.key}`} defaultValue={q.attrs?.[x.key] ?? ''} data-testid={`filter-${x.key}`}><option value="">{x.label}</option>{x.values.map((v) => <option key={v.value} value={v.value}>{v.value === 'yes' ? 'Yes' : v.value === 'no' ? 'No' : v.value} ({v.count})</option>)}</select></label>)}
            <noscript><button className="btn btn--sm sm">Apply</button></noscript>
          </form>
          <AutoSubmit form="feed-filters" />
          {filtered(q) || q.q ? <Link className="feed-clear" href={hrefOf(base, { sort: 'near', page: 1 }, {}, fixed)} prefetch={false}>Clear</Link> : null}
          {map ? <Link className="feed-clear" href={map} prefetch={false}>Map</Link> : null}
          <ViewToggle target="results" />
        </div>
        <h2 id="feed-h" className="feed-count" aria-live="polite">{f.rows.length ? `${count(f.total)} ${f.total === 1 ? 'result' : 'results'}${q.q ? ` for \u201c${q.q}\u201d` : cat ? ` in ${cat.name.toLowerCase()}` : ''} ${spot}` : q.q ? `Nothing matches \u201c${q.q}\u201d ${spot}` : `Nothing here yet ${spot}`}</h2>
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
        {[...rows, ...near].some((r) => r.src === 'shop') ? <div className="feed-note"><StockNote /><ShopsCredit /></div> : null}
      </section>
    </div>
  );
}

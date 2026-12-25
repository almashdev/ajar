import Link from 'next/link';
import { ListingCard } from '@/features/site/parts';
import { Empty } from '@/features/site/Empty';
import { ViewToggle } from './ViewToggle';
import { count, dayWord, money } from '@/lib/format';
import { countLine } from '@/features/shops/ShopCards';
import { WantedForm } from '@/features/wanted/WantedForm';
import { promoted, type Boot, type SearchResult } from '@/server/site';

// The listing browser shared by /rent, category, place and category-in-place pages: filters, sort (newest, price low
// to high, high to low), grid or list, real facts from the live inventory, and paging.
export const SORTS: Array<[string, string]> = [['newest', 'Newest first'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low']];
export interface BrowseQuery { category?: string; place?: string; q?: string; sort: string; page: number; attrs?: Record<string, string>; price_min?: string; price_max?: string; sale?: string }
export function readQuery(sp: Record<string, string | string[] | undefined>, fixed: { category?: string; place?: string } = {}): BrowseQuery {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) as string | undefined;
  const sort = SORTS.some(([k]) => k === one('sort')) ? one('sort')! : 'newest';
  // the category's own filters (YP-12) arrive as a_<key>=<value>
  const attrs: Record<string, string> = {};
  for (const k of Object.keys(sp)) if (/^a_[a-z][a-z0-9_]{1,29}$/.test(k) && one(k)) attrs[k.slice(2)] = one(k)!.slice(0, 120);
  // a price range a day, in the base currency (listings in other currencies are compared at the day's rate)
  const price = (k: string) => (/^[0-9]{1,7}$/.test(one(k) ?? '') ? one(k) : undefined);
  const sale = ['buy', 'clearance'].includes(one('sale') ?? '') ? one('sale') : undefined;
  return { ...(price('price_min') ? { price_min: price('price_min') } : {}), ...(price('price_max') ? { price_max: price('price_max') } : {}), ...(sale ? { sale } : {}), category: fixed.category ?? (one('category') || undefined), place: fixed.place ?? (one('place') || undefined), q: one('q')?.slice(0, 80) || undefined, sort, page: Math.min(Math.max(Number(one('page')) || 1, 1), 500), ...(Object.keys(attrs).length ? { attrs } : {}) };
}
export function href(base: string, q: BrowseQuery, over: Partial<BrowseQuery>, fixed: { category?: string; place?: string }) {
  const n = { ...q, ...over };
  const p = new URLSearchParams();
  if (n.q) p.set('q', n.q);
  if (!fixed.category && n.category) p.set('category', n.category);
  if (!fixed.place && n.place) p.set('place', n.place);
  if (n.sort !== 'newest') p.set('sort', n.sort);
  for (const [k, v] of Object.entries(n.attrs ?? {})) p.set(`a_${k}`, v);
  if (n.price_min) p.set('price_min', n.price_min);
  if (n.price_max) p.set('price_max', n.price_max);
  if (n.sale) p.set('sale', n.sale);
  if (n.page > 1) p.set('page', String(n.page));
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

export function Facts({ r, where }: { r: SearchResult; where: string }) {
  const f = r.facts;
  if (!f.count) return null;
  return (
    <ul className="facts" aria-label={`Rental facts for ${where}`}>
      <li><b>{f.count}</b>{f.count === 1 ? 'listing live now' : 'listings live now'}</li>
      <li><b>{money(f.min_cents, f.currency ?? 'CAD')}</b>{f.for_sale ? 'lowest price' : 'lowest price a day'}</li>
      <li><b>{money(f.median_cents, f.currency ?? 'CAD')}</b>{f.for_sale ? 'typical price' : 'typical price a day'}</li>
      <li><b>{f.listers}</b>{f.listers === 1 ? 'lister nearby' : 'listers nearby'}</li>
      {f.weekly_count > 0 ? <li><b>{f.weekly_count}</b>with a weekly price</li> : null}
    </ul>
  );
}

export async function Browse({ base, boot, q, r, fixed = {}, empty, title, shopCount = 0, carCount = 0, stockCount = 0, boookCount = 0, shopsOnly = false, shops, wanted }: { base: string; boot: Boot; q: BrowseQuery; r: SearchResult; fixed?: { category?: string; place?: string }; empty?: React.ReactNode; title?: string; /** rental shops that fit, for the count line */ shopCount?: number; /** CarmaCars.ca cars that fit */ carCount?: number; /** real items of those shops that fit */ stockCount?: number; /** stays, boats and drivers on Boook.ca that fit */ boookCount?: number; /** a town where members cannot list */ shopsOnly?: boolean; /** the shops themselves, under the listings */ shops?: React.ReactNode; /** show "Tell us what you need" (by default on every empty result) */ wanted?: boolean }) {
  const pages = Math.max(1, Math.ceil(r.facts.count / r.per));
  // with no listing to sort or to price, those fields would do nothing
  const bare = !r.facts.count && !q.price_min && !q.price_max && !q.attrs && !q.sale;
  const unit = dayWord(q.category), Unit = unit === 'night' ? 'Night' : 'Day';
  const own = shopsOnly ? null : <p className="small">Own one? <Link href="/list-your-items">List it and earn</Link>.</p>;
  const promo = r.page === 1 ? await promoted({ category: q.category, place: q.place, q: q.q }, []) : [];
  return (
    <section aria-labelledby="listings-h">
      <h2 id="listings-h">{title ?? 'Listings'}</h2>
      <form className="toolbar" action={base} method="get" role="search">
        <label className="field"><span>Search</span><input type="search" name="q" defaultValue={q.q ?? ''} placeholder="Drill, tent, projector" /></label>
        {!fixed.category ? <label className="field"><span>Category</span><select name="category" defaultValue={q.category ?? ''}><option value="">All categories</option>{boot.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label> : null}
        {!fixed.place ? <label className="field"><span>Pickup area</span><select name="place" defaultValue={q.place ?? ''}><option value="">Anywhere</option>{boot.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label> : null}
        {bare ? null : <>{(r.filters ?? []).map((f) => <label key={f.key} className="field"><span>{f.label}</span><select name={`a_${f.key}`} defaultValue={q.attrs?.[f.key] ?? ''} data-testid={`filter-${f.key}`}><option value="">Any</option>{f.values.map((v) => <option key={v.value} value={v.value}>{v.value === 'yes' ? 'Yes' : v.value === 'no' ? 'No' : v.value} ({v.count})</option>)}</select></label>)}
        <label className="field"><span>{q.sale ? 'Price from' : `${Unit} price from`} ({r.facts.currency ?? 'CAD'})</span><input name="price_min" inputMode="numeric" pattern="[0-9]*" defaultValue={q.price_min ?? ''} size={5} data-testid="price-min" /></label>
        <label className="field"><span>{q.sale ? 'Price to' : `${Unit} price to`}</span><input name="price_max" inputMode="numeric" pattern="[0-9]*" defaultValue={q.price_max ?? ''} size={5} /></label>
        {q.sale ? <input type="hidden" name="sale" value={q.sale} /> : null}
        <label className="field"><span>Sort</span><select name="sort" defaultValue={q.sort}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></>}
        <button className="btn btn--primary">Show</button>
        {bare ? null : <ViewToggle target="results" />}
      </form>
      <p className="muted small" aria-live="polite">{countLine(r.facts.count, shopCount, carCount, stockCount, boookCount)}{pages > 1 ? `, page ${r.page} of ${pages}` : ''}</p>
      {promo.length ? <section aria-label="Sponsored listings" data-testid="promoted"><p className="small muted">Sponsored: listers pay to show these here.</p><ul className="cards">{promo.map((c) => <ListingCard key={c.id} c={c} />)}</ul></section> : null}
      {r.rows.length ? <ul className="cards" id="results" data-testid="results">{r.rows.map((c, i) => <ListingCard key={c.id} c={c} eager={i < 4} />)}</ul>
        : stockCount ? <div className="card center"><p>{q.q ? 'No member has listed this yet. Rental shops have it: see their items below.' : 'No member lists here yet. See the items of rental shops below.'}</p>{own}</div>
        : shopCount ? <div className="card center"><p>{q.q ? 'No member has listed this yet.' : 'No member lists here yet.'} {shopCount === 1 ? 'A rental shop' : `${count(shopCount)} rental shops`} below may have what you need.</p>{own}</div>
        : boookCount ? <div className="card center"><p>No member has listed one yet. See {count(boookCount)} on Boook.ca below.</p>{own}</div>
        : <Empty title={q.q ? `Nothing matches "${q.q}" yet` : 'Nothing here yet'} action={<><Link className="btn btn--primary amber" href="/list-your-items">List the first one</Link>{q.q || q.category || q.place ? <Link className="btn btn--ghost ghost" href="/rent">See every rental</Link> : null}</>}>{empty ?? <p>Try another word, category or area. Listers add new things all the time.</p>}</Empty>}
      {pages > 1 ? (
        <nav className="pager" aria-label="Pages">
          {r.page > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={href(base, q, { page: r.page - 1 }, fixed)} rel="prev">Previous page</Link> : null}
          {r.page < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={href(base, q, { page: r.page + 1 }, fixed)} rel="next">Next page</Link> : null}
        </nav>
      ) : null}
      {shops}
      {wanted ?? (!r.rows.length && !q.sale) ? <WantedForm boot={boot} start={{ title: q.q, category: q.category, place: q.place }} /> : null}
    </section>
  );
}

import { count } from '@/lib/format';
import type { FeedFilter, FilterOption } from './filters';
import { DISTANCES, type FeedQuery } from './query';

// The filters of the feed in one panel: a sheet on a phone, a wide box under the line on a computer. Plain form fields, so it
// works without JavaScript; the address holds every choice. The list comes from features/feed/filters.ts.
const SHOWN = 8;
type Band = { label: string; min: number; max: number | null; count: number | null; on: boolean };
interface Props { q: FeedQuery; filters: FeedFilter[]; bands: Band[]; /** the category can be changed here */ categories?: Array<{ id: string; name: string; n: number }>; today: string; distance: boolean; /** members' listings are among these, the only ones with a calendar */ dates: boolean; on: number; /** each price choice as an address */ bandHref: (b: Band) => string }

function Choice({ f, o }: { f: FeedFilter; o: FilterOption }) {
  return <label className="ff-o"><input type={f.kind === 'one' ? 'radio' : 'checkbox'} name={`a_${f.key}`} value={o.value} defaultChecked={o.on} data-testid={`filter-${f.key}`} /><span>{o.label} <small>{count(o.count)}</small></span></label>;
}
export function FilterPanel({ q, filters, bands, categories, today, distance, dates, on, bandHref }: Props) {
  return (
    <details className="ff" data-on={on > 0 || undefined}><summary data-testid="filters-open"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h14M6 10h8M8.5 14h3" /></svg>Filters{on ? <span className="ff-n">{on}<span className="sr-only"> on</span></span> : null}</summary>
      <div className="ff-panel" data-testid="filters-panel">
        <div className="ff-head"><h2>Filters</h2><button type="button" className="btn btn--ghost btn--sm ghost sm" data-close>Close</button></div>
        <div className="ff-body" key={JSON.stringify(q)}>{/* a new choice draws the fields again: a ticked box left from the last one would be lost or sent twice */}
          {categories?.length ? <div className="ff-g">{/* the filters below belong to this category: query.ts drops them when another one is chosen */}{q.category ? <input type="hidden" name="was" value={q.category} /> : null}<label className="field"><span className="ff-t">Category</span><select name="category" defaultValue={q.category ?? ''}><option value="">Everything</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.n ? ` (${count(c.n)})` : ''}</option>)}</select></label></div> : null}
          {dates ? <fieldset className="ff-g"><legend className="ff-t">Your days</legend><div className="grid2">
            <label className="field"><span>First day</span><input type="date" name="start" min={today} defaultValue={q.start ?? ''} /></label><label className="field"><span>Last day</span><input type="date" name="end" min={today} defaultValue={q.end ?? ''} /></label></div>
            <p className="muted small">People who list on Ajar keep a calendar, so the available ones come first. For the rest, send your dates.</p></fieldset> : null}
          <fieldset className="ff-g"><legend className="ff-t">Price a day</legend>
            {bands.length ? <ul className="ff-bands">{bands.map((b) => <li key={b.label}><a href={bandHref(b)} rel="nofollow" aria-current={b.on ? 'true' : undefined}>{b.label}{b.count !== null ? <small> {count(b.count)}</small> : null}</a></li>)}</ul> : null}
            <div className="grid2"><label className="field"><span>From ($)</span><input name="price_min" inputMode="numeric" pattern="[0-9]*" maxLength={6} defaultValue={q.min ?? ''} data-testid="price-min" /></label>
              <label className="field"><span>To ($)</span><input name="price_max" inputMode="numeric" pattern="[0-9]*" maxLength={6} defaultValue={q.max ?? ''} /></label></div></fieldset>
          {distance ? <div className="ff-g"><label className="field"><span className="ff-t">Distance</span><select name="km" defaultValue={q.km ?? ''}><option value="">Any distance</option>{DISTANCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></div> : null}
          {filters.map((f) => {
            const first = f.options.filter((o, i) => i < SHOWN || o.on), more = f.options.filter((o) => !first.includes(o));
            return <fieldset key={f.key} className="ff-g" data-filter={f.key}><legend className="ff-t">{f.label}</legend><div className="ff-os">
              {f.kind === 'one' ? <label className="ff-o"><input type="radio" name={`a_${f.key}`} value="" defaultChecked={!f.options.some((o) => o.on)} /><span>Any</span></label> : null}
              {first.map((o) => <Choice key={o.value} f={f} o={o} />)}</div>
              {more.length ? <details className="ff-more"><summary>{count(more.length)} more</summary><div className="ff-os">{more.map((o) => <Choice key={o.value} f={f} o={o} />)}</div></details> : null}</fieldset>;
          })}
        </div>
        <div className="ff-foot"><button className="btn btn--primary">Show results</button></div>
      </div></details>
  );
}

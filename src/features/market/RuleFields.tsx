// The fields of a price rule (YP-26), for a lister's pricing page and the team's. The database checks every value.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const KIND_WORDS: Record<string, string> = { season: 'Dates', weekday: 'Days of the week', lead: 'Booking lead time' };
export interface Rule { id: string; name: string; kind: string; start_date: string | null; end_date: string | null; weekdays: number[] | null; lead_min_days: number | null; lead_max_days: number | null; percent: number; category: string | null; listing: string | null }
export const ruleWhen = (r: Rule) => (r.kind === 'season' ? `${r.start_date} to ${r.end_date}` : r.kind === 'weekday' ? (r.weekdays ?? []).map((d) => DAYS[d]).join(', ') : `booked ${r.lead_min_days} to ${r.lead_max_days} days ahead`);
export const ruleSays = (r: Rule) => `${r.percent > 0 ? '+' : ''}${r.percent}% · ${ruleWhen(r)}${r.listing ? ` · ${r.listing}` : r.category ? ` · ${r.category}` : ' · every category'}`;
export function RuleFields({ categories, listings }: { categories: Array<{ id: string; name: string }>; listings?: Array<{ id: string; title: string }> }) {
  return (<>
    <label className="field"><span>Name</span><input name="name" maxLength={60} required placeholder="Summer weekends" /></label>
    <label className="field"><span>Kind</span><select name="kind" required defaultValue="season">{Object.entries(KIND_WORDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    <label className="field"><span>Change in percent (a minus is a discount)</span><input name="percent" inputMode="numeric" required placeholder="15" /></label>
    {listings ? <label className="field"><span>Listing</span><select name="listing_id" defaultValue=""><option value="">All my listings (or a category below)</option>{listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></label> : null}
    <label className="field"><span>Category</span><select name="category_id" defaultValue=""><option value="">Every category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <fieldset className="card"><legend>For Dates: first and last day</legend><div className="row"><label className="field"><span>From</span><input type="date" name="start_date" /></label><label className="field"><span>To</span><input type="date" name="end_date" /></label></div></fieldset>
    <fieldset className="card"><legend>For Days of the week</legend><div className="row">{DAYS.map((d, i) => <label key={d} className="check"><input type="checkbox" name="weekdays" value={String(i)} /> {d}</label>)}</div></fieldset>
    <fieldset className="card"><legend>For Booking lead time: days between booking and the rental day</legend><div className="row"><label className="field"><span>From</span><input name="lead_min_days" inputMode="numeric" placeholder="0" /></label><label className="field"><span>To</span><input name="lead_max_days" inputMode="numeric" placeholder="2" /></label></div></fieldset>
  </>);
}

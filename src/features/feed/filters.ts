import { CONDITIONS } from '../../lib/format.ts';
import type { FeedAsk, FeedSource } from './types.ts';

// The filters of the feed (REQ-126): a plain list of {key, label, kind, options with counts}, made from what the items near the
// visitor really say (app.api_feed with `facets`). A filter nobody can use is not in the list, and a count is what the choice
// would leave with everything else chosen. Pure: the website, the app and the tests use it. The counts are the only thing that
// knows where they come from, so the kit's filter part can take the same list.
export interface CubeRow { /** where the items come from; never shown */ s: FeedSource; c: string; /** the price band, from this many dollars a day; null when no price is published */ b: number | null; /** what they say, "key:value" */ f: string[]; n: number }
export interface FacetRead { cube: CubeRow[]; /** names of the questions a category asks its listers */ labels: Record<string, string>; total: number }
export const NO_FACETS: FacetRead = { cube: [], labels: {}, total: 0 };
export interface FilterOption { value: string; label: string; count: number; on: boolean }
export interface FeedFilter { key: string; label: string; /** many: any of the ticked ones; one: a single choice; all: every ticked one */ kind: 'many' | 'one' | 'all'; options: FilterOption[] }
export type Chosen = Record<string, string>;

type Spec = [key: string, label: string, kind?: FeedFilter['kind']];
const FIRST: Spec[] = [['kind', 'Kind'], ['class', 'Class'], ['make', 'Make'], ['body', 'Body'], ['seats', 'Seats', 'one'], ['fuel', 'Fuel'], ['bedrooms', 'Bedrooms', 'one'], ['guests', 'Guests', 'one'], ['people', 'Sleeps', 'one'], ['tent', 'Tent size'], ['power', 'Power'], ['length', 'Length', 'one'], ['captain', 'Captain']];
const LAST: Spec[] = [['has', 'Show only', 'all'], ['who', 'Rented out by'], ['cond', 'Condition'], ['stars', 'Rating', 'one']];
const EVERYWHERE = new Set(LAST.map(([k]) => k));
/** A filter that means the same in every category; the others go when the category changes. */
export const keptAcross = (a: Chosen | undefined): Chosen | undefined => { const k = Object.entries(a ?? {}).filter(([key]) => EVERYWHERE.has(key)); return k.length ? Object.fromEntries(k) : undefined; };
const HAS: Record<string, string> = { photo: 'Photos of the exact item', price: 'Price shown', delivery: 'Delivery', instant: 'Instant booking' };
const WHO: Record<string, string> = { person: 'People', shop: 'Shops and businesses' };
const STARS = [3, 4, 4.5];
export const PRICE_BANDS: Array<[number, number | null, string]> = [[0, 25, 'Under $25'], [25, 50, '$25 to $50'], [50, 100, '$50 to $100'], [100, 250, '$100 to $250'], [250, null, '$250 and up']];

const vals = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);
const least = (v: string): number | null => { const m = /^(\d{1,6}(?:\.\d)?)\+$/.exec(v); return m ? Number(m[1]) : null; };
const numbers = (r: CubeRow, key: string) => r.f.filter((x) => x.startsWith(`${key}:`)).map((x) => Number(x.slice(key.length + 1))).filter(Number.isFinite);
const says = (r: CubeRow, key: string, v: string) => (key === 'who' && r.s === 'shop' ? v === 'shop' : key === 'has' && v === 'price' ? r.b !== null : r.f.includes(`${key}:${v}`));
/** Does this group of items pass what was chosen, leaving out one filter? The same rules as the database. */
export function passes(r: CubeRow, chosen: Chosen, but?: string): boolean {
  return Object.entries(chosen).every(([key, v]) => {
    if (key === but) return true;
    const n = least(v), list = vals(v);
    return key === 'has' ? list.every((x) => says(r, key, x)) : n !== null ? numbers(r, key).some((x) => x >= n) : list.some((x) => says(r, key, x));
  });
}
const sum = (rows: CubeRow[]) => rows.reduce((s, r) => s + r.n, 0);
// only a map's own words: an address can ask for "constructor" too
const own = (m: Record<string, string>, k: string): string | undefined => (Object.hasOwn(m, k) ? m[k] : undefined);
export function wordOf(key: string, v: string): string {
  const n = least(v);
  if (n !== null) return key === 'stars' ? `${n} of 5 or more` : key === 'length' ? `${n} ft or longer` : `${n} or more`;
  if (key === 'has') return own(HAS, v) ?? v;
  if (key === 'who') return own(WHO, v) ?? v;
  if (key === 'cond') return own(CONDITIONS, v) ?? v;
  if (key === 'captain') return 'With a captain';
  return v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v;
}
const labelOf = (key: string, labels: Record<string, string>) => [...FIRST, ...LAST].find(([k]) => k === key)?.[1] ?? own(labels, key) ?? null;

export function filtersOf({ cube, labels }: FacetRead, chosen: Chosen = {}, /** one category is chosen, so its own filters make sense */ inCategory = true): FeedFilter[] {
  const extra: Spec[] = Object.entries(labels).filter(([k]) => !FIRST.some(([f]) => f === k)).map(([k, l]) => [k, l]);
  const out: FeedFilter[] = [];
  for (const [key, label, want] of [...(inCategory ? [...FIRST, ...extra] : []), ...LAST]) {
    const rows = cube.filter((r) => passes(r, chosen, key === 'has' ? undefined : key)), now = vals(chosen[key] ?? ''), nums = [...new Set(rows.flatMap((r) => numbers(r, key)))].sort((a, b) => a - b);
    const all = rows.flatMap((r) => (key === 'who' && r.s === 'shop' ? ['who:shop'] : r.f)).filter((x) => x.startsWith(`${key}:`)).map((x) => x.slice(key.length + 1));
    // answers that are all numbers are asked as "at least"
    const asNumber = want === 'one' || (!!labels[key] && nums.length > 1 && all.every((x) => /^\d+(\.\d+)?$/.test(x)));
    let options: FilterOption[];
    if (asNumber) {
      const steps = key === 'stars' ? STARS.filter((s) => nums.some((x) => x >= s)) : nums.length > 8 ? [...new Set(Array.from({ length: 8 }, (_, i) => nums[Math.floor((i * nums.length) / 8)]!))] : nums;
      const values = [...new Set([...steps.map((s) => `${s}+`), ...now.filter((v) => least(v) !== null)])];
      options = values.map((v) => ({ value: v, label: wordOf(key, v), on: now.includes(v), count: sum(rows.filter((r) => numbers(r, key).some((x) => x >= least(v)!))) }));
    } else {
      const values = key === 'has' ? Object.keys(HAS) : [...new Set([...all, ...now])];
      options = values.map((v) => ({ value: v, label: wordOf(key, v), on: now.includes(v), count: sum(rows.filter((r) => says(r, key, v))) }));
      if (key === 'tent') options.sort((a, b) => parseInt(a.value) - parseInt(b.value) || a.value.length - b.value.length); else if (key !== 'has') options.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    }
    options = options.filter((o) => o.on || (o.count > 0 && !o.value.includes(',')));
    // one choice that everything already passes is no choice
    if (!options.length || (options.length === 1 && !options[0]!.on && options[0]!.count >= sum(rows))) continue;
    out.push({ key, label, kind: asNumber ? 'one' : want ?? 'many', options });
  }
  return out;
}
/** The price choices with their counts; the counts go when a price is typed, because they would then count only that price. */
export function priceBands({ cube }: FacetRead, chosen: Chosen = {}, min?: number, max?: number): Array<{ label: string; min: number; max: number | null; count: number | null; on: boolean }> {
  const typed = min !== undefined || max !== undefined, rows = cube.filter((r) => r.b !== null && passes(r, chosen));
  return PRICE_BANDS.map(([from, to, label]) => ({ label, min: from, max: to, count: typed ? null : sum(rows.filter((r) => r.b === from)), on: typed && (min ?? 0) === from && (max ?? null) === to })).filter((x) => x.count !== 0);
}
/** How many members' listings answer: with days chosen those are the ones known to be free. */
export const freeOf = ({ cube }: FacetRead, chosen: Chosen = {}): number => sum(cube.filter((r) => r.s === 'listing' && passes(r, chosen)));

/** What is on, one chip each, with the choice that is left after taking it off. */
export function chipsOf(chosen: Chosen = {}, labels: Record<string, string> = {}): Array<{ label: string; left: Chosen | undefined }> {
  return Object.entries(chosen).flatMap(([key, v]) => vals(v).map((x) => {
    const rest = vals(v).filter((y) => y !== x), left = { ...chosen };
    if (rest.length) left[key] = rest.join(','); else delete left[key];
    const name = labelOf(key, labels), word = wordOf(key, x);
    return { label: name && (least(x) !== null || x === 'yes' || x === 'no') && key !== 'captain' ? `${name}: ${word.toLowerCase()}` : word, left: Object.keys(left).length ? left : undefined };
  }));
}

/** The cards in an order where two of a kind do not stand side by side while something else is on the page. The first `keep` stay. */
export function mixed<T extends { src: string; category_id: string; kind?: string | null; tag?: string | null }>(rows: T[], keep = 0): T[] {
  const kindOf = (r: T) => (r.src === 'car' ? 'car' : `${r.category_id}:${r.kind ?? r.tag ?? ''}`), out = rows.slice(0, keep), left = rows.slice(keep);
  while (left.length) { const last = out.at(-1), i = last ? left.findIndex((r) => kindOf(r) !== kindOf(last)) : 0; out.push(...left.splice(Math.max(i, 0), 1)); }
  return out;
}
export const facetAsk = (a: FeedAsk): Record<string, unknown> => { const { page: _p, per: _n, sort: _s, ...rest } = a; void _p; void _n; void _s; return { ...rest, facets: true }; };

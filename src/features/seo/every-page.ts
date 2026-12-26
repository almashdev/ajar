// Every page of the grid as sitemap files worked out from their number (kit seo/page-files, almash REQ-134). Nothing is stored:
// one short read gives the lists (app.api_seo_lists), the parts below say how many pages each family has and what its n-th
// address is. The limits are the pages' own (gate.ts), so an address in a file always answers. The strongest families come first,
// and in each family the popular items and the largest places.
import { crossed, type PagePart } from '@almash/kit/src/seo/page-files.ts';
import { inPool, termApplies } from './gate.ts';
import { earnPath, itemPath, LEND_ANGLES, lendPath, rentVsBuyPath, vsPath } from './grammar.ts';
import type { Term } from './estimate.ts';

/** [slug, category, rank in its category, a book, has a new price, seasons] */
export type ListItem = [slug: string, category: string, rank: number | null, book: boolean, priced: boolean, seasons: string[]];
export interface Lists { vs_pool: number; lend_pool: number; items: ListItem[]; estimates: string[]; terms: Array<Pick<Term, 'kind' | 'slug' | 'categories'>>; letters: Array<[category: string, letter: string]>; countries: string[]; places: string[] }

/** The k-th pair of n things as [i, j], i < j: the first two, then each next one with all before it. */
export function pairAt(k: number): [number, number] {
  let j = Math.floor((1 + Math.sqrt(1 + 8 * k)) / 2);
  while ((j * (j - 1)) / 2 > k) j--;
  while (((j + 1) * j) / 2 <= k) j++;
  return [k - (j * (j - 1)) / 2, j];
}
export function gridParts(l: Lists): PagePart[] {
  const priced = new Set(l.estimates), pooled = (x: ListItem) => inPool(x[2], l.vs_pool);
  const uses = (items: ListItem[]) => items.flatMap((x) => l.terms.filter((t) => termApplies(t, x[1], x[5])).map((t) => [x[0], t.slug] as const));
  const near = l.items.filter(pooled), earn = l.items.filter((x) => priced.has(x[1])), earnNear = earn.filter(pooled);
  const lend = l.items.filter((x) => priced.has(x[1]) && !x[3] && inPool(x[2], l.lend_pool)), lendNear = lend.filter(pooled);
  const buy = earn.filter((x) => x[4]), use = uses(l.items), useNear = uses(near), A = LEND_ANGLES.length;
  // the comparisons: each category's pool, its best-ranked first
  const pools = new Map<string, ListItem[]>();
  for (const x of near) if (!x[3]) pools.set(x[1], [...(pools.get(x[1]) ?? []), x]);
  let pairs = 0;
  const runs = [...pools.values()].map((r) => { r.sort((a, b) => a[2]! - b[2]!); const from = pairs; pairs += (r.length * (r.length - 1)) / 2; return { from, r }; });
  const vs = (k: number, place?: string) => { const run = runs.findLast((x) => x.from <= k && x.r.length > 1)!, [i, j] = pairAt(k - run.from); return vsPath(run.r[i]![0], run.r[j]![0], place); };
  const list = (name: string, count: number, url: (i: number) => string): PagePart => ({ name, count, url });
  const places = { count: l.places.length }, at = (p: number) => l.places[p]!;
  return [
    list('items', l.items.length, (i) => itemPath(l.items[i]![0])),
    list('where', l.countries.length + l.places.length, (i) => `/where/${l.countries[i] ?? at(i - l.countries.length)}`),
    list('uses', use.length, (i) => itemPath(use[i]![0], { kind: 'term', term: use[i]![1] })),
    list('rent-or-buy', buy.length, (i) => rentVsBuyPath(buy[i]![0])),
    list('earn', earn.length, (i) => earnPath(earn[i]![0])),
    list('lend', lend.length * A, (i) => lendPath(lend[Math.floor(i / A)]![0], LEND_ANGLES[i % A]!)),
    list('catalogue', l.letters.length, (i) => `/catalogue/${l.letters[i]!.join('/')}`),
    list('compare', pairs, (i) => vs(i)),
    crossed('items-near', places, { count: near.length }, (p, i) => itemPath(near[i]![0], { kind: 'place', place: at(p) })),
    crossed('earn-near', places, { count: earnNear.length }, (p, i) => earnPath(earnNear[i]![0], at(p))),
    crossed('lend-near', places, { count: lendNear.length * A }, (p, i) => lendPath(lendNear[Math.floor(i / A)]![0], LEND_ANGLES[i % A]!, at(p))),
    crossed('uses-near', places, { count: useNear.length }, (p, i) => itemPath(useNear[i]![0], { kind: 'termplace', term: useNear[i]![1], place: at(p) })),
    crossed('compare-near', places, { count: pairs }, (p, i) => vs(i, at(p)))
  ].filter((p) => p.count > 0);
}

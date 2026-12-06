// Which programmatic pages may be indexed. A page is indexable only when it holds content a visitor cannot get from a
// sibling page: real facts, or real listings in range. Everything else answers 200 for people with noindex, follow,
// no canonical, and stays out of every sitemap and out of the body of every indexed page.
import type { Term } from './estimate.ts';
export interface Decision { index: boolean; reason: string }
const yes: Decision = { index: true, reason: 'passes' };
const no = (reason: string): Decision => ({ index: false, reason });

export interface ItemCtx { factCount: number; minFacts: number; popular: boolean; categoryLive: number; minListings: number }
export const itemIndexable = (c: ItemCtx): Decision => (c.factCount >= c.minFacts ? yes : no('too few facts'));
export function itemInPlace(c: ItemCtx & { placeOpen: boolean; placeLive: number }): Decision {
  if (!c.placeOpen) return no('coming soon');
  const base = itemIndexable(c);
  if (!base.index) return base;
  return c.placeLive >= c.minListings ? yes : no('too few live listings in range');
}
/** A rental length, occasion, audience or season. It must apply to the item and the category must have real listings. */
export function itemForTerm(c: ItemCtx & { term: Term; category: string; itemSeasons: readonly string[] }): Decision {
  if (c.term.kind === 'duration') return no('rental length is a table, not a page');
  const base = itemIndexable(c);
  if (!base.index) return base;
  if (!c.popular) return no('not a popular item');
  if (c.term.categories && !c.term.categories.includes(c.category)) return no('term does not apply to the category');
  if (c.term.kind === 'season' && !c.itemSeasons.includes(c.term.slug)) return no('not a season for this item');
  return c.categoryLive >= c.minListings ? yes : no('too few live listings in the category');
}
export const vsIndexable = (a: ItemCtx, b: ItemCtx, sameCategory: boolean): Decision =>
  !sameCategory ? no('different categories') : !a.popular || !b.popular ? no('not both popular') : !itemIndexable(a).index || !itemIndexable(b).index ? no('too few facts') : yes;
/** Item against item in a place: the pair passes, the place is open and indexable, and has enough live listings of the category in range. */
export const vsInPlace = (base: Decision, c: { placeOpen: boolean; placeLive: number; minListings: number }): Decision =>
  !base.index ? base : !c.placeOpen ? no('coming soon') : c.placeLive >= c.minListings ? yes : no('too few live listings in range');
/** Is the item in its category's comparison pool (the best-ranked items only; owner ceiling, setting seo_vs_pool)? */
export const inVsPool = (rank: number | null, pool: number): boolean => rank !== null && rank <= pool;
/** Does a term apply to an item's category (and, for seasons, to the item)? Used to link only to pages that exist. */
export const termApplies = (t: Term, category: string, itemSeasons: readonly string[]): boolean =>
  (!t.categories || t.categories.includes(category)) && (t.kind !== 'season' || itemSeasons.includes(t.slug));
/** /lend pages: the item has facts, sits in its category's supply pool (setting seo_lend_pool); in a place the place must be open, indexable and show real listings in range. */
export const lendIndexable = (c: ItemCtx & { rank: number | null; pool: number; place?: { open: boolean; live: number } }): Decision =>
  !inVsPool(c.rank, c.pool) ? no('outside the supply pool') : !c.popular ? no('not a popular item') : c.place ? itemInPlace({ ...c, placeOpen: c.place.open, placeLive: c.place.live }) : itemIndexable(c);

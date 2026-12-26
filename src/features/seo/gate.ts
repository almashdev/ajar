// The limits of the grid: which addresses are a page at all. Every page that answers is offered to search and stands in one
// sitemap file (almash REQ-134; the owner: "offering every single page"), so the page and src/features/seo/every-page.ts ask here.
import type { Term } from './estimate.ts';

/** Is the item in a pool of its category, the best-ranked items only (settings seo_vs_pool and seo_lend_pool)? The pools keep Ajar
 *  under the owner's 5 billion pages: an item outside the first has no page in a place and no comparison, only its own pages. */
export const inPool = (rank: number | null, pool: number): boolean => rank !== null && rank <= pool;
/** Does a term fit an item: its category and, for a season, the item itself? One that does not has no page: it goes to the item. */
export const termApplies = (t: Pick<Term, 'kind' | 'slug' | 'categories'>, category: string, itemSeasons: readonly string[]): boolean =>
  t.kind !== 'duration' && (!t.categories || t.categories.includes(category)) && (t.kind !== 'season' || itemSeasons.includes(t.slug));

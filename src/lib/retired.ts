import path from 'node:path';
import { loadWorldPlaces } from '@almash/kit/world-places';
import { retiredPlaces } from '@almash/kit/src/seo/removed-pages.ts';
import { onePerTown, placeNames } from '@almash/kit/src/seo/place-titles.ts';

// REQ-027 (kit removed-pages, REQ-101): the places Ajar serves are every country and region, Canadian cities and Canadian
// neighbourhoods with a census population (db 0102 app.seo_geo_places). Any other place (a foreign city or neighbourhood,
// a Canadian neighbourhood with no population) answers one permanent redirect to its nearest served place.
export const isServed = (p: { feature: string; country: string; population: number | null }) =>
  p.feature === 'country' || p.feature === 'region' || (p.country === 'CA' && (p.feature === 'city' || (p.feature === 'neighbourhood' && p.population !== null)));
interface Set { retired: (slug: string) => string | null; twins: Map<string, string>; names: Map<string, string[]> }
// once for the process: the pages and the routes are two bundles, each with its own copy of this file (the list filled the memory on Dec 31)
const held = globalThis as { [k: symbol]: Set | undefined };
const KEY = Symbol.for('ajar.retired');
function load(): Set {
  const all = loadWorldPlaces(path.join(process.cwd(), 'node_modules', '@almash', 'kit', 'data', 'world-places')).all();
  const { places, twins } = onePerTown(all.filter(isServed));
  return { retired: retiredPlaces(all, isServed), twins, names: placeNames(places) };
}
const world = () => (held[KEY] ??= load());
/** Where a place slug moves to: a retired place to its nearest served one, a town listed twice to its larger entry. Null when the
 *  slug stands (or nobody knows it). Loaded on first use. */
export function retiredSlug(slug: string): string | null {
  const w = world(), near = w.retired(slug) ?? slug, to = w.twins.get(near) ?? near;
  return to === slug ? null : to;
}
/** Is this the slug of a place with pages of its own? */
export const isPlace = (slug: string): boolean => world().names.has(slug);
/** What a page may call a place, the fullest first ("Windsor, Nova Scotia"): no two places share a name (almash REQ-134). */
export const namesOf = (p: { slug: string; name: string }): string[] => world().names.get(p.slug) ?? [p.name];

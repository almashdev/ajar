import path from 'node:path';
import { loadWorldPlaces } from '@almash/kit/world-places';
import { retiredPlaces } from '@almash/kit/src/seo/removed-pages.ts';

// REQ-027 (kit removed-pages, REQ-101): the places Ajar serves are every country and region, Canadian cities and Canadian
// neighbourhoods with a census population (db 0102 app.seo_geo_places). Any other place (a foreign city or neighbourhood,
// a Canadian neighbourhood with no population) answers one permanent redirect to its nearest served place.
export const isServed = (p: { feature: string; country: string; population: number | null }) =>
  p.feature === 'country' || p.feature === 'region' || (p.country === 'CA' && (p.feature === 'city' || (p.feature === 'neighbourhood' && p.population !== null)));
let retired: ((slug: string) => string | null) | null = null;
const lookup = () => (retired ??= retiredPlaces(loadWorldPlaces(path.join(process.cwd(), 'node_modules', '@almash', 'kit', 'data', 'world-places')).all(), isServed));
/** The nearest served place of a retired place slug, or null. Loaded on first use. */
export const retiredSlug = (slug: string): string | null => lookup()(slug);

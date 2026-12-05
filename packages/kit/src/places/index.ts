import { ROWS, SOURCE } from './data.ts';
import { GEO_FACTS } from './facts.ts';
import type { GeoFacts, Place, Tier } from './types.ts';

export type { CsdType, GeoFacts, Place, Tier } from './types.ts';
export { SOURCE } from './data.ts';
export { FACTS_SOURCE } from './facts.ts';

export type Near = { place: Place; km: number };
export type NearOptions = { radiusKm?: number; limit?: number; tier?: Tier };

const R_KM = 6371.0088;
function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Build a place set, optionally with population and coordinates from a source the caller can name. Unknown slugs throw. */
export function createPlaces(facts: Readonly<Record<string, GeoFacts>> = {}) {
  const all: Place[] = ROWS.map(([slug, name, tier, parent, area, csdType, officialName]) => {
    const f = facts[slug];
    const lat = f && finite(f.lat) && finite(f.lng) ? f.lat : null;
    const lng = f && finite(f.lat) && finite(f.lng) ? f.lng : null;
    return { slug, name, officialName, tier, parent, area, csdType, population: f && finite(f.population) ? f.population : null, lat, lng };
  });
  const index = new Map(all.map((p) => [p.slug, p]));
  for (const slug of Object.keys(facts)) if (!index.has(slug)) throw new Error(`places: unknown slug ${slug}`);
  const kids = new Map<string, Place[]>();
  for (const p of all) if (p.parent) (kids.get(p.parent) ?? kids.set(p.parent, []).get(p.parent)!).push(p);

  return {
    all: (): readonly Place[] => all,
    bySlug: (slug: string): Place | null => index.get(slug) ?? null,
    byTier: (tier: Tier): Place[] => all.filter((p) => p.tier === tier),
    /** Lower-tier municipalities of an upper-tier one, in slug order. Empty for single and lower tier. */
    children: (slug: string): readonly Place[] => kids.get(slug) ?? [],
    /** The upper-tier municipality of a lower-tier one; null otherwise. */
    parent: (slug: string): Place | null => {
      const p = index.get(slug);
      return p?.parent ? (index.get(p.parent) ?? null) : null;
    },
    /** Places with coordinates within radiusKm (default 50) of a point, nearest first. Places without coordinates are never returned. */
    near: (lat: number, lng: number, opts: NearOptions = {}): Near[] => {
      if (!finite(lat) || !finite(lng)) return [];
      const { radiusKm = 50, limit = 10, tier } = opts;
      const out: Near[] = [];
      for (const place of all) {
        if (place.lat === null || place.lng === null || (tier && place.tier !== tier)) continue;
        const km = haversineKm(lat, lng, place.lat, place.lng);
        if (km <= radiusKm) out.push({ place, km });
      }
      return out.sort((a, b) => a.km - b.km || (a.place.slug < b.place.slug ? -1 : 1)).slice(0, Math.max(0, limit));
    },
    /** True when a page for this place has the facts a quality gate needs (2021 population and coordinates). Otherwise keep it noindex. */
    hasFacts: (slug: string): boolean => {
      const p = index.get(slug);
      return !!p && p.population !== null && p.lat !== null && p.lng !== null;
    },
  };
}

export type PlaceSet = ReturnType<typeof createPlaces>;

/** The default set: all 444 places with the facts of facts.ts (2021 census population and a position, from named sources); upper tier and a few shared names stay null. */
export const places: PlaceSet = createPlaces(GEO_FACTS);
/** The bare set with no facts, for tests and for a business that supplies its own. */
export const bareFacts = (): PlaceSet => createPlaces();
export const PLACE_COUNT = ROWS.length;
export const PLACES_SOURCE_URL = SOURCE.page;

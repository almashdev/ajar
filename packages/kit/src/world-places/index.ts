import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** One row of the world place set. Same columns as Ajar's app.geo_place, so a loader writes them straight in. */
export type WorldPlace = {
  slug: string;
  country: string;      // ISO 3166-1 alpha-2, upper case
  admin1: string;       // region code as GeoNames gives it ('' for a country)
  feature: 'country' | 'region' | 'city' | 'neighbourhood';
  name: string;
  lat: number | null;
  lng: number | null;
  population: number | null;
  geonameId: number;
};

export const COLUMNS = ['slug', 'country', 'admin1', 'feature', 'name', 'lat', 'lng', 'population', 'geoname_id'] as const;
export const FILES = ['countries', 'regions', 'cities', 'neighbourhoods'] as const;
export type WorldFile = (typeof FILES)[number];

/** Lower case ASCII words joined by one hyphen. The only slug rule in the set. */
export function slugPart(text: string): string {
  return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Slug as country-region-name; the country row is just its name. Callers add '-' + geonameId when a slug repeats (see assignSlugs). */
export function baseSlug(feature: WorldPlace['feature'], countryName: string, regionName: string, name: string): string {
  if (feature === 'country') return slugPart(name);
  if (feature === 'region') return [slugPart(countryName), slugPart(name)].filter(Boolean).join('-');
  return [slugPart(countryName), slugPart(regionName), slugPart(name)].filter(Boolean).join('-');
}

/** In geoname id order the first row keeps the plain slug; a later repeat gets '-<geonameId>'. */
export function assignSlugs<T extends { geonameId: number; base: string }>(rows: T[]): Array<T & { slug: string }> {
  const seen = new Set<string>();
  return [...rows].sort((a, b) => a.geonameId - b.geonameId).map((r) => {
    let slug = r.base;
    if (seen.has(slug)) slug = `${r.base}-${r.geonameId}`;
    seen.add(slug);
    return { ...r, slug };
  });
}

const num = (s: string): number | null => (s === '' ? null : Number(s));

export function parseTsv(text: string): WorldPlace[] {
  const out: WorldPlace[] = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const c = line.split('\t');
    out.push({ slug: c[0]!, country: c[1]!, admin1: c[2]!, feature: c[3] as WorldPlace['feature'], name: c[4]!, lat: num(c[5]!), lng: num(c[6]!), population: num(c[7]!), geonameId: Number(c[8]) });
  }
  return out;
}
export function toTsv(rows: WorldPlace[]): string {
  return rows.map((r) => [r.slug, r.country, r.admin1, r.feature, r.name, r.lat ?? '', r.lng ?? '', r.population ?? '', r.geonameId].join('\t')).join('\n') + '\n';
}

const R_KM = 6371.0088;
function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A set of rows with lookups. Build it from files with loadWorldPlaces, or from rows in a test. */
export function createWorldPlaces(rows: WorldPlace[]) {
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  const byCountry = new Map<string, WorldPlace[]>();
  for (const r of rows) (byCountry.get(r.country) ?? byCountry.set(r.country, []).get(r.country)!).push(r);
  return {
    all: () => rows,
    bySlug: (slug: string) => bySlug.get(slug),
    byFeature: (f: WorldPlace['feature']) => rows.filter((r) => r.feature === f),
    inCountry: (cc: string, f?: WorldPlace['feature']) => (byCountry.get(cc.toUpperCase()) ?? []).filter((r) => !f || r.feature === f),
    inRegion: (cc: string, admin1: string, f?: WorldPlace['feature']) => (byCountry.get(cc.toUpperCase()) ?? []).filter((r) => r.admin1 === admin1 && (!f || r.feature === f)),
    /** The gate for an indexable page: a real position and a population. */
    hasFacts: (slug: string) => { const r = bySlug.get(slug); return !!r && r.lat !== null && r.lng !== null && r.population !== null; },
    near: (lat: number, lng: number, o: { radiusKm?: number; limit?: number; feature?: WorldPlace['feature'] } = {}) =>
      rows.filter((r) => r.lat !== null && r.lng !== null && (!o.feature || r.feature === o.feature))
        .map((r) => ({ place: r, km: km(lat, lng, r.lat!, r.lng!) }))
        .filter((x) => x.km <= (o.radiusKm ?? 25)).sort((a, b) => a.km - b.km).slice(0, o.limit ?? 10),
  };
}

/** Read the committed data files (packages/kit/data/world-places/<file>.tsv.gz); a file that is missing is skipped. */
export function loadWorldPlaces(dir = path.join(import.meta.dirname, '../../data/world-places'), files: readonly WorldFile[] = FILES) {
  const rows: WorldPlace[] = [];
  for (const f of files) {
    let buf: Buffer;
    try { buf = readFileSync(path.join(dir, `${f}.tsv.gz`)); } catch { continue; }
    for (const r of parseTsv(gunzipSync(buf).toString('utf8'))) rows.push(r);   // a loop: a spread of 170k rows overflows the stack
  }
  return createWorldPlaces(rows);
}

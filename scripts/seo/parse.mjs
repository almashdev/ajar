// Pure parsers for the open datasets the catalogue is loaded from. No network, no database: the importer (import.mjs)
// feeds these files and writes the rows. Each parser takes text and returns rows; a line that is not what the dataset
// documents is skipped, never guessed at.
import { placeSlug } from '../../src/features/seo/grammar.ts';

const lines = (text) => text.split(/\r?\n/).filter((l) => l && !l.startsWith('#'));

/** GeoNames countryInfo.txt: ISO, ISO3, ISO-Numeric, fips, Country, Capital, ... Returns [{ code, name }]. */
export function parseCountries(text) {
  return lines(text).map((l) => l.split('\t')).filter((c) => /^[A-Z]{2}$/.test(c[0] ?? '') && c[4]).map((c) => ({ code: c[0], name: c[4] }));
}
/** GeoNames admin1CodesASCII.txt: "CC.code<TAB>name<TAB>ascii name<TAB>geonameid". Returns Map "CC.code" -> { country, code, name, geonameId }. */
export function parseAdmin1(text) {
  const m = new Map();
  for (const l of lines(text)) {
    const c = l.split('\t'), k = /^([A-Z]{2})\.([A-Z0-9]{1,8})$/.exec(c[0] ?? '');
    if (k && c[1]) m.set(c[0], { country: k[1], code: k[2], name: c[1], geonameId: Number(c[3]) || null });
  }
  return m;
}
/** Canada's own province letters by name; GeoNames numbers them. */
export const CA_LETTERS = { Alberta: 'AB', 'British Columbia': 'BC', Manitoba: 'MB', 'New Brunswick': 'NB', 'Newfoundland and Labrador': 'NL', 'Nova Scotia': 'NS', Ontario: 'ON', 'Prince Edward Island': 'PE', Quebec: 'QC', Saskatchewan: 'SK', Yukon: 'YT', 'Northwest Territories': 'NT', Nunavut: 'NU' };
/** The region code the site uses: letters for Canada, GeoNames' own code elsewhere. */
export const regionCode = (a) => (a.country === 'CA' ? CA_LETTERS[a.name] ?? null : a.code.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6).toUpperCase());

/**
 * GeoNames country file (CC.txt, tab separated, 19 columns): geonameid, name, asciiname, alternatenames, latitude,
 * longitude, feature class, feature code, country code, cc2, admin1, admin2, admin3, admin4, population, ...
 * Populated places only (class P). PPLX is a section of a populated place: a neighbourhood.
 */
export function parsePlaces(text, admin1, { country = 'CA', minPopulation = 0 } = {}) {
  const rows = [];
  for (const l of lines(text)) {
    const c = l.split('\t');
    if (c.length < 15 || c[6] !== 'P' || c[8] !== country) continue;
    const a = admin1.get(`${country}.${c[10]}`), code = a ? regionCode(a) : null;
    const lat = Number(c[4]), lng = Number(c[5]), population = Number(c[14]) || 0;
    if (!code || !Number.isFinite(lat) || !Number.isFinite(lng) || population < minPopulation) continue;
    rows.push({ geonameId: Number(c[0]), name: c[1].trim().slice(0, 160), country, admin1: code, region: a.name, feature: c[7] === 'PPLX' ? 'neighbourhood' : 'city', lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, population: population || null });
  }
  // the first of a repeated name in one region keeps the plain slug (lowest id); later ones get their id
  rows.sort((x, y) => x.geonameId - y.geonameId);
  const seen = new Set();
  for (const r of rows) { const plain = placeSlug(r.country, r.admin1, r.name); const taken = seen.has(plain); r.slug = placeSlug(r.country, r.admin1, r.name, r.geonameId, taken); seen.add(plain); }
  return rows;
}
/** Region rows (every state or province of every country) from admin1CodesASCII. */
export function regionRows(admin1) {
  return [...admin1.values()].map((a) => ({ country: a.country, admin1: regionCode(a), name: a.name, geonameId: a.geonameId })).filter((r) => r.admin1)
    .map((r) => ({ ...r, slug: placeSlug(r.country, r.admin1, '').replace(/-place$/, '') }));
}

/** An Open Library work dump line: "type<TAB>key<TAB>revision<TAB>modified<TAB>json". Returns a catalogue book row or null. */
export function parseWorkLine(line, { authors = new Map(), ratings = new Map(), minRatings = 0 } = {}) {
  const c = line.split('\t');
  if (c[0] !== '/type/work' || c.length < 5) return null;
  let j; try { j = JSON.parse(c[4]); } catch { return null; }
  const olid = /^\/works\/(OL[0-9]+W)$/.exec(c[1] ?? '')?.[1];
  const title = typeof j.title === 'string' ? j.title.trim() : '';
  if (!olid || title.length < 2 || title.length > 200) return null;
  if ((ratings.get(olid) ?? 0) < minRatings) return null;
  const names = (j.authors ?? []).map((a) => authors.get(a?.author?.key ?? a?.key)).filter(Boolean).slice(0, 3);
  const year = /(\d{4})/.exec(String(j.first_publish_date ?? ''))?.[1];
  const subjects = (j.subjects ?? []).filter((s) => typeof s === 'string' && s.length < 60).slice(0, 5);
  const slug = `${title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'book'}-${olid.toLowerCase()}`;
  return { slug, name: title, facts: { ...(names.length ? { author: names.join(', ') } : {}), ...(year ? { first_published: Number(year) } : {}), ...(subjects.length ? { subjects } : {}), open_library_id: olid }, source_url: `https://openlibrary.org/works/${olid}` };
}
/** An Open Library authors dump line: key and name. */
export function parseAuthorLine(line) {
  const c = line.split('\t');
  if (c[0] !== '/type/author') return null;
  try { const j = JSON.parse(c[4]); return typeof j.name === 'string' && j.name ? [c[1], j.name] : null; } catch { return null; }
}
/** An Open Library ratings dump line: work key, edition key, rating, date. Counts ratings per work. */
export const parseRatingLine = (line) => { const m = /^\/works\/(OL[0-9]+W)\t/.exec(line); return m ? m[1] : null; };

/** A Wikidata SPARQL JSON result to catalogue model rows. */
export function parseWikidata(json, category) {
  const out = [];
  for (const b of json?.results?.bindings ?? []) {
    const id = /(Q[0-9]+)$/.exec(b.item?.value ?? '')?.[1], name = b.itemLabel?.value;
    if (!id || !name || /^Q[0-9]+$/.test(name)) continue;
    const brand = b.mfrLabel?.value && !/^Q[0-9]+$/.test(b.mfrLabel.value) ? b.mfrLabel.value : null;
    const year = /^(\d{4})/.exec(b.date?.value ?? '')?.[1];
    const slug = `${name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'model'}-${id.toLowerCase()}`;
    out.push({ slug, category, name: name.slice(0, 200), brand, facts: { ...(year ? { released: Number(year) } : {}), wikidata_id: id }, source_url: `https://www.wikidata.org/wiki/${id}` });
  }
  return out;
}

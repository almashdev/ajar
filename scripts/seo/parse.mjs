// Pure parsers for the open datasets the catalogue is loaded from. No network, no database: the importer (import.mjs)
// feeds these files and writes the rows. Each parser takes text and returns rows; a line that is not what the dataset
// documents is skipped, never guessed at. Places are not parsed here: they come from the shared kit world-places data.

export const PLACE_COLUMNS = ['slug', 'country', 'admin1', 'feature', 'name', 'lat', 'lng', 'population', 'geoname_id'];
const FEATURES = new Set(['country', 'region', 'city', 'neighbourhood']);
/** A kit world-places line (tab separated, no header, the columns of app.geo_place) to a row; null when it is not one. */
export function parsePlaceLine(line) {
  const c = line.split('\t');
  if (c.length < 9 || !/^[a-z0-9][a-z0-9-]{1,119}$/.test(c[0]) || !/^[A-Z]{2}$/.test(c[1]) || !FEATURES.has(c[3]) || !c[4]) return null;
  const num = (v) => (v === '' || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  const lat = num(c[5]), lng = num(c[6]);
  if ((lat !== null && Math.abs(lat) > 90) || (lng !== null && Math.abs(lng) > 180)) return null;
  return { slug: c[0], country: c[1], admin1: c[2] || null, feature: c[3], name: c[4].slice(0, 160), lat, lng, population: num(c[7]), geonameId: num(c[8]) };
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

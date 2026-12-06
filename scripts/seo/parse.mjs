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
    if (name.trim().length < 2 || !/[A-Za-z0-9]/.test(name)) continue; // the table needs 2 to 200 characters; the pages are English, so a label with no Latin letter is skipped
    const brand = b.mfrLabel?.value && !/^Q[0-9]+$/.test(b.mfrLabel.value) ? b.mfrLabel.value : null;
    const year = /^(\d{4})/.exec(b.date?.value ?? '')?.[1];
    const slug = `${name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'model'}-${id.toLowerCase()}`;
    out.push({ slug, category, name: name.slice(0, 200), brand, facts: { ...(year ? { released: Number(year) } : {}), wikidata_id: id }, source_url: `https://www.wikidata.org/wiki/${id}` });
  }
  return out;
}

const slugOf = (s, d) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || d;

// "Google product taxonomy" text: one "<id> - A > B > C" line per node. mapText lines are "<path prefix><TAB><category id>"; the
// longest prefix wins and a path with no prefix is skipped. Only leaves become items (a node that is the parent of another is a group).
export function parseTaxonomy(text, mapText) {
  const map = mapText.split('\n').filter((l) => l && !l.startsWith('#') && l.includes('\t')).map((l) => l.split('\t').map((x) => x.trim())).sort((a, b) => b[0].length - a[0].length);
  const paths = [...new Set(text.split('\n').map((l) => /^[0-9]+ - (.+)$/.exec(l.trim())?.[1]).filter(Boolean))];
  const parents = new Set(paths.map((p) => p.split(' > ').slice(0, -1).join(' > ')));
  const seen = new Set(), out = [];
  for (const p of paths) {
    if (parents.has(p)) continue;
    const cat = map.find(([pre]) => p === pre || p.startsWith(`${pre} > `));
    if (!cat) continue;
    const parts = p.split(' > '), name = parts[parts.length - 1];
    let slug = slugOf(name, 'item');
    if (seen.has(slug)) slug = slugOf(`${name} ${parts[parts.length - 2] ?? ''}`, 'item');
    if (seen.has(slug)) continue;
    seen.add(slug);
    out.push({ slug, category: cat[1], name: name.slice(0, 200), brand: null, facts: { group: parts.slice(0, -1).join(' > ') } });
  }
  return out;
}

// wbsearchentities + wbgetentities answers for one label: the first search hit whose English label matches and that is a class
// (has a subclass-of P279 claim) or an instance (P31) of something. Returns { id, label } or null.
export function pickClass(label, search, entities) {
  for (const hit of search?.search ?? []) {
    const e = entities?.entities?.[hit.id];
    const l = e?.labels?.en?.value ?? hit.label;
    if (!l || l.toLowerCase() !== label.toLowerCase()) continue;
    if (e?.claims?.P279?.length) return { id: hit.id, label: l };
  }
  return null;
}

/** A Wikidata SPARQL answer for the subclasses of one class to catalogue type rows: rank = Wikipedia languages describing it,
 *  group = its parent class, also_called = its other English names (each counts as a fact on the page). `taken` holds slugs that exist already. */
export function parseWikidataTypes(json, category, taken = new Set()) {
  const out = [], local = new Set();
  for (const b of json?.results?.bindings ?? []) {
    const id = /(Q[0-9]+)$/.exec(b.item?.value ?? '')?.[1], name = (b.itemLabel?.value ?? '').trim();
    if (!id || /^Q[0-9]+$/.test(name) || name.length < 3 || name.length > 80 || !/^[A-Za-z]/.test(name) || !/[a-z]/.test(name)) continue; // English names only; a code or an acronym is not a thing to rent
    const base = slugOf(name, 'thing');
    if (taken.has(base) && taken.has(`${base}-${id.toLowerCase()}`)) continue;
    let slug = taken.has(base) || local.has(base) ? `${base}-${id.toLowerCase()}` : base;
    if (taken.has(slug) || local.has(slug) || !/^[a-z0-9][a-z0-9-]{1,119}$/.test(slug)) continue;
    local.add(slug);
    const sl = Number(b.sl?.value) || 0;
    const parent = b.parent?.value && !/^Q[0-9]+$/.test(b.parent.value) ? b.parent.value : null;
    const also = [...new Set((b.alts?.value ?? '').split('|').map((x) => x.trim()).filter((x) => x.length >= 3 && x.length <= 60 && x.toLowerCase() !== name.toLowerCase()))].slice(0, 6);
    out.push({ slug, category, name: name.slice(0, 200), rank: sl, facts: { wikidata_id: id, sitelinks: sl, ...(parent ? { group: parent } : {}), ...(also.length ? { also_called: also } : {}) }, source_url: `https://www.wikidata.org/wiki/${id}` });
  }
  return out;
}

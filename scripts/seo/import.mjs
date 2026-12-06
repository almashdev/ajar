#!/usr/bin/env node
// Loads the open datasets behind the programmatic pages into the database. Runs on the server (it needs the network and
// DATABASE_URL), never in CI. Every command is safe to run again: rows are matched by their dataset id or slug.
//   node --experimental-strip-types --no-warnings scripts/seo/import.mjs world --dir node_modules/@almash/kit/data/world-places [--only canada]
//   node ... import.mjs openlibrary --works ol_dump_works.txt.gz --authors ol_dump_authors.txt.gz --ratings ol_dump_ratings.txt.gz [--min-ratings 5] [--limit 200000]
//   node ... import.mjs wikidata --class Q<id> --category <category id> [--limit 2000] [--file result.json]
//   node ... import.mjs wikidata-types --roots data/seo/wikidata-roots.tsv [--min-sitelinks 3]
//   node ... import.mjs rank
//   node ... import.mjs shopify --file data/seo/shopify-rentable.tsv.gz   (Shopify Product Taxonomy, MIT licence)
//   node ... import.mjs csv --file items.tsv --source "<who>" --license "<licence>" [--source-url <url>]
// Where to get the files, their licences and the sizes are in docs/seo/ajar-seo-pages.md.
import { createReadStream, readFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { parsePlaceLine, parseWorkLine, parseAuthorLine, parseRatingLine, parseWikidata, parseWikidataTypes, parseTaxonomy, pickClass } from './parse.mjs';
import { seedRows } from './gen-seed-sql.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const arg = (k, d) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : d; };
const need = (k) => { const v = arg(k); if (!v) { console.error(`missing --${k}`); process.exit(2); } return v; };
const stream = (f) => createInterface({ input: f.endsWith('.gz') ? createReadStream(f).pipe(createGunzip()) : createReadStream(f), crlfDelay: Infinity });
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));
const { default: postgres } = await import('postgres');
const sql = postgres(process.env.DATABASE_URL ?? (console.error('DATABASE_URL is not set'), process.exit(2)), { max: 2, onnotice: () => {} });

async function upsertItems(all) {
  let n = 0;
  const rows = [...new Map(all.map((r) => [r.slug, r])).values()]; // one row per slug in a batch (an item can repeat with two makers)
  for (const b of chunks(rows, 1000)) {
    const t = (f) => b.map((r) => { const v = f(r); return v === null || v === undefined ? null : String(v); });
    await sql`insert into app.seo_item (slug, category_id, kind, name, brand, buy_cents, buy_basis, facts, popular, source, source_url, license, rank)
      select s, c, k, n, br, bc::int, bb, f::jsonb, p::boolean, so, su, li, coalesce(rk::int, 0) from unnest(${t((r) => r.slug)}::text[], ${t((r) => r.category)}::text[], ${t((r) => r.kind)}::text[], ${t((r) => r.name)}::text[], ${t((r) => r.brand)}::text[],
        ${t((r) => r.buy_cents)}::text[], ${t((r) => r.buy_basis ?? 'Ajar estimate of a typical new price in Canadian dollars')}::text[], ${t((r) => JSON.stringify(r.facts ?? {}))}::text[],
        ${t((r) => !!r.popular)}::text[], ${t((r) => r.source)}::text[], ${t((r) => r.source_url)}::text[], ${t((r) => r.license)}::text[], ${t((r) => r.rank ?? 0)}::text[]) x(s, c, k, n, br, bc, bb, f, p, so, su, li, rk)
      on conflict (slug) do update set name = excluded.name, brand = excluded.brand, facts = excluded.facts, source = excluded.source, source_url = excluded.source_url, license = excluded.license, rank = greatest(app.seo_item.rank, excluded.rank), updated_at = now()`;
    n += b.length; process.stdout.write(`\r${n} items`);
  }
  await sql`select app.seo_refresh_vs_rank()`; // the comparison pool follows the catalogue
  console.log(`\ndone: ${n} items`);
}

// ask Wikidata for the class behind each label; keep only an exact English label that has a subclass-of claim (the job log is the record)
async function resolveLabels(labels) {
  const ua = { 'user-agent': 'AjarCatalogueImport/1.0 (https://ajar.rent)' };
  const get = async (q) => { for (let t = 0; t < 4; t++) { const r = await fetch(`https://www.wikidata.org/w/api.php?${q}&format=json&origin=*`, { headers: ua }); if (r.ok) return r.json(); await new Promise((x) => setTimeout(x, 5000 * (t + 1))); } return null; };
  const confirmed = [];
  for (const [label, category] of labels) {
    const search = await get(`action=wbsearchentities&search=${encodeURIComponent(label)}&language=en&type=item&limit=5`);
    const ids = (search?.search ?? []).map((h) => h.id).join('|');
    const ents = ids ? await get(`action=wbgetentities&ids=${encodeURIComponent(ids)}&props=labels|claims&languages=en`) : null;
    const hit = pickClass(label, search, ents);
    console.log(hit ? `CONFIRMED\t${hit.id}\t${category}\t${hit.label}` : `NOT FOUND\t-\t${category}\t${label}`);
    if (hit) confirmed.push([hit.id, category]);
  }
  return confirmed;
}
const readPairs = (f) => readFileSync(f, 'utf8').split('\n').filter((l) => l && !l.startsWith('#') && l.includes('\t')).map((l) => l.split('\t'));

// every notable subclass of a class (a hammer drill is a subclass of drill): the thing's own name, how many Wikipedia languages describe it
// (its rank), its parent class and its other English names. Only things with at least --min-sitelinks (default 3) sitelinks, so a type
// somebody once typed into Wikidata does not become a page. Existing slugs are never overwritten.
async function importTypes(cls, category, minSl, existing) {
  const PAGE = 2000;
  let total = 0;
  for (let off = 0; ; off += PAGE) {
    const q = `SELECT ?item ?itemLabel ?sl (SAMPLE(?pl) AS ?parent) (GROUP_CONCAT(DISTINCT ?alt; separator="|") AS ?alts) WHERE { ?item wdt:P279+ wd:${cls}. ?item wikibase:sitelinks ?sl. FILTER(?sl >= ${minSl}) OPTIONAL { ?item wdt:P279 ?p. ?p rdfs:label ?pl. FILTER(LANG(?pl) = "en") } OPTIONAL { ?item skos:altLabel ?alt. FILTER(LANG(?alt) = "en") } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } GROUP BY ?item ?itemLabel ?sl ORDER BY ?item LIMIT ${PAGE} OFFSET ${off}`;
    let res;
    for (let t = 0; t < 5; t++) {
      res = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'AjarCatalogueImport/1.0 (https://ajar.rent)', accept: 'application/sparql-results+json' } });
      if (res.ok || ![429, 500, 502, 503, 504].includes(res.status)) break;
      await new Promise((r) => setTimeout(r, 15000 * (t + 1)));
    }
    if (!res.ok) { console.error(`${cls}: Wikidata answered ${res.status}`); break; }
    const json = await res.json();
    const rows = parseWikidataTypes(json, category, existing);
    for (const r of rows) existing.add(r.slug);
    await upsertItems(rows.map((r) => ({ ...r, kind: 'type', source: 'Wikidata', license: 'CC0' })));
    total += rows.length;
    if ((json.results?.bindings?.length ?? 0) < PAGE) break;
  }
  console.log(`${cls} -> ${category}: ${total} types`);
}

async function importClass(cls, category) {
  const max = Number(arg('limit', 0)) || Infinity, PAGE = 5000;
  let total = 0;
  for (let off = 0; total < max; off += PAGE) {
    let json;
    if (arg('file')) json = JSON.parse(readFileSync(arg('file'), 'utf8'));
    else {
      const q = `SELECT ?item ?itemLabel ?mfrLabel ?date WHERE { ?item wdt:P31/wdt:P279* wd:${cls}. OPTIONAL { ?item wdt:P176 ?mfr. } OPTIONAL { ?item wdt:P577 ?date. } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } ORDER BY ?item LIMIT ${PAGE} OFFSET ${off}`;
      let res;
      for (let t = 0; t < 5; t++) {
        res = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'AjarCatalogueImport/1.0 (https://ajar.rent)', accept: 'application/sparql-results+json' } });
        if (res.ok || ![429, 500, 502, 503, 504].includes(res.status)) break;
        await new Promise((r) => setTimeout(r, 15000 * (t + 1)));
      }
      if (!res.ok) { console.error(`${cls}: Wikidata answered ${res.status}`); break; }
      json = await res.json();
    }
    const rows = parseWikidata(json, category);
    await upsertItems(rows.map((r) => ({ ...r, kind: 'model', source: 'Wikidata', license: 'CC0' })));
    const got = json.results?.bindings?.length ?? 0;
    total += rows.length;
    if (arg('file') || got < PAGE) break;
  }
  console.log(`${cls} -> ${category}: ${total} rows`);
}

if (cmd === 'world') {
  // the shared world places of every Almash brand (kit world-places). Cities and neighbourhoods load for Canada only;
  // every other country gets its country and its states or provinces (owner, Dec 5; migration 0092)
  const dir = need('dir'), only = arg('only');
  const seenIds = new Set(); // the same OpenStreetMap place can sit on a provincial border and appear twice: keep the first
  for (const f of ['countries', 'regions', 'cities', 'neighbourhoods']) {
    let rows = [], n = 0;
    const flush = async () => {
      if (!rows.length) return;
      const b = rows, t = (g) => b.map((r) => { const v = g(r); return v === null || v === undefined ? null : String(v); });
      await sql`insert into app.geo_place (slug, country, admin1, feature, name, region_name, lat, lng, population, geoname_id, source)
        select s, c, a, f, nm, null, la::numeric, ln::numeric, po::int, g::bigint, so from unnest(${t((r) => r.slug)}::text[], ${t((r) => r.country)}::text[], ${t((r) => r.admin1)}::text[], ${t((r) => r.feature)}::text[], ${t((r) => r.name)}::text[],
          ${t((r) => r.lat)}::text[], ${t((r) => r.lng)}::text[], ${t((r) => r.population)}::text[], ${t((r) => r.geonameId)}::text[], ${t((r) => (r.geonameId && r.geonameId >= 9000000000 ? 'openstreetmap' : 'geonames'))}::text[]) x(s, c, a, f, nm, la, ln, po, g, so)
        on conflict (slug) do update set name = excluded.name, lat = coalesce(excluded.lat, app.geo_place.lat), lng = coalesce(excluded.lng, app.geo_place.lng), population = coalesce(excluded.population, app.geo_place.population), geoname_id = excluded.geoname_id, updated_at = now()`;
      n += rows.length; rows = []; process.stdout.write(`\r${f}: ${n}`);
    };
    for await (const l of stream(`${dir}/${f}.tsv.gz`)) { const r = parsePlaceLine(l); if (r && r.geonameId && seenIds.has(r.geonameId)) continue; if (r) seenIds.add(r.geonameId);
      if (r && (r.country === 'CA' || r.feature === 'country' || r.feature === 'region') && (!only || r.slug === only || r.slug.startsWith(`${only}-`))) { rows.push(r); if (rows.length >= 2000) await flush(); } }
    await flush(); console.log(`\n${f}: ${n} rows`);
  }
  // a city or neighbourhood's region name, so a page can say "Toronto, Ontario"
  await sql`update app.geo_place p set region_name = r.name from app.geo_place r where r.feature = 'region' and r.country = p.country and r.admin1 = p.admin1 and p.feature in ('city', 'neighbourhood') and p.region_name is distinct from r.name`;
} else if (cmd === 'openlibrary') {
  const min = Number(arg('min-ratings', 5)), limit = Number(arg('limit', 200000));
  const ratings = new Map();
  if (arg('ratings')) for await (const l of stream(arg('ratings'))) { const w = parseRatingLine(l); if (w) ratings.set(w, (ratings.get(w) ?? 0) + 1); }
  console.log(`${ratings.size} rated works`);
  const kept = []; const keys = new Set();
  for await (const l of stream(need('works'))) {
    if (kept.length >= limit) break;
    if (!l.startsWith('/type/work')) continue;
    const b = parseWorkLine(l, { ratings, minRatings: arg('ratings') ? min : 0 });
    if (!b) continue;
    kept.push(l); try { for (const a of JSON.parse(l.split('\t')[4]).authors ?? []) if (a?.author?.key) keys.add(a.author.key); } catch { /* skipped */ }
  }
  const authors = new Map();
  if (arg('authors')) for await (const l of stream(arg('authors'))) { if (!l.startsWith('/type/author')) continue; const k = l.split('\t')[1]; if (keys.has(k)) { const a = parseAuthorLine(l); if (a) authors.set(a[0], a[1]); } }
  const rows = kept.map((l) => parseWorkLine(l, { authors })).filter(Boolean).map((b) => ({ ...b, category: 'books-media', kind: 'book', buy_cents: 2000, buy_basis: 'Ajar estimate of a typical paperback price in Canadian dollars', source: 'Open Library', license: 'CC0, Open Library data dumps' }));
  await upsertItems(rows);
} else if (cmd === 'wikidata') {
  // one class (--class Q.. --category ..) or every line of a classes file (--all file: "Q<id><TAB>category<TAB>label"). No row cap:
  // the query is read in pages of 5000 until a page comes back short. --limit N stops early (tests only).
  const pairs = arg('all')
    ? readFileSync(arg('all'), 'utf8').split('\n').filter((l) => /^Q[0-9]+\t/.test(l)).map((l) => l.split('\t'))
    : [[need('class'), need('category')]];
  const max = Number(arg('limit', 0)) || Infinity, PAGE = 5000;
  for (const [cls, category] of pairs) {
    if (!/^Q[0-9]+$/.test(cls)) { console.error('--class must look like Q12345'); process.exit(2); }
    await importClass(cls, category);
  }
} else if (cmd === 'wikidata-resolve') {
  // --labels file ("label<TAB>category<TAB>..."): confirm the class behind each label, then import its instances (models) like `wikidata`.
  for (const [cls, category] of await resolveLabels(readPairs(need('labels')))) await importClass(cls, category);
} else if (cmd === 'wikidata-types') {
  // --roots file ("label<TAB>category"): confirm each root class, then import every notable subclass as a type (REQ-026).
  const existing = new Set((await sql`select slug from app.seo_item`).map((r) => r.slug));
  for (const [cls, category] of await resolveLabels(readPairs(need('roots')))) await importTypes(cls, category, Number(arg('min-sitelinks', 3)), existing);
} else if (cmd === 'rank') {
  await sql`select app.seo_refresh_vs_rank()`;
  console.log('comparison pool ranks refreshed');
} else if (cmd === 'taxonomy') {
  // the Google product taxonomy (text file): category and item names for everyday gear that Wikidata lacks. No licence statement
  // was found for it (Dec 5), so --license is required and must quote a source; do not run it without one.
  const rows = parseTaxonomy(readFileSync(need('file'), 'utf8'), readFileSync(need('map'), 'utf8'));
  await upsertItems(rows.map((r) => ({ ...r, kind: 'type', source: 'Google product taxonomy', license: need('license'), source_url: 'https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt' })));
} else if (cmd === 'shopify') {
  // the Shopify Product Taxonomy (MIT licence, github.com/Shopify/product-taxonomy), already filtered to rentable things by
  // build-shopify.mjs. Each row carries the category's own attribute lists as `options` facts and its place in the tree as `group`.
  const rows = [];
  for await (const l of stream(arg('file', new URL('../../data/seo/shopify-rentable.tsv.gz', import.meta.url).pathname))) {
    const c = l.split('\t');
    if (c[0] === 'slug' || c.length < 6) continue;
    const options = c[5] ? c[5].split('|') : [];
    rows.push({ slug: c[0], category: c[1], kind: 'type', name: c[2], facts: { group: c[3], ...(options.length ? { options } : {}) }, source: 'Shopify Product Taxonomy', license: 'MIT', source_url: 'https://github.com/Shopify/product-taxonomy' });
  }
  // a slug a hand-written seed already holds keeps the seed (its uses, tip and price are better than a taxonomy row)
  const have = new Set((await sql`select slug from app.seo_item where source = 'ajar'`).map((r) => r.slug));
  await upsertItems(rows.filter((r) => !have.has(r.slug)));
} else if (cmd === 'csv') {
  const source = need('source'), license = need('license');
  const rows = seedRows(readFileSync(need('file'), 'utf8')).map((r) => {
    const uses = r.uses ? r.uses.split('|') : [], season = r.season ? r.season.split(',') : [];
    return { slug: r.slug, category: r.category, kind: r.kind || 'type', name: r.name, brand: r.brand || null, buy_cents: r.buy ? Math.round(Number(r.buy) * 100) : null, popular: r.popular === '1', source, license, source_url: arg('source-url'), facts: { ...(uses.length ? { uses } : {}), ...(r.tip ? { tip: r.tip } : {}), ...(season.length ? { season } : {}) } };
  });
  await upsertItems(rows);
} else { console.error('usage: import.mjs geonames | openlibrary | wikidata | csv (see the header of this file)'); process.exit(2); }
await sql.end();

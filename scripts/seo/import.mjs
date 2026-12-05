#!/usr/bin/env node
// Loads the open datasets behind the programmatic pages into the database. Runs on the server (it needs the network and
// DATABASE_URL), never in CI. Every command is safe to run again: rows are matched by their dataset id or slug.
//   node --experimental-strip-types --no-warnings scripts/seo/import.mjs geonames --countries countryInfo.txt --admin1 admin1CodesASCII.txt [--places CA.txt --country CA] [--min-population 0]
//   node ... import.mjs openlibrary --works ol_dump_works.txt.gz --authors ol_dump_authors.txt.gz --ratings ol_dump_ratings.txt.gz [--min-ratings 5] [--limit 200000]
//   node ... import.mjs wikidata --class Q<id> --category <category id> [--limit 2000] [--file result.json]
//   node ... import.mjs csv --file items.tsv --source "<who>" --license "<licence>" [--source-url <url>]
// Where to get the files, their licences and the sizes are in docs/seo/ajar-seo-pages.md.
import { createReadStream, readFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { parseCountries, parseAdmin1, parsePlaces, regionRows, parseWorkLine, parseAuthorLine, parseRatingLine, parseWikidata } from './parse.mjs';
import { seedRows } from './gen-seed-sql.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const arg = (k, d) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : d; };
const need = (k) => { const v = arg(k); if (!v) { console.error(`missing --${k}`); process.exit(2); } return v; };
const stream = (f) => createInterface({ input: f.endsWith('.gz') ? createReadStream(f).pipe(createGunzip()) : createReadStream(f), crlfDelay: Infinity });
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));
const { default: postgres } = await import('postgres');
const sql = postgres(process.env.DATABASE_URL ?? (console.error('DATABASE_URL is not set'), process.exit(2)), { max: 2, onnotice: () => {} });

async function upsertItems(rows) {
  let n = 0;
  for (const b of chunks(rows, 1000)) {
    const t = (f) => b.map((r) => { const v = f(r); return v === null || v === undefined ? null : String(v); });
    await sql`insert into app.seo_item (slug, category_id, kind, name, brand, buy_cents, buy_basis, facts, popular, source, source_url, license)
      select s, c, k, n, br, bc::int, bb, f::jsonb, p::boolean, so, su, li from unnest(${t((r) => r.slug)}::text[], ${t((r) => r.category)}::text[], ${t((r) => r.kind)}::text[], ${t((r) => r.name)}::text[], ${t((r) => r.brand)}::text[],
        ${t((r) => r.buy_cents)}::text[], ${t((r) => r.buy_basis ?? 'Ajar estimate of a typical new price in Canadian dollars')}::text[], ${t((r) => JSON.stringify(r.facts ?? {}))}::text[],
        ${t((r) => !!r.popular)}::text[], ${t((r) => r.source)}::text[], ${t((r) => r.source_url)}::text[], ${t((r) => r.license)}::text[]) x(s, c, k, n, br, bc, bb, f, p, so, su, li)
      on conflict (slug) do update set name = excluded.name, brand = excluded.brand, facts = excluded.facts, source = excluded.source, source_url = excluded.source_url, license = excluded.license, updated_at = now()`;
    n += b.length; process.stdout.write(`\r${n} items`);
  }
  console.log(`\ndone: ${n} items`);
}

if (cmd === 'geonames') {
  const countries = parseCountries(readFileSync(need('countries'), 'utf8')), admin1 = parseAdmin1(readFileSync(need('admin1'), 'utf8'));
  const regions = regionRows(admin1);
  await sql`insert into app.geo_place (slug, country, feature, name, source) select lower(c), c, 'country', n, 'geonames' from unnest(${countries.map((c) => c.code)}::text[], ${countries.map((c) => c.name)}::text[]) t(c, n) on conflict (slug) do nothing`;
  for (const b of chunks(regions, 2000)) await sql`insert into app.geo_place (slug, country, admin1, feature, name, region_name, geoname_id, source)
    select s, c, a, 'region', n, n, g0::bigint, 'geonames' from unnest(${b.map((r) => r.slug)}::text[], ${b.map((r) => r.country)}::text[], ${b.map((r) => r.admin1)}::text[], ${b.map((r) => r.name)}::text[], ${b.map((r) => String(r.geonameId))}::text[]) t(s, c, a, n, g0)
    on conflict (slug) do nothing`;
  console.log(`${countries.length} countries, ${regions.length} regions (coming soon unless the country is in the seo_open_countries setting)`);
  if (arg('places')) {
    const country = arg('country', 'CA'), places = parsePlaces(readFileSync(arg('places'), 'utf8'), admin1, { country, minPopulation: Number(arg('min-population', 0)) });
    let n = 0;
    for (const b of chunks(places, 2000)) {
      const t = (f) => b.map((r) => { const v = f(r); return v === null || v === undefined ? null : String(v); });
      await sql`insert into app.geo_place (slug, country, admin1, feature, name, region_name, lat, lng, population, geoname_id, source)
        select s, c, a, f, n, rn, la::numeric, ln::numeric, po::int, g::bigint, 'geonames' from unnest(${t((r) => r.slug)}::text[], ${t((r) => r.country)}::text[], ${t((r) => r.admin1)}::text[], ${t((r) => r.feature)}::text[], ${t((r) => r.name)}::text[], ${t((r) => r.region)}::text[],
          ${t((r) => r.lat)}::text[], ${t((r) => r.lng)}::text[], ${t((r) => r.population)}::text[], ${t((r) => r.geonameId)}::text[]) x(s, c, a, f, n, rn, la, ln, po, g)
        on conflict (geoname_id) do update set name = excluded.name, lat = excluded.lat, lng = excluded.lng, population = excluded.population, updated_at = now()`;
      n += b.length; process.stdout.write(`\r${n} places`);
    }
    console.log(`\ndone: ${n} places in ${country}`);
  }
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
  const category = need('category'), cls = need('class');
  if (!/^Q[0-9]+$/.test(cls)) { console.error('--class must look like Q12345'); process.exit(2); }
  let json;
  if (arg('file')) json = JSON.parse(readFileSync(arg('file'), 'utf8'));
  else {
    const q = `SELECT ?item ?itemLabel ?mfrLabel ?date WHERE { ?item wdt:P31/wdt:P279* wd:${cls}. OPTIONAL { ?item wdt:P176 ?mfr. } OPTIONAL { ?item wdt:P577 ?date. } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT ${Math.min(Number(arg('limit', 2000)), 20000)}`;
    const res = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'AjarCatalogueImport/1.0 (https://ajar.rent)', accept: 'application/sparql-results+json' } });
    if (!res.ok) { console.error(`Wikidata answered ${res.status}`); process.exit(1); }
    json = await res.json();
  }
  await upsertItems(parseWikidata(json, category).map((r) => ({ ...r, kind: 'model', source: 'Wikidata', license: 'CC0' })));
} else if (cmd === 'csv') {
  const source = need('source'), license = need('license');
  const rows = seedRows(readFileSync(need('file'), 'utf8')).map((r) => {
    const uses = r.uses ? r.uses.split('|') : [], season = r.season ? r.season.split(',') : [];
    return { slug: r.slug, category: r.category, kind: r.kind || 'type', name: r.name, brand: r.brand || null, buy_cents: r.buy ? Math.round(Number(r.buy) * 100) : null, popular: r.popular === '1', source, license, source_url: arg('source-url'), facts: { ...(uses.length ? { uses } : {}), ...(r.tip ? { tip: r.tip } : {}), ...(season.length ? { season } : {}) } };
  });
  await upsertItems(rows);
} else { console.error('usage: import.mjs geonames | openlibrary | wikidata | csv (see the header of this file)'); process.exit(2); }
await sql.end();

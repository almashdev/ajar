// Builds src/places/facts.ts from the GeoNames Canada dump (CA.txt, CC BY 4.0): lat, lng and, for cities and towns, population.
// node scripts/build-place-facts.mjs <CA.txt> <dump-date YYYY-MM-DD> [--wikidata wd.tsv] [--statcan 98100002.csv] [--report report.md]
// Rules (no invented numbers): a place gets facts only from an exact name match among Ontario populated places (admin1 08).
// Population is taken only for a City or a Town, where the largest populated place of that name is the municipality's built-up
// area. A township, village or municipality is a wide area: it gets coordinates only (its main settlement) and no population.
// With --statcan (Statistics Canada table 98-10-0002-01, 2021 census, Open Licence) a municipality takes its census population from
// there first; two Ontario municipalities with one name (Hamilton) are left out because the table does not say which is which.
// With --wikidata (SPARQL TSV: item, label, population, coordinate, type; CC0) a place with a 2021 census population there takes
// that population and that coordinate first, for every municipality type. Upper-tier places (counties and regions) get nothing. Two equal-sized matches in different spots are a conflict and get nothing.
import { readFileSync, writeFileSync } from 'node:fs';
import { ROWS } from '../src/places/data.ts';

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\bsaint\b/g, 'st').replace(/\bsainte\b/g, 'ste').replace(/[^a-z0-9]+/g, ' ').trim();
const PPL = /^PPL/;

const BAD_TYPE = /electoral district|census division|district of ontario|island|human settlement|statistical|designated place|community/i;
export function parseWikidata(tsv) {
  const m = new Map();
  for (const line of tsv.split('\n').slice(1)) {
    const c = line.split('\t');
    if (c.length < 5) continue;
    const label = /^"(.*)"@en$/.exec(c[1] ?? '')?.[1]; const pop = Number(c[2]); const pt = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(c[3] ?? ''); const type = c[4] ?? '';
    if (!label || !Number.isFinite(pop) || pop <= 0 || !pt || BAD_TYPE.test(type)) continue;
    const key0 = norm(label.replace(/^(city|town|township|municipality|village) of /i, ''));
    const key = key0;
    const prev = m.get(key);
    if (!prev) m.set(key, { label, pop, lng: Number(pt[1]), lat: Number(pt[2]), item: c[0], types: [type.toLowerCase()] });
    else if (prev.item !== c[0]) prev.conflict = true;
    else prev.types.push(type.toLowerCase());
  }
  return m;
}

/** Ontario census subdivisions of the StatCan table: normalised name to { pop, dup }. */
export function parseStatcan(csv) {
  const m = new Map();
  for (const line of csv.split('\n')) {
    const c = line.match(/"([^"]*)"/g)?.map((x) => x.slice(1, -1));
    if (!c || c.length < 5 || !/^2021A0005(35\d{5})$/.test(c[2])) continue;
    const pop = Number(c[4]);
    if (!Number.isFinite(pop) || pop < 0) continue;
    const key = norm(c[1]); const prev = m.get(key);
    if (prev) prev.dup = true; else m.set(key, { pop, dup: false });
  }
  return m;
}

export function buildFacts(caText, rows = ROWS, wd = new Map(), sc = new Map()) {
  const byName = new Map();
  for (const line of caText.split('\n')) {
    const c = line.split('\t');
    if (c.length < 15 || c[10] !== '08' || !((c[6] === 'P' && PPL.test(c[7])) || (c[6] === 'A' && /^ADM[23D]$/.test(c[7])))) continue;
    const rec = { adm: c[6] === 'A', name: c[1], lat: Number(c[4]), lng: Number(c[5]), pop: Number(c[14]) || 0, code: c[7], id: c[0] };
    if (!Number.isFinite(rec.lat) || !Number.isFinite(rec.lng)) continue;
    for (const n of new Set([norm(c[1]), norm(c[2])])) (byName.get(n) ?? byName.set(n, []).get(n)).push(rec);
  }
  const nameCount = new Map(); for (const r of rows) nameCount.set(norm(r[1]), (nameCount.get(norm(r[1])) ?? 0) + 1);
  const facts = {}; const report = { full: [], coords: [], none: [], conflict: [] };
  for (const [slug, name, tier, , , csd] of rows) {
    if (tier === 'upper') { report.none.push(`${slug} (upper tier)`); continue; }
    const dup = nameCount.get(norm(name)) > 1;
    const w = wd.get(norm(name));
    // two municipalities with one name (Hamilton city and township): only a source record whose type names ours counts
    if (w && !w.conflict && (!dup || w.types.some((x) => x.includes(csd.toLowerCase())))) {
      facts[slug] = { lat: Math.round(w.lat * 1e6) / 1e6, lng: Math.round(w.lng * 1e6) / 1e6, population: Math.round(w.pop) };
      report.full.push(slug); continue;
    }
    if (dup) { report.none.push(`${slug} (name shared with another municipality)`); continue; }
    const all = byName.get(norm(name)) ?? [];
    // a municipality's own administrative record (ADM2, ADM3) beats a hamlet of the same name for the position
    const cands = (all.some((x) => x.adm) ? all.filter((x) => x.adm) : all).slice().sort((a, b) => b.pop - a.pop || (a.id < b.id ? -1 : 1));
    if (!cands.length) { report.none.push(`${slug} (no GeoNames match)`); continue; }
    const top = cands[0];
    const rival = cands.find((x) => x !== top && x.pop === top.pop && (Math.abs(x.lat - top.lat) > 0.2 || Math.abs(x.lng - top.lng) > 0.2));
    if (rival && top.pop > 0) { report.conflict.push(`${slug} (${top.name} and ${rival.name} both ${top.pop})`); continue; }
    // a City or Town whose own record has no population takes the largest populated place of that name within 30 km of it
    const near = all.filter((x) => !x.adm && Math.abs(x.lat - top.lat) < 0.3 && Math.abs(x.lng - top.lng) < 0.4).sort((a, b) => b.pop - a.pop)[0];
    const pop = top.pop > 0 ? top.pop : (near?.pop ?? 0);
    const withPop = (csd === 'City' || csd === 'Town') && pop > 0;
    facts[slug] = { lat: Math.round(top.lat * 1e6) / 1e6, lng: Math.round(top.lng * 1e6) / 1e6, ...(withPop ? { population: pop } : {}) };
    (withPop ? report.full : report.coords).push(slug);
  }
  for (const [slug, name, tier] of rows) {
    const s = sc.get(norm(name));
    if (tier === 'upper' || !s || s.dup || !facts[slug]) continue;
    if (facts[slug].population === undefined) { report.coords = report.coords.filter((x) => x !== slug); report.full.push(slug); }
    facts[slug].population = s.pop;
  }
  return { facts, report };
}

if (process.argv[1] && process.argv[1].endsWith('build-place-facts.mjs') && process.argv[2]) {
  const [, , file, date] = process.argv;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw new Error('give the dump date as YYYY-MM-DD');
  const wi = process.argv.indexOf('--wikidata'); const si = process.argv.indexOf('--statcan');
  const { facts, report } = buildFacts(readFileSync(file, 'utf8'), ROWS, wi > 0 ? parseWikidata(readFileSync(process.argv[wi + 1], 'utf8')) : new Map(), si > 0 ? parseStatcan(readFileSync(process.argv[si + 1], 'utf8')) : new Map());
  const body = Object.entries(facts).sort(([a], [b]) => (a < b ? -1 : 1)).map(([s, f]) => `  ${JSON.stringify(s)}: ${JSON.stringify(f)},`).join('\n');
  writeFileSync(new URL('../src/places/facts.ts', import.meta.url), `// Generated by scripts/build-place-facts.mjs from the GeoNames Canada dump of ${date}. Do not edit by hand.
import type { GeoFacts } from './types.ts';

export const FACTS_SOURCE = {
  name: 'GeoNames, Canada dump (CA.txt), populated places of Ontario',
  url: 'https://download.geonames.org/export/dump/CA.zip',
  licence: 'Creative Commons Attribution 4.0',
  dumped: '${date}',
  population: 'Statistics Canada 2021 census (table 98-10-0002-01, Open Government Licence - Canada) where the name is unique in Ontario; else Wikidata (CC0, 2021 census) or GeoNames for a City or Town. Positions: Wikidata or GeoNames.',
  statcan: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=9810000201',
  wikidata: 'https://query.wikidata.org/',
} as const;

export const GEO_FACTS: Readonly<Record<string, GeoFacts>> = {
${body}
};
`);
  const i = process.argv.indexOf('--report');
  const txt = `# Place facts from GeoNames (${date})\n\n- Population and coordinates: ${report.full.length}\n- Coordinates only: ${report.coords.length}\n- No facts: ${report.none.length}\n- Conflicts left empty: ${report.conflict.length}\n\n## Conflicts\n${report.conflict.map((x) => `- ${x}`).join('\n')}\n\n## No match\n${report.none.map((x) => `- ${x}`).join('\n')}\n`;
  if (i > 0) writeFileSync(process.argv[i + 1], txt); else console.log(txt);
}

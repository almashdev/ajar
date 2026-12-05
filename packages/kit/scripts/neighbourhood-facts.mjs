// Adds a census population to each OSM neighbourhood that has a polygon: the sum of the 2021 dissemination-area
// populations whose representative point lies inside it (Statistics Canada, Open Government Licence - Canada).
// Usage: node neighbourhood-facts.mjs <census.csv> <osm dir with CC-NN.ndjson>   (rewrites each file in place)
// census.csv is the 2021 Census Geographic Attribute File: it must have DAUID, a latitude and a longitude of the DA
// representative point and the DA population (header names are found by pattern, the run stops when one is missing).
// A neighbourhood with no polygon, or with no census area inside, keeps no population: nothing is guessed.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function parseCensus(text) {
  const rows = text.split(/\r?\n/).filter(Boolean);
  const head = rows[0].replace(/^﻿/, '').split(',').map((h) => h.replace(/"/g, '').trim().toUpperCase());
  const find = (re) => head.findIndex((h) => re.test(h));
  const ix = { lat: find(/^DARPLAT$|^DA_?RP_?LAT/), lng: find(/^DARPLONG$|^DA_?RP_?LONG/), pop: find(/^DAPOP_?2021$|^DAPOP$/) };
  if (Object.values(ix).some((v) => v < 0)) throw new Error(`census header not recognised: ${head.slice(0, 30).join(',')}`);
  const out = [];
  for (const r of rows.slice(1)) {
    const c = r.split(',').map((v) => v.replace(/"/g, ''));
    const lat = Number(c[ix.lat]), lng = Number(c[ix.lng]), pop = Number(c[ix.pop]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(pop)) out.push({ lat, lng, pop });
  }
  return out;
}

// A grid of 0.1 degree cells over the census points, so one neighbourhood looks only at the points near it.
export function makeIndex(points) {
  const cell = (v) => Math.floor(v * 10);
  const g = new Map();
  for (const p of points) { const k = `${cell(p.lng)},${cell(p.lat)}`; (g.get(k) ?? g.set(k, []).get(k)).push(p); }
  return (minX, minY, maxX, maxY) => {
    const out = [];
    for (let x = cell(minX); x <= cell(maxX); x++) for (let y = cell(minY); y <= cell(maxY); y++) out.push(...(g.get(`${x},${y}`) ?? []));
    return out;
  };
}

export function populationOf(rings, query) {
  let total = 0, areas = 0;
  const seen = new Set();
  for (const ring of rings) {
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
    for (const p of query(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))) {
      if (seen.has(p) || !inRing(p.lng, p.lat, ring)) continue;
      seen.add(p); total += p.pop; areas++;
    }
  }
  return areas ? total : null;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const [csv, dir] = process.argv.slice(2);
  const query = makeIndex(parseCensus(readFileSync(csv, 'utf8')));
  let withPop = 0, total = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ndjson'))) {
    const lines = readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    for (const o of lines) { total++; if (o.rings) { const p = populationOf(o.rings, query); if (p !== null) { o.population = p; withPop++; } } delete o.rings; }
    writeFileSync(path.join(dir, f), lines.map((o) => JSON.stringify(o)).join('\n') + '\n');
  }
  console.log(`neighbourhood facts: ${withPop} of ${total} have a census population`);
}

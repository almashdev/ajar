// Reads osmium's GeoJSON sequence (osmium export -f geojsonseq) on stdin and writes {"id","name","lat","lng"} lines on stdout:
// one per named place=neighbourhood, suburb or quarter, at its point or the centre of its bounding box.
import { createInterface } from 'node:readline';
const rl = createInterface({ input: process.stdin });
const walk = (c, f) => { if (typeof c[0] === 'number') f(c); else for (const x of c) walk(x, f); };
for await (const raw of rl) {
  const line = raw.replace(/^\x1e/, '');
  if (!line.trim()) continue;
  let g; try { g = JSON.parse(line); } catch { continue; }
  const p = g.properties ?? {};
  if (!['neighbourhood', 'suburb', 'quarter'].includes(p.place) || !p.name) continue;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  walk(g.geometry.coordinates, ([x, y]) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); });
  const raw0 = String(g.id ?? p['@id'] ?? '');
  const digits = raw0.replace(/\D/g, '');
  if (!digits) continue;
  const id = String(Number(digits) * 3 + { n: 0, w: 1, r: 2 }[raw0[0]] ?? 0);   // one number for node, way and relation
  // the outer rings (polygons only), 5 decimals, so the facts step can sum the census areas inside
  const t = g.geometry.type;
  const polys = t === 'Polygon' ? [g.geometry.coordinates] : t === 'MultiPolygon' ? g.geometry.coordinates : [];
  const rings = polys.map((poly) => poly[0].map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]));
  console.log(JSON.stringify({ id, name: p.name, lat: (minY + maxY) / 2, lng: (minX + maxX) / 2, ...(rings.length ? { rings } : {}) }));
}

import { CANADA_BOX, readPlaces, type Box } from '@almash/kit/src/supply/overture.ts';
import { pickRental, type SourceElement } from './pick.ts';

// Overture Maps places by province and territory (REQ-030, REQ-031). The kit reads the release; this file says which area
// is which, picks the rental businesses, and works out the towns they stand in. The credit line is on the shop pages.
export const AREAS: Record<string, Box> = {
  ON: { west: -95.2, south: 41.6, east: -74.3, north: 56.9 }, QC: { west: -79.8, south: 44.9, east: -57, north: 62.6 }, BC: { west: -139.1, south: 48.2, east: -114, north: 60.1 },
  AB: { west: -120.1, south: 48.9, east: -109.9, north: 60.1 }, MB: { west: -102.1, south: 48.9, east: -88.9, north: 60.1 }, SK: { west: -110.1, south: 48.9, east: -101.3, north: 60.1 },
  NS: { west: -66.5, south: 43.3, east: -59.6, north: 47.1 }, NB: { west: -69.1, south: 44.5, east: -63.7, north: 48.1 }, NL: { west: -67.9, south: 46.5, east: -52.5, north: 60.5 },
  PE: { west: -64.5, south: 45.9, east: -61.9, north: 47.1 }, YT: { west: -141, south: 59.9, east: -123.7, north: 69.7 }, NT: { west: -136.5, south: 59.9, east: -101.9, north: 78.8 }, NU: { west: -120.7, south: 51.6, east: -61, north: 83.2 }
};
/** "ON,QC" or "all" to a checked list. */
export function areasOf(list: string | null | undefined): string[] {
  const all = Object.keys(AREAS), l = (list ?? '').toUpperCase().split(/[\s,]+/).filter(Boolean);
  if (l.includes('ALL')) return all;
  const bad = l.filter((x) => !AREAS[x]);
  if (bad.length) throw new Error(`no such area: ${bad.join(', ')} (use ${all.join(', ')} or all)`);
  return [...new Set(l)];
}
/** One box around several areas, so the files are read once. */
export const boxOf = (areas: readonly string[]): Box => (areas.length > 6 ? CANADA_BOX : areas.map((a) => AREAS[a]!).reduce((x, y) => ({ west: Math.min(x.west, y.west), south: Math.min(x.south, y.south), east: Math.max(x.east, y.east), north: Math.max(x.north, y.north) })));

/** Every rental business of the areas in one release, the doubtful ones marked not listed. */
export async function fetchRentals(release: string, areas: readonly string[], readers = 3): Promise<{ places: number; byArea: Record<string, SourceElement[]> }> {
  const byArea: Record<string, SourceElement[]> = Object.fromEntries(areas.map((a) => [a, []]));
  const { places } = await readPlaces(release, boxOf(areas), (p) => { const e = pickRental(p); if (e) byArea[e.region]?.push(e); return null; }, { readers });
  return { places, byArea };
}

export interface Town { name: string; region: string; lat: number; lng: number; shops: number }
const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const mid = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]!;
/** The towns the addresses name, the biggest first, each in the middle of its listed shops. The database decides which get a page. */
export function townsOf(elements: readonly SourceElement[]): Town[] {
  const by = new Map<string, { names: Map<string, number>; region: string; at: SourceElement[] }>();
  for (const e of elements) {
    const name = (e.tags['addr:city'] ?? '').replace(/\s+/g, ' ').trim();
    if (!e.listed || !/^\p{L}[\p{L}\p{M}\d .'’()/-]{1,58}$/u.test(name)) continue;
    const key = `${e.region}|${plain(name)}`, t = by.get(key) ?? { names: new Map(), region: e.region, at: [] };
    t.names.set(name, (t.names.get(name) ?? 0) + 1); t.at.push(e); by.set(key, t);
  }
  const score = (n: string) => (n === n.toUpperCase() || n === n.toLowerCase() ? 0 : 1) + (/[^\x20-\x7e]/.test(n) ? 0.5 : 0);
  return [...by.values()].map((t) => ({ name: [...t.names].sort((a, b) => score(b[0]) - score(a[0]) || b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0], region: t.region, lat: mid(t.at.map((e) => e.lat)), lng: mid(t.at.map((e) => e.lon)), shops: t.at.length }))
    .sort((a, b) => b.shops - a.shops || a.name.localeCompare(b.name));
}
/** A release that lost over a quarter of the shops now live in an area is broken: that area is not imported. */
export const looksWhole = (found: number, live: number): boolean => found >= live * 0.75;

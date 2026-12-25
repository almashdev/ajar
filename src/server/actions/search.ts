'use server';
import { api, said } from '@/lib/db/repo';
import { withinLimit } from '@/server/account';

// Search with a map (YP-13): the list follows the map's bounds or sorts by distance from a place or the browser's
// location (rounded to about a kilometre before it leaves the browser). Pins are the centre of each listing's area.
export interface MapRow { id: string; slug: string; title: string; category_id: string | null; price_day_cents: number; place: string; photo: { key: string; alt: string } | null; area: { lat: number; lng: number; name: string }; km: number | null }
export interface MapLister { handle: string; name: string; count: number; area: { lat: number; lng: number; name: string } }
/** A rental shop on the map: how many of its items fit, and the best one. None: only what kinds it rents is known. */
export interface MapShop { slug: string; name: string; lat: number; lng: number; place: string; items: number; item: { id: string; title: string; day: number | null; category_id: string } }
export interface MapResult { shops?: MapShop[]; rows: MapRow[]; listers?: MapLister[]; near: { place: string | null; lat: number; lng: number } | null }
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
export async function mapSearch(p: { category?: string; q?: string; near?: string; lat?: number; lng?: number; sort?: string; bounds?: { s: number; w: number; n: number; e: number } | null }): Promise<MapResult | { error: string }> {
  if (!(await withinLimit('map_search', 600, '1 hour'))) return { error: 'Too many searches. Wait a moment.' };
  const b = p.bounds && [p.bounds.s, p.bounds.w, p.bounds.n, p.bounds.e].every((x) => num(x) !== null) ? { s: num(p.bounds.s), w: num(p.bounds.w), n: num(p.bounds.n), e: num(p.bounds.e) } : null;
  try {
    return await api<MapResult>('map_search', { category: String(p.category ?? '').slice(0, 40), q: String(p.q ?? '').slice(0, 80), near: String(p.near ?? '').slice(0, 60), lat: num(p.lat) === null ? '' : String(num(p.lat)), lng: num(p.lng) === null ? '' : String(num(p.lng)),
      sort: p.sort === 'distance' ? 'distance' : 'newest', bounds: b });
  } catch (e) { return { error: said(e) }; }
}
/** One map load counted against the daily cap; false means the page shows the list only. */
export async function mapLoad(): Promise<boolean> {
  // one address cannot use up the day's maps for everyone
  if (!(await withinLimit('map_load', 120, '1 hour'))) return false;
  try { return (await api<{ ok: boolean }>('map_load')).ok; } catch { return false; }
}

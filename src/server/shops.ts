import 'server-only';
import { sharedVersion } from '@almash/kit/src/db/repo.ts';
import { api } from '@/lib/db/repo';
import { lastGood } from '@/lib/last-good';
import { NO_SHOPS, type ShopsRead } from '@/features/shops/match';
import { NO_STOCK, STOCK_PER, type Stock } from '@/features/shops/stock';

// Every open rental shop is one list of about 2 MB, held once in this process. It is not the kit's sharedRead: that one keeps
// an answer for five minutes and hands it out once more however old it is, so right after an import one town page said
// "Nothing is listed" while its neighbour showed the shops.
const FRESH_MS = 60_000, OLD_MS = 120_000, WAIT_MS = 1500;
const held = ((globalThis as Record<symbol, unknown>)[Symbol.for('ajar.shops')] ??= {}) as { at?: number; version?: number; value?: ShopsRead; pending?: Promise<ShopsRead> };
/** The rental shops: for a minute as they are, for one more minute while a new list loads, and after that the new list
 *  (or the last good one when the database is slow or down). A failed read never breaks a page. */
export async function readShops(): Promise<ShopsRead> {
  const age = held.value && held.version === sharedVersion() ? Date.now() - held.at! : Infinity;
  if (age < FRESH_MS) return held.value!;
  const version = sharedVersion();
  const next = held.pending ??= api<ShopsRead>('shops').then((v) => { Object.assign(held, { at: Date.now(), version, value: v }); return v; }).finally(() => { held.pending = undefined; });
  const old = held.value;
  if (!old) return next.catch(() => NO_SHOPS);
  if (age < OLD_MS) { next.catch(() => {}); return old; }
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([next.catch(() => old), new Promise<ShopsRead>((r) => { timer = setTimeout(() => r(old), WAIT_MS); })]).finally(() => clearTimeout(timer));
}

/** The page of shop items somebody asked for (?items=2). */
export const itemsPage = (v: unknown): number => Math.min(Math.max(Math.trunc(Number(Array.isArray(v) ? v[0] : v)) || 1, 1), 84);
/** Real items of rental shops: of one shop, near a point, in a town, or everywhere; by category and by name, a page at a time. */
export function readStock(p: { shop?: string; place?: string; near?: { lat: number; lng: number } | null; km?: number; category?: string; q?: string; page?: number; per?: number }): Promise<Stock> {
  const per = p.per ?? STOCK_PER;
  const ask = { ...(p.shop ? { shop: p.shop } : {}), ...(p.near ? { lat: p.near.lat, lng: p.near.lng, km: p.km ?? 40 } : p.place ? { place: p.place } : {}), ...(p.category ? { category: p.category } : {}), ...(p.q?.trim() ? { q: p.q.trim() } : {}), limit: per, offset: ((p.page ?? 1) - 1) * per };
  return lastGood(`stock:${JSON.stringify(ask)}`, () => api<Stock>('stock', ask)).catch(() => NO_STOCK);
}

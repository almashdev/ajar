import 'server-only';
import { sharedRead } from '@almash/kit/src/db/repo.ts';
import { api } from '@/lib/db/repo';
import { lastGood } from '@/lib/last-good';
import { NO_SHOPS, type ShopsRead } from '@/features/shops/match';
import { NO_STOCK, STOCK_PER, type Stock } from '@/features/shops/stock';

/** Every open rental shop, shared for a minute like the other public reads. A failed read never breaks a page. */
export const readShops = (): Promise<ShopsRead> => sharedRead<ShopsRead>('shops', () => api<ShopsRead>('shops')).catch(() => NO_SHOPS);

/** The page of shop items somebody asked for (?items=2). */
export const itemsPage = (v: unknown): number => Math.min(Math.max(Math.trunc(Number(Array.isArray(v) ? v[0] : v)) || 1, 1), 84);
/** Real items of rental shops: of one shop, near a point, in a town, or everywhere; by category and by name, a page at a time. */
export function readStock(p: { shop?: string; place?: string; near?: { lat: number; lng: number } | null; km?: number; category?: string; q?: string; page?: number; per?: number }): Promise<Stock> {
  const per = p.per ?? STOCK_PER;
  const ask = { ...(p.shop ? { shop: p.shop } : {}), ...(p.near ? { lat: p.near.lat, lng: p.near.lng, km: p.km ?? 40 } : p.place ? { place: p.place } : {}), ...(p.category ? { category: p.category } : {}), ...(p.q?.trim() ? { q: p.q.trim() } : {}), limit: per, offset: ((p.page ?? 1) - 1) * per };
  return lastGood(`stock:${JSON.stringify(ask)}`, () => api<Stock>('stock', ask)).catch(() => NO_STOCK);
}

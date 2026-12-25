import 'server-only';
import { cache } from 'react';
import { api } from '@/lib/db/repo';
import { sayPhone, toE164 } from '@/lib/format';
import { examplePhoto, plainKind } from '@/features/examples/match';
import type { Where } from '@/features/feed/near';
import type { FeedRow, PhotoFrom } from '@/features/feed/types';
import { kindLabel, kmBetween, type Shop } from '@/features/shops/match';
import { stockCard } from '@/features/shops/stock';
import { drawn, readFeed } from './feed';
import { readShops, readStock } from './shops';

// One item of a rental shop, for its page on the website and in the phone app: what it is, how to reach the shop, and more like it.
export interface ShopItem { id: string; title: string; business: string; slug: string; place: string; place_id: string; category: string; category_id: string; joined: boolean; chase: boolean; /** read from the shop's own website, not only a kind of thing the shop rents */ real: boolean; tag: string; url: string | null; day: number | null; weekend: number | null; week: number | null; flat: number | null; read_at: string; /** the photos of the shop's own website, all of them */ photos: string[]; photo_from: PhotoFrom | null }
export const readItem = cache(async (id: string) => {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [[x], r] = await Promise.all([api<ShopItem[]>('source_items', { item_id: id }), readShops()]);
  if (!x) return null;
  const shop = r.shops.find((s) => s.slug === x.slug), title = x.real ? x.title : kindLabel(r, x.tag);
  return { x, r, shop, title, picture: examplePhoto({ id: x.id, title, tag: x.tag, category_id: x.category_id }), ...reach(shop, x.url) };
});
/** How a visitor reaches a shop: its own page about the item, its website or its public phone number. */
export function reach(shop: Shop | undefined, page: string | null = null): { site: string | null; tel: string | null; phone: string | null } {
  const tel = toE164(shop?.phone?.split(/[;,/]/)[0]);
  return { site: page ?? shop?.website ?? null, tel, phone: tel ? sayPhone(tel) : null };
}
/** How far the shop is from where the visitor looks; null when that is not known. */
export function kmTo({ r, shop }: NonNullable<Awaited<ReturnType<typeof readItem>>>, here: Where): number | null {
  const p = here.place ? r.places[here.place] : null, from = here.lat !== undefined && here.lng !== undefined ? { lat: here.lat, lng: here.lng } : p ? { lat: Number(p[0]), lng: Number(p[1]) } : null;
  const km = from && shop && shop.lat !== null && shop.lng !== null ? kmBetween(from, { lat: Number(shop.lat), lng: Number(shop.lng) }) : null;
  return km !== null && km >= 1 ? km : null;
}
const byShop = (r: FeedRow): FeedRow => ({ ...r, by: null });
/** The shop's other items, those of the same category first, and the same kind of thing at other shops, the nearest first. */
export async function aroundItem({ x, shop, title }: NonNullable<Awaited<ReturnType<typeof readItem>>>, n = 12): Promise<{ own: FeedRow[]; similar: FeedRow[] }> {
  const at = shop && shop.lat !== null && shop.lng !== null ? { lat: Number(shop.lat), lng: Number(shop.lng) } : { place: x.place_id }, kind = plainKind(title);
  const [same, all, like, cat] = await Promise.all([readStock({ shop: x.slug, category: x.category_id, per: n + 1 }), readStock({ shop: x.slug, per: 2 * n }), kind ? readFeed({ ...at, q: kind, category: x.category_id, per: 48 }) : null, readFeed({ ...at, category: x.category_id, per: 48 })]);
  const once = <T extends { id: string }>(rows: T[]) => [...new Map(rows.filter((r) => r.id !== x.id).map((r) => [r.id, r])).values()];
  return { own: once([...same.rows, ...all.rows]).slice(0, n).map((s) => drawn(byShop(stockCard(s)))), similar: once([...(like?.rows ?? []), ...cat.rows].filter((r) => r.by_url !== `/shops/${x.slug}`)).slice(0, n) };
}

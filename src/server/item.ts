import 'server-only';
import { cache } from 'react';
import { api } from '@/lib/db/repo';
import { toE164 } from '@/lib/format';
import { examplePhoto, plainKind } from '@/features/examples/match';
import type { FeedRow } from '@/features/feed/types';
import { kindLabel, type Shop } from '@/features/shops/match';
import { stockCard } from '@/features/shops/stock';
import { drawn, readFeed } from './feed';
import { readShops, readStock } from './shops';

// One item of a rental shop, for its page on the website and in the phone app: what it is, how to reach the shop, and more like it.
export interface ShopItem { id: string; title: string; business: string; slug: string; place: string; place_id: string; category: string; category_id: string; joined: boolean; chase: boolean; /** read from the shop's own website, not only a kind of thing the shop rents */ real: boolean; tag: string; url: string | null; day: number | null; weekend: number | null; week: number | null; flat: number | null; read_at: string }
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
  return { site: page ?? shop?.website ?? null, tel, phone: tel ? shop!.phone : null };
}
const byShop = (r: FeedRow): FeedRow => ({ ...r, by: null });
/** The shop's other items, those of the same category first, and the same kind of thing at other shops, the nearest first. */
export async function aroundItem({ x, shop, title }: NonNullable<Awaited<ReturnType<typeof readItem>>>, n = 12): Promise<{ own: FeedRow[]; similar: FeedRow[] }> {
  const at = shop && shop.lat !== null && shop.lng !== null ? { lat: Number(shop.lat), lng: Number(shop.lng) } : { place: x.place_id }, kind = plainKind(title);
  const [same, all, like, cat] = await Promise.all([readStock({ shop: x.slug, category: x.category_id, per: n + 1 }), readStock({ shop: x.slug, per: 2 * n }), kind ? readFeed({ ...at, q: kind, category: x.category_id, per: 2 * n }) : null, readFeed({ ...at, category: x.category_id, per: 2 * n })]);
  const once = <T extends { id: string }>(rows: T[]) => [...new Map(rows.filter((r) => r.id !== x.id).map((r) => [r.id, r])).values()];
  return { own: once([...same.rows, ...all.rows]).slice(0, n).map((s) => drawn(byShop(stockCard(s)))), similar: once([...(like?.rows ?? []), ...cat.rows].filter((r) => r.by_url !== `/shops/${x.slug}`)).slice(0, n) };
}

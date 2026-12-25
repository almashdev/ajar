import 'server-only';
import { cookies } from 'next/headers';
import { FLEET_BASE } from '@almash/kit/fleet-source';
import { sharedRead } from '@almash/kit/src/db/repo.ts';
import { api } from '@/lib/db/repo';
import { lastGood } from '@/lib/last-good';
import { examplePhoto } from '@/features/examples/match';
import { NEAR_COOKIE, whereIs, type Where } from '@/features/feed/near';
import { NO_FEED, type FeedAsk, type FeedRead, type FeedRow } from '@/features/feed/types';
import type { ShopsRead } from '@/features/shops/match';
import { currentAccount } from '@/server/account';
import { media, type Boot, type Card } from '@/server/site';

/** The row with the picture to draw: the real photo of the thing, else an example of its kind. */
export function drawn(r: FeedRow): FeedRow {
  const src = !r.photo ? null : r.src === 'listing' ? media(r.photo) : r.photo.startsWith('/') ? FLEET_BASE + r.photo : r.photo;
  const ex = src ? null : examplePhoto(r);
  return { ...r, img: src ? { src, alt: r.photo_alt || r.title, example: false } : ex ? { src: ex.small, alt: ex.alt, example: true } : null };
}
/** One page of the marketplace: app.api_feed. A member never sees the listings of someone they blocked, or who blocked them.
 *  A failed read shows the last good page, else none; it never breaks a page. */
export async function readFeed(ask: FeedAsk): Promise<FeedRead> {
  const a = await currentAccount().catch(() => null), p = { ...ask };
  const f = await (a ? api<FeedRead>('feed', { ...p, account_id: a.id }) : lastGood(`feed:${JSON.stringify(p)}`, () => sharedRead(`feed:${JSON.stringify(p)}`, () => api<FeedRead>('feed', p)))).catch(() => NO_FEED);
  return { ...f, rows: f.rows.map(drawn) };
}
/** Where this visitor's feed stands: the page's own town, else the one in the cookie, else Toronto. */
export async function whereNow(sr: ShopsRead, b: Boot, place?: string): Promise<Where> {
  return whereIs(sr, b.places, place ?? (await cookies()).get(NEAR_COOKIE)?.value);
}
/** A sponsored or featured listing as a card of the feed. */
export const paidRow = (c: Card): FeedRow => drawn({ src: 'listing', id: c.id, title: c.title, category_id: c.category_id, tag: null, price: c.sale_mode === 'sell' ? c.sale_price_cents ?? null : c.price_day_cents, unit: c.sale_mode === 'sell' ? 'flat' : c.category_id === 'stays' ? 'night' : 'day', currency: c.currency ?? 'CAD',
  photo: c.photo?.key ?? null, photo_alt: c.photo?.alt ?? null, place: c.place, region: null, km: null, by: null, by_url: null, url: c.promoted ? `/sp/${c.promoted}` : `/listing/${c.slug}`, external: false, rating: null, reviews: 0, sponsored: true });

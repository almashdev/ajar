import { count } from '@/lib/format';
import type { FeedRow, PhotoFrom } from '@/features/feed/types';

// The real items of rental shops, read from each shop's own website: a name, the price the shop states, the page and the day
// it was read. Ajar never presents such a price as its own.
export interface StockRow { id: string; title: string; category_id: string; tag: string; day: number | null; weekend: number | null; week: number | null; flat: number | null; url: string | null; read_at: string; slug: string; shop: string; place_id: string; place: string; joined: boolean; km: number | null; /** the first photo of the shop's own website, and that page */ photo: string | null; photo_from: PhotoFrom | null }
export interface Stock { total: number; /** there are more than `total` */ more: boolean; rows: StockRow[]; cats?: Array<{ id: string; n: number }>; read_at?: string | null }
export const NO_STOCK: Stock = { total: 0, more: false, rows: [] };
export const STOCK_PER = 24;

/** An item of a shop as a card of the marketplace. */
export const stockCard = (x: StockRow): FeedRow => {
  const [price, unit] = ([[x.day, 'day'], [x.weekend, 'weekend'], [x.week, 'week'], [x.flat, 'flat']] as const).find(([v]) => v) ?? [null, null];
  return { src: 'shop', id: x.id, title: x.title, category_id: x.category_id, tag: x.tag, price, unit, currency: 'CAD', photo: x.photo, photo_alt: null, photo_from: x.photo_from, place: x.place, region: null, km: x.km === null ? null : Math.round(x.km), by: x.shop, by_url: `/shops/${x.slug}`, url: `/ask/${x.id}`, external: false, rating: null, reviews: 0 };
};
export const countText = (s: Pick<Stock, 'total' | 'more'>): string => `${s.more ? 'More than ' : ''}${count(s.total)} ${s.total === 1 ? 'item' : 'items'}`;
export const STOCK_NOTE = 'Read from each shop\u2019s own website. Prices are the shop\u2019s, not a quote from Ajar, and can change. The shop confirms the price and your dates.';
/** The same address with the page of shop items in it. */
export const withItems = (href: string, n: number): string => (n > 1 ? `${href}${href.includes('?') ? '&' : '?'}items=${n}` : href);

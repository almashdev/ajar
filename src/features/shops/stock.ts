import { count, day, money } from '@/lib/format';
import type { FeedRow } from '@/features/feed/types';
import { kmText } from './match';

// The real items of rental shops, read from each shop's own website: a name, the price the shop states, the page and the day
// it was read. Ajar never presents such a price as its own.
export interface StockRow { id: string; title: string; category_id: string; tag: string; day: number | null; weekend: number | null; week: number | null; flat: number | null; url: string | null; read_at: string; slug: string; shop: string; place_id: string; place: string; joined: boolean; km: number | null }
export interface Stock { total: number; /** there are more than `total` */ more: boolean; rows: StockRow[]; cats?: Array<{ id: string; n: number }>; read_at?: string | null }
export const NO_STOCK: Stock = { total: 0, more: false, rows: [] };
export const STOCK_PER = 24;

type Prices = Pick<StockRow, 'day' | 'weekend' | 'week' | 'flat'>;
/** "$45 a day", "$90 a weekend", "$12 to rent": the shop's own words for its price, or nothing. */
export const priceText = (x: Prices): string => (x.day ? `${money(x.day)} a day` : x.weekend ? `${money(x.weekend)} a weekend` : x.week ? `${money(x.week)} a week` : x.flat ? `${money(x.flat)} to rent` : '');
/** An item of a shop as a card of the marketplace. */
export const stockCard = (x: StockRow): FeedRow => {
  const [price, unit] = ([[x.day, 'day'], [x.weekend, 'weekend'], [x.week, 'week'], [x.flat, 'flat']] as const).find(([v]) => v) ?? [null, null];
  return { src: 'shop', id: x.id, title: x.title, category_id: x.category_id, tag: x.tag, price, unit, currency: 'CAD', photo: null, photo_alt: null, place: x.place, region: null, km: x.km === null ? null : Math.round(x.km), by: x.shop, by_url: `/shops/${x.slug}`, url: `/ask/${x.id}`, external: false, rating: null, reviews: 0 };
};
/** "$45 a day on their site, Dec 24, 2026" */
export const priceLine = (x: Prices & { read_at: string }): string => { const p = priceText(x); return p ? `${p} on their site, ${day(x.read_at)}` : 'No price on their site: ask for it'; };
export const fromLine = (x: Pick<StockRow, 'shop' | 'joined'>): string => `From ${x.shop}, ${x.joined ? 'on Ajar' : 'not joined yet'}`;
export const readLine = (x: Pick<StockRow, 'read_at'>): string => `on their site, ${day(x.read_at)}`;
export const placeLine = (x: Pick<StockRow, 'place' | 'km'>): string => `${x.place}${x.km !== null ? `, ${kmText(x.km)}` : ''}`;
/** "page 2 of 5"; the pages end at 84, so a longer list gives no last page. */
export const pageText = (page: number, total: number, per: number): string => { const n = Math.ceil(total / per); return n > 84 ? `page ${page}` : `page ${page} of ${n}`; };
export const countText = (s: Pick<Stock, 'total' | 'more'>): string => `${s.more ? 'More than ' : ''}${count(s.total)} ${s.total === 1 ? 'item' : 'items'}`;
export const STOCK_NOTE = 'Read from each shop\u2019s own website. Prices are the shop\u2019s, not a quote from Ajar, and can change. The shop confirms the price and your dates.';
/** The same address with the page of shop items in it. */
export const withItems = (href: string, n: number): string => (n > 1 ? `${href}${href.includes('?') ? '&' : '?'}items=${n}` : href);

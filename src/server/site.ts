import 'server-only';
import { sharedRead } from '@almash/kit/db/repo.ts';
import { api } from '@/lib/db/repo';

// What every public page needs: public settings, categories and places with live counts. One read, shared for a
// minute, with the last good copy when the database is slow (kit sharedRead).
export interface Category { id: string; name: string; blurb: string; examples: string; deposit_cents: number; count: number }
export interface Place { id: string; name: string; gta: boolean; count: number }
export interface Boot { settings: Record<string, unknown>; categories: Category[]; places: Place[]; copy: Record<string, string>; sig: number }
let at = 0;
export async function boot(): Promise<Boot> {
  const fresh = Date.now() - at > 60_000;
  const b = await sharedRead<Boot>('boot', async () => { at = Date.now(); return api<Boot>('site_boot'); }, fresh ? Date.now() + 10 * 60_000 : Date.now());
  return b;
}
export const setting = <T = string>(b: Boot, key: string, fallback: T): T => (b.settings[key] === undefined || b.settings[key] === '' ? fallback : (b.settings[key] as T));
/** Public copy by key from the translatable table, with the code's wording as the fallback. */
export const t = (b: Boot, key: string, fallback: string): string => b.copy[key] ?? fallback;

export interface Card { id: string; slug: string; title: string; price_day_cents: number; price_week_cents: number | null; category_id: string; category: string; place_id: string; place: string; condition: string; published_at: string; status: string; seo_title: string | null; seo_description: string | null; seo_manual: boolean; photo: { key: string; alt: string } | null }
export interface Facts { count: number; min_cents: number | null; max_cents: number | null; median_cents: number | null; newest_at: string | null; weekly_count: number; listers: number; lastmod: string | null }
export interface SearchResult { rows: Card[]; facts: Facts; page: number; per: number }
export const search = (p: { category?: string; place?: string; q?: string; sort?: string; page?: number; per?: number }) => api<SearchResult>('listing_search', p);

export interface SeoPages { min: number; all: { count: number; lastmod: string | null }; categories: Array<{ id: string; count: number; lastmod: string }>; places: Array<{ id: string; count: number; lastmod: string }>;
  pairs: Array<{ category: string; place: string; count: number; lastmod: string }>; listings: Array<{ slug: string; lastmod: string; title: string; photo: string | null }> }
export const seoPages = () => sharedRead<SeoPages>('seo_pages', () => api<SeoPages>('seo_pages'));
export const media = (key: string) => `/media/${key}`;

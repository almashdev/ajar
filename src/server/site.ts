import 'server-only';
import { sharedRead } from '@almash/kit/src/db/repo.ts';
import { headers } from 'next/headers';
import { api } from '@/lib/db/repo';
import { lastGood } from '@/lib/last-good';
import { isBotAgent } from '@/lib/bots';

// What every public page needs: public settings, categories and places with live counts. One read, shared for a
// minute, with the last good copy when the database is slow (kit sharedRead).
export interface Category { id: string; name: string; blurb: string; examples: string; deposit_cents: number; count: number }
export interface Place { id: string; name: string; gta: boolean; count: number }
export interface NavLink { area: 'header' | 'footer'; label: string; href: string }
export interface Boot { settings: Record<string, unknown>; categories: Category[]; places: Place[]; copy: Record<string, string>; sig: number; nav?: NavLink[] }
let at = 0;
export async function boot(): Promise<Boot> {
  const fresh = Date.now() - at > 60_000;
  const b = await sharedRead<Boot>('boot', async () => { at = Date.now(); return api<Boot>('site_boot'); }, fresh ? Date.now() + 10 * 60_000 : Date.now());
  return b;
}
export const setting = <T = string>(b: Boot, key: string, fallback: T): T => (b.settings[key] === undefined || b.settings[key] === '' ? fallback : (b.settings[key] as T));
/** Public copy by key from the translatable table, with the code's wording as the fallback. */
export const t = (b: Boot, key: string, fallback: string): string => b.copy[key] ?? fallback;

export interface Card { id: string; slug: string; title: string; price_day_cents: number; price_week_cents: number | null; currency?: string; sale_mode?: 'rent' | 'sell' | 'both'; sale_price_cents?: number | null; sale_was_cents?: number | null; clearance?: boolean; sold_out?: boolean; category_id: string; category: string; place_id: string; place: string; condition: string; published_at: string; status: string; seo_title: string | null; seo_description: string | null; seo_manual: boolean; photo: { key: string; alt: string } | null; featured?: boolean; promoted?: string }
export interface Facts { count: number; min_cents: number | null; max_cents: number | null; median_cents: number | null; newest_at: string | null; weekly_count: number; listers: number; lastmod: string | null; currency?: string; for_sale?: boolean }
export interface SearchResult { rows: Card[]; facts: Facts; page: number; per: number; filters?: Array<{ key: string; label: string; kind: string; values: Array<{ value: string; count: number }> }> }
/** The promoted slots for a page (YP-34): counted as shown on the server, not for bots. Never breaks the page. */
export async function promoted(p: { category?: string; place?: string; q?: string }, exclude: string[]): Promise<Card[]> {
  const ua = (await headers()).get('user-agent');
  return api<Card[]>('promo_serve', { ...p, exclude, bot: isBotAgent(ua) }).catch(() => []);
}
/** Listings featured on the home page (YP-29). */
export const featuredHome = () => api<Card[]>('featured_home').catch(() => [] as Card[]);
export const search = (p: { category?: string; place?: string; q?: string; sort?: string; page?: number; per?: number; attrs?: Record<string, string>; sale?: string; price_min?: string; price_max?: string }) => lastGood(`search:${JSON.stringify(p)}`, () => api<SearchResult>('listing_search', p));

export interface SeoPages { min: number; all: { count: number; lastmod: string | null }; categories: Array<{ id: string; count: number; lastmod: string }>; places: Array<{ id: string; count: number; lastmod: string }>;
  pairs: Array<{ category: string; place: string; count: number; lastmod: string }>; listings: Array<{ slug: string; lastmod: string; title: string; photo: string | null }> }
export const seoPages = () => sharedRead<SeoPages>('seo_pages', () => api<SeoPages>('seo_pages'));
export const media = (key: string) => `/media/${key}`;

/** Admin-written pages, blog posts and FAQ answers (YP-17). */
export interface ContentRow { slug: string; title: string; summary: string; body: string | null; image: string | null; published_at: string; updated_at: string; path: string }
export interface ContentOne { kind: string; slug: string; title: string; body: string; meta_title: string | null; meta_description: string | null; image: string | null; published_at: string; updated_at: string; path: string }
export const contentList = (kind: 'page' | 'post' | 'faq') => sharedRead<ContentRow[]>(`content_${kind}`, () => api<ContentRow[]>('content_list', { kind }));
export const contentGet = (kind: 'page' | 'post', slug: string) => lastGood(`content:${kind}:${slug.slice(0, 80)}`, () => api<ContentOne | null>('content_get', { kind, slug: slug.slice(0, 80) }));

/** Collections, the home page slides and the suggestions on a listing page (YP-28). */
export interface CollectionRow { slug: string; title: string; blurb: string; count: number; lastmod: string; photo: { key: string; alt: string } | null }
export interface Slide { id: string; title: string; body: string; href: string; photo: { key: string; alt: string } | null }
export const collections = () => api<CollectionRow[]>('collections').catch(() => [] as CollectionRow[]);
export const homeSlides = () => api<Slide[]>('home_slides').catch(() => [] as Slide[]);
/** The promo code running now that Marketing chose to show (0136), or none. */
export const promoLive = () => api<{ code: string; label: string | null; kind: 'percent' | 'flat' | 'fee_percent'; value: number; expires_at: string } | null>('promo_live').catch(() => null);
export const listingRecos = (slug: string) => api<Card[]>('listing_recos', { slug }).catch(() => [] as Card[]);

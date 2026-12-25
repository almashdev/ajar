// One card of the marketplace feed, whatever it comes from: a member's listing, an item of a rental shop, a CarmaCars.ca car,
// or a stay, boat or chauffeur of Boook.ca. app.api_feed answers rows of this shape; every page and the app draw them alike.
export type FeedSource = 'listing' | 'shop' | 'car' | 'boook';
export type PriceUnit = 'hour' | 'day' | 'night' | 'weekend' | 'week' | 'month' | 'flat';
export interface PhotoFrom { name: string; url: string }
/** The real photo, or an example of the kind. A photo of another website may fail to load: then the fallback, an example, is drawn. */
export interface Img { src: string; alt: string; example: boolean; /** "Photo: Sample Tents", when the card does not name the shop already */ credit?: string; fallback?: { src: string; alt: string } }
export interface FeedRow {
  src: FeedSource; id: string; title: string; category_id: string;
  /** the fine kind of a shop item (scripts/sourcing/item-words.ts), for its example photo */ tag: string | null;
  /** the main kind its name says (app.title_facts): Drills, Pontoon boats */ kind?: string | null;
  /** in cents, exactly as published by whoever rents it out; null means "Ask for price" */ price: number | null; unit: PriceUnit | null; currency: string;
  /** a real photo of this very thing: a media key or a full address; null means an example photo */ photo: string | null; photo_alt: string | null;
  /** whose website the photo is from, and the page it stands on; null for a photo somebody uploaded here */ photo_from: PhotoFrom | null;
  place: string | null; region: string | null; km: number | null;
  /** the shop, or the lister's first name */ by: string | null; by_url: string | null;
  /** where the card leads */ url: string; external: boolean; rating: number | null; reviews: number;
  /** the picture to draw, chosen by the server (picture.ts) */ img?: Img | null;
  /** a paid place says so */ sponsored?: boolean;
}
export interface FeedAsk { q?: string; category?: string; place?: string; lat?: number; lng?: number; km?: number; min?: number; max?: number; src?: FeedSource; sort?: 'near' | 'price_asc' | 'price_desc' | 'new'; page?: number; per?: number; /** the days, YYYY-MM-DD: only members' listings say if they are free */ start?: string; end?: string; /** the filters (features/feed/filters.ts): any of "a,b", or "4+" for at least four */ attrs?: Record<string, string> }
export interface FeedRead { rows: FeedRow[]; /** another page exists */ more: boolean; total: number; /** the total is a floor */ over: boolean; cats: Array<{ id: string; n: number }>; /** how far it looked */ km?: number }
export const NO_FEED: FeedRead = { rows: [], more: false, total: 0, over: false, cats: [] };

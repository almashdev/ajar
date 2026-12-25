// One card of the marketplace feed, whatever it comes from: a member's listing, an item of a rental shop, a CarmaCars.ca car,
// or a stay, boat or chauffeur of Boook.ca. app.api_feed answers rows of this shape; every page and the app draw them alike.
export type FeedSource = 'listing' | 'shop' | 'car' | 'boook';
export type PriceUnit = 'hour' | 'day' | 'night' | 'weekend' | 'week' | 'month' | 'flat';
export interface FeedRow {
  src: FeedSource; id: string; title: string; category_id: string;
  /** the fine kind of a shop item (scripts/sourcing/item-words.ts), for its example photo */ tag: string | null;
  /** in cents, exactly as published by whoever rents it out; null means "Ask for price" */ price: number | null; unit: PriceUnit | null; currency: string;
  /** a real photo of this very thing: a media key or a full address; null means an example photo */ photo: string | null; photo_alt: string | null;
  place: string | null; region: string | null; km: number | null;
  /** the shop, or the lister's first name */ by: string | null; by_url: string | null;
  /** where the card leads */ url: string; external: boolean; rating: number | null; reviews: number;
}
export interface FeedAsk { q?: string; category?: string; place?: string; lat?: number; lng?: number; km?: number; min?: number; max?: number; src?: FeedSource; sort?: 'near' | 'price_asc' | 'price_desc' | 'new'; page?: number; per?: number }
export interface FeedRead { rows: FeedRow[]; /** another page exists */ more: boolean; total: number; /** the total is a floor */ over: boolean; cats: Array<{ id: string; n: number }> }
export const NO_FEED: FeedRead = { rows: [], more: false, total: 0, over: false, cats: [] };

import { money } from '../../lib/format.ts';
const per = (u: string) => (u === 'hour' ? 'an hour' : `a ${u}`);

// Stays, boats, jet skis and chauffeurs: the ones posted on Ajar and the ones that live on Boook.ca, in one list. Each opens
// its own page: here, or on Boook.ca, where its calendar and its booking are.
export type Kind = 'stay' | 'boat' | 'jet_ski' | 'chauffeur';
export interface SupplyRow { id: string; kind: Kind; title: string; business: string; town: string | null; region: string; price_cents: number | null; price_unit: string | null; photo: string | null; url: string; home: 'ajar' | 'boook' }
export interface SupplyRead { total: number; kinds: Partial<Record<Kind, number>>; towns: string[]; rows: SupplyRow[] }
export const NONE: SupplyRead = { total: 0, kinds: {}, towns: [], rows: [] };
export const PATH = '/stays-boats-chauffeurs';
export const KINDS: Array<[Kind, string, string]> = [['stay', 'Small stays', 'Small stay'], ['boat', 'Boats', 'Boat'], ['jet_ski', 'Jet skis', 'Jet ski'], ['chauffeur', 'Chauffeurs', 'Chauffeur']];
export const kindWord = (k: Kind) => KINDS.find((x) => x[0] === k)?.[2] ?? 'Rental';
/** The kinds a category page shows; null: that category has none. */
export const kindsOfCategory = (id: string): Kind[] | null => (id === 'stays' ? ['stay'] : id === 'boats-watercraft' ? ['boat', 'jet_ski'] : id === 'chauffeur' ? ['chauffeur'] : null);
export const priceText = (r: Pick<SupplyRow, 'price_cents' | 'price_unit'>) => (r.price_cents === null ? 'Ask for the price' : `${money(r.price_cents)}${r.price_unit ? ` ${per(r.price_unit)}` : ''}`);
export const photoUrl = (r: Pick<SupplyRow, 'photo' | 'home'>) => (!r.photo ? null : r.home === 'ajar' ? `/media/${r.photo}` : r.photo);
export const kindOf = (v: unknown): Kind | undefined => (KINDS.some((k) => k[0] === v) ? (v as Kind) : undefined);

interface Own { id: string; kind: Kind; title: string; business: string; town: string; region: string; country: string; lat: number | null; lng: number | null; price_cents: number | null; price_unit: string; photos: string[]; slug: string; updated_at: string }
/** One item of our public feed, in the shape the kit reads (SupplyItem). */
export const feedItem = (r: Own, origin: string) => ({
  id: r.id, kind: r.kind, title: r.title.slice(0, 160), business: r.business.slice(0, 160), town: r.town, region: r.region, country: r.country, lat: r.lat, lng: r.lng, price_cents: r.price_cents,
  price_unit: r.price_cents === null ? null : r.price_unit, photos: r.photos.map((k) => `${origin}/media/${k}`), url: `${origin}/listing/${r.slug}`, home: 'ajar' as const, claimed: true, updated_at: new Date(r.updated_at).toISOString()
});
export type OwnFeed = { items: Own[]; next: string | null };

// The two lists the tick reads (0151), one line each on the site health page of the website and the app.
export interface FeedState { home: 'cars' | 'boook'; on: boolean; read_at: string | null; items: number; told: number; change_at: string | null; added: number; changed: number; removed: number; error: string | null }
export function feedLine(f: FeedState, at: (iso: string) => string): string {
  const name = f.home === 'cars' ? 'Cars from CarmaCars.ca' : 'Listings from Boook.ca';
  if (!f.on) return `${name}: reading is switched off.`;
  const change = f.change_at ? `last change ${at(f.change_at)} (${f.added} added, ${f.changed} changed, ${f.removed} removed)` : 'no change yet';
  return `${name}: ${f.items} shown${f.told !== f.items ? `, the list says ${f.told}` : ''}; last good read ${f.read_at ? at(f.read_at) : 'never'}; ${change}${f.error ? `; last try failed: ${f.error}` : ''}`;
}

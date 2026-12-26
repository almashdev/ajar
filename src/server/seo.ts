import 'server-only';
import { permanentRedirect } from 'next/navigation';
import { cache } from 'react';
import { sharedRead } from '@almash/kit/src/db/repo.ts';
import { lastGood } from '@/lib/last-good';
import { retiredSlug } from '@/lib/retired';
import { api } from '@/lib/db/repo';
import type { RentModel, Term } from '@/features/seo/estimate';
import { label } from '@/features/seo/words';

// Reads for the programmatic pages (migration 0091). Public data only; the live numbers are real listings.
export interface Live { count: number; listers: number; min_cents: number | null; max_cents: number | null; median_cents: number | null; lastmod: string | null }
export interface ItemRow { slug: string; category_id: string; kind: 'type' | 'model' | 'book'; name: string; brand: string | null; buy_cents: number | null; buy_basis: string; facts: ItemFacts; popular: boolean; rank: number; vs_rank: number | null; source: string; source_url: string | null; license: string | null; lastmod: string; fact_count: number }
export interface ItemFacts { uses?: string[]; tip?: string; season?: string[]; group?: string; options?: string[]; also_called?: string[]; [k: string]: unknown }
export interface ItemData {
  item: ItemRow; category: { id: string; name: string; blurb: string }; model: (RentModel & { basis: string }) | null;
  min_listings: number; vs_pool: number; lend_pool: number; km: number; commission_percent: number; live: Live;
  place: { slug: string; name: string; lat: number | null; lng: number | null; region: string | null; country: string; admin1: string | null; feature: string; open: boolean } | null;
  related: Array<{ slug: string; name: string; buy_cents: number | null; popular: boolean; fact_count: number; vs_rank: number | null }>;
}
const readItem = cache((slug: string, place: string | undefined) => lastGood(`seo_item:${slug}:${place ?? ''}`, () => api<ItemData | { hidden: true; category_id: string; moved?: string | null } | null>('seo_item', { slug, ...(place ? { place } : {}) })));
/** One item a visitor may open; null for an unknown item and for one that is hidden (migration 0130). */
export async function seoItem(slug: string, place?: string): Promise<ItemData | null> {
  const d = await readItem(slug, place);
  if (!d || 'hidden' in d) return null;
  // the taxonomies write Title Case; a page writes "Air compressor"
  return { ...d, item: { ...d.item, name: label(d.item.name, d.item.kind) }, related: d.related.map((x) => ({ ...x, name: d.item.kind === 'book' ? x.name : label(x.name) })) };
}
/** One permanent redirect, in one step: another word for an item goes to the same page of that item (`to` builds it) or to its
    category of the feed (migration 0161), and a hidden item to its category of the catalogue (REQ-029). */
export async function redirectIfHidden(slug: string, to: (slug: string) => string): Promise<void> {
  const d = await gone(slug);
  if (d) permanentRedirect(d.moved === undefined ? `/catalogue/${d.category_id}` : d.moved ? to(d.moved) : `/rent/${d.category_id}`);
}
const gone = async (slug: string) => { const d = /^[a-z0-9][a-z0-9-]{1,119}$/.test(slug) ? await readItem(slug, undefined) : null; return d && 'hidden' in d ? d : null; };
/** Was this item shown once, and is it no longer, or under another address? */
export const isGone = async (slug: string): Promise<boolean> => !!(await gone(slug));
export interface CatalogueData { total: number; letters: Array<{ letter: string; n: number }>; items: Array<{ slug: string; name: string; kind: string; buy_cents: number | null; popular: boolean; fact_count: number }> }
export async function seoCatalogue(p: { category: string; letter?: string; limit?: number; offset?: number }): Promise<CatalogueData> {
  const d = await lastGood(`seo_catalogue:${JSON.stringify(p)}`, () => api<CatalogueData>('seo_catalogue', p));
  return { ...d, items: d.items.map((x) => ({ ...x, name: label(x.name, x.kind as 'type') })) };
}
export interface PlaceData {
  kind: 'place'; place: { slug: string; name: string; country: string; admin1: string | null; feature: string; region: string | null; lat: number | null; lng: number | null; population: number | null; source: string };
  open: boolean; km: number; min_listings: number; live: Live | null; by_category: Array<{ id: string; name: string; live: Live }>;
  nearby: Array<{ slug: string; name: string; km: number }>; region: { slug: string; name: string } | null;
}
export interface RegionList { kind: 'region'; region: { slug: string; name: string; country: string; admin1: string }; country: { slug: string; name: string } | null; open: boolean; total: number; letters: Array<{ letter: string; n: number }>; places: Array<{ slug: string; name: string; feature: string; population: number | null }> }
export interface CountryData { kind: 'country'; country: { slug: string; name: string; code: string }; open: boolean; regions: Array<{ slug: string; name: string; admin1: string; places: number }> }
export interface CountriesData { kind: 'countries'; countries: Array<{ slug: string; name: string; code: string; open: boolean; regions: number }> }
export async function seoGeo(p: { slug?: string; letter?: string; limit?: number; offset?: number }): Promise<PlaceData | RegionList | CountryData | CountriesData | null> {
  const d = await lastGood(`seo_geo:${JSON.stringify(p)}`, () => api<PlaceData | RegionList | CountryData | CountriesData | null>('seo_geo', p));
  // no link to an address that redirects: a place that is not served, or a town listed twice
  const stands = <T extends { slug: string }>(rows: T[]) => rows.filter((x) => !retiredSlug(x.slug));
  return d?.kind === 'place' ? { ...d, nearby: stands(d.nearby) } : d?.kind === 'region' ? { ...d, places: stands(d.places) } : d;
}
export const seoTerms = () => sharedRead<Term[]>('seo_terms', () => api<Term[]>('seo_terms'));

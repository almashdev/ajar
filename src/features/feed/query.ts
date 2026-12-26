import { SORT_WORDS } from '@almash/kit/browse';
import { todayIso } from '../../lib/dates.ts';
import { keptAcross } from './filters.ts';
import type { FeedAsk } from './types.ts';

// What the address of a feed page asks for, and back. Pure: the pages, the "more" route and the tests use it.
export type SP = Record<string, string | string[] | undefined>;
export type Sort = NonNullable<FeedAsk['sort']>;
export interface FeedQuery { q?: string; category?: string; place?: string; km?: number; min?: number; max?: number; /** the first and last day */ start?: string; end?: string; sort: Sort; page: number; attrs?: Record<string, string> }
/** What the page itself decides; these never go into the address. */
export interface Fixed { category?: string; place?: string }
export const PER = 36, LAST_PAGE = 60;
export const ANYWHERE = 20100;
export const DISTANCES: Array<[number, string]> = [[10, 'Within 10 km'], [25, 'Within 25 km'], [50, 'Within 50 km'], [100, 'Within 100 km'], [ANYWHERE, 'All of Canada']];
export const SORTS: Array<[Sort, string]> = [['near', SORT_WORDS.near], ['price_asc', SORT_WORDS.low], ['price_desc', SORT_WORDS.high], ['new', SORT_WORDS.new]];
export const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? '';

export function readQuery(sp: SP, fixed: Fixed = {}): FeedQuery {
  const get = (k: string) => one(sp[k]).trim(), dollars = (k: string) => (/^[0-9]{1,6}$/.test(get(k)) ? Number(get(k)) : undefined), id = (k: string) => (/^[a-z][a-z0-9-]{1,59}$/.test(get(k)) ? get(k) : undefined);
  // several ticks of one filter arrive as the same name again
  const ticks = (k: string) => [...new Set((Array.isArray(sp[k]) ? sp[k] : [sp[k] ?? '']).flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean))].slice(0, 12).join(',').slice(0, 300);
  const attrs = Object.fromEntries(Object.keys(sp).filter((k) => /^a_[a-z][a-z0-9_]{1,29}$/.test(k) && ticks(k)).slice(0, 12).map((k) => [k.slice(2), ticks(k)]));
  const km = Number(get('km')), sort = SORTS.find(([k]) => k === (get('sort') === 'newest' ? 'new' : get('sort')))?.[0] ?? 'near';
  const out: FeedQuery = { sort, page: Math.min(Math.max(Math.trunc(Number(get('page'))) || 1, 1), LAST_PAGE) };
  const put = <K extends keyof FeedQuery>(k: K, v: FeedQuery[K] | undefined) => { if (v !== undefined && v !== '') out[k] = v; };
  put('q', get('q').slice(0, 80)); put('category', fixed.category ?? id('category')); put('place', fixed.place ?? id('place'));
  put('km', DISTANCES.some(([k]) => k === km) ? km : undefined); put('min', dollars('price_min')); put('max', dollars('price_max'));
  const days = daysOf(get('start'), get('end')); if (days) [out.start, out.end] = days;
  // another category chosen in the panel: the filters of the last one (`was`) go
  const kept = id('was') && id('was') !== out.category ? keptAcross(attrs) : Object.keys(attrs).length ? attrs : undefined;
  if (kept) out.attrs = kept;
  return out;
}
const ISO = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Days that make sense: from today on, the last not before the first, at most three months. One day alone is that day. */
export function daysOf(start: string, end: string, today = todayIso()): [string, string] | null {
  if (!ISO.test(start) || start < today) return null;
  const to = ISO.test(end) ? end : start, n = (Date.parse(to) - Date.parse(start)) / 86_400_000;
  return n >= 0 && n <= 91 ? [start, to] : null;
}
/** The address of the same feed with something changed. */
export function hrefOf(base: string, q: FeedQuery, over: Partial<FeedQuery> = {}, fixed: Fixed = {}): string {
  const n = { ...q, ...over }, p = new URLSearchParams();
  if (n.q) p.set('q', n.q);
  if (!fixed.category && n.category) p.set('category', n.category);
  if (!fixed.place && n.place) p.set('place', n.place);
  if (n.min !== undefined) p.set('price_min', String(n.min));
  if (n.max !== undefined) p.set('price_max', String(n.max));
  if (n.km) p.set('km', String(n.km));
  if (n.start) { p.set('start', n.start); p.set('end', n.end ?? n.start); }
  if (n.sort !== 'near') p.set('sort', n.sort);
  for (const [k, v] of Object.entries(n.attrs ?? {})) p.set(`a_${k}`, v);
  if (n.page > 1) p.set('page', String(n.page));
  return p.size ? `${base}?${p}` : base;
}
export const filtered = (q: FeedQuery): boolean => q.min !== undefined || q.max !== undefined || q.km !== undefined || q.sort !== 'near' || !!q.start || !!q.attrs;

// The same question for the route that brings the next page.
const NUM = ['lat', 'lng', 'km', 'min', 'max', 'page', 'per'] as const, TXT = ['q', 'category', 'place', 'src', 'start', 'end', 'sort'] as const;
export function askParams(a: FeedAsk): string {
  const p = new URLSearchParams();
  for (const k of [...TXT, ...NUM]) if (a[k] !== undefined) p.set(k, String(a[k]));
  for (const [k, v] of Object.entries(a.attrs ?? {})) p.set(`a_${k}`, v);
  return p.toString();
}
export function readAsk(p: URLSearchParams): FeedAsk {
  const out: Record<string, unknown> = {};
  for (const k of NUM) { const v = p.get(k); if (v && Number.isFinite(Number(v))) out[k] = k === 'lat' || k === 'lng' ? Number(v) : Math.trunc(Number(v)); }
  const fits: Record<string, RegExp> = { category: /^[a-z0-9,-]{2,120}$/, place: /^[a-z][a-z0-9-]{1,59}$/, src: /^(listing|shop|car|boook)$/, start: ISO, end: ISO, sort: /^(near|price_asc|price_desc|new)$/ };
  for (const k of TXT) { const v = p.get(k)?.trim(); if (v && (k === 'q' || fits[k]!.test(v))) out[k] = v.slice(0, 120); }
  if (typeof out.lat === 'number' && Math.abs(out.lat) > 90) delete out.lat;
  if (typeof out.lng === 'number' && Math.abs(out.lng) > 180) delete out.lng;
  const attrs = [...p].filter(([k, v]) => /^a_[a-z][a-z0-9_]{1,29}$/.test(k) && v).slice(0, 12).map(([k, v]) => [k.slice(2), v.slice(0, 300)]);
  if (attrs.length) out.attrs = Object.fromEntries(attrs);
  return out as FeedAsk;
}

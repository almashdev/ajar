import type { VizSection, VizStat } from '@almash/kit/seo-viz';
import { dayWord, money } from '@/lib/format';
import type { ItemData, ItemFacts, Live } from '@/server/seo';

// REQ-081: the data of Ajar's SEO pages as sections for the kit's board (@almash/kit/seo-viz). Every figure here is one the
// page's own text already states; nothing is added. The page keeps its headings, links and structured data.
type Row = { label: string; rentCents: number; shareOfBuy: number | null };
const up = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Estimated rent a day, price new, break-even, and the cost by rental length (as bars and as the full table). */
export function priceSection(o: { day: number | null; buy: number | null; be: number | null; rows: Row[]; basis: string; heading?: string; first?: string; empty?: string }): VizSection {
  const stats: VizStat[] = [];
  if (o.day) stats.push({ value: money(o.day), unit: 'a day', label: 'estimated rental price', icon: 'dollar', key: true });
  if (o.buy) stats.push({ value: money(o.buy), label: 'estimated price to buy new', icon: 'tag', key: true });
  if (o.be) stats.push({ value: String(o.be), unit: 'days', label: 'of renting cost as much as buying', icon: 'clock', key: true });
  const share = o.rows.some((x) => x.shareOfBuy !== null);
  return {
    id: 'price', heading: o.heading ?? 'Estimated rental price and purchase price', icon: 'dollar',
    paras: [o.day ? `Estimates, not quotes. ${o.basis} Real prices are set by each lister and shown on their listing.` : (o.empty ?? 'We have no price estimate for this item yet.')],
    stats: stats.length ? stats : undefined,
    chart: o.rows.length ? { caption: 'Estimated cost by rental length', bars: o.rows.map((x) => ({ label: up(x.label), value: x.rentCents, text: money(x.rentCents) })) } : undefined,
    table: o.rows.length ? { head: [o.first ?? 'Rental length', 'Estimated cost', ...(share ? ['Share of a new one'] : [])], rows: o.rows.map((x) => [up(x.label), money(x.rentCents), ...(share ? [x.shareOfBuy !== null ? `${x.shareOfBuy}%` : ''] : [])]) } : undefined
  };
}

/** Live listings in range: count, lowest and typical day price, listers. */
export function liveSection(o: { heading: string; live: Live; where: string; min: number; links?: Array<{ href: string; label: string }> }): VizSection {
  const l = o.live;
  if (!l.count) return { id: 'live', heading: o.heading, icon: 'pin', paras: [`No live listings ${o.where} yet. Prices on this page are estimates.`], links: [{ href: '/list-your-items', label: 'Be the first to list one' }, ...(o.links ?? [])] };
  return {
    id: 'live', heading: o.heading, icon: 'pin',
    paras: l.count < o.min ? [`Only ${l.count} so far, so treat these as a first look.`] : [],
    stats: [
      { value: String(l.count), label: l.count === 1 ? 'live listing' : 'live listings', icon: 'pin', key: true },
      { value: money(l.min_cents), unit: 'a day', label: 'lowest price', icon: 'tag' },
      { value: money(l.median_cents), unit: 'a day', label: 'typical price', icon: 'dollar', key: true },
      { value: String(l.listers), label: l.listers === 1 ? 'lister' : 'listers', icon: 'users' }
    ],
    links: o.links
  };
}

/** The facts of a search (a category in a place, or a place). */
export function searchSection(f: { count: number; min_cents: number | null; max_cents: number | null; median_cents: number | null; listers: number; weekly_count: number; currency?: string | null; for_sale?: boolean }, heading: string, category?: string): VizSection[] {
  if (!f.count) return [];
  const cur = f.currency ?? 'CAD', per = f.for_sale ? '' : `a ${dayWord(category)}`;
  const stats: VizStat[] = [
    { value: String(f.count), label: f.count === 1 ? 'listing live now' : 'listings live now', icon: 'pin', key: true },
    { value: money(f.min_cents, cur), unit: per, label: 'lowest price', icon: 'tag' },
    { value: money(f.median_cents, cur), unit: per, label: 'typical price', icon: 'dollar', key: true },
    { value: String(f.listers), label: f.listers === 1 ? 'lister nearby' : 'listers nearby', icon: 'users' }
  ];
  if (f.weekly_count > 0) stats.push({ value: String(f.weekly_count), label: 'with a weekly price', icon: 'calendar' });
  return [{ id: 'facts', heading, icon: 'chart', paras: [], stats }];
}

/** What is known about the item itself and the ones people rent beside it, so two items' pages do not read the same (REQ-112). */
export function itemSection(f: ItemFacts, related: ItemData['related'], o: { heading: string; links: (slug: string) => string }): VizSection[] {
  const rows = [['Used for', (f.uses ?? []).join(', ')], ['Kinds', (f.options ?? []).slice(0, 6).join(', ')], ['Busiest', (f.season ?? []).join(', ')]].filter((r) => r[1]).map((r) => [r[0]!, up(r[1]!)]);
  const links = related.filter((x) => x.buy_cents).slice(0, 5).map((x) => ({ href: o.links(x.slug), label: x.name }));
  if (!rows.length && !f.tip) return [];
  return [{ id: 'item', heading: o.heading, icon: 'users', paras: f.tip ? [f.tip] : [], table: rows.length ? { head: ['About it', 'What we know'], rows } : undefined, links: links.length ? links : undefined }];
}

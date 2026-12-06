// REQ-026 / REQ-081: the data cards of a place page. Shared neighbourhood cards come from the kit layer (census, climate,
// daylight, nearby); a card with no dataset is hidden. Ajar's own cards are built from live listings only, each with its source.
import { makeCtx, placeBoard, type Source } from '@almash/kit/src/place-data/index.ts';
import type { VizSection } from '@almash/kit/src/seo-viz/types.ts';
import { money } from '../../lib/format.ts';
import type { Live, PlaceData } from '@/server/seo';

export const PLACE_BLOCKS = ['people', 'age', 'dwellings', 'tenure', 'built', 'income', 'languages', 'commute', 'climate', 'daylight', 'nearby'] as const;
const AJAR: Source = { name: 'Ajar live listings', url: 'https://ajar.rent/rent' };

/** Ajar's own card: what is listed near the place right now. Hidden when nothing is listed. */
export function supplyCard(name: string, km: number, live: Live | null, byCategory: Array<{ id: string; name: string; live: Live }>, min: number): { section: VizSection; sources: Source[] } | null {
  if (!live || !live.count) return null;
  const rows = byCategory.filter((c) => c.live.count > 0).sort((a, b) => b.live.count - a.live.count).slice(0, 8);
  const section: VizSection = {
    id: 'supply', heading: `What is listed near ${name}`, icon: 'map',
    paras: [`${live.count} live ${live.count === 1 ? 'listing' : 'listings'} within ${km} km of ${name}, from ${live.listers} ${live.listers === 1 ? 'lister' : 'listers'}.${live.count < min ? ' Only a few so far, so treat these as a first look.' : ''}`],
    stats: [
      { value: String(live.count), label: 'Live listings', key: true },
      ...(live.min_cents !== null ? [{ value: money(live.min_cents), unit: 'a day', label: 'Lowest price' }] : []),
      ...(live.median_cents !== null ? [{ value: money(live.median_cents), unit: 'a day', label: 'Typical price' }] : [])
    ],
    ...(rows.length > 1 ? { chart: { caption: 'Live listings by category', bars: rows.map((c) => ({ label: c.name, value: c.live.count, text: String(c.live.count) })) } } : {})
  };
  return { section, sources: [AJAR] };
}

/** Every card for a place page, in order, with the de-duplicated sources. Nothing without a source is returned. */
export function placeSections(d: PlaceData): { sections: VizSection[]; sources: Source[] } {
  const p = d.place;
  const ref = { slug: p.slug, name: p.name, lat: p.lat, lng: p.lng, kind: p.feature, parent: d.region?.slug ?? null };
  const near = d.nearby.map((n) => ({ slug: n.slug, name: n.name, lat: null, lng: null, kind: 'place' }));
  const shared = placeBoard(makeCtx(ref, near), PLACE_BLOCKS);
  const sections = shared.sections.map((s) => s.links ? { ...s, links: s.links.map((l) => ({ ...l, href: l.href.replace(/^\/in\//, '/where/') })) } : s);
  const own = supplyCard(p.name, d.km, d.live, d.by_category, d.min_listings);
  const out = own ? [own.section, ...sections] : sections;
  const seen = new Map<string, Source>(); for (const s of [...(own?.sources ?? []), ...shared.sources]) seen.set(s.name, s);
  return { sections: out, sources: [...seen.values()] };
}

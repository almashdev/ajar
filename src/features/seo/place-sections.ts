// REQ-026 / REQ-081: the data cards of a place page. Shared neighbourhood cards come from the kit layer (census, climate,
// daylight, nearby); a card with no dataset is hidden. Ajar's own cards are built from live listings only, each with its source.
import { makeCtx, placeBoard, type Source } from '@almash/kit/src/place-data/index.ts';
import type { VizSection } from '@almash/kit/src/seo-viz/types.ts';
import type { PlaceData } from '@/server/seo';

export const PLACE_BLOCKS = ['people', 'age', 'dwellings', 'tenure', 'built', 'income', 'languages', 'commute', 'climate', 'daylight', 'bylaws', 'holidays', 'observances', 'nearby'] as const;
/** Every card for a place page, in order, with the de-duplicated sources. Nothing without a source is returned. */
export function placeSections(d: PlaceData): { sections: VizSection[]; sources: Source[] } {
  const p = d.place;
  const ref = { slug: p.slug, name: p.name, lat: p.lat, lng: p.lng, kind: p.feature, parent: d.region?.slug ?? null };
  const near = d.nearby.map((n) => ({ slug: n.slug, name: n.name, lat: null, lng: null, kind: 'place' }));
  const shared = placeBoard(makeCtx(ref, near), PLACE_BLOCKS);
  const sections = shared.sections.map((s) => s.links ? { ...s, links: s.links.map((l) => ({ ...l, href: l.href.replace(/^\/in\//, '/where/') })) } : s);
  return { sections, sources: shared.sources };
}

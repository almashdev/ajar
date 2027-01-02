// REQ-026 / REQ-081: the data cards of a place page. Shared neighbourhood cards come from the kit layer (census, climate,
// daylight, nearby); a card with no dataset is hidden. Ajar's own cards are built from live listings only, each with its source.
import { makeCtx, placeBoard, type Source } from '@almash/kit/src/place-data/index.ts';
import type { VizSection } from '@almash/kit/src/seo-viz/types.ts';
import type { PlaceData } from '@/server/seo';
import { cityOf, hoursOf, lightOf, onTorontoTime } from './place-cards.ts';

export const PLACE_BLOCKS = ['people', 'age', 'dwellings', 'tenure', 'built', 'income', 'languages', 'commute', 'climate', 'daylight', 'bylaws', 'holidays', 'observances', 'nearby'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Every card for a place page, in order, with the de-duplicated sources. Nothing without a source is returned. */
export function placeSections(d: PlaceData): { sections: VizSection[]; sources: Source[] } {
  const p = d.place;
  const ref = { slug: p.slug, name: p.name, lat: p.lat, lng: p.lng, kind: p.feature, parent: (p.feature === 'neighbourhood' ? cityOf(p.slug) : null) ?? d.region?.slug ?? null };
  const near = d.nearby.map((n) => ({ slug: n.slug, name: n.name, lat: null, lng: null, kind: 'place' }));
  const shared = placeBoard(makeCtx(ref, near), PLACE_BLOCKS);
  const sections = shared.sections.flatMap((s) => {
    // the kit writes sunrise and sunset on Ontario's clock: anywhere else only the length of the day stands
    if (s.id !== 'daylight' || p.lat === null || p.lng === null || onTorontoTime(p.slug, Number(p.lng))) return [s];
    const at = { slug: p.slug, lat: Number(p.lat), lng: Number(p.lng) }, y = new Date().getUTCFullYear();
    const rows = MONTHS.flatMap((m, i) => { const l = lightOf(at, y, i); return l ? [[m, hoursOf(l.minutes)]] : []; });
    return [{ ...s, paras: [`How long the sun is up in ${p.name} on the 15th of each month, worked out from its latitude.`], table: { head: ['Month', 'Daylight'], rows } }];
  }).map((s) => s.links ? { ...s, links: s.links.map((l) => ({ ...l, href: l.href.replace(/^\/in\//, '/where/') })) } : s);
  return { sections, sources: shared.sources };
}

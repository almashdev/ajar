// The URL grammar of the programmatic pages. One place for every path the site builds and reads, so a link can never
// point at a shape the router does not parse.
//   /catalogue                         every category and its items
//   /catalogue/<category>[/<letter>]   one category's items, by first letter
//   /rent-a/<item>                     one item
//   /rent-a/<item>/in/<place>          the item in a place
//   /rent-a/<item>/for/<term>          the item for an occasion, an audience or a season
//   /rent-a/<item>/for/<term>/in/<place>  the same in a place (the full grid: item x term x place)
//   /rent-a/<item>/vs/<other item>     two items of one category side by side (alphabetical order is canonical)
//   /rent-a/<item>/vs/<other>/in/<place>  the same pair in a place
//   /rent-vs-buy/<item>                what renting costs against buying
//   /earn/<item>[/<place>]             what an owner can earn listing it
//   /where[/<slug>]                    places: a country, region, city or neighbourhood by its shared slug
export const SLUG = /^[a-z0-9][a-z0-9-]{1,119}$/;
export type ItemRoute =
  | { kind: 'item' }
  | { kind: 'place'; place: string }
  | { kind: 'term'; term: string }
  | { kind: 'termplace'; term: string; place: string }
  | { kind: 'vs'; other: string }
  | { kind: 'vsplace'; other: string; place: string };

/** The part of a /rent-a path after the item slug; null when it is not a shape the site serves. */
export function parseItemRest(rest: readonly string[] | undefined): ItemRoute | null {
  const r = rest ?? [];
  if (r.length === 0) return { kind: 'item' };
  if (r.length === 4) return r[2] === 'in' && SLUG.test(r[1]!) && SLUG.test(r[3]!) ? (r[0] === 'for' ? { kind: 'termplace', term: r[1]!, place: r[3]! } : r[0] === 'vs' ? { kind: 'vsplace', other: r[1]!, place: r[3]! } : null) : null;
  if (r.length !== 2 || !SLUG.test(r[1]!)) return null;
  if (r[0] === 'in') return { kind: 'place', place: r[1]! };
  if (r[0] === 'for') return { kind: 'term', term: r[1]! };
  if (r[0] === 'vs') return { kind: 'vs', other: r[1]! };
  return null;
}
export const itemPath = (item: string, route: ItemRoute = { kind: 'item' }): string => {
  const base = `/rent-a/${item}`;
  return route.kind === 'item' ? base : route.kind === 'place' ? `${base}/in/${route.place}` : route.kind === 'term' ? `${base}/for/${route.term}` : route.kind === 'termplace' ? `${base}/for/${route.term}/in/${route.place}` : route.kind === 'vs' ? `${base}/vs/${route.other}` : `${base}/vs/${route.other}/in/${route.place}`;
};
/** Two items are compared in one order only, so each pair has one canonical URL. */
export const vsPath = (a: string, b: string, place?: string): string => { const [x, y] = [a, b].sort(); return itemPath(x!, place ? { kind: 'vsplace', other: y!, place } : { kind: 'vs', other: y! }); };
export const earnPath = (item: string, place?: string) => `/earn/${item}${place ? `/${place}` : ''}`;
export const rentVsBuyPath = (item: string) => `/rent-vs-buy/${item}`;
/** /where/<slug>: a country, region, city or neighbourhood by its shared world-places slug (canada, canada-ontario, canada-ontario-toronto). */
export const whereSlug = (seg: readonly string[] | undefined): string | null | undefined => (!seg || seg.length === 0 ? undefined : seg.length === 1 && SLUG.test(seg[0]!) ? seg[0]! : null);
export const letterOf = (s: string) => /^[a-z]$/.test(s) ? s.toUpperCase() : null;

// /lend/<item>/<angle>[/in/<place>]: pages for people who want to post an item (the supply side). Four angles per item.
export const LEND_ANGLES = ['earnings', 'how-to-list', 'rules', 'safety'] as const;
export type LendAngle = (typeof LEND_ANGLES)[number];
export const isLendAngle = (s: string): s is LendAngle => (LEND_ANGLES as readonly string[]).includes(s);
export const lendPath = (item: string, angle: LendAngle, place?: string): string => `/lend/${item}/${angle}${place ? `/in/${place}` : ''}`;
/** The part of a /lend path after the angle: nothing, or "in" and a place. */
export const parseLendRest = (rest: readonly string[] | undefined): { place?: string } | null => {
  const r = rest ?? [];
  if (r.length === 0) return {};
  return r.length === 2 && r[0] === 'in' && SLUG.test(r[1]!) ? { place: r[1]! } : null;
};

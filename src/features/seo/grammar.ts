// The URL grammar of the programmatic pages. One place for every path the site builds and reads, so a link can never
// point at a shape the router does not parse.
//   /catalogue                         every category and its items
//   /catalogue/<category>[/<letter>]   one category's items, by first letter
//   /rent-a/<item>                     one item
//   /rent-a/<item>/in/<place>          the item in a place
//   /rent-a/<item>/for/<term>          the item for an occasion, an audience or a season
//   /rent-a/<item>/for/<term>/in/<place>  the same in a place (the full grid: item x term x place)
//   /rent-a/<item>/vs/<other item>     two items of one category side by side (alphabetical order is canonical)
//   /rent-vs-buy/<item>                what renting costs against buying
//   /earn/<item>[/<place>]             what an owner can earn listing it
//   /where[/<country>[/<region>]]      places; /where/<place slug> is one place
export const SLUG = /^[a-z0-9][a-z0-9-]{1,119}$/;
export type ItemRoute =
  | { kind: 'item' }
  | { kind: 'place'; place: string }
  | { kind: 'term'; term: string }
  | { kind: 'termplace'; term: string; place: string }
  | { kind: 'vs'; other: string };

/** The part of a /rent-a path after the item slug; null when it is not a shape the site serves. */
export function parseItemRest(rest: readonly string[] | undefined): ItemRoute | null {
  const r = rest ?? [];
  if (r.length === 0) return { kind: 'item' };
  if (r.length === 4) return r[0] === 'for' && r[2] === 'in' && SLUG.test(r[1]!) && SLUG.test(r[3]!) ? { kind: 'termplace', term: r[1]!, place: r[3]! } : null;
  if (r.length !== 2 || !SLUG.test(r[1]!)) return null;
  if (r[0] === 'in') return { kind: 'place', place: r[1]! };
  if (r[0] === 'for') return { kind: 'term', term: r[1]! };
  if (r[0] === 'vs') return { kind: 'vs', other: r[1]! };
  return null;
}
export const itemPath = (item: string, route: ItemRoute = { kind: 'item' }): string => {
  const base = `/rent-a/${item}`;
  return route.kind === 'item' ? base : route.kind === 'place' ? `${base}/in/${route.place}` : route.kind === 'term' ? `${base}/for/${route.term}` : route.kind === 'termplace' ? `${base}/for/${route.term}/in/${route.place}` : `${base}/vs/${route.other}`;
};
/** Two items are compared in one order only, so each pair has one canonical URL. */
export const vsPath = (a: string, b: string): string => { const [x, y] = [a, b].sort(); return itemPath(x!, { kind: 'vs', other: y! }); };
export const earnPath = (item: string, place?: string) => `/earn/${item}${place ? `/${place}` : ''}`;
export const rentVsBuyPath = (item: string) => `/rent-vs-buy/${item}`;
export const whereSegments = (seg: readonly string[] | undefined): { kind: 'countries' } | { kind: 'country'; country: string } | { kind: 'region'; country: string; admin1: string } | { kind: 'place'; slug: string } | null => {
  const s = seg ?? [];
  if (s.length === 0) return { kind: 'countries' };
  if (s.length === 1) return /^[a-z]{2}$/.test(s[0]!) ? { kind: 'country', country: s[0]! } : SLUG.test(s[0]!) ? { kind: 'place', slug: s[0]! } : null;
  if (s.length === 2 && /^[a-z]{2}$/.test(s[0]!) && /^[a-z0-9]{1,6}$/.test(s[1]!)) return { kind: 'region', country: s[0]!, admin1: s[1]! };
  return null;
};
/** A place slug from a name: lower case, ascii, dashes. Place slugs start with the country and region codes. */
export function placeSlug(country: string, admin1: string | null, name: string, geonameId?: number | null, taken = false): string {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'place';
  const s = [country.toLowerCase(), admin1 ? admin1.toLowerCase().replace(/[^a-z0-9]/g, '') : null, base].filter(Boolean).join('-');
  return taken && geonameId ? `${s}-${geonameId}` : s;
}
export const letterOf = (s: string) => /^[a-z]$/.test(s) ? s.toUpperCase() : null;

// The real rental shops from open data (REQ-030), chosen for a page. The database hands over every open shop once a
// minute (server/shops.ts); everything here is plain filtering, so a page needs no query of its own.
export interface ShopItem { id: string; tag: string; category_id: string }
export interface Shop { slug: string; name: string; place_id: string; place: string; area: string | null; lat: number | null; lng: number | null; phone: string | null; website: string | null; joined: boolean; source: string; lastmod: string; items: ShopItem[]; /** how many real items its own website shows */ stock?: number }
export interface Kind { label: string; words: string; narrow: boolean; category_id: string }
export interface ShopsRead { min_shops: number; min_facts: number; kinds: Record<string, Kind>; places: Record<string, [number, number]>; /** towns that have shops and no members' listings: name and province */ towns?: Record<string, [string, string]>; shops: Shop[] }
export const NO_SHOPS: ShopsRead = { min_shops: 3, min_facts: 4, kinds: {}, places: {}, shops: [] };

/** A shop on a page: how far it is when the page has a place, and the kind of item its Ask button is about. */
export interface Picked extends Shop { km: number | null; ask: ShopItem; sure: boolean }
export interface Point { lat: number; lng: number }

const rad = (x: number) => (x * Math.PI) / 180;
export function kmBetween(a: Point, b: Point): number {
  const s = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(s)));
}
export const pointOf = (r: ShopsRead, place: string | undefined): Point | null => { const p = place ? r.places[place] : undefined; return p ? { lat: Number(p[0]), lng: Number(p[1]) } : null; };

const clean = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9-]+/g, ' ').trim();
// "party tent for a wedding" is about a party tent
const head = (s: string) => clean(s).replace(/\s(for|with|to|near|in|from)\s.*$/, '').replace(/\s*\b(rentals?|rent|hire)\b\s*/g, ' ').trim();
const one = (w: string) => (w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '') : w);
const norm = (s: string) => s.split(' ').filter(Boolean).map(one).join(' ');
const phrasesOf = (k: Kind) => [...k.words.split(','), k.label].map((w) => norm(clean(w))).filter(Boolean);

// a search by words looks at every shop: its name is made ready once for as long as the list is held
const nameKeys = new WeakMap<Shop, string>();
const nameKey = (s: Shop): string => { let k = nameKeys.get(s); if (k === undefined) nameKeys.set(s, k = norm(clean(s.name))); return k; };

/** How well a kind answers what somebody typed: 3 the thing itself, 2 a longer or shorter name of it, 1 mentioned, 0 no. */
export function kindScore(k: Kind, text: string): number {
  const t = norm(head(text));
  if (t.length < 2) return 0;
  let best = 0;
  for (const p of phrasesOf(k)) {
    if (p === t || t.endsWith(` ${p}`)) return 3;
    if (` ${p} `.includes(` ${t} `)) best = Math.max(best, 2);
    else if (` ${t} `.includes(` ${p} `)) best = Math.max(best, 1);
  }
  return best;
}
/** The kinds that answer a text, best answers only: "table saw" is a tool, not a party table. */
export function kindsFor(r: ShopsRead, texts: string[]): Set<string> {
  const scores = Object.entries(r.kinds).map(([tag, k]) => [tag, Math.max(0, ...texts.map((t) => kindScore(k, t)))] as const);
  const top = Math.max(0, ...scores.map(([, s]) => s));
  return new Set(top ? scores.filter(([, s]) => s === top).map(([tag]) => tag) : []);
}

export interface Pick { category?: string; place?: string; /** a province by its code: QC */ province?: string; /** what a person typed: a thing or a shop name */ q?: string; /** an item of the catalogue: its names, and its category for a "may have it" match */ item?: { names: string[]; category: string }; near?: Point | null }
/** The shops that fit, the sure ones first, then the nearest, then by name. Without a place the order moves through the towns. */
export function pickShops(r: ShopsRead, p: Pick): Picked[] {
  const near = p.near ?? pointOf(r, p.place);
  const q = p.q?.trim() ? norm(clean(p.q)) : '';
  const from = p.province && !p.place ? p.province : null;
  const kinds = q ? kindsFor(r, [p.q!]) : p.item ? kindsFor(r, p.item.names) : null;
  const out: Picked[] = [];
  for (const s of r.shops) {
    if (p.place && !p.near && s.place_id !== p.place) continue;
    if (from && provinceOf(r, s.place_id) !== from) continue;
    let items = p.category ? s.items.filter((i) => i.category_id === p.category) : s.items;
    let sure = true;
    if (kinds) {
      const named = q.length >= 3 && ` ${nameKey(s)}`.includes(` ${q}`);
      const hit = items.filter((i) => kinds.has(i.tag));
      // the one thing itself before a broad kind that may include it: a tent before party supplies
      if (hit.length) items = hit.sort((a, b) => Number(r.kinds[b.tag]!.narrow) - Number(r.kinds[a.tag]!.narrow));
      else if (p.item) { items = items.filter((i) => i.category_id === p.item!.category && !r.kinds[i.tag]?.narrow); sure = false; }
      else if (!named) items = [];
    }
    if (!items.length) continue;
    const at = near && s.lat !== null && s.lng !== null ? kmBetween(near, { lat: Number(s.lat), lng: Number(s.lng) }) : null;
    out.push({ ...s, ask: items[0]!, sure, km: at });
  }
  out.sort((a, b) => Number(b.sure) - Number(a.sure) || (near ? (a.km ?? 9999) - (b.km ?? 9999) : 0) || a.name.localeCompare(b.name));
  return near ? out : spread(out);
}
/** One shop of each town in turn, so a page for everywhere does not open with one town's shops. */
function spread(list: Picked[]): Picked[] {
  const towns = new Map<string, Picked[]>();
  for (const s of list) { const k = `${s.sure ? 0 : 1}${s.place_id}`, l = towns.get(k); if (l) l.push(s); else towns.set(k, [s]); }
  const big = [...towns.entries()].sort((a, b) => a[0].charCodeAt(0) - b[0].charCodeAt(0) || b[1].length - a[1].length).map(([, v]) => v);
  const sure = big.filter((v) => v[0]!.sure), rest = big.filter((v) => !v[0]!.sure);
  const deal = (rows: Picked[][]) => { const o: Picked[] = [], all = rows.reduce((n, x) => n + x.length, 0); for (let i = 0; o.length < all; i++) for (const x of rows) if (x[i]) o.push(x[i]!); return o; };
  return [...deal(sure), ...deal(rest)];
}

/** Shops in the town, and when there are few of them the nearest ones outside it: within `km`, or within a day's drive when
 *  there is none that close. A town without a position, or far from everything, gets shops of its province (`far`). */
export function townAndNear(r: ShopsRead, p: Pick & { place: string }, few = 3, km = 40): { here: Picked[]; around: Picked[]; far: boolean } {
  const here = pickShops(r, p), at = pointOf(r, p.place);
  if (here.length >= few) return { here, around: [], far: false };
  const out = at ? pickShops(r, { ...p, place: undefined, near: at }).filter((s) => s.place_id !== p.place && s.km !== null) : [];
  const close = out.filter((s) => s.km! <= km), around = (close.length ? close : out.filter((s) => s.km! <= 250)).slice(0, 12);
  if (around.length || here.length) return { here, around, far: false };
  return { here, around: pickShops(r, { ...p, place: undefined, province: provinceOf(r, p.place) }).slice(0, 12), far: true };
}
/** Shops around any point (a neighbourhood or a small town that has no page of its own under /in). */
export const shopsAround = (r: ShopsRead, at: Point, km: number, p: Omit<Pick, 'near' | 'place'> = {}): Picked[] => pickShops(r, { ...p, near: at }).filter((s) => s.km !== null && s.km <= km);

// counts and twins are asked for by every town and shop page and thousands of times by the sitemap: worked out once for a read
interface Tally { n: Map<string, number>; first: Map<string, string> }
const tallies = new WeakMap<ShopsRead, Tally>();
const lineOf = (s: Shop) => `${s.name.toLowerCase()}|${whereOf(s)}`;
function tally(r: ShopsRead): Tally {
  let t = tallies.get(r);
  if (!t) {
    t = { n: new Map(), first: new Map() };
    for (const s of r.shops) {
      for (const k of [s.place_id, ...new Set(s.items.map((i) => `${s.place_id}|${i.category_id}`))]) t.n.set(k, (t.n.get(k) ?? 0) + 1);
      const l = lineOf(s), f = t.first.get(l); if (f === undefined || s.slug < f) t.first.set(l, s.slug);
    }
    tallies.set(r, t);
  }
  return t;
}
/** The province of a town, by its code. Members' places are all in Ontario; every other town comes with its province. */
export const provinceOf = (r: ShopsRead, place: string): string => r.towns?.[place]?.[1] ?? 'ON';
/** The provinces that have shops, with how many shops and towns each has, in the usual order. */
export function provincesOf(r: ShopsRead, towns: Array<{ id: string }>): Array<{ code: string; name: string; shops: number; towns: number }> {
  const m = new Map<string, { shops: number; towns: number }>();
  for (const t of towns) { const n = countIn(r, t.id); if (!n) continue; const k = provinceOf(r, t.id), x = m.get(k) ?? { shops: 0, towns: 0 }; m.set(k, { shops: x.shops + n, towns: x.towns + 1 }); }
  return Object.entries(PROVINCES).filter(([code]) => m.has(code)).map(([code, name]) => ({ code, name, ...m.get(code)! }));
}
/** The full id of a town somebody typed without its province ("montreal" is montreal-qc), when only one town has that name. */
export function townByName(r: ShopsRead, name: string): string | undefined {
  const l = /^[a-z][a-z0-9-]{1,48}$/.test(name) ? Object.keys(r.towns ?? {}).filter((id) => id.replace(/-[a-z]{2}$/, '') === name) : [];
  return l.length === 1 ? l[0] : undefined;
}
/** Live shops in a town, and in a category of it. */
export const countIn = (r: ShopsRead, place: string, category?: string): number => tally(r).n.get(category ? `${place}|${category}` : place) ?? 0;

export const PROVINCES: Record<string, string> = { ON: 'Ontario', QC: 'Quebec', BC: 'British Columbia', AB: 'Alberta', MB: 'Manitoba', SK: 'Saskatchewan', NS: 'Nova Scotia', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', PE: 'Prince Edward Island', YT: 'Yukon', NT: 'Northwest Territories', NU: 'Nunavut' };
export interface Town { id: string; name: string; gta: boolean; /** the province in words */ region: string; /** the page slug of the shared place facts */ slug: string; /** only rental shops are here, no members yet */ shopsOnly: boolean }
const asTown = (id: string, name: string, gta: boolean, code: string, shopsOnly: boolean): Town => { const region = PROVINCES[code] ?? 'Canada'; return { id, name, gta, region, shopsOnly, slug: `canada-${region.toLowerCase().replace(/ /g, '-')}-${shopsOnly ? id.replace(/-[a-z]{2}$/, '') : id}` }; };
/** Every town a page may be about: the places where members list, and the towns that have rental shops only. */
export const allTowns = (r: ShopsRead, places: Array<{ id: string; name: string; gta: boolean }>): Town[] => [...places.map((p) => asTown(p.id, p.name, p.gta, 'ON', false)), ...Object.entries(r.towns ?? {}).map(([id, [name, code]]) => asTown(id, name, false, code, true))];
export const townOf = (r: ShopsRead, places: Array<{ id: string; name: string; gta: boolean }>, id: string | undefined): Town | undefined => {
  const p = places.find((x) => x.id === id), t = id ? r.towns?.[id] : undefined;
  return p ? asTown(p.id, p.name, p.gta, 'ON', false) : t && id ? asTown(id, t[0], false, t[1], true) : undefined;
};
/** The towns with shops for a select, by province, Ontario first, each list by name. */
export function townGroups(towns: Town[]): Array<{ region: string; towns: Town[] }> {
  const g = new Map<string, Town[]>();
  for (const t of towns) g.set(t.region, [...(g.get(t.region) ?? []), t]);
  return Object.values(PROVINCES).filter((x) => g.has(x)).map((region) => ({ region, towns: g.get(region)!.sort((a, b) => a.name.localeCompare(b.name)) }));
}

/** Shops grouped by kind of shop (category), the biggest group first; a shop stands in one group only. */
export function groupShops(list: Picked[], order: Array<{ id: string; name: string }>): Array<{ id: string | null; name: string; shops: Picked[]; /** every shop of the kind, also the ones that stand under another */ n: number }> {
  const count = (id: string) => list.filter((s) => s.items.some((i) => i.category_id === id)).length;
  const groups = order.map((c) => ({ ...c, n: count(c.id), shops: [] as Picked[] })).filter((c) => c.n).sort((a, b) => b.n - a.n);
  for (const s of list) {
    // the rarest kind says most about a shop, so a tent shop does not hide under tools
    const g = [...groups].reverse().find((x) => s.items.some((i) => i.category_id === x.id));
    g?.shops.push({ ...s, ask: s.items.find((i) => i.category_id === g.id)! });
  }
  // a heading over one or two shops is noise: the small kinds stand together at the end
  const big = groups.filter((g) => g.shops.length > 2).map(({ id, name, shops, n }) => ({ id: id as string | null, name, shops, n })).sort((a, b) => b.shops.length - a.shops.length);
  const rest = groups.filter((g) => g.shops.length && g.shops.length < 3).flatMap((g) => g.shops);
  return rest.length ? [...big, { id: null, name: 'Other rental shops', shops: rest, n: rest.length }] : big;
}

/** What a kind is called on a page: "Tents", "Tools", "Formal wear". */
export const kindLabel = (r: ShopsRead, tag: string): string => { const l = r.kinds[tag]?.label ?? 'Items'; return /(s|gear|wear|tableware|equipment|furniture|scaffolding|cooling|power|yard)$/i.test(l) ? l : `${l}s`; };
/** What the shop rents, each word once ("Tools" is two kinds in the source). */
export const kindsOf = (r: ShopsRead, s: Shop): string[] => [...new Set(s.items.map((i) => kindLabel(r, i.tag)))];
export const listWords = (w: string[]): string => (w.length < 2 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`);
export const whereOf = (s: Shop): string => (s.area && s.area !== s.place ? `${s.area}, ${s.place}` : s.place);
export const kmText = (km: number): string => (km < 1 ? 'less than 1 km away' : `${Math.round(km)} km away`);

/** The facts a visitor cannot get from a sibling page: town, area, website, phone and each kind it rents. */
export const shopFacts = (r: ShopsRead, s: Shop): number => 1 + (s.area ? 1 : 0) + (s.website ? 1 : 0) + (s.phone ? 1 : 0) + kindsOf(r, s).length;
/** A shop page may stand in search: enough facts, and not a second branch with the same name and place line. */
export const shopIndexable = (r: ShopsRead, s: Shop): boolean => shopFacts(r, s) >= r.min_facts && tally(r).first.get(lineOf(s)) === s.slug;
/** A town, or a category in a town, has real content when it has enough listings or enough shops. */
export const placeOpen = (r: ShopsRead, listings: number, min: number, place: string, category?: string): boolean => listings >= min || countIn(r, place, category) >= r.min_shops;

/** Other shops with the same kind of item, the nearest first, for the page after a request was sent. */
export function alternatives(r: ShopsRead, shop: Shop, item: string, n = 6, category?: string): Picked[] {
  // a thing from the shop's website is not one of its kinds: its category is the match
  const kind = shop.items.find((i) => i.id === item) ?? shop.items.find((i) => i.category_id === category), tag = kind?.tag, cat = kind?.category_id ?? category;
  const near = shop.lat !== null && shop.lng !== null ? { lat: Number(shop.lat), lng: Number(shop.lng) } : pointOf(r, shop.place_id);
  const list = pickShops(r, { near }).filter((s) => s.slug !== shop.slug);
  const same = list.filter((s) => s.items.some((i) => i.tag === tag)).map((s) => ({ ...s, ask: s.items.find((i) => i.tag === tag)! }));
  const alike = list.filter((s) => !same.some((x) => x.slug === s.slug) && s.items.some((i) => i.category_id === cat)).map((s) => ({ ...s, ask: s.items.find((i) => i.category_id === cat)! }));
  return [...same, ...alike].slice(0, n);
}
/** The coming Saturday and Sunday (today and tomorrow on a Saturday, today alone on a Sunday), from "2026-12-24". */
export function comingWeekend(today: string): [string, string] {
  const d = new Date(`${today}T12:00:00Z`), wd = d.getUTCDay();
  const add = (n: number) => new Date(d.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  return wd === 0 ? [today, today] : [add(6 - wd), add(7 - wd)];
}

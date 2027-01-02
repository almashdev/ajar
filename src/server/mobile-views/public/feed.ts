import type { Block, Field, ViewDoc } from '@almash/kit/native-app/view';
import { appUrl } from '@/lib/env';
import { count, day, dayRange, rentalsOf } from '@/lib/format';
import { pickupPassed, todayIso, torontoTime } from '@/lib/dates';
import { CARS_PATH, CLASSES } from '@/features/cars/pick';
import { placeOf, priceOf } from '@/features/feed/FeedCard';
import { DISTANCES, filtered, hrefOf, PER, readQuery, SORTS, type FeedQuery, type Fixed } from '@/features/feed/query';
import { chipsOf, filtersOf, freeOf, keptAcross, mixed, priceBands, wordOf, NO_FACETS } from '@/features/feed/filters';
import type { FeedAsk, FeedRow, FeedSource } from '@/features/feed/types';
import { priceRows, HEARD, PASSED, SENT, TIMES, awayText, exampleNote, exampleTag, rates } from '@/features/item/words';
import { comingWeekend, kindLabel, kindsOf, kmText, pickShops, townOf, whereOf } from '@/features/shops/match';
import { countText, stockCard, withItems } from '@/features/shops/stock';
import { PATH as STAYS } from '@/features/supply/items';
import { askItem } from '@/server/actions/sourcing';
import { drawn, paidRow, readFacets, readFeed, whereNow } from '@/server/feed';
import { aroundItem, kmTo, readItem } from '@/server/item';
import { itemsPage, readShops, readStock } from '@/server/shops';
import { boot, promoted, type Card } from '@/server/site';
import { kindOf } from '@/features/pick/words';
import { pickedNote } from './pick-note';
import { caught, gone, run, view, type Ctx, done } from '../registry';
import { noteBlocks, sendShopNote, sendWanted, SHOPS_CREDIT, townOptions, wantedBlocks } from './shops';

// The marketplace in the phone app: the website's feed (src/features/feed) as picture cards, price first. The app asks for the
// next page (`next`) as the person scrolls, and takes the cards out of the answer (apps/ajar-native/src/blocks/Lists.tsx).
const abs = (src: string) => (src.startsWith('/') ? appUrl() + src : src);
export const feedCard = (r: FeedRow) => {
  const [price, unit] = priceOf(r);
  return { to: r.url, title: r.title, price, unit, lines: [placeOf(r), [r.by, r.rating && r.reviews ? `${Number(r.rating).toFixed(1)} of 5 (${count(r.reviews)})` : null].filter(Boolean).join(', ')].filter(Boolean),
    ...(r.img ? { image: abs(r.img.src), alt: r.img.alt } : {}), ...(r.sponsored ? { tag: 'Sponsored' } : r.img?.example ? { tag: exampleTag(r.img.src) } : r.img?.credit ? { tag: r.img.credit } : {}) };
};
const cards = (rows: FeedRow[], over: { title?: string; more?: { label: string; to: string }; next?: string } = {}): Block[] => (rows.length ? [{ t: 'custom', key: 'cards', props: { ...over, cards: rows.map(feedCard) } }] : []);
const quiet = (text: string): Block => ({ t: 'quiet', text });
const key = (r: FeedRow) => `${r.src}:${r.id}`;

/** The question of a feed, without its town and page. */
const askOf = (q: FeedQuery, category?: string, src?: FeedSource): FeedAsk => ({ ...(q.q ? { q: q.q } : {}), ...(category ? { category } : {}), ...(src ? { src } : {}), ...(q.km ? { km: q.km } : {}), ...(q.min !== undefined ? { min: q.min * 100 } : {}), ...(q.max !== undefined ? { max: q.max * 100 } : {}),
  ...(q.sort !== 'near' ? { sort: q.sort } : {}), ...(q.start ? { start: q.start, end: q.end } : {}), ...(q.attrs ? { attrs: q.attrs } : {}) });

interface Opts { /** the website address of this feed */ base: string; q: FeedQuery; fixed?: Fixed; src?: FeedSource; cats?: string[]; /** its own kinds, in place of the categories */ pills?: Array<{ label: string; to: string; on: boolean }>; lead?: string; /** after the search box */ top?: Block[]; /** listings somebody pays to show, besides the category's own */ paid?: Card[] }
/** Search box, categories, filters and the cards; a later page is only its cards. */
export async function feedBlocks(c: Ctx, { base, q, fixed = {}, src, cats, pills, lead, top = [], paid = [] }: Opts): Promise<Block[]> {
  const [b, sr] = await Promise.all([boot(), readShops()]), where = await whereNow(sr, b, q.place ?? c.member?.place_id ?? undefined), at = where.place ? { place: where.place } : { lat: where.lat, lng: where.lng };
  const nth = q.page, inCat = q.category ?? (src === 'car' ? 'vehicles-trailers' : cats?.join(',')), ask: FeedAsk = { ...at, ...askOf(q, inCat, src), page: nth, per: PER };
  const first = nth === 1, [f, facets, spots] = await Promise.all([readFeed(ask), first ? readFacets(ask) : NO_FACETS, first && !src ? promoted({ category: q.category, place: q.place, q: q.q }, []) : []]);
  const next = f.more ? { next: hrefOf(base, q, { page: nth + 1 }, fixed) } : {};
  if (!first) return f.rows.length ? cards(f.rows, next) : [quiet('That is everything here.')];
  const seen = new Set<string>(), ads = f.rows.length ? [...spots, ...paid].slice(0, 4).map(paidRow) : [], all = [...ads, ...f.rows].filter((r) => !seen.has(key(r)) && !!seen.add(key(r))), rows = q.sort === 'near' ? mixed(all, all.filter((r) => r.sponsored).length) : all;
  // a category keeps the words and the town; the chosen one stands first, those with items before the empty ones
  const n = new Map(f.cats.map((x) => [x.id, x.n])), catTo = (id?: string) => hrefOf(!id ? (fixed.place ? `/in/${fixed.place}` : '/rent') : fixed.place ? `/rent/${id}/${fixed.place}` : `/rent/${id}`, { ...q, page: 1, attrs: keptAcross(q.attrs) }, {}, { category: id ?? 'all', place: fixed.place });
  const order = [...b.categories].sort((x, y) => Number(y.id === q.category) - Number(x.id === q.category) || Number(!!n.get(y.id)) - Number(!!n.get(x.id)));
  const chips = pills ?? (src === 'shop' ? [{ label: 'Everything', to: base, on: !q.category }, ...order.filter((x) => n.get(x.id) || x.id === q.category).map((x) => ({ label: x.name, to: `${base}?category=${x.id}`, on: x.id === q.category }))] : [{ label: 'Everything', to: catTo(), on: !q.category }, ...order.map((x) => ({ label: x.name, to: catTo(x.id), on: x.id === q.category }))]);
  // the filters open a screen of their own, which knows the feed it changes
  const plain = src === 'car' || src === 'shop' || cats ? base : '/search', change = hrefOf('/filters', { ...q, page: 1 }), filters = plain === '/search' ? change : `${change}${change.includes('?') ? '&' : '?'}for=${encodeURIComponent(plain)}`;
  // what is on, each taken off with a tap; then the kinds of the category
  const go = (over: Partial<FeedQuery>) => hrefOf(base, { ...q, page: 1 }, over, fixed), kinds = q.category ? filtersOf(facets, q.attrs).find((x) => x.key === 'kind')?.options.slice(0, 14) ?? [] : [], free = q.start ? freeOf(facets, q.attrs) : 0;
  const on = [...(q.start ? [{ label: `${dayRange(q.start, q.end ?? q.start)}: take off`, to: go({ start: undefined, end: undefined }), on: true }] : []), ...(q.min !== undefined || q.max !== undefined ? [{ label: `${q.max === undefined ? `$${count(q.min!)} or more` : q.min === undefined ? `Up to $${count(q.max)}` : `$${count(q.min)} to $${count(q.max)}`}: take off`, to: go({ min: undefined, max: undefined }), on: true }] : []),
    ...(q.km ? [{ label: `${DISTANCES.find(([k]) => k === q.km)![1]}: take off`, to: go({ km: undefined }), on: true }] : []), ...chipsOf(q.attrs, facets.labels).filter((x) => !kinds.some((k) => k.label === x.label)).map((x) => ({ label: `${x.label}: take off`, to: go({ attrs: x.left }), on: true }))];
  const kindTo = (kind?: string) => { const a = { ...q.attrs }; if (kind) a.kind = kind; else delete a.kind; return go({ attrs: Object.keys(a).length ? a : undefined }); };
  const cheap = q.sort === 'price_asc', cat = b.categories.find((x) => x.id === q.category);
  const out: Block[] = [{ t: 'custom', key: 'search', props: { place: where.place ? { id: where.place, name: where.name } : undefined, q: q.q ?? '', to: hrefOf(plain, { sort: q.sort, page: 1, category: q.category, km: q.km, min: q.min, max: q.max }), area: filters } }, ...top, { t: 'chips', items: chips },
    { t: 'chips', items: [{ label: 'Filters', to: filters, on: filtered({ ...q, sort: 'near' }) }, { label: 'Lowest price first', to: hrefOf(base, q, { page: 1, sort: cheap ? 'near' : 'price_asc' }, fixed), on: cheap }, ...(filtered(q) || q.q ? [{ label: 'Clear', to: hrefOf(base, { sort: 'near', page: 1 }, {}, fixed) }] : [])] },
    ...(on.length ? [{ t: 'chips', items: on } as Block] : []), ...(kinds.length > 1 && !pills ? [{ t: 'chips', items: [{ label: 'All kinds', to: kindTo(), on: !q.attrs?.kind }, ...kinds.map((k) => ({ label: `${k.label} (${count(k.count)})`, to: kindTo(k.value), on: k.on }))] } as Block] : []),
    ...(q.start && f.rows.length ? [quiet(`${free ? `${count(free)} ${free === 1 ? 'is' : 'are'} available on ${dayRange(q.start, q.end ?? q.start)}, first here.` : `No listing with a calendar is available on ${dayRange(q.start, q.end ?? q.start)}.`}${f.total > free ? ` The other ${count(f.total - free)} have not told us their days.` : ''}`)] : []),
    ...(lead ? [quiet(lead)] : []), quiet(f.rows.length ? `${count(f.total)}${f.over ? '+' : ''} ${f.total === 1 ? 'result' : 'results'}${q.q ? ` for \u201c${q.q}\u201d` : ''}, near ${where.name}` : q.q ? `Nothing matches \u201c${q.q}\u201d near ${where.name}.` : `Nothing here yet near ${where.name}.`)];
  if (rows.length) out.push(...cards(rows, next));
  else {
    let near = cat ? (await readFeed({ ...at, category: cat.id, per: 12 })).rows : [];
    if (!near.length) near = (await readFeed({ ...at, per: 12 })).rows;
    out.push(...cards(near, { title: 'Near you' }));
  }
  if (!f.more && rows.length < 12 && src !== 'car') out.push(...(await wantedBlocks({ title: q.q, category: q.category, place: q.place }, !!c.member)));
  return out;
}
const townName = async (id: string) => { const [b, r] = await Promise.all([boot(), readShops()]); return townOf(r, b.places, id)?.name; };
const sp = (c: Ctx) => ({ ...Object.fromEntries(c.query), place: c.query.get('place') ?? c.query.get('near') ?? undefined });
const acts = { wanted: sendWanted };

view({ route: '/rent', auth: 'public', acts, get: async (c): Promise<ViewDoc> => ({ title: 'Browse rentals', path: '/rent', blocks: await feedBlocks(c, { base: '/rent', q: readQuery(sp(c)) }) }) });
view({ route: '/search', auth: 'public', acts, get: async (c): Promise<ViewDoc> => ({ title: 'Search', path: '/search', blocks: await feedBlocks(c, { base: '/search', q: readQuery(sp(c)) }) }) });
view({ route: '/shops', auth: 'public', acts, get: async (c): Promise<ViewDoc> => ({ title: 'Rental shops near you', path: '/shops', blocks: [...await feedBlocks(c, { base: '/shops', q: readQuery(sp(c)), src: 'shop' }), ...(c.query.get('page') ? [] : [{ t: 'button', label: 'Shops by province and town', kind: 'quiet', to: '/shops/towns' } as Block, SHOPS_CREDIT])] }) });
view({
  route: '/rent/:category', auth: 'public', acts,
  get: async (c): Promise<ViewDoc> => {
    const cat = (await boot()).categories.find((x) => x.id === c.params.category), fixed = { category: cat?.id ?? '' };
    return cat ? { title: rentalsOf(cat), path: `/rent/${cat.id}`, blocks: await feedBlocks(c, { base: `/rent/${cat.id}`, q: readQuery(sp(c), fixed), fixed }) } : gone();
  }
});
view({
  route: '/rent/:category/:place', auth: 'public', acts,
  get: async (c): Promise<ViewDoc> => {
    const cat = (await boot()).categories.find((x) => x.id === c.params.category), town = await townName(c.params.place ?? '');
    if (!cat || !town) return gone();
    const fixed = { category: cat.id, place: c.params.place! }, base = `/rent/${cat.id}/${fixed.place}`;
    return { title: `${rentalsOf(cat)} in ${town}`, path: base, blocks: await feedBlocks(c, { base, q: readQuery(sp(c), fixed), fixed }) };
  }
});
view({
  route: '/in/:place', auth: 'public', acts,
  get: async (c): Promise<ViewDoc> => {
    const town = await townName(c.params.place ?? ''), fixed = { place: c.params.place! }, base = `/in/${fixed.place}`;
    return town ? { title: `Rent anything in ${town}`, path: base, blocks: await feedBlocks(c, { base, q: readQuery(sp(c), fixed), fixed }) } : gone();
  }
});
view({
  route: CARS_PATH, auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const q = readQuery(sp(c));
    return { title: 'Cars for rent', path: CARS_PATH, blocks: await feedBlocks(c, { base: CARS_PATH, q, src: 'car', lead: 'Every car here is booked through CarmaCars.ca.', pills: [{ label: 'All cars', to: CARS_PATH, on: !q.q }, ...CLASSES.map(([k, name]) => ({ label: name, to: `${CARS_PATH}?q=${k}`, on: q.q === k }))] }) };
  }
});
const KINDS: Array<[string, string, string?]> = [['Small stays', 'stays'], ['Boats', 'boats-watercraft'], ['Jet skis', 'boats-watercraft', 'jet ski'], ['Chauffeurs', 'chauffeur']];
view({
  route: STAYS, auth: 'public', acts,
  get: async (c): Promise<ViewDoc> => {
    const cats = ['stays', 'boats-watercraft', 'chauffeur'], q = readQuery(sp(c)), plain = { sort: 'near', page: 1, place: q.place } as const;
    if (q.category && !cats.includes(q.category)) delete q.category;
    return { title: 'Stays, boats and chauffeurs', path: STAYS, blocks: await feedBlocks(c, { base: STAYS, q, cats, lead: 'Those posted on Ajar are booked here. The others open on Boook.ca, our sister site.', pills: [{ label: 'Everything', to: hrefOf(STAYS, plain), on: !q.category }, ...KINDS.map(([label, category, words]) => ({ label, to: hrefOf(STAYS, { ...plain, category, q: words }), on: q.category === category && q.q === words }))] }) };
  }
});

// The filters of a feed as a screen of its own. Only the app has it: the website shows them in one line above the items.
const FEEDS = ['/shops', CARS_PATH, STAYS];
view({
  route: '/filters', auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const [b, sr] = await Promise.all([boot(), readShops()]), q = readQuery(sp(c)), feed = c.query.get('for') ?? '', car = feed === CARS_PATH, where = await whereNow(sr, b, q.place ?? c.member?.place_id ?? undefined);
    const inCat = q.category ?? (car ? 'vehicles-trailers' : feed === STAYS ? 'stays,boats-watercraft,chauffeur' : undefined), at = where.place ? { place: where.place } : { lat: where.lat, lng: where.lng };
    const facets = await readFacets({ ...at, ...askOf(q, inCat, car ? 'car' : feed === '/shops' ? 'shop' : undefined) }), own = filtersOf(facets, q.attrs, !!inCat), bands = priceBands(facets, q.attrs, q.min, q.max), band = bands.find((x) => x.on);
    const pick = (id: string, label: string, value: string, options: Array<[string, string]>): Field => ({ id, kind: 'select', label, value, options: options.map(([value, label]) => ({ value, label })) });
    return { title: 'Filters', blocks: [{ t: 'form', id: 'filters', submit: { act: 'show', label: 'Show results', params: { q: q.q ?? '', category: q.category ?? '', for: c.query.get('for') ?? '' } }, fields: [
      { id: 'place', kind: 'select', label: 'Near', value: q.place ?? c.member?.place_id ?? 'toronto', options: townOptions(sr, b.places) },
      ...(car ? [] : [pick('km', 'Distance', q.km ? String(q.km) : '', [['', 'Any distance'], ...DISTANCES.map(([k, l]): [string, string] => [String(k), l])])]),
      ...(feed ? [] : [{ id: 'start', kind: 'date', label: 'First day (the available ones come first)', value: q.start ?? '' }, { id: 'end', kind: 'date', label: 'Last day', value: q.end ?? '' }] as Field[]),
      ...(bands.length ? [pick('price', 'Price a day', band ? `${band.min}-${band.max ?? ''}` : '', [['', 'Any price, or type it below'], ...bands.map((x): [string, string] => [`${x.min}-${x.max ?? ''}`, x.count === null ? x.label : `${x.label} (${count(x.count)})`])])] : []),
      { id: 'price_min', kind: 'number', label: 'Lowest price a day ($)', value: band || q.min === undefined ? '' : String(q.min) }, { id: 'price_max', kind: 'number', label: 'Highest price a day ($)', value: band || q.max === undefined ? '' : String(q.max) },
      pick('sort', 'Order', q.sort, SORTS),
      // one choice for each here; several of a kind come from the website's address and stay as they are
      ...own.map((x) => { const now = q.attrs?.[x.key] ?? '', many = now.includes(','); return pick(`a_${x.key}`, x.label, now, [['', 'Any'], ...(many ? [[now, now.split(',').map((v) => wordOf(x.key, v)).join(', ')] as [string, string]] : []), ...x.options.map((o): [string, string] => [o.value, `${o.label} (${count(o.count)})`])]); })] }] };
  },
  acts: { show: async (c) => {
    const to = String(c.body.for ?? ''), said = Object.fromEntries(Object.entries(c.body).map(([k, v]) => [k, String(v ?? '')])), band = /^(\d+)-(\d*)$/.exec(said.price ?? '');
    // a price from the list counts unless another one is typed below it
    if (band && !said.price_min && !said.price_max) { said.price_min = band[1] === '0' ? '' : band[1]!; said.price_max = band[2]!; }
    return { to: hrefOf(FEEDS.includes(to) ? to : '/search', readQuery(said)) };
  } }
});

const shopMap = (s: { name: string; place: string; lat: number | string | null; lng: number | string | null } | undefined): Block[] => (s && s.lat !== null && s.lng !== null ? [{ t: 'places', title: 'The area', center: { lat: Number(s.lat), lng: Number(s.lng) }, zoomKm: 3, markers: [{ lat: Number(s.lat), lng: Number(s.lng), title: s.name, detail: s.place, main: true }], credit: 'OpenStreetMap contributors' }] : []);
// step one of the app's request travels in the address of step two: no personal data in it (the delivery address is asked there)
const STEP_ONE = ['start', 'end', 'time_from', 'time_to', 'handover', 'quantity', 'pick'];
view({
  route: '/request/:item', auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const d = await readItem(c.params.item ?? '');
    if (!d) return gone();
    const { x, r, shop, title, picture } = d, [b, { own, similar }] = await Promise.all([boot(), aroundItem(d)]);
    const like = cards(similar, { title: 'Similar items nearby', more: { label: 'See all', to: `/rent/${x.category_id}/${x.place_id}` } });
    if (c.query.get('sent')) {
      const [head, text] = SENT;
      return { title: head, blocks: [{ t: 'note', tone: 'ok', text }, { t: 'button', label: 'See my requests', kind: 'primary', to: '/account/leads' }, ...like] };
    }
    const here = await whereNow(r, b, c.member?.place_id ?? undefined), km = kmTo(d, here), { main, others } = rates(x), days = comingWeekend(todayIso(), torontoTime());
    return { title, blocks: [...pickedNote(c.query),
      ...(x.photo_from && x.photos.length ? [...x.photos.map((src, i): Block => ({ t: 'image', src: abs(src), alt: x.photos.length > 1 ? `${title}, photo ${i + 1}` : title, ratio: 4 / 3 })),
        { t: 'rich', quiet: true, parts: [{ text: 'Photo: ' }, { text: x.photo_from.name }, { text: '. ' }, { text: 'Your photos? Remove them', to: `/shops/${x.slug}` }] } as Block]
        : picture ? [{ t: 'image', src: abs(picture.src.endsWith('.svg') ? picture.small : picture.src), alt: picture.alt, ratio: 4 / 3 } as Block, quiet(`${exampleNote(picture.src)}.${picture.credit ? ` ${picture.credit.text}` : ''}`)] : []),
      { t: 'h2', text: main.filter(Boolean).join(' ') }, ...(others.length ? [{ t: 'kv', rows: priceRows(x).slice(1).map(([k, v, n]): [string, string] => [k, n ? `${v} (${n})` : v]) } as Block] : []),
      quiet(`${shop ? whereOf(shop) : x.place}${awayText(km, here, x.place)}`),
      { t: 'h2', text: 'Request this item' },
      // two short steps, as on the website (REQ-052): the dates, then the details
      ...(!c.member ? [{ t: 'button', label: 'Request this item', kind: 'primary', to: `/sign-in?next=${encodeURIComponent(`/request/${x.id}${c.query.size ? `?${c.query}` : ''}`)}` } as Block]
        : !c.query.get('start') || c.query.get('edit') ? [quiet('Step 1 of 2: your dates'), { t: 'form', id: 'dates', submit: { act: 'next', label: 'Continue', params: { item_id: x.id, pick: kindOf(c.query.get('pick') ?? '') } }, fields: [{ id: 'start', kind: 'date', label: 'First day', required: true, value: c.query.get('start') ?? days[0] }, { id: 'end', kind: 'date', label: 'Last day', required: true, value: c.query.get('end') ?? days[1] },
          { id: 'time_from', kind: 'select', label: 'Pickup time', value: c.query.get('time_from') ?? '10:00', options: TIMES.map(([value, label]) => ({ value, label })) }, { id: 'time_to', kind: 'select', label: 'Return time', value: c.query.get('time_to') ?? '17:00', options: TIMES.map(([value, label]) => ({ value, label })) },
          { id: 'handover', kind: 'select', label: 'How do you want it?', value: c.query.get('handover') ?? 'pickup', options: [{ value: 'pickup', label: 'I will pick it up' }, { value: 'delivery', label: 'Deliver it to me, if it can be' }] },
          { id: 'quantity', kind: 'number', label: 'How many', required: true, value: c.query.get('quantity') ?? '1' }] } as Block]
        : [quiet('Step 2 of 2: your details'), caught({ t: 'form', id: 'ask', submit: { act: 'ask', label: 'Send request', params: { item_id: x.id, ...Object.fromEntries(STEP_ONE.map((k) => [k, c.query.get(k) ?? ''])) } }, fields: [
          ...(c.query.get('handover') === 'delivery' ? [{ id: 'address', kind: 'text' as const, label: 'Delivery address', required: true }] : []), { id: 'phone', kind: 'text', label: 'Phone', required: true, value: c.member.phone ?? '' }, { id: 'message', kind: 'long', label: 'Note (optional)' },
          { id: 'heard', kind: 'select', label: 'How did you hear about us? (optional)', options: HEARD.map(([value, label]) => ({ value, label })) }, { id: 'agree', kind: 'switch', label: 'I agree to the terms and privacy policy' }] }, 'item_ask', true),
          { t: 'button', label: 'Back', kind: 'quiet', to: `/request/${x.id}?${new URLSearchParams([['edit', '1'], ...STEP_ONE.map((k): [string, string] => [k, c.query.get(k) ?? ''])])}` } as Block]),
      { t: 'h2', text: 'Details' }, { t: 'kv', rows: [['Kind', x.category], ['Rented by', x.business], ['Where', shop ? whereOf(shop) : x.place]] }, ...shopMap(shop),
      ...cards(own, { title: `More from ${x.business}`, more: { label: 'See all', to: `/shops/${x.slug}` } }), ...like,
      { t: 'button', label: 'Is this your business?', kind: 'quiet', to: `/shops/${x.slug}` }
    ] };
  },
  acts: {
    next: async (c) => {
      const v = (k: string) => String(c.body[k] ?? '');
      if (!v('start') || !v('end') || v('end') < v('start')) return done({ ok: false, message: 'Choose a first day and a last day that is not before it.' });
      if (pickupPassed(v('start'), v('time_from'))) return done({ ok: false, message: PASSED });
      return { to: `/request/${v('item_id')}?${new URLSearchParams(STEP_ONE.map((k) => [k, v(k)]))}` };
    },
    ask: run(askItem)
  }
});

const SHOP_PER = 24;
view({
  route: '/shops/:slug', auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const r = await readShops(), s = r.shops.find((x) => x.slug === c.params.slug);
    if (!s) return gone();
    const path = `/shops/${s.slug}`, page = itemsPage(c.query.get('items') ?? ''), want = /^[a-z-]{2,40}$/.test(c.query.get('category') ?? '') ? c.query.get('category')! : undefined, at = want ? `${path}?category=${want}` : path;
    const [b, stock] = await Promise.all([boot(), readStock({ shop: s.slug, category: want, page, per: SHOP_PER })]), rows = stock.rows.map((x) => drawn({ ...stockCard(x), by: null })), next = stock.total > page * SHOP_PER ? { next: withItems(at, page + 1) } : {};
    if (page > 1) return { title: s.name, blocks: rows.length ? cards(rows, next) : [quiet('That is everything here.')] };
    const mine = new Set(s.items.map((i) => i.tag)), cats = stock.cats ?? [];
    const near = pickShops(r, { near: s.lat !== null && s.lng !== null ? { lat: Number(s.lat), lng: Number(s.lng) } : null, place: s.lat === null ? s.place_id : undefined }).filter((x) => x.slug !== s.slug && x.items.some((i) => mine.has(i.tag))).slice(0, 6);
    return { title: s.name, path, blocks: [
      quiet(`${whereOf(s)}. ${kindsOf(r, s).slice(0, 4).join(', ')}.`), ...(cats.length > 1 ? [{ t: 'chips', items: [{ label: 'All', to: path, on: !want }, ...cats.map((x) => ({ label: `${b.categories.find((k) => k.id === x.id)?.name ?? 'Other items'} (${count(x.n)})`, to: `${path}?category=${x.id}`, on: want === x.id }))] } as Block] : []),
      ...(rows.length ? [quiet(`${countText(stock)}. Prices can change.`), ...cards(rows, next)]
        : cards(s.items.map((i) => drawn({ src: 'shop', id: i.id, title: kindLabel(r, i.tag), category_id: i.category_id, tag: i.tag, price: null, unit: null, currency: 'CAD', photo: null, photo_alt: null, photo_from: null, place: s.place, region: null, km: null, by: null, by_url: null, url: `/request/${i.id}`, external: false, rating: null, reviews: 0 })), { title: 'What it rents' })),
      ...shopMap(s),
      ...(near.length ? [{ t: 'list', title: 'Similar shops nearby', items: near.map((x) => ({ id: x.slug, title: x.name, detail: `${whereOf(x)}${x.km !== null ? `, ${kmText(x.km)}` : ''}`, to: `/shops/${x.slug}` })) } as Block] : []),
      ...noteBlocks({ slug: s.slug, joined: s.joined }), SHOPS_CREDIT
    ] };
  },
  acts: { note: sendShopNote }
});

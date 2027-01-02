import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseItemRest, itemPath, vsPath, whereSlug } from './grammar.ts';
import { tidy, rentDayCents, rentFor, ladder, breakEvenDays, earned, paybackMonths, type Term } from './estimate.ts';
import { inPool, termApplies } from './gate.ts';
import { gridParts, pairAt, type Lists } from './every-page.ts';
import { itemTitle, lendTitle, termTitle, versusTitle } from './titles.ts';
import { filePages } from '@almash/kit/src/seo/page-files.ts';

test('the item path grammar round-trips', () => {
  assert.deepEqual(parseItemRest(undefined), { kind: 'item' });
  assert.deepEqual(parseItemRest(['in', 'ca-on-toronto']), { kind: 'place', place: 'ca-on-toronto' });
  assert.deepEqual(parseItemRest(['for', 'weekend']), { kind: 'term', term: 'weekend' });
  assert.deepEqual(parseItemRest(['for', 'moving', 'in', 'ca-on-toronto']), { kind: 'termplace', term: 'moving', place: 'ca-on-toronto' });
  assert.equal(parseItemRest(['in', 'moving', 'for', 'x']), null);
  assert.equal(parseItemRest(['x', 'y']), null);
  assert.equal(parseItemRest(['in']), null);
  assert.equal(parseItemRest(['in', 'Bad Slug']), null);
  assert.equal(itemPath('kayak', { kind: 'place', place: 'ca-on-toronto' }), '/rent-a/kayak/in/ca-on-toronto');
  assert.equal(itemPath('kayak', { kind: 'termplace', term: 'camping-trip', place: 'ca-on-toronto' }), '/rent-a/kayak/for/camping-trip/in/ca-on-toronto');
});
test('an item pair has one canonical order', () => {
  assert.equal(vsPath('tent', 'cooler'), '/rent-a/cooler/vs/tent');
  assert.equal(vsPath('cooler', 'tent'), '/rent-a/cooler/vs/tent');
});
test('the where grammar reads a shared slug', () => {
  assert.equal(whereSlug([]), undefined);
  assert.equal(whereSlug(['canada-ontario-toronto']), 'canada-ontario-toronto');
  assert.equal(whereSlug(['a', 'b']), null);
  assert.equal(whereSlug(['Bad Slug']), null);
});
test('prices round to numbers a person would set', () => {
  assert.equal(tidy(1234), 1200); assert.equal(tidy(7210), 7000); assert.equal(tidy(61000), 60000); assert.equal(tidy(10), 100);
});
const tools = { rent_day_pct: 6, min_day_cents: 1500 };
test('the day estimate is a share of the purchase price with a floor', () => {
  assert.equal(rentDayCents(30000, tools), 1800);
  assert.equal(rentDayCents(15000, tools), 1500);   // 6% is $9, the floor is $15
  assert.equal(rentDayCents(null, tools), null);
});
const terms: Term[] = [
  { kind: 'duration', slug: 'day', name: 'a day', blurb: '', days: 1, categories: null },
  { kind: 'duration', slug: 'week', name: 'a week', blurb: '', days: 5, categories: null },
  { kind: 'duration', slug: 'weekend', name: 'a weekend', blurb: '', days: 2, categories: null },
  { kind: 'occasion', slug: 'moving', name: 'a move', blurb: '', days: null, categories: ['tools'] },
  { kind: 'season', slug: 'summer', name: 'summer', blurb: '', days: null, categories: null }
];
test('the ladder is sorted by length and compares with a purchase', () => {
  const l = ladder(1800, 30000, terms);
  assert.deepEqual(l.map((r) => r.days), [1, 2, 5]);
  assert.equal(l[2]!.rentCents, rentFor(1800, 5));
  assert.equal(l[0]!.shareOfBuy, 6);
});
test('break-even and earnings', () => {
  assert.equal(breakEvenDays(30000, 1800), 17);
  const e = earned({ daysPerMonth: 6, dayCents: 2000, commissionPercent: 10 });
  assert.deepEqual(e, { grossCents: 12000, feeCents: 1200, netCents: 10800, yearCents: 129600 });
  assert.equal(earned({ daysPerMonth: 99, dayCents: 100, commissionPercent: 0 }).grossCents, 3000);
  assert.equal(paybackMonths(30000, 10800), 3);
  assert.equal(paybackMonths(30000, 0), null);
});
test('a use fits by category, and a season by the item; a rental length is never a page', () => {
  const [day, , , moving, summer] = terms as [Term, Term, Term, Term, Term];
  assert.equal(termApplies(moving, 'tools', []), true); assert.equal(termApplies(moving, 'sports', []), false);
  assert.equal(termApplies(summer, 'tools', ['summer']), true); assert.equal(termApplies(summer, 'tools', ['winter']), false);
  assert.equal(termApplies(day, 'tools', []), false);
  assert.equal(inPool(3, 3), true); assert.equal(inPool(4, 3), false); assert.equal(inPool(null, 3), false);
});
// REQ-134: the owner: "offering every single page"
const L: Lists = { vs_pool: 3, lend_pool: 2, estimates: ['tools'], letters: [['tools', 'd']], countries: ['canada', 'france'], places: ['canada-ontario-toronto', 'france-normandie'],
  terms: [{ kind: 'occasion', slug: 'moving', categories: ['tools'] }, { kind: 'season', slug: 'summer', categories: null }],
  items: [['drill', 'tools', 1, false, true, []], ['saw', 'tools', 2, false, true, ['summer']], ['axe', 'tools', 3, false, false, []], ['hoe', 'tools', 4, false, true, []], ['kayak', 'boats', 1, false, true, ['summer']], ['dune', 'books', null, true, true, []]] };
test('every page of the grid is in one sitemap file, once, and only pages that answer', () => {
  const paths = gridParts(L).flatMap((p) => Array.from({ length: p.count }, (_, i) => p.url(i)!));
  assert.equal(new Set(paths).size, paths.length, 'an address is listed twice');
  for (const p of ['/rent-a/hoe', '/rent-a/dune', '/where/france', '/where/france-normandie', '/catalogue/tools/d', '/rent-vs-buy/drill', '/earn/hoe', '/lend/saw/rules', '/rent-a/drill/for/moving', '/rent-a/saw/for/summer/in/canada-ontario-toronto', '/rent-a/axe/vs/drill', '/rent-a/axe/vs/saw/in/france-normandie', '/lend/drill/safety/in/france-normandie', '/earn/axe/canada-ontario-toronto', '/rent-a/kayak/in/canada-ontario-toronto'])
    assert.ok(paths.includes(p), `${p} is not offered`);
  // the limits of the pages: outside the pool, no estimate, a use that does not fit, another category
  for (const p of paths) assert.ok(!/hoe\/(in|vs|for\/summer)|dune\/(in|vs|for)|(rent-vs-buy|earn|lend)\/kayak|rent-vs-buy\/axe|lend\/(axe|hoe|dune)|drill\/for\/summer|kayak\/vs|kayak\/for\/moving/.test(p), p);
  assert.equal(filePages(gridParts(L), 'compare-1.xml', 2)!.paths.join(), '/rent-a/drill/vs/saw,/rent-a/axe/vs/drill', 'the best-ranked pair comes first, in its canonical order');
});
test('the k-th pair counts every pair once', () => {
  const n = 281, seen = new Set<string>();
  for (let k = 0; k < (n * (n - 1)) / 2; k++) { const [i, j] = pairAt(k); assert.ok(i >= 0 && i < j && j < n); seen.add(`${i}:${j}`); }
  assert.equal(seen.size, (n * (n - 1)) / 2);
});
test('titles say the item, the use and the place in 20 to 60 characters', () => {
  const at = ['Niagara-on-the-Lake, Ontario', 'Niagara-on-the-Lake, ON', 'Niagara-on-the-Lake'], drill = { name: 'Cordless drill', kind: 'type' as const }, long = { name: 'Commercial carpet and upholstery extraction machine (hot water)', kind: 'type' as const };
  const t = [itemTitle(drill, null), itemTitle(drill, at), itemTitle(long, at), versusTitle(drill, long, at), versusTitle(long, drill, null), lendTitle(long, 'rules', at), lendTitle(long, 'safety', at), termTitle(long, { kind: 'occasion', name: 'a home renovation' }, at), termTitle(drill, { kind: 'season', name: 'summer' }, at)];
  for (const x of t) assert.ok(x.length >= 20 && x.length <= 60, `${x.length} ${x}`);
  assert.equal(new Set(t).size, t.length); assert.equal(itemTitle(drill, at), 'Cordless drill rental in Niagara-on-the-Lake, Ontario');
});

test('place cards: shared cards hide without data, every card has a source', async () => {
  const { placeSections } = await import('./place-sections.ts');
  const live = { count: 5, listers: 3, min_cents: 1500, max_cents: 9000, median_cents: 4000, lastmod: null };
  const d = { kind: 'place', place: { slug: 'ca-on-toronto-leslieville', name: 'Leslieville', country: 'CA', admin1: 'ON', feature: 'neighbourhood', region: 'Toronto', lat: 43.66, lng: -79.33, population: null, source: 'geonames' }, open: true, indexable: true, km: 25, min_listings: 3, live, by_category: [], nearby: [{ slug: 'ca-on-toronto-riverdale', name: 'Riverdale', km: 1 }], region: { slug: 'ca-on-toronto', name: 'Toronto' } } as never;
  const r = placeSections(d);
  const ids = r.sections.map((s) => s.id);
  assert.ok(ids.includes('daylight') && ids.includes('nearby'));
  assert.ok(!ids.includes('people'), 'a census card stays hidden until its dataset is loaded');
  assert.ok(r.sections.find((s) => s.id === 'nearby')!.links!.every((l) => l.href.startsWith('/where/')));
  assert.ok(r.sources.length >= 2 && r.sources.every((s) => s.name && s.url));
});
test('a neighbourhood shows the figures of its city, and a place on another clock no sunrise time', async () => {
  const { placeSections } = await import('./place-sections.ts');
  const at = (slug: string, feature: string, lat: number, lng: number) => placeSections({ place: { slug, name: 'X', feature, lat, lng }, nearby: [], region: { slug: 'canada-ontario', name: 'Ontario' } } as never).sections;
  assert.ok(at('canada-ontario-toronto-leslieville', 'neighbourhood', 43.66, -79.33).some((s) => s.id === 'people'));
  const light = (slug: string, lat: number, lng: number) => at(slug, 'city', lat, lng).find((s) => s.id === 'daylight')!.table!.head;
  assert.equal(light('canada-ontario-toronto', 43.7, -79.4).length, 4); assert.deepEqual(light('canada-british-columbia-vancouver', 49.25, -123.12), ['Month', 'Daylight']);
});

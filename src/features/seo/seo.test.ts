import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseItemRest, itemPath, vsPath, whereSlug } from './grammar.ts';
import { tidy, rentDayCents, rentFor, ladder, breakEvenDays, earned, paybackMonths, type Term } from './estimate.ts';
import { itemIndexable, itemInPlace, itemForTerm, vsIndexable, termApplies } from './gate.ts';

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
const ctx = { factCount: 6, minFacts: 5, popular: true, categoryLive: 4, minListings: 3 };
test('an item page needs facts', () => {
  assert.equal(itemIndexable(ctx).index, true);
  assert.equal(itemIndexable({ ...ctx, factCount: 4 }).index, false);
});
test('an item in a place needs an open place and live listings in range', () => {
  assert.equal(itemInPlace({ ...ctx, placeOpen: true, placeLive: 3 }).index, true);
  assert.equal(itemInPlace({ ...ctx, placeOpen: true, placeLive: 2 }).index, false);
  assert.equal(itemInPlace({ ...ctx, placeOpen: false, placeLive: 9 }).reason, 'coming soon');
});
test('a term page needs a popular item, a fitting term and real listings', () => {
  const [, , , moving, summer] = terms as [Term, Term, Term, Term, Term];
  const c = { ...ctx, term: moving, category: 'tools', itemSeasons: ['summer'] };
  assert.equal(itemForTerm(c).index, true);
  assert.equal(itemForTerm({ ...c, category: 'sports' }).index, false);
  assert.equal(itemForTerm({ ...c, popular: false }).index, false);
  assert.equal(itemForTerm({ ...c, categoryLive: 0 }).index, false);
  assert.equal(itemForTerm({ ...c, term: summer }).index, true);
  assert.equal(itemForTerm({ ...c, term: summer, itemSeasons: ['winter'] }).index, false);
  assert.equal(termApplies(summer, 'tools', ['winter']), false);
});
test('a rental length is never a page', () => {
  assert.equal(itemForTerm({ ...ctx, term: terms[0]!, category: 'tools', itemSeasons: [] }).index, false);
});
test('a comparison needs two popular items of one category', () => {
  assert.equal(vsIndexable(ctx, ctx, true).index, true);
  assert.equal(vsIndexable(ctx, ctx, false).index, false);
  assert.equal(vsIndexable(ctx, { ...ctx, popular: false }, true).index, false);
});

test('place cards: own supply card needs listings, shared cards hide without data, every card has a source', async () => {
  const { supplyCard, placeSections } = await import('./blocks.ts');
  const live = { count: 5, listers: 3, min_cents: 1500, max_cents: 9000, median_cents: 4000, lastmod: null };
  assert.equal(supplyCard('Leslieville', 25, { ...live, count: 0 }, [], 3), null);
  assert.equal(supplyCard('Leslieville', 25, null, [], 3), null);
  const c = supplyCard('Leslieville', 25, live, [{ id: 'a', name: 'Tools', live }, { id: 'b', name: 'Cameras', live: { ...live, count: 2 } }], 3)!;
  assert.ok(c.sources.length && c.sources.every((s) => s.name && s.url));
  assert.equal(c.section.chart?.bars[0]?.label, 'Tools');
  const d = { kind: 'place', place: { slug: 'ca-on-toronto-leslieville', name: 'Leslieville', country: 'CA', admin1: 'ON', feature: 'neighbourhood', region: 'Toronto', lat: 43.66, lng: -79.33, population: null, source: 'geonames' }, open: true, indexable: true, km: 25, min_listings: 3, live, by_category: [], nearby: [{ slug: 'ca-on-toronto-riverdale', name: 'Riverdale', km: 1 }], region: { slug: 'ca-on-toronto', name: 'Toronto' } } as never;
  const r = placeSections(d);
  const ids = r.sections.map((s) => s.id);
  assert.ok(ids.includes('supply') && ids.includes('daylight') && ids.includes('nearby'));
  assert.ok(!ids.includes('people'), 'a census card stays hidden until its dataset is loaded');
  assert.ok(r.sections.find((s) => s.id === 'nearby')!.links!.every((l) => l.href.startsWith('/where/')));
  assert.ok(r.sources.length >= 3);
});

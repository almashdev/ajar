import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alternatives, comingWeekend, countIn, groupShops, kindLabel, kindScore, kindsFor, pickShops, placeOpen, provincesOf, shopIndexable, townAndNear, townByName, type Shop, type ShopsRead } from './match.ts';

const kind = (label: string, category_id: string, words: string, narrow = true) => ({ label, category_id, words, narrow });
const shop = (slug: string, place_id: string, lat: number | null, tags: Array<[string, string]>, over: Partial<Shop> = {}): Shop => ({ slug, name: slug.replaceAll('-', ' '), place_id, place: place_id, area: null, lat, lng: lat === null ? null : -79.4, phone: null, website: null, joined: false, source: 'osm', lastmod: '2026-12-01', items: tags.map(([tag, category_id]) => ({ id: `${slug}-${tag}`, tag, category_id })), ...over });
const R: ShopsRead = {
  min_shops: 3, min_facts: 4, places: { toronto: [43.65, -79.4], ajax: [43.85, -79.4] },
  kinds: { party: kind('Party supplies', 'party-events', 'party, party tent, table, tables, chair', false), tent: kind('Tent', 'outdoor-camping', 'tent, tents, marquee'), tools: kind('Tools', 'tools', 'tool, drill, saw, tile saw', false), bicycle: kind('Bike', 'sports', 'bike, bicycle, mountain bike'), general: kind('General equipment', 'equipment-hire', '', false) },
  shops: [shop('joes-party', 'toronto', 43.66, [['party', 'party-events'], ['tent', 'outdoor-camping']]), shop('big-tools', 'toronto', 43.7, [['tools', 'tools']], { phone: '5', website: 'https://x.test', area: 'Annex' }),
    shop('small-tools', 'ajax', 43.86, [['tools', 'tools']]), shop('bikes', 'toronto', 43.6, [['bicycle', 'sports']]), shop('nowhere', 'toronto', null, [['general', 'equipment-hire']])]
};
const names = (l: Array<{ slug: string }>) => l.map((s) => s.slug);

test('a thing finds the shops that rent it, by its head word', () => {
  assert.equal(kindScore(R.kinds.party!, 'Party tent'), 3);
  assert.deepEqual([...kindsFor(R, ['table saw'])], ['tools']);
  assert.deepEqual(names(pickShops(R, { q: 'party tent' })), ['joes-party']);
  assert.equal(pickShops(R, { q: 'party tent' })[0]!.ask.tag, 'tent', 'the button asks about the tent, not all party supplies');
  assert.deepEqual(names(pickShops(R, { q: 'tents for a wedding' })), ['joes-party']);
  assert.deepEqual(names(pickShops(R, { q: 'mountain bike rental' })), ['bikes']);
  assert.deepEqual(pickShops(R, { q: 'submarine' }), []);
});
test('a shop name finds the shop, part of a word in the middle does not', () => {
  assert.deepEqual(names(pickShops(R, { q: "Joe's party" })), ['joes-party']);
  assert.deepEqual(names(pickShops(R, { q: 'big' })), ['big-tools']);
  assert.deepEqual(pickShops(R, { q: 'ig-too' }), []);
});
test('an item page takes the shops that have it first, then the ones of the same kind that may', () => {
  const l = pickShops(R, { item: { names: ['Belt sander'], category: 'tools' } });
  assert.deepEqual(names(l), ['big-tools', 'small-tools']); assert.equal(l[0]!.sure, false);
  assert.deepEqual(names(pickShops(R, { item: { names: ['Yoga mat'], category: 'sports' } })), [], 'a bike shop is not asked for a yoga mat');
});
test('a town shows its own shops, and the nearest outside when it has few', () => {
  const t = townAndNear(R, { place: 'ajax', category: 'tools' });
  assert.deepEqual(names(t.here), ['small-tools']); assert.deepEqual(names(t.around), ['big-tools']); assert.ok(t.around[0]!.km! > 10 && t.around[0]!.km! < 25);
  assert.equal(pickShops(R, { place: 'toronto' }).at(-1)!.slug, 'nowhere', 'a shop without a position comes last');
  assert.equal(countIn(R, 'toronto'), 4); assert.equal(countIn(R, 'toronto', 'tools'), 1);
});
test('groups hold each shop once', () => {
  const g = groupShops(pickShops(R, { place: 'toronto' }), [{ id: 'tools', name: 'Tools' }, { id: 'party-events', name: 'Party' }, { id: 'outdoor-camping', name: 'Camping' }, { id: 'sports', name: 'Sports' }, { id: 'equipment-hire', name: 'Equipment' }]);
  assert.equal(g.flatMap((x) => x.shops).length, 4); assert.deepEqual(g.map((x) => x.name), ['Other rental shops'], 'small kinds stand together');
});
test('search engines get shops with facts and towns with enough shops', () => {
  assert.equal(shopIndexable(R, R.shops[1]!), true); assert.equal(shopIndexable(R, R.shops[3]!), false);
  const twin = { ...R.shops[1]!, slug: 'big-tools-2' };
  assert.equal(shopIndexable({ ...R, shops: [...R.shops, twin] }, twin), false, 'the second branch with the same line stays out');
  assert.equal(placeOpen(R, 0, 3, 'toronto'), true); assert.equal(placeOpen(R, 0, 3, 'ajax'), false); assert.equal(placeOpen(R, 3, 3, 'ajax'), true);
});
test('after a request: other shops with the same thing', () => {
  assert.deepEqual(names(alternatives(R, R.shops[1]!, 'big-tools-tools')), ['small-tools']);
});
test('the coming weekend', () => {
  assert.deepEqual(comingWeekend('2026-12-24'), ['2026-12-26', '2026-12-27']); assert.deepEqual(comingWeekend('2026-12-26'), ['2026-12-26', '2026-12-27']); assert.deepEqual(comingWeekend('2026-12-27'), ['2026-12-27', '2026-12-27']);
});

// towns outside the member list come with their province
const C: ShopsRead = { ...R, places: { ...R.places, 'montreal-qc': [45.5, -73.57], 'laval-qc': [45.6, -73.75], 'far-on': [51, -90] }, towns: { 'montreal-qc': ['Montreal', 'QC'], 'laval-qc': ['Laval', 'QC'], 'windsor-ns': ['Windsor', 'NS'], 'windsor-qc': ['Windsor', 'QC'] },
  shops: [...R.shops, shop('location-a', 'montreal-qc', 45.5, [['tools', 'tools']]), shop('location-b', 'montreal-qc', 45.51, [['tools', 'tools']]), shop('location-c', 'laval-qc', 45.6, [['party', 'party-events']])] };
test('a province: its shops only, and the list of provinces with shops and towns', () => {
  assert.deepEqual(names(pickShops(C, { province: 'QC' })).sort(), ['location-a', 'location-b', 'location-c']);
  assert.deepEqual(names(pickShops(C, { province: 'QC', category: 'party-events' })), ['location-c']);
  assert.deepEqual(names(pickShops(C, { province: 'ON', place: 'laval-qc' })), ['location-c'], 'a chosen town says more than a province');
  const ids = ['toronto', 'ajax', ...Object.keys(C.towns!)].map((id) => ({ id }));
  assert.deepEqual(provincesOf(C, ids), [{ code: 'ON', name: 'Ontario', shops: 5, towns: 2 }, { code: 'QC', name: 'Quebec', shops: 3, towns: 2 }]);
});
test('a town typed without its province is found when only one has the name', () => {
  assert.equal(townByName(C, 'montreal'), 'montreal-qc'); assert.equal(townByName(C, 'windsor'), undefined); assert.equal(townByName(C, 'nowhere'), undefined); assert.equal(townByName(C, "x';--"), undefined);
});
test('a town far from everything, or without a position, still gets shops of its province', () => {
  const near = townAndNear(C, { place: 'ajax', category: 'party-events' }); assert.equal(near.far, false); assert.deepEqual(names(near.around), ['joes-party']);
  for (const place of ['far-on', 'no-position']) { const t = townAndNear(C, { place }); assert.equal(t.far, true, place); assert.equal(t.here.length, 0); assert.equal(t.around.length, 5, place); assert.ok(t.around.every((s) => ['toronto', 'ajax'].includes(s.place_id))); }
});
test('a group counts every shop of its kind, and a kind reads as people say it', () => {
  const many: ShopsRead = { ...R, shops: Array.from({ length: 5 }, (_, i) => shop(`t${i}`, 'toronto', 43.6, i < 4 ? [['tools', 'tools']] : [['tools', 'tools'], ['bicycle', 'sports']])) };
  assert.deepEqual(groupShops(pickShops(many, { place: 'toronto' }), [{ id: 'tools', name: 'Tools' }, { id: 'sports', name: 'Sports' }]).map((g) => [g.id, g.shops.length, g.n]), [['tools', 4, 5], [null, 1, 1]]);
  const k = (l: string) => kindLabel({ ...R, kinds: { x: kind(l, 'tools', '') } }, 'x');
  assert.deepEqual(['Tent', 'Linens and tableware', 'Heating and cooling', 'Generators and power', 'Scaffolding'].map(k), ['Tents', 'Linens and tableware', 'Heating and cooling', 'Generators and power', 'Scaffolding']);
});

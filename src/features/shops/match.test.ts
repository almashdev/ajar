import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comingWeekend, countIn, kindLabel, kindScore, kindsFor, pickShops, provincesOf, shopTitle, townAndNear, townByName, type Shop, type ShopsRead } from './match.ts';

const kind = (label: string, category_id: string, words: string, narrow = true) => ({ label, category_id, words, narrow });
const shop = (slug: string, place_id: string, lat: number | null, tags: Array<[string, string]>, over: Partial<Shop> = {}): Shop => ({ slug, name: slug.replaceAll('-', ' '), place_id, place: place_id, area: null, lat, lng: lat === null ? null : -79.4, joined: false, source: 'osm', lastmod: '2026-12-01', items: tags.map(([tag, category_id]) => ({ id: `${slug}-${tag}`, tag, category_id })), ...over });
const R: ShopsRead = {
  places: { toronto: [43.65, -79.4], ajax: [43.85, -79.4] },
  kinds: { party: kind('Party supplies', 'party-events', 'party, party tent, table, tables, chair', false), tent: kind('Tent', 'outdoor-camping', 'tent, tents, marquee'), tools: kind('Tools', 'tools', 'tool, drill, saw, tile saw', false), bicycle: kind('Bike', 'sports', 'bike, bicycle, mountain bike'), general: kind('General equipment', 'equipment-hire', '', false) },
  shops: [shop('joes-party', 'toronto', 43.66, [['party', 'party-events'], ['tent', 'outdoor-camping']]), shop('big-tools', 'toronto', 43.7, [['tools', 'tools']], { area: 'Annex' }),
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
test('the coming weekend', () => {
  assert.deepEqual(comingWeekend('2026-12-24', '14:15'), ['2026-12-26', '2026-12-27']); assert.deepEqual(comingWeekend('2026-12-26', '09:59'), ['2026-12-26', '2026-12-27']);
  assert.deepEqual(comingWeekend('2026-12-26', '14:15'), ['2027-01-02', '2027-01-03']); assert.deepEqual(comingWeekend('2026-12-27', '08:00'), ['2027-01-02', '2027-01-03']);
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
test('a kind reads as people say it', () => {
  const k = (l: string) => kindLabel({ ...R, kinds: { x: kind(l, 'tools', '') } }, 'x');
  assert.deepEqual(['Tent', 'Linens and tableware', 'Heating and cooling', 'Generators and power', 'Scaffolding'].map(k), ['Tents', 'Linens and tableware', 'Heating and cooling', 'Generators and power', 'Scaffolding']);
});
test('no two shops share a title: branches say their part of town, then a number', () => {
  const tag: Array<[string, string]> = [['tent', 'party-events']], at = (slug: string, over: Partial<Shop>) => shop(slug, 'toronto', 43.7, tag, { place: 'Toronto', ...over });
  const all = [at('a', { name: 'Tool Barn', area: 'Leslieville' }), at('b', { name: 'Tool Barn', area: 'Leslieville' }), at('c', { name: 'Tool Barn', area: 'The Annex' }), at('d', { name: 'Party Rentals Plus' }),
    at('e', { name: 'The Extraordinarily Long Winded Scaffolding and Lift Company', area: 'Leslieville' }), at('f', { name: 'The Extraordinarily Long Winded Scaffolding and Lift Company', area: 'The Annex' })];
  const t = all.map((s) => shopTitle(all, s).title);
  assert.equal(new Set(t).size, all.length, t.join('\n')); assert.ok(t.every((x) => x.length <= 52));
  assert.deepEqual(t.slice(0, 4), ['Tool Barn rentals, Leslieville, Toronto (branch 1)', 'Tool Barn rentals, Leslieville, Toronto (branch 2)', 'Tool Barn rentals, The Annex, Toronto', 'Party Rentals Plus, Toronto']);
});

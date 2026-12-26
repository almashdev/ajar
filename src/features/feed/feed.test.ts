import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { askParams, daysOf, filtered, hrefOf, readAsk, readQuery } from './query.ts';
import { chipsOf, filtersOf, freeOf, keptAcross, mixed, priceBands, type FacetRead } from './filters.ts';
import { findTowns, pointCookie, whereIs } from './near.ts';
import type { ShopsRead } from '../shops/match.ts';

test('an address becomes a question, and a question the same address', () => {
  const q = readQuery({ q: ' tent ', category: 'party-events', place: 'toronto', price_min: '10', price_max: '90', km: '25', sort: 'price_asc', a_size: '20x40', page: '3' });
  assert.deepEqual(q, { sort: 'price_asc', page: 3, q: 'tent', category: 'party-events', place: 'toronto', km: 25, min: 10, max: 90, attrs: { size: '20x40' } });
  assert.deepEqual(readQuery(Object.fromEntries(new URL(hrefOf('/rent', q), 'https://ajar.rent').searchParams)), q);
  assert.equal(hrefOf('/rent/tools', { sort: 'near', page: 1, category: 'tools' }, {}, { category: 'tools' }), '/rent/tools', 'what the page decides stays out of the address');
});
test('another category in the panel drops the filters of the last one', () => {
  const sp = { was: 'tools', a_kind: 'Drills', a_who: 'person' };
  assert.deepEqual(readQuery({ ...sp, category: 'party-events' }).attrs, { who: 'person' }); assert.deepEqual(readQuery(sp).attrs, { who: 'person' });
  assert.deepEqual(readQuery({ ...sp, category: 'tools' }).attrs, { kind: 'Drills', who: 'person' });
});
test('nonsense in an address is left out, an old one still works', () => {
  assert.deepEqual(readQuery({ category: "x'y", place: '../a', price_min: '-4', km: '7', sort: 'zz', page: '-9' }), { sort: 'near', page: 1 });
  assert.equal(readQuery({ sort: 'newest' }).sort, 'new'); assert.equal(readQuery({ page: '9999' }).page, 60);
  assert.equal(filtered(readQuery({ q: 'drill' })), false); assert.equal(filtered(readQuery({ km: '10' })), true);
});
test('the next page asks the same thing', () => {
  const ask = { place: 'toronto', category: 'stays,chauffeur', sort: 'new' as const, min: 1000, page: 2, per: 36, attrs: { size: 'L' } };
  assert.deepEqual(readAsk(new URLSearchParams(askParams(ask))), ask);
  assert.deepEqual(readAsk(new URLSearchParams('lat=999&src=evil&sort=x&page=abc')), {});
});
const R: ShopsRead = { kinds: {}, places: { toronto: [43.65, -79.38], mississauga: [43.59, -79.64], 'trois-rivieres-qc': [46.34, -72.54] }, shops: [], towns: { 'trois-rivieres-qc': ['Trois-Rivi\u00e8res', 'QC'], 'st-catharines': ['St. Catharines', 'ON'] } };
const P = [{ id: 'toronto', name: 'Toronto', gta: true }, { id: 'mississauga', name: 'Mississauga', gta: true }];
test('the feed stands where the visitor said, else in Toronto', () => {
  assert.equal(whereIs(R, P, undefined).name, 'Toronto'); assert.equal(whereIs(R, P, 'nowhere-xx').place, 'toronto');
  assert.deepEqual(whereIs(R, P, 'trois-rivieres-qc'), { place: 'trois-rivieres-qc', name: 'Trois-Rivi\u00e8res', region: 'Quebec', me: false });
  const w = whereIs(R, P, pointCookie(43.6012345, -79.6298765));
  assert.equal(w.me, true); assert.equal(w.name, 'Mississauga'); assert.equal(w.lat, 43.6, 'a point is kept to about a kilometre');
});
test('a town is found as people type it', () => {
  const ids = (s: string) => findTowns(R, P, s).map((t) => t.id);
  assert.deepEqual(ids('trois rivieres'), ['trois-rivieres-qc']); assert.deepEqual(ids('St Cath'), ['st-catharines']); assert.deepEqual(ids('Saint Catharines, Ontario'), ['st-catharines']);
  assert.deepEqual(ids('toronto, quebec'), []); assert.deepEqual(ids('t'), []);
});
test('filters come and go in the address, several ticks become one list, and days must make sense', () => {
  const q = readQuery({ a_kind: ['Drills', 'Saws', 'Drills'], a_has: 'price', start: '2099-05-02', end: '2099-05-04' });
  assert.deepEqual(q.attrs, { kind: 'Drills,Saws', has: 'price' }); assert.deepEqual([q.start, q.end], ['2099-05-02', '2099-05-04']);
  assert.deepEqual(readQuery(Object.fromEntries(new URL(hrefOf('/rent', q), 'https://ajar.rent').searchParams)), q);
  assert.equal(daysOf('2026-01-02', '2026-01-01', '2026-01-01'), null); assert.equal(daysOf('2025-12-31', '2026-01-03', '2026-01-01'), null); assert.deepEqual(daysOf('2026-01-02', '', '2026-01-01'), ['2026-01-02', '2026-01-02']);
  assert.deepEqual(readAsk(new URLSearchParams(askParams({ place: 'toronto', start: '2099-05-02', end: '2099-05-04', attrs: { kind: 'Drills,Saws' } }))), { place: 'toronto', start: '2099-05-02', end: '2099-05-04', attrs: { kind: 'Drills,Saws' } });
});
const CUBE: FacetRead = { total: 0, labels: { operator: 'Operator available' }, cube: [
  { s: 'shop', c: 'tools', b: 25, f: ['kind:Drills', 'power:Battery'], n: 10 }, { s: 'shop', c: 'tools', b: null, f: ['kind:Drills'], n: 4 }, { s: 'shop', c: 'tools', b: 50, f: ['kind:Saws', 'power:Gas'], n: 3 },
  { s: 'listing', c: 'tools', b: 0, f: ['kind:Drills', 'power:Battery', 'who:person', 'has:photo', 'cond:good', 'stars:4.6', 'operator:yes'], n: 2 }, { s: 'listing', c: 'tools', b: 0, f: ['kind:Saws', 'who:person', 'cond:new', 'operator:no'], n: 1 }] };
const opts = (chosen: Record<string, string>, key: string) => filtersOf(CUBE, chosen).find((f) => f.key === key)?.options.map((o) => `${o.label} ${o.count}${o.on ? ' on' : ''}`);
test('a count is what the choice would leave, and no filter is empty', () => {
  assert.deepEqual(opts({}, 'kind'), ['Drills 16', 'Saws 4']);
  assert.equal(opts({ power: 'Battery' }, 'kind'), undefined, 'one choice that everything passes is no choice');
  assert.deepEqual(opts({ kind: 'Saws' }, 'kind'), ['Drills 16', 'Saws 4 on'], 'a filter does not count itself out');
  assert.deepEqual(opts({}, 'who'), ['Shops and businesses 17', 'People 3']); assert.deepEqual(opts({}, 'has'), ['Photos of the exact item 2', 'Price shown 16']);
  assert.deepEqual(opts({}, 'stars'), ['3 of 5 or more 2', '4 of 5 or more 2', '4.5 of 5 or more 2']); assert.deepEqual(opts({}, 'operator'), ['No 1', 'Yes 2'].sort((a, b) => Number(b.at(-1)) - Number(a.at(-1))));
  assert.equal(opts({}, 'bedrooms'), undefined); assert.equal(filtersOf(CUBE, {}, false).some((f) => f.key === 'kind'), false, 'a kind makes sense in its category only');
  assert.deepEqual(priceBands(CUBE).map((b) => [b.label, b.count]), [['Under $25', 3], ['$25 to $50', 10], ['$50 to $100', 3]]); assert.equal(freeOf(CUBE, { kind: 'Drills' }), 2);
});
test('each filter that is on comes off alone', () => {
  assert.deepEqual(chipsOf({ kind: 'Drills,Saws', bedrooms: '2+', has: 'photo' }), [{ label: 'Drills', left: { kind: 'Saws', bedrooms: '2+', has: 'photo' } }, { label: 'Saws', left: { kind: 'Drills', bedrooms: '2+', has: 'photo' } }, { label: 'Bedrooms: 2 or more', left: { kind: 'Drills,Saws', has: 'photo' } }, { label: 'Photos of the exact item', left: { kind: 'Drills,Saws', bedrooms: '2+' } }]);
  assert.deepEqual(keptAcross({ kind: 'Drills', who: 'person' }), { who: 'person' }); assert.equal(keptAcross({ kind: 'Drills' }), undefined);
});
test('two of a kind do not stand side by side while there is something else', () => {
  const r = (id: string, src: string, kind: string) => ({ id, src, category_id: 'x', kind });
  assert.deepEqual(mixed([r('a', 'car', 'Cars'), r('b', 'car', 'Cars'), r('c', 'shop', 'Drills'), r('d', 'shop', 'Drills'), r('e', 'shop', 'Saws')]).map((x) => x.id), ['a', 'c', 'b', 'd', 'e']);
  assert.deepEqual(mixed([r('ad', 'shop', 'Saws'), r('ad2', 'shop', 'Saws'), r('e', 'shop', 'Saws'), r('f', 'shop', 'Drills')], 2).map((x) => x.id), ['ad', 'ad2', 'f', 'e'], 'a paid place keeps its place');
});

test('the order is the kit\'s own, letter for letter: a change is made there, for every site', () => {
  const rule = readFileSync(new URL('../../../node_modules/@almash/kit/src/sql/feed-order.sql.tmpl', import.meta.url), 'utf8'), ours = readFileSync(new URL('../../../db/migrations/0233_feed_order.sql', import.meta.url), 'utf8');
  assert.ok(ours.includes(rule.slice(rule.indexOf('create function app.feed_score')).trim()));
});

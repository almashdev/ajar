import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askParams, filtered, hrefOf, readAsk, readQuery } from './query.ts';
import { findTowns, pointCookie, whereIs } from './near.ts';
import type { ShopsRead } from '../shops/match.ts';

test('an address becomes a question, and a question the same address', () => {
  const q = readQuery({ q: ' tent ', category: 'party-events', place: 'toronto', price_min: '10', price_max: '90', km: '25', sort: 'price_asc', a_size: '20x40', page: '3' });
  assert.deepEqual(q, { sort: 'price_asc', page: 3, q: 'tent', category: 'party-events', place: 'toronto', km: 25, min: 10, max: 90, attrs: { size: '20x40' } });
  assert.deepEqual(readQuery(Object.fromEntries(new URL(hrefOf('/rent', q), 'https://ajar.rent').searchParams)), q);
  assert.equal(hrefOf('/rent/tools', { sort: 'near', page: 1, category: 'tools' }, {}, { category: 'tools' }), '/rent/tools', 'what the page decides stays out of the address');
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
const R: ShopsRead = { min_shops: 3, min_facts: 4, kinds: {}, places: { toronto: [43.65, -79.38], mississauga: [43.59, -79.64], 'trois-rivieres-qc': [46.34, -72.54] }, shops: [], towns: { 'trois-rivieres-qc': ['Trois-Rivi\u00e8res', 'QC'], 'st-catharines': ['St. Catharines', 'ON'] } };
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

// Kit search ranking.   npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { norm, rankItems, checkItems, type Item } from './rank.ts';

const GROUPS = { portals: 'Sign in', pages: 'Pages', products: 'Products' };
const ALL: Item[] = [
  { t: 'Sign in', s: 'Any portal', h: '/sign-in', g: 'portals', w: 'login log in account password' },
  { t: 'Partner portal sign in', h: '/partner', g: 'portals', w: 'partner login' },
  { t: 'How it works', s: 'Steps from request to payment', h: '/how-it-works', g: 'pages', w: 'process steps' },
  { t: 'Contact us', h: '/contact', g: 'pages', w: 'phone email help' },
  { t: 'Blue Widget', s: 'Large · Matte', h: '/products/blue-widget', g: 'products', w: 'gadget' }
];

test('sign-in words find portals first', () => {
  assert.equal(rankItems(ALL, 'login')[0]!.g, 'portals');
  assert.equal(rankItems(ALL, 'partner portal')[0]!.h, '/partner');
});

test('title start beats a later word; every word must match', () => {
  assert.equal(rankItems(ALL, 'blue')[0]!.h, '/products/blue-widget');
  assert.deepEqual(rankItems(ALL, 'blue contact'), []);
  assert.ok(rankItems(ALL, 'gadget').length === 1);
});

test('accents, case and spaces do not matter; blank finds nothing', () => {
  assert.equal(norm('Crédit  CARD!'), 'credit card');
  assert.equal(rankItems(ALL, 'CONTACT')[0]!.h, '/contact');
  assert.deepEqual(rankItems(ALL, '   '), []);
});

test('max limits the answer', () => {
  assert.equal(rankItems(ALL, 'o', 2).length, 2);
});

test('checkItems flags bad paths, unknown groups and repeats', () => {
  assert.deepEqual(checkItems(ALL, GROUPS), []);
  const bad = checkItems([ALL[0]!, ALL[0]!, { t: 'x', h: '//evil.test', g: 'nope' }], GROUPS);
  
  assert.ok(bad.some((b) => b.startsWith('twice')) && bad.some((b) => b.includes('not a local path')) && bad.some((b) => b.includes('unknown group')));
});

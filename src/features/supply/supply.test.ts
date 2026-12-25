import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanItem, readFeed } from '@almash/kit/supply';
import { feedItem, feedLine, kindOf, kindsOfCategory, photoUrl, priceText } from './items.ts';

const row = { id: '00000000-0000-4000-8000-000000000001', kind: 'stay' as const, title: 'Lakeside cabin for four', business: 'Sal', town: 'Toronto', region: 'ON', country: 'CA', lat: 43.65, lng: -79.38, price_cents: 15000, price_unit: 'night', photos: ['listing/a/b.jpg'], slug: 'lakeside-cabin', updated_at: '2026-12-01T10:00:00+00:00' };
test('an item of our feed passes the kit reader the other site uses, with nothing lost', () => {
  const x = feedItem(row, 'https://ajar.rent'), c = cleanItem(x, 'ajar');
  assert.ok(c);
  assert.equal(c.url, 'https://ajar.rent/listing/lakeside-cabin');
  assert.deepEqual(c.photos, ['https://ajar.rent/media/listing/a/b.jpg']);
  assert.equal(c.price_unit, 'night'); assert.equal(c.claimed, true); assert.equal(c.home, 'ajar');
});
test('two pages of it are read as one', async () => {
  const pages: Record<string, unknown> = { '': { v: 1, items: [feedItem(row, 'https://ajar.rent')], next: 'n1' }, n1: { v: 1, items: [feedItem({ ...row, id: 'x2', price_cents: null }, 'https://ajar.rent')], next: null } };
  const fetcher = (async (u: string) => Response.json(pages[new URL(u).searchParams.get('cursor') ?? ''])) as unknown as typeof fetch;
  const all = await readFeed('ajar', { fetcher });
  assert.equal(all.length, 2); assert.equal(all[1]!.price_unit, null);
});
test('a site that answers 404 throws, so nothing is hidden', async () => {
  await assert.rejects(readFeed('boook', { fetcher: (async () => new Response('no', { status: 404 })) as unknown as typeof fetch }));
});
test('words and addresses', () => {
  assert.equal(priceText({ price_cents: null, price_unit: null }), 'Ask for the price');
  assert.match(priceText({ price_cents: 12000, price_unit: 'night' }), /120.* a night/);
  assert.equal(photoUrl({ photo: 'k.jpg', home: 'ajar' }), '/media/k.jpg');
  assert.equal(photoUrl({ photo: 'https://boook.ca/p.jpg', home: 'boook' }), 'https://boook.ca/p.jpg');
  assert.equal(kindOf('car'), undefined);
  assert.equal(kindsOfCategory('tools'), null);
});

test('the health page says in one line what was read, when, and what the last change was', () => {
  const f = { home: 'cars' as const, on: true, read_at: 'T1', items: 156, told: 156, change_at: 'T2', added: 1, changed: 2, removed: 0, error: null }, at = (x: string) => x;
  assert.equal(feedLine(f, at), 'Cars from CarmaCars.ca: 156 shown; last good read T1; last change T2 (1 added, 2 changed, 0 removed)');
  assert.match(feedLine({ ...f, told: 158, error: 'not reached' }, at), /156 shown, the list says 158; .*last try failed: not reached$/);
  assert.equal(feedLine({ ...f, home: 'boook', on: false }, at), 'Listings from Boook.ca: reading is switched off.');
  assert.match(feedLine({ ...f, read_at: null, change_at: null }, at), /last good read never; no change yet$/);
});

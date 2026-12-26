import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pictureOf } from './picture-of.ts';
import type { FeedRow } from './types.ts';

const row = (o: Partial<FeedRow>): FeedRow => ({ src: 'shop', id: 'a1', title: 'Folding table', category_id: 'party-events', tag: 'party', price: null, unit: null, currency: 'CAD', photo: null, photo_alt: null, photo_from: null, place: null, region: null, km: null, by: 'Sample Tents', by_url: null, url: '/request/a1', external: false, rating: null, reviews: 0, ...o });
const from = { name: 'Sample Tents', url: 'https://tents.example.test/table' }, src = 'https://tents.example.test/table.jpg';

test('the real photo comes first, with a labelled example behind it; without one the example', () => {
  const real = pictureOf(row({ photo: src, photo_from: from }), src)!, none = pictureOf(row({}), null)!;
  assert.deepEqual([real.src, real.alt, real.example], [src, 'Folding table', false]);
  assert.equal(none.example, true); assert.deepEqual(real.fallback, { src: none.src, alt: none.alt });
  assert.equal(pictureOf(row({ src: 'listing', by: 'Lena' }), '/media/x.jpg')!.fallback, undefined, 'a member\u2019s own upload is ours to serve');
});
test('the credit stands on the card only when the card does not name the shop', () => {
  assert.equal(pictureOf(row({ photo_from: from }), src)!.credit, undefined);
  assert.equal(pictureOf(row({ photo_from: from, by: null }), src)!.credit, 'Photo: Sample Tents');
});

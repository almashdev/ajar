import assert from 'node:assert/strict';
import test from 'node:test';
import type { ViewDoc } from '@almash/kit/native-app/view';
import { pictureRows, type Ask } from './row-photos.ts';

const U = '00000000-0000-4000-8000-000000000001', V = '00000000-0000-4000-8000-000000000002';

test('rows about a listing get its public photo, with one read for the screen', async () => {
  const asks: Ask[] = [];
  const doc: ViewDoc = { title: 't', blocks: [
    { t: 'list', items: [{ id: '1', title: 'Drill', to: '/listing/drill-x1' }, { id: '2', title: 'Mine', to: `/account/listings/${U}` }] },
    { t: 'card', blocks: [{ t: 'list', items: [{ id: '3', title: 'Rental', to: `/staff/requests/${V}` }, { id: '4', title: 'ID checks', to: '/staff/id-checks' }, { id: '5', title: 'No photo', to: '/listing/tent-x2' }] }] }
  ] };
  const out = await pictureRows(doc, 'https://site.example.test', async (a) => { asks.push(a); return { 'drill-x1': 'listing/a/1.jpg', [U]: 'listing/b/1.jpg', [V]: 'listing/c/1.jpg' }; });
  assert.deepEqual(asks, [{ listings: [U], slugs: ['drill-x1', 'tent-x2'], rentals: [V] }]);
  const images = JSON.stringify(out).match(/"image":"[^"]+"/g);
  assert.deepEqual(images, ['a', 'b', 'c'].map((k) => `"image":"https://site.example.test/media/listing/${k}/1.jpg?w=256"`));
});

test('a screen with no such row asks nothing, and a failed read keeps the screen', async () => {
  const plain: ViewDoc = { title: 't', blocks: [{ t: 'list', items: [{ id: '1', title: 'Terms', to: '/terms' }] }] };
  assert.equal(await pictureRows(plain, 'https://site.example.test', async () => assert.fail('no read')), plain);
  const doc: ViewDoc = { title: 't', blocks: [{ t: 'list', items: [{ id: '1', title: 'Drill', to: '/listing/drill-x1' }] }] };
  assert.equal(await pictureRows(doc, 'https://site.example.test', async () => { throw new Error('down'); }), doc);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readStock } from './items.ts';

// the photos of an item are the ones its shop shows of that very item, and only while the shop lets our page show them
const O = 'https://example-tents.test', J = new Uint8Array(400); J.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 2, 88, 3, 32]);
const read = (files: Record<string, string>, o: { block?: boolean; site?: string } = {}) => readStock(`${O}/`, { name: 'Sample Party Rentals', kinds: ['party'] }, { site: 'https://ajar.rent', pauseMs: 0, ...o,
  fetchPage: async (u) => { const x = new URL(u), body = files[x.pathname + x.search] ?? files[x.pathname]; return { url: u, status: body === undefined ? 404 : 200, type: 'text/html', body: body ?? '' }; },
  fetchBytes: async (u, f) => ({ url: u, status: u.endsWith('robots.txt') ? 404 : o.block && f.referer === 'https://ajar.rent/' ? 403 : 200, type: 'image/jpeg', length: 50_000, robots: '', corp: '', body: J }) });
const shots = (r: Awaited<ReturnType<typeof read>>) => Object.fromEntries(r.items.map((i) => [i.title, i.photos.map((p) => new URL(p).pathname)]));
const WOO = { '/': '<html><head><meta property="og:image" content="/shop.jpg"></head><body class="woocommerce">Rentals</body></html>', '/wp-json/wc/store/v1/products?per_page=100&page=1': JSON.stringify([
  { name: 'Frame Tent 20x40', permalink: `${O}/product/frame-tent/`, images: [{ src: `${O}/u/tent-1.jpg` }, { src: `${O}/u/tent-2.jpg` }, { src: `${O}/u/tent-1-300x200.jpg` }, { src: `${O}/u/logo.png` }] },
  { name: 'Folding Chair', permalink: `${O}/product/chair/`, images: [{ src: `${O}/shop.jpg` }] }, { name: 'Cotton Candy Machine', permalink: `${O}/product/candy/`, images: [] }]) };
test('a shop list gives each item all its own photos, each once', async () => {
  const r = await read(WOO); assert.deepEqual(shots(r), { 'Frame Tent 20x40': ['/u/tent-1.jpg', '/u/tent-2.jpg'], 'Folding Chair': [], 'Cotton Candy Machine': [] });
  assert.equal(r.items[0]!.photo_url, `${O}/product/frame-tent/`); assert.equal(r.items[1]!.photo_url, null);
});
test('no photo when its host, its terms or its tags say no, or when nobody asks for photos', async () => {
  const none = async (f: Record<string, string>, o = {}) => { const r = await read(f, o); assert.ok(r.items.length === 3 && r.items.every((i) => !i.photos.length)); return r.photosWhy; };
  assert.equal(await none(WOO, { block: true }), 'refused');
  assert.equal(await none({ ...WOO, '/': `${WOO['/']}<a href="/terms-of-use">Terms</a>`, '/terms-of-use': 'You may not copy or reproduce any images.' }), 'terms');
  assert.equal(await none({ ...WOO, '/': `<meta name="robots" content="noimageindex">${WOO['/']}` }), 'tag');
  assert.equal(await none(WOO, { site: undefined }), undefined);
});
test('on a page, a photo is an item’s only when it says so', async () => {
  const r = await read({ '/': '<a href="/rentals/">Rentals</a>', '/rentals/': '<h1>Party rentals</h1><img src="/lake.jpg"><h3><a href="/rentals/popcorn-machine">Popcorn Machine</a></h3><img src="/a.jpg" alt="Our popcorn machine"><p>$75 / day</p><h3><a href="/rentals/dance-floor">Dance Floor</a></h3><img src="/b.jpg"><p>$300 / day</p>',
    '/rentals/popcorn-machine': '<html><head><meta property="og:image" content="/pop-big.jpg"></head><body><h1>Popcorn Machine</h1>$75 / day <img src="/popcorn-machine-side.jpg"><img src="/dance.jpg" alt="Dance floor"></body></html>' });
  assert.deepEqual(shots(r)['Popcorn Machine'], ['/a.jpg', '/pop-big.jpg', '/popcorn-machine-side.jpg']); assert.deepEqual(shots(r)['Dance Floor'], []);
});

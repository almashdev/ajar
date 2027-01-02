import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FetchOptions, Page } from '@almash/kit/src/supply/guarded-fetch.ts';
import { cleanName, isThing, tagOf } from './item-words.ts';
import { ITEMS_AGENT, fromShopify, itemsOnPage, likelyPrice, onlyPrice, pricesIn, readStock } from './items.ts';

// made-up shops on .test addresses: what the reader takes from each kind of site, and what it leaves alone
const O = 'https://example-tents.test', page = (title: string, body: string) => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
function site(files: Record<string, string>, o: { origin?: string; log?: string[] } = {}) {
  const origin = o.origin ?? O;
  return async (u: string, f: FetchOptions): Promise<Page> => {
    assert.match(f.userAgent, /^AjarListingsReader\//); o.log?.push(u);
    const x = new URL(u), body = files[x.pathname + x.search] ?? files[x.pathname];
    return x.origin === origin && body !== undefined ? { url: u, status: 200, type: 'text/html', body } : { url: u, status: 404, type: 'text/html', body: '' };
  };
}
const read = (files: Record<string, string>, name = 'Sample Party Rentals', kinds = ['party'], more: object = {}) => readStock(`${O}/`, { name, kinds }, { fetchPage: site(files), pauseMs: 0, ...more });

test('prices: the time beside the amount decides, a deposit or a fee is not a price', () => {
  assert.deepEqual(pricesIn('$45.00 / day'), { day: 4500 });
  assert.deepEqual(pricesIn('4 Hours $30 Day $45 Weekend $70 Week $180 4 Weeks $500'), { day: 4500, weekend: 7000, week: 18000 });
  assert.deepEqual(pricesIn('Daily: $1,250.00 | Weekly: $4,100.00 | Monthly: $9,900.00'), { day: 125000, week: 410000 });
  assert.deepEqual(pricesIn('$45 day $180 week'), { day: 4500, week: 18000 });
  assert.deepEqual(pricesIn('45 $ par jour, 150,50 $ par semaine'), { day: 4500, week: 15050 });
  assert.deepEqual(pricesIn('$80 per half day, $120 per day, $25 per additional day'), { day: 12000 });
  assert.deepEqual(pricesIn('Deposit $200 per day'), {});
  assert.deepEqual(pricesIn('Delivery $60 / day'), {});
  assert.deepEqual(pricesIn('Buy it for $899'), {});
  assert.deepEqual(pricesIn('$100 a day, $60 a week'), { day: 10000 });
  for (const t of ['$211.99 Add to cart. Usually ready in 24 hours', '$211.99 Usually ready in 24 hours', '$80 Ships within 7 days', '$80 24 hour shipping', '80 $ Expédié en 24 heures']) assert.deepEqual(pricesIn(t), {}, t);
  assert.deepEqual(pricesIn('$45 per day, ready in 24 hours'), { day: 4500 });
  assert.deepEqual([onlyPrice('White folding chair $2.50'), onlyPrice('$2 or $5'), onlyPrice('Retail value $300')], [{ flat: 250 }, {}, {}]);
});
test('names are tidied, and vehicles, services, weapons and money matters are not items', () => {
  assert.equal(cleanName('20&#8217; x 40&#8217; Frame Tent Rental &amp; more $400/day'), "20' x 40' Frame Tent Rental & more");
  assert.equal(cleanName('FOLDING TABLE 6FT'), 'Folding table 6ft');
  assert.equal(cleanName('Location de chaise pliante'), 'Chaise pliante');
  assert.equal(cleanName('<b></b>$45'), null);
  for (const n of ['Cube Van', 'Ford pickup', 'Pontoon boat', 'Kayak', 'Gift card', 'Damage waiver', 'Delivery', 'DJ services', 'Banquet hall', 'Hunting rifle', 'Paintball marker', 'Beer', 'Firewood', 'Motorhome', 'Jet ski', 'Snowmobile', 'Wedding planning', 'Call 555-010-0100', 'Party bus']) assert.equal(isThing(n), false, n);
  for (const n of ['Hand truck', 'Car seat', 'Boat trailer', 'Nail gun', 'Wine glass', 'Room divider', 'Beer fridge', 'Photo booth', 'Mobile bar', 'Pallet truck']) assert.equal(isThing(n), true, n);
});
test('every category of rentals has its words', () => {
  const want: Record<string, string> = { 'Mini excavator': 'equipment', 'Hammer drill': 'tools', '6 ft banquet table': 'party', '20x40 frame tent': 'party', 'Bouncy castle': 'bouncy', 'PA system': 'av', 'Canon EOS R5': 'camera', 'Electric guitar': 'music', 'Wheelchair': 'medical', 'Black tuxedo': 'formal_wear', 'Pirate costume': 'costume', 'Mountain bike': 'bicycle', 'E-bike': 'ebike', 'Snowboard': 'ski',
    'Sleeping bag': 'camping', 'Appliance dolly': 'moving', 'Utility trailer': 'trailer', 'Stroller': 'kids', 'Giant jenga': 'game', 'White tablecloth': 'linen', 'Popcorn machine': 'kitchen', 'Chest freezer': 'appliance', '20 ft sea can': 'container', 'Portable toilet': 'toilet', 'Diesel generator': 'power', 'Baker scaffold': 'scaffold', 'Carpet cleaner': 'clean', 'Lawn aerator': 'garden', 'Leather sofa': 'furniture', 'Treadmill': 'fitness',
    'Patio heater': 'climate', 'Laptop': 'computer', 'Ice skates': 'sport', '14 yard bin': 'bin', 'Photo booth': 'photo_booth', 'Marteau piqueur': 'tools', 'Chaise pliante': 'party', 'Échafaudage': 'scaffold' };
  for (const [n, t] of Object.entries(want)) assert.equal(tagOf(n), t, n);
  assert.equal(tagOf('4 person tent', ['camping']), 'camping');
  assert.equal(tagOf('Something else'), null);
});
test('a WooCommerce shop is read from its product list, in one request a hundred items', async () => {
  const files = { '/': page('Sample Party Rentals', '<body class="woocommerce"><a href="/contact">Contact</a><a href="mailto:info@example-tents.test">Write</a>'),
    '/wp-json/wc/store/v1/products?per_page=100&page=1': JSON.stringify([{ name: 'Frame Tent 20&#215;40', permalink: `${O}/product/frame-tent-20x40/`, categories: [{ name: 'Tents' }], prices: { price: '45000', currency_code: 'CAD', currency_minor_unit: 2 } },
      { name: 'White Folding Chair', permalink: `${O}/product/white-folding-chair/`, categories: [], prices: { price: '250', currency_code: 'CAD', currency_minor_unit: 2 } }, { name: 'Used Tent', permalink: `${O}/product/used-tent/`, categories: [{ name: 'For sale' }], prices: { price: '90000', currency_code: 'CAD', currency_minor_unit: 2 } },
      { name: 'Projector', permalink: `${O}/product/projector/`, categories: [], prices: { price: '9900', currency_code: 'USD', currency_minor_unit: 2 } }, { name: 'Gift Card', permalink: `${O}/product/gift-card/`, prices: {} }, { name: 'Elsewhere tent', permalink: 'https://other.example.test/x', prices: {} }]) };
  const r = await read(files);
  assert.deepEqual(r.items.map((i) => [i.title, i.tag, i.flat]), [['Frame Tent 20x40', 'party', 45000], ['White Folding Chair', 'party', 250], ['Projector', 'av', undefined]]);
  assert.deepEqual([r.state, r.email, r.rents], ['ok', 'info@example-tents.test', true]);
});
test('a Shopify shop: a variant named by its time carries that price, a sale item stays out', () => {
  const got = fromShopify(JSON.stringify({ products: [{ title: 'Camera kit rental', handle: 'camera-kit-rental', product_type: '', tags: [], variants: [{ title: '1 Day', price: '80.00' }, { title: 'Weekend', price: '120.00' }, { title: '1 Week', price: '300.00' }] },
    { title: 'Tripod', handle: 'tripod', product_type: 'For sale', variants: [{ title: 'Default Title', price: '199.00' }] }, { title: 'Light', handle: 'light', tags: [], variants: [{ title: 'Default Title', price: '15.00' }] }] }), new URL(O));
  assert.deepEqual(got.map(({ name, day, weekend, week, flat, rent }) => ({ name, day, weekend, week, flat, rent })), [{ name: 'Camera kit rental', day: 8000, weekend: 12000, week: 30000, flat: undefined, rent: true }, { name: 'Light', day: undefined, weekend: undefined, week: undefined, flat: 1500, rent: false }]);
  assert.deepEqual(fromShopify('<html>', new URL(O)), []);
});
test('a shop that sells and rents: only what its page says is for rent', async () => {
  const files = { '/': page('Sample Sales and Supply', '<a href="/shop/drill">Drill $99</a><a href="/rentals/">Rentals</a><a href="/shop/">Shop</a>'),
    '/shop/': page('Shop', '<ul><li class="product"><a href="/shop/hammer"><h2>Claw hammer</h2></a><span class="price">$24.00</span></li></ul>'),
    '/rentals/': page('Tool rentals', '<h1>Tool rentals</h1><h3>Demolition hammer</h3><p>Day $65 Week $240</p><h3>Tile saw</h3><p>$55 per day</p><h3>Cargo van</h3><p>$90 per day</p><h3>Our story</h3><p>Since 1980</p>') };
  const r = await read(files, 'Sample Tool Sales and Rentals', ['tools']);
  assert.deepEqual(r.items.map((i) => [i.title, i.tag, i.day, i.week]), [['Demolition hammer', 'tools', 6500, 24000], ['Tile saw', 'tools', 5500, undefined]]);
});
test('a price table, with its columns named in the first row', () => {
  const html = page('Rates', '<table><tr><th>Item</th><th>4 hours</th><th>Day</th><th>Week</th></tr><tr><td>Plate compactor</td><td>$50</td><td>$75</td><td>$300</td></tr><tr><td>Trencher</td><td>120</td><td>180</td><td>720.00</td></tr><tr><td>Call us</td><td></td><td></td><td></td></tr></table>');
  assert.deepEqual(itemsOnPage(html, `${O}/rates`).map((i) => [i.name, i.day, i.week]), [['Plate compactor', 7500, 30000], ['Trencher', 18000, 72000]]);
});
test('JSON-LD: a lease offer is a rental, a sale is not, another currency gives no price', () => {
  const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
  const html = page('x', ld({ '@graph': [{ '@type': 'Product', name: 'Scissor lift', offers: { price: '150', priceCurrency: 'CAD', businessFunction: 'http://purl.org/goodrelations/v1#LeaseOut', priceSpecification: { unitCode: 'DAY' } } }, { '@type': 'Product', name: 'Ladder', offers: { price: '99', priceCurrency: 'CAD', businessFunction: 'http://purl.org/goodrelations/v1#Sell' } }] })
    + ld({ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', item: { '@type': 'Product', name: 'Boom lift rental', url: '/rentals/boom-lift', offers: { price: 300, priceCurrency: 'USD' } } }] }));
  assert.deepEqual(itemsOnPage(html, `${O}/a`).map((i) => [i.name, i.day, i.flat, i.rent, i.url]), [['Scissor lift', 15000, undefined, true, `${O}/a`], ['Boom lift rental', undefined, undefined, true, `${O}/rentals/boom-lift`]]);
});
test('the site map leads to the item pages, and names those the page budget did not reach', async () => {
  const urls = ['round-table-60-inch', 'chiavari-chair-gold', 'dance-floor-12x12', 'cargo-van-rental'].map((s) => `${O}/rentals/${s}`);
  const files = { '/': page('Sample', '<p>Hi</p>'), '/robots.txt': `User-agent: *\nDisallow: /private\nSitemap: ${O}/map.xml`, '/map.xml': `<urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}<url><loc>${O}/private/secret-tent</loc></url><url><loc>https://evil.example.test/rentals/fake-tent</loc></url></urlset>`,
    '/rentals/round-table-60-inch': page('Round table', '<h1>Round Table, 60 inch</h1><p>$14.50 per day</p>') };
  const log: string[] = [];
  const r = await readStock(`${O}/`, { name: 'Sample Party Rentals', kinds: ['party'] }, { fetchPage: site(files, { log }), pauseMs: 0, maxPages: 3 });
  assert.deepEqual(r.items.map((i) => [i.title, i.day]), [['Round Table, 60 inch', 1450], ['Chiavari chair gold', undefined], ['Dance floor 12x12', undefined]]);
  assert.equal(log.some((u) => u.includes('/private') || u.includes('evil')), false); assert.equal(r.pages, 3);
  // what was not read is said so: those items must not count as gone, nor lose what was known of them
  assert.deepEqual([r.whole, r.seen, r.items.map((i) => !!i.unread)], [false, [`${O}/`, `${O}/rentals/round-table-60-inch`], [false, true, true]]);
  const all = await readStock(`${O}/`, { name: 'Sample Party Rentals', kinds: ['party'] }, { fetchPage: site(files), pauseMs: 0, maxPages: 30 });
  assert.equal(all.whole, true);
});
test('robots.txt: a site that says no is not read, a redirect is asked about too, no answer means no', async () => {
  const log: string[] = [];
  assert.equal((await readStock(`${O}/`, { name: 'A', kinds: [] }, { fetchPage: site({ '/robots.txt': 'User-agent: *\nDisallow: /', '/': page('x', '') }, { log }), pauseMs: 0 })).state, 'robots');
  assert.deepEqual(log, [`${O}/robots.txt`]);
  const r = await readStock(`${O}/`, { name: 'A', kinds: [] }, { pauseMs: 0, fetchPage: async (u) => { if (u.endsWith('robots.txt')) throw new Error('too slow'); return { url: u, status: 200, type: '', body: page('x', '') }; } });
  assert.equal(r.state, 'down');
  assert.ok(ITEMS_AGENT.includes('https://ajar.rent'));
});
test('a site that asks for no mail says so, and a moved name is nobody’s word', async () => {
  assert.equal((await read({ '/': page('x', '<p>No unsolicited emails please. info@example-tents.test</p>') })).noSolicit, true);
  // an address proves a claim only when no visitor of the website can have written it
  const link = '<p>Email <a href="mailto:tents@gmail.com">tents@gmail.com</a></p>';
  assert.equal((await read({ '/': page('x', link) })).emailSure, true);
  assert.equal((await read({ '/': page('x', `<ol class="commentlist"><li>${link}</li></ol>`) })).emailSure, false);
  assert.equal((await read({ '/': page('x', '<p>Email tents@gmail.com</p>') })).emailSure, false);
  const r = await readStock(`${O}/`, { name: 'A', kinds: [] }, { pauseMs: 0, fetchPage: async (u) => ({ url: u.endsWith('robots.txt') ? u : 'https://another.example.org/', status: u.endsWith('robots.txt') ? 404 : 200, type: '', body: page('x', '') }) });
  assert.equal(r.state, 'moved');
});
test('a hostile page is read in time and gives nothing harmful', async () => {
  const at = Date.now();
  for (const bad of ['<h2>'.repeat(150_000), '<table><tr><td>'.repeat(60_000), '<a href="/rentals/x">'.repeat(80_000), `<li class="product">${'<div '.repeat(200_000)}`, '$1 day '.repeat(150_000), `<script type="application/ld+json">${'['.repeat(500_000)}</script>`, '<!--'.repeat(200_000), '&#'.repeat(400_000), `<h1>${'a '.repeat(500_000)}</h1>`]) itemsOnPage(page('Rental', bad), `${O}/rentals/x`);
  assert.ok(Date.now() - at < 15_000, `${Date.now() - at} ms`);
  const r = await read({ '/': page('Rentals', '<a href="/rentals/">r</a>'), '/rentals/': page('Rentals', '<h3><a href="javascript:alert(1)">Folding tent</a></h3><p>$20/day</p><h3>Table &lt;img src=x onerror=alert(1)&gt;</h3><p>$5/day</p><h3><a href="http://127.0.0.1/rentals/t">Metal chair</a></h3><p>$3/day</p>') });
  for (const i of r.items) { assert.doesNotMatch(i.title, /[<>]/); assert.ok(i.url.startsWith(`${O}/`), i.url); }
});

test('a price that holds another charge, and a stand-in of $1, are not the price of the item', () => {
  const p = (x: Parameters<typeof likelyPrice>[0]) => { likelyPrice(x); const { tag: _t, low: _l, ...r } = x; return r; };
  assert.deepEqual(p({ tag: 'party', low: 700, weekend: 25_700 }), { flat: 700 });
  assert.deepEqual(p({ tag: 'bouncy', low: 25_000, day: 25_000, weekend: 39_500, week: 90_000 }), { day: 25_000, weekend: 39_500, week: 90_000 });
  assert.deepEqual(p({ tag: 'bouncy', low: Infinity, weekend: 39_500 }), { weekend: 39_500 });
  assert.deepEqual(p({ tag: 'medical', low: 100, flat: 100 }), {});
  assert.deepEqual(p({ tag: 'linen', low: 60, flat: 60 }), { flat: 60 });
});
test('the price of an extra day, or of a day in a long rental, is not the price of one day', () => {
  for (const [t, p] of [
    ['1 Day $40 Weekend $100 Week $200 Extra Day $20', { day: 4000, weekend: 10000, week: 20000 }], ['Extra Days $20', {}], ['Additional 24 hours $20', {}], ["Add'l day $20, 1 day $40", { day: 4000 }], ['1 Day $25 Add. Day $15 1 Week $105', { day: 2500, week: 10500 }],
    ['$40 per day, $20 each day after', { day: 4000 }], ['45 $ par jour, 20 $ par jour supplémentaire', { day: 4500 }], ['1 day $40 each additional day $20', { day: 4000 }],
    ['1 to 5 days $398 / day 6 to 27 days $971 / week $90.89 / day from 28 days', { day: 39800, week: 97100 }],
    ['Daily Rate: $55 Weekend Rate: $100 Weekly Rate: $250', { day: 5500, weekend: 10000, week: 25000 }], ['Daily $45 Weekly $180', { day: 4500, week: 18000 }], ['Daily rate: $18 ($9 additional day) Weekend rate: $30 Weekly rate: $90', { day: 1800, weekend: 3000, week: 9000 }],
    ['45 $ 1 jour', { day: 4500 }], ['45$ 1 jour, 180$ 1 semaine', { day: 4500, week: 18000 }], ['45 $ 1 jour 70 $ 2 jours', { day: 4500 }], ['4 hours $30 daily $45 weekly $180', { day: 4500, week: 18000 }], ['Weekend $70 daily $45', { day: 4500, weekend: 7000 }], ['100$ 7 jours', { week: 10000 }], ['Day 1 $40 each day after $20', { day: 4000 }],
    ['1 day $40, following day $20', { day: 4000 }], ['Daily $40 Next day $20', { day: 4000 }], ['$40/day, $20/day after', { day: 4000 }], ['$20 each extra rental day', {}], ['Second day $20', {}], ['45 $ par jour, 20 $ la journée supplémentaire', { day: 4500 }], ['20 $ par jour de plus', {}],
    ['1 Day $30 + 1 Day $15 1 Week $110', { day: 3000, week: 11000 }], ['1 Day $25 + Day $15 1 Week $105', { day: 2500, week: 10500 }], ['$45 + tax / day', { day: 4500 }],
    ['$100 per day for up to 3 days, $300 per week', { day: 10000, week: 30000 }],
    ['$45 daily $180 weekly', { day: 4500, week: 18000 }],
  ] as const) assert.deepEqual(pricesIn(t), p, t);
  const t = (head: string[], row: string[]) => { const f = itemsOnPage(page('Rentals', `<h1>Tent rentals</h1><table><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr><tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr></table>`), `${O}/rentals/`).find((x) => /VE 25/.test(x.name)); return { day: f?.day, weekend: f?.weekend, week: f?.week }; };
  assert.deepEqual(t(['Tent', 'First Day', 'Add. Day', 'Weekend', 'Full Week'], ['Sample VE 25 tent', '$30', '$10', '$40', '$60']), { day: 3000, weekend: 4000, week: 6000 });
  assert.deepEqual(t(['Tent', 'Min Days', 'Day Rate', 'Week'], ['Sample VE 25 tent', '2', '$30', '$100']), { day: 3000, weekend: undefined, week: 10000 });
  assert.deepEqual(t(['Tent', 'Daily Pickup', 'Daily Delivered', 'Week'], ['Sample VE 25 tent', 'Call', '$30', '$100']), { day: 3000, weekend: undefined, week: 10000 });
  assert.deepEqual(t(['Tent', 'Day', 'Xtra Day', 'Weekly'], ['Sample VE 25 tent', '$30', '$20', '$250']), { day: 3000, weekend: undefined, week: 25000 });
});
test('a day price that does not fit the weekend and the week is taken out, the others stay', () => {
  const p = (x: Parameters<typeof likelyPrice>[0]) => { likelyPrice(x); const { tag: _t, low: _l, ...r } = x; return r; };
  assert.deepEqual(p({ tag: 'camping', low: 2000, day: 2000, weekend: 10_000, week: 20_000 }), { weekend: 10_000, week: 20_000 });
  assert.deepEqual(p({ tag: 'camera', low: 1000, day: 1000, weekend: 4900, week: 6900 }), { weekend: 4900, week: 6900 });
  assert.deepEqual(p({ tag: 'camping', low: 2000, day: 2000, week: 20_000 }), { week: 20_000 });
  assert.deepEqual(p({ tag: 'camping', low: 3000, day: 3000, week: 25_000 }), { day: 3000, week: 25_000 });
  assert.deepEqual(p({ tag: 'party', low: 700, day: 700, weekend: 25_700 }), { day: 700 });
  assert.deepEqual(p({ tag: 'party', low: 700, day: 700, weekend: 25_700, week: 26_000 }), { day: 700 });
  assert.deepEqual(p({ tag: 'camping', low: 700, day: 4000, weekend: 6000, week: 16_000 }), { day: 4000, weekend: 6000, week: 16_000 });
});
test('a slogan is not an item', () => {
  for (const n of ["Let's get the party started", 'Why choose party rentals', 'Your wedding tables', 'Pourquoi nos tentes']) assert.equal(isThing(n), false, n);
  for (const n of ['Folding table', 'Water slide', 'Needle scaler', 'Bookcase', 'Getaway tent']) assert.equal(isThing(n), true, n);
});
test('a store that also rents: its list is the word on each product, not the page beside it', async () => {
  const card = (n: string, path: string) => `<li class="product"><a href="${path}"><h2>${n}</h2></a><span>$134.95</span></li>`;
  const files = { '/': page('Sample Skates', '<body class="woocommerce"><a href="/rentals/">Rentals</a>'),
    '/wp-json/wc/store/v1/products?per_page=100&page=1': JSON.stringify([{ name: 'Inline skate frame', permalink: `${O}/product/inline-skate-frame/`, categories: [{ name: 'Frames' }], prices: { price: '13495', currency_code: 'CAD' } }, { name: 'Ice skates', permalink: `${O}/product/ice-skates/`, categories: [{ name: 'Rentals' }], prices: { price: '2000', currency_code: 'CAD' } }]),
    '/rentals/': page('Skate rentals', `<h1>Skate rentals</h1><ul>${card('Inline skate frame', '/product/inline-skate-frame/')}${card('Ice skates', '/product/ice-skates/')}</ul>`) };
  assert.deepEqual((await read(files, 'Sample Skate Shop', ['sport'])).items.map((i) => i.title), ['Ice skates']);
});
test('goods for sale that only look like rentals: a colour named Day, the holes of a hub, a store whose list is closed', async () => {
  const of = (titles: string[]) => fromShopify(JSON.stringify({ products: [{ title: 'Snow helmet', handle: 'snow-helmet', variants: titles.map((title) => ({ title, price: '169.95' })) }] }), new URL(O))[0]!;
  for (const t of [['Black / S', 'Rainy Day / S'], ['24H, 142mm, Black', '28H, 142mm, Black']]) { const x = of(t); assert.equal(x.day, undefined, t[0]); assert.equal(x.rent, false, t[0]); }
  for (const t of ['1 Day', 'Full Day', 'Small / 1 day', 'Day', '24H']) assert.equal(of([t]).day, 16995, t);
  const card = (n: string, path: string, price: string) => `<li class="product"><a href="${path}"><h2>${n}</h2></a><span>${price}</span></li>`;
  const files = { '/robots.txt': 'User-agent: *\nDisallow: /wp-json/', '/': page('Sample Skates', '<body class="woocommerce"><a href="/rentals/">Rentals</a>'),
    '/rentals/': page('Skate rentals', `<h1>Skate rentals</h1><ul>${card('Roller skates', '/shop/roller-skates/', '$139.95')}${card('Ice skates', '/shop/ice-skates/', '$20 per day')}</ul>`) };
  assert.deepEqual((await read(files, 'Sample Skate Shop', ['sport'])).items.map((i) => i.title), ['Ice skates']);
  assert.equal(isThing('La façon sans effort pour désencombrer à grande échelle', ['tools']), false);
});
test('a shop named for rentals that sells on its website: its store is left out, a rental list is kept', async () => {
  const shop = (cents: string, menu: string) => ({ '/': page('Sample', `<script src="https://cdn.shopify.com/x.js"></script>${menu}`), '/products.json?limit=250&page=1': JSON.stringify({ products: Array.from({ length: 24 }, (_, i) => ({ title: `Folding table ${i + 10} ft`, handle: `t-${i}`, variants: [{ title: 'Default Title', price: `${i + 10}.${cents}` }] })) }) });
  const n = async (f: Record<string, string>) => (await read(f, 'Sample Costume Rental')).items.length;
  assert.equal(await n(shop('99', '<a href="/pages/production">Rentals</a>')), 0);
  assert.equal(await n(shop('00', '<a href="/pages/production">Rentals</a>')), 24);
  assert.equal(await n(shop('99', '<a href="/collections/all">Rentals</a>')), 24);
});

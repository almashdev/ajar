// The stores' screenshots, made from the real app against the test stack (made-up people and listings). Run on a fresh stack:
//   DATABASE_URL=<the stack's database> node scripts/walk/shots.mjs <repo root> /tmp/captures
// then: node node_modules/@almash/kit/bin/native-store-frame.mjs /tmp/captures   (captions and sizes, into store/screenshots)
// Writes <out>/<device>/01.png and so on, in the order of store/screenshots.json. The test listings have no real photos, so
// they get photos of the site's example library.
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from './serve.mjs';

const [root, out] = process.argv.slice(2);
const need = createRequire(join(root, 'package.json')), { chromium } = need('@playwright/test');
const sql = need('postgres')(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
const s = JSON.parse(readFileSync(join(root, 'tests/browser/.state.json'), 'utf8'));
const { base, close } = serve(s.base);
// width, height, scale, then the room the phone keeps at the top, the right and the bottom. The iPhone Duo keeps its bar at
// the right; open it is wide, with the rail at the left and several columns.
const DEVICES = {
  'iphone-6.9': [440, 956, 3, 59, 0, 34], 'ipad-13': [1032, 1376, 2, 32, 0, 20], 'iphone-duo-outer': [466, 678, 3, 0, 84, 34],
  'iphone-duo-inner': [951, 669, 3, 0, 84, 34], 'android-phone': [360, 640, 3, 28, 0, 0], 'android-tablet': [800, 1280, 2, 32, 0, 0]
};
// The test stack's listings, shown with public-domain and CC0 photos of the site's own example library (no brand, no credit owed).
const ITEMS = [ // the seed's title, the title in the pictures, category, photo
  ['Cordless drill kit', 'Home cinema projector', 'cameras-electronics', 'projector/2.webp'],
  ['Extension ladder 24 foot', 'Sound mixer, 12 channel', 'music', 'mixer/1.webp'],
  ['Pressure washer 2000 PSI', 'Pressure washer with surface cleaner', 'tools', 'pressure-washer/1.webp'],
  ['Four person camping tent', 'Four person camping tent', 'outdoor-camping', 'camping-tent/1.webp']
];
// A few more made-up listings fill the home grid, and the import's sample shops (their names say "Sample") are left out.
const MORE = [
  ['Two person kayak with paddles', 'outdoor-camping', '35', 'kayak/1.webp'], ['Random orbit sander', 'tools', '20', 'sander/2.webp'],
  ['Photo drone with spare battery', 'cameras-electronics', '45', 'drone/1.webp'], ['Patio fire pit', 'home-garden', '22', 'fire-pit/1.webp'],
  ['Snowshoes, two pairs', 'outdoor-camping', '16', 'snowshoes/1.webp'], ['Digital piano', 'music', '30', 'piano/1.webp'],
  ['Cordless leaf blower', 'home-garden', '15', 'leaf-blower/1.webp'], ['Golf club set', 'sports', '28', 'golf-clubs/1.webp']
];
const known = new Set((await sql`select id from app.category`).map((r) => r.id));
for (const [from, title, cat] of ITEMS) await sql`update app.listing set title = ${title} ${known.has(cat) ? sql`, category_id = ${cat}` : sql``} where title = ${from}`;
await sql`delete from app.listing_photo where sort > 0`;
await sql`delete from app.listing where title = '' or title is null`; // the seed's empty draft
await sql`delete from app.source_item`;
const call = (name, p) => sql`select app.api(${name}, ${sql.json(p)}) as r`.then((x) => x[0].r);
for (const [title, cat, price, file] of MORE) {
  const { id } = await call('listing_start', { account_id: s.lister.id });
  await call('listing_save', { account_id: s.lister.id, id, fields: { title, category_id: known.has(cat) ? cat : 'tools', place_id: 'toronto', condition: 'good', price_day: price, description: 'Clean, complete and ready to use.' } });
  await sql`update app.listing set status = 'published', slug = coalesce(slug, ${`more-${id}`}) where id = ${id}`;
  await sql`insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (${id}, ${`listing/shots/${id}.webp`}, 'image/jpeg', 1)`;
  ITEMS.push(['', title, cat, file]);
}
await sql`update app.listing_photo set status = 'ready' where status <> 'ready'`;
await sql`select app.live_bump(array['listings'])`;
// one thing the lister has asked to rent, so no list in the pictures is empty
{
  const { id } = await call('listing_start', { account_id: s.renter.id });
  await call('listing_save', { account_id: s.renter.id, id, fields: { title: 'Tripod with fluid head', category_id: 'cameras-electronics', place_id: 'toronto', condition: 'good', price_day: '12', description: 'Clean, complete and ready to use.' } });
  await sql`update app.listing set status = 'published', slug = coalesce(slug, ${`more-${id}`}) where id = ${id}`;
  await sql`insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (${id}, ${`listing/shots/${id}.webp`}, 'image/jpeg', 1)`;
  await sql`update app.listing_photo set status = 'ready' where status <> 'ready'`;
  ITEMS.push(['', 'Tripod with fluid head', '', 'tripod/2.webp']);
  const [{ slug }] = await sql`select slug from app.listing where id = ${id}`;
  await call('request_create', { slug, account_id: s.lister.id, start: new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10), end: new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10), message: 'For a short video this weekend.' });
}
const art = Object.fromEntries((await sql`select p.storage_key k, l.title t from app.listing_photo p join app.listing l on l.id = p.listing_id`).map((r) => [r.k, join(root, 'public/examples', ITEMS.find((i) => i[1] === r.t)[3])]));
const session = async (id) => { const t = randomBytes(32).toString('base64url'); await sql`select app.api('session_create', ${sql.json({ account_id: id, token_hash: createHash('sha256').update(t).digest('hex') })})`; return t; };
const tokens = { renter: await session(s.renter.id), lister: await session(s.lister.id) };
const tent = s.listings.find((l) => /tent/.test(l.title)).slug;
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = [
  ['renter', '/'],
  ['renter', `/listing/${tent}`],
  ['renter', `/listing/${tent}?start=${day(30)}&end=${day(32)}`, 'Choose your days'],
  ['lister', `/account/requests/${s.request.id}`],
  ['lister', '/account', 'My listings']
];
const browser = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
for (const [device, [width, height, deviceScaleFactor, top_, right, bottom]] of Object.entries(DEVICES)) {
  mkdirSync(join(out, device), { recursive: true });
  let n = 0;
  for (const [who, path, top] of SHOTS) {
    const c = await browser.newContext({ baseURL: base, viewport: { width, height }, deviceScaleFactor, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await c.addInitScript((t) => localStorage.setItem('ajar.token', t), tokens[who]);
    await c.route('**/media/**', (r) => { const k = decodeURIComponent(new URL(r.request().url()).pathname.slice(7)); return art[k] ? r.fulfill({ contentType: 'image/webp', path: art[k] }) : r.continue(); });
    const p = await c.newPage();
    await (await c.newCDPSession(p)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: top_, right, bottom } });
    await p.goto(path);
    await p.waitForLoadState('networkidle');
    // the open iPhone Duo is low: its home picture starts at the categories, so the columns of items show
    const at = top ?? (device === 'iphone-duo-inner' && path === '/' ? 'Everything' : null);
    if (at) await p.getByText(at, { exact: true }).filter({ visible: true }).first().evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await p.waitForTimeout(700);
    // the phone's own bar: the time, the signal and the battery (down the right side on a folded iPhone Duo)
    await p.evaluate(([h, wide, side]) => { const d = document.createElement('div'); d.style.cssText = `position:fixed;z-index:9;top:0;right:0;${side ? `width:${side}px;height:80px;flex-direction:column;justify-content:center;gap:8px` : `left:0;height:${h}px;justify-content:space-between;padding:0 ${wide ? 34 : 18}px`};display:flex;align-items:center;font:600 ${wide || side ? 17 : 13}px Inter,system-ui,sans-serif;color:#12241F;pointer-events:none`; d.innerHTML = '<span>9:41</span><svg width="52" height="14" viewBox="0 0 52 14" fill="#12241F"><rect x="0" y="9" width="3" height="4" rx="1"/><rect x="5" y="6" width="3" height="7" rx="1"/><rect x="10" y="3" width="3" height="10" rx="1"/><rect x="15" y="0" width="3" height="13" rx="1"/><rect x="26.500" y="1.500" width="21" height="10.500" rx="3" fill="none" stroke="#12241F"/><rect x="28.500" y="3.500" width="17" height="6.500" rx="1.500"/><rect x="49" y="4.500" width="2" height="4.500" rx="1"/></svg>'; document.body.append(d); }, [top_, width > 600, right]);
    await p.screenshot({ path: join(out, device, `${String(++n).padStart(2, '0')}.png`), omitBackground: false });
    await c.close();
  }
  console.log(`${device}: ${n} pictures`);
}
await browser.close(); close(); await sql.end();
process.exit(0);

// The stores' screenshots, made from the real app against the test stack (made-up people and listings). Run on a fresh stack:
//   DATABASE_URL=<the stack's database> node scripts/walk/shots.mjs <repo root> <out folder>
// Writes <out>/<device>/01.png and so on, in the order of store/screenshots.json. The test listings have no real photos, so
// they get the simple drawings below.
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
// width, height, scale, then the room the phone keeps for its own bar at the top and the bottom
const DEVICES = { 'iphone-6.9': [440, 956, 3, 59, 34], 'ipad-13': [1032, 1376, 2, 32, 20], 'android-phone': [360, 640, 3, 28, 0] };
await sql`update app.listing set title = 'Folding tables, set of four' where title = '' or title is null`; // the seed's empty draft
const ink = '#12322B', gold = '#E8A33D', wood = '#C98B4B', grey = '#8FA39B';
const DRAW = {
  tent: `<path d="M60 230 200 70l140 160z" fill="#2F7A63"/><path d="M200 70 340 230h-60z" fill="#24604E"/><path d="M200 120l42 110h-84z" fill="${gold}"/><path d="M200 120v110" stroke="${ink}" stroke-width="4"/><path d="M200 70v-18M60 230l-26 10M340 230l26 10" stroke="${ink}" stroke-width="5" stroke-linecap="round"/><path d="M20 242h360" stroke="${grey}" stroke-width="6" stroke-linecap="round"/>`,
  washer: `<rect x="130" y="90" width="110" height="130" rx="16" fill="${gold}"/><rect x="146" y="108" width="78" height="40" rx="8" fill="${ink}"/><circle cx="185" cy="184" r="20" fill="#FFF6E3"/><path d="M185 184l10-10" stroke="${ink}" stroke-width="5" stroke-linecap="round"/><path d="M150 90V52h70v38" fill="none" stroke="${ink}" stroke-width="10" stroke-linejoin="round"/><circle cx="146" cy="226" r="18" fill="${ink}"/><circle cx="224" cy="226" r="18" fill="${ink}"/><path d="M240 170c60 0 40 60 80 50s20-110 20-140" fill="none" stroke="${ink}" stroke-width="7"/><path d="M340 84l-8-40" stroke="${grey}" stroke-width="10" stroke-linecap="round"/>`,
  ladder: `<path d="M150 245 185 45M250 245 215 45" stroke="${gold}" stroke-width="13" stroke-linecap="round"/>${[80, 115, 150, 185, 220].map((y) => { const d = (245 - y) * 0.175; return `<path d="M${152 + d} ${y}H${248 - d}" stroke="${wood}" stroke-width="10" stroke-linecap="round"/>`; }).join('')}<path d="M110 250h180" stroke="${grey}" stroke-width="6" stroke-linecap="round"/>`,
  drill: `<rect x="110" y="80" width="150" height="62" rx="20" fill="#2F7A63"/><rect x="258" y="92" width="34" height="38" rx="6" fill="${ink}"/><path d="M292 111h60" stroke="${grey}" stroke-width="9" stroke-linecap="round"/><path d="M140 138h56l-10 74h-52z" fill="${ink}"/><rect x="112" y="206" width="96" height="34" rx="9" fill="${gold}"/><path d="M198 150c14 0 14 26-2 28" fill="none" stroke="${ink}" stroke-width="7"/>`
};
const drawing = (title, i) => { const k = Object.keys(DRAW).find((x) => title.toLowerCase().includes(x)) ?? 'drill', bg = { tent: '#DCEBDD', washer: '#E3E9F1', ladder: '#EFE6D6', drill: '#F3E3CC' }[k]; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="${i ? '#FBF3E2' : bg}"/><g transform="translate(0 8)">${DRAW[k]}</g></svg>`; };
const art = Object.fromEntries((await sql`select p.storage_key k, p.sort i, l.title t from app.listing_photo p join app.listing l on l.id = p.listing_id`).map((r) => [r.k, drawing(r.t, r.i)]));
const session = async (id) => { const t = randomBytes(32).toString('base64url'); await sql`select app.api('session_create', ${sql.json({ account_id: id, token_hash: createHash('sha256').update(t).digest('hex') })})`; return t; };
const tokens = { renter: await session(s.renter.id), lister: await session(s.lister.id) };
const tent = s.listings.find((l) => /tent/.test(l.title)).slug;
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = [
  ['renter', '/'],
  ['renter', `/listing/${tent}`],
  ['renter', `/listing/${tent}?start=${day(30)}&end=${day(32)}`, 'Choose your days'],
  ['lister', `/account/requests/${s.request.id}`],
  ['lister', '/account', 'My listings'],
  ['renter', '/device']
];
const browser = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
for (const [device, [width, height, deviceScaleFactor, top_, bottom]] of Object.entries(DEVICES)) {
  mkdirSync(join(out, device), { recursive: true });
  let n = 0;
  for (const [who, path, top] of SHOTS) {
    const c = await browser.newContext({ baseURL: base, viewport: { width, height }, deviceScaleFactor, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await c.addInitScript((t) => localStorage.setItem('ajar.token', t), tokens[who]);
    await c.route('**/media/**', (r) => { const k = decodeURIComponent(new URL(r.request().url()).pathname.slice(7)); return art[k] ? r.fulfill({ contentType: 'image/svg+xml', body: art[k] }) : r.continue(); });
    const p = await c.newPage();
    await (await c.newCDPSession(p)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: top_, bottom } });
    await p.goto(path);
    await p.waitForLoadState('networkidle');
    if (top) await p.getByText(top, { exact: true }).filter({ visible: true }).first().evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await p.waitForTimeout(700);
    // the phone's own bar: the time, the signal and the battery
    await p.evaluate(([h, wide]) => { const d = document.createElement('div'); d.style.cssText = `position:fixed;z-index:9;top:0;left:0;right:0;height:${h}px;display:flex;align-items:center;justify-content:space-between;padding:0 ${wide ? 34 : 18}px;font:600 ${wide ? 17 : 13}px Inter,system-ui,sans-serif;color:#12241F;pointer-events:none`; d.innerHTML = '<span>9:41</span><svg width="52" height="14" viewBox="0 0 52 14" fill="#12241F"><rect x="0" y="9" width="3" height="4" rx="1"/><rect x="5" y="6" width="3" height="7" rx="1"/><rect x="10" y="3" width="3" height="10" rx="1"/><rect x="15" y="0" width="3" height="13" rx="1"/><rect x="26.500" y="1.500" width="21" height="10.500" rx="3" fill="none" stroke="#12241F"/><rect x="28.500" y="3.500" width="17" height="6.500" rx="1.500"/><rect x="49" y="4.500" width="2" height="4.500" rx="1"/></svg>'; document.body.append(d); }, [top_, width > 400 && width < 500]);
    await p.screenshot({ path: join(out, device, `${String(++n).padStart(2, '0')}.png`), omitBackground: false });
    await c.close();
  }
  console.log(`${device}: ${n} pictures`);
}
await browser.close(); close(); await sql.end();
process.exit(0);

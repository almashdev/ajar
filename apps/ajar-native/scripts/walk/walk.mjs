// Opens every screen of the app in Chromium as each kind of person, takes pictures and lists faults (REQ-094).
//   1. start the site (tests/browser/stack.mjs, or scripts/e2e-browser.sh) on <port>
//   2. node scripts/walk/build.mjs <port>
//   3. DATABASE_URL=<the stack's database> node scripts/walk/walk.mjs <repo root> <out folder> [--size phone|ipad|landscape|split|android] [--only regex] [--as role,role] [--dark] [--scale n]
// It exits 1 when a screen has a script error, an error screen, text outside a Text, cut or overflowing text, no content,
// "undefined" or a tap target under 40 high. The site must be the test stack: the walk signs in with its made-up people.
import { createHash, randomBytes } from 'node:crypto';
import { createServer, request as http } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const args = process.argv.slice(2), [root, out] = args;
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const dist = join(opt('work', '/tmp/ajar-app-walk'), 'dist');
const { chromium } = createRequire(join(root, 'package.json'))('@playwright/test');
const s = JSON.parse(readFileSync(join(root, 'tests/browser/.state.json'), 'utf8'));
const SIZES = { phone: [390, 844], small: [320, 640], ipad: [1024, 1366], landscape: [844, 390], split: [507, 1366], fold: [673, 841], 'iphone-6.9': [440, 956, 3], 'ipad-13': [1032, 1376, 2], 'android-phone': [360, 640, 3] };
const size = opt('size', 'phone'), [W, H, D = 1] = SIZES[size];
mkdirSync(out, { recursive: true });

// the app and the site's API on one address, so the browser needs no cross-site permission
const site = new URL(s.base), port = Number(site.port) + 100;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon' };
const srv = createServer((q, r) => {
  const p = q.url.split('?')[0];
  if (p.startsWith('/api/') || p.startsWith('/media/')) return q.pipe(http({ host: site.hostname, port: site.port, path: q.url, method: q.method, headers: { ...q.headers, host: site.host, origin: s.base } }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); }).on('error', () => { r.writeHead(502); r.end(); }));
  const f = join(dist, p), file = extname(p) && existsSync(f) ? f : join(dist, 'index.html');
  r.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }); r.end(readFileSync(file));
}).listen(port, '127.0.0.1');
const base = `http://127.0.0.1:${port}`;

const L = s.listings, rid = s.request.id, item = 'pressure-washer';
const FILL = { '/listing/[slug]': `/listing/${L[0].slug}`, '/rent/[category]': '/rent/tools', '/rent/[category]/[place]': '/rent/tools/toronto', '/in/[place]': '/in/toronto', '/rent-a/[item]/[[...rest]]': `/rent-a/${item}`, '/rent-vs-buy/[item]': `/rent-vs-buy/${item}`,
  '/earn/[item]/[[...place]]': `/earn/${item}`, '/lend/[item]/[angle]/[[...rest]]': `/lend/${item}/side-income`, '/catalogue/[category]/[[...letter]]': '/catalogue/tools', '/where/[[...path]]': '/where', '/account/listings/[id]': `/account/listings/${L[0].id}`,
  '/account/requests/[id]': `/account/requests/${rid}`, '/account/requests/[id]/check': `/account/requests/${rid}/check`, '/account/requests/[id]/claim': `/account/requests/${rid}/claim`, '/staff/requests/[id]': `/staff/requests/${rid}`, '/staff/accounts/[id]': `/staff/accounts/${s.renter.id}`,
  '/compare': `/compare?ids=${L[0].slug},${L[1].slug}`, '/search': '/search?q=drill', '/review/[id]': `/review/${rid}` };
const parity = JSON.parse(readFileSync(join(root, 'apps/ajar-native/parity.json'), 'utf8'));
const paths = Object.entries(parity).filter(([, v]) => !v.startsWith('none')).map(([k]) => FILL[k] ?? k).filter((p) => !p.includes('['));
paths.push('/device', '/chat', '/staff-sign-in', '/more', '/staff/menu', '/rent-a/pressure-washer/in/canada-ontario-toronto', '/nope');
const who = (p) => (/^\/(staff|admin)(\/|$)/.test(p) ? ['admin'] : p.startsWith('/investor') && p !== '/investor/sign-in' ? ['investor'] : p === '/' ? ['guest', 'renter', 'lister', 'fresh', 'admin'] : p.startsWith('/account') || p === '/device' ? ['lister', 'renter'] : ['guest']);
const only = opt('only') && new RegExp(opt('only')), as = opt('as')?.split(',');
const jobs = paths.filter((p) => !only || only.test(p)).flatMap((p) => who(p).filter((w) => !as || as.includes(w)).map((w) => [w, p]));

const browser = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
const api = async (path, body, token) => (await fetch(`${s.base}/api/m/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();
/** The app's own staff sign-in, in a browser: start, the hub's pages, back with a code, exchange. */
async function staffToken() {
  const { data } = await api('/auth/staff/start', {});
  const c = await browser.newContext(), p = await c.newPage();
  let back = '';
  p.on('request', (r) => { if (r.url().includes('/app/staff-callback?')) back = r.url(); });
  await p.goto(data.url); await p.getByRole('button', { name: 'Continue to the app' }).click();
  await p.waitForURL(/staff-callback/).catch(() => {});
  await c.close();
  const r = await api('/auth/staff/exchange', { code: new URL(back).searchParams.get('code'), verifier: data.verifier });
  return r.data.token;
}
// DATABASE_URL is the test stack's own throwaway database: app sessions for its people, an investor and each staff role.
const sql = createRequire(join(root, 'package.json'))('postgres')(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
const tokens = { guest: null };
for (const who of ['lister', 'renter', 'fresh']) {
  tokens[who] = randomBytes(32).toString('base64url');
  await sql`select app.api('session_create', ${sql.json({ account_id: s[who].id, token_hash: createHash('sha256').update(tokens[who]).digest('hex') })})`;
}
const ROLES = ['support', 'trust_safety', 'finance', 'marketing'];
async function investorToken() {
  const email = 'ina-walk@example.test', link = randomBytes(32).toString('base64url'), [{ id: staff }] = await sql`select id from app.staff limit 1`;
  await sql`select app.investor('investor_save', ${sql.json({ staff, name: 'Ina Investor', email })})`.catch(() => {});
  await sql`select app.investor('sign_in_request', ${sql.json({ email, link_sha256: createHash('sha256').update(link).digest('hex'), subject: 's', html: 'h', text: 't' })})`;
  return (await api(`/v/investor/in/${link}?act=use`, {})).data?.session;
}
const ctx = {};
async function context(role) {
  if (role === 'admin' || ROLES.includes(role)) tokens.staff ??= await staffToken();
  if (role === 'investor') tokens.investor = await investorToken();
  if (role === 'admin' || ROLES.includes(role)) tokens[role] = tokens.staff;
  const c = await browser.newContext({ baseURL: base, viewport: { width: W, height: H }, deviceScaleFactor: Number(opt('scale', D)), isMobile: size !== 'landscape', hasTouch: true, reducedMotion: 'reduce', colorScheme: args.includes('--dark') ? 'dark' : 'light' });
  if (tokens[role]) await c.addInitScript((t) => { if (!localStorage.getItem('ajar.token')) localStorage.setItem('ajar.token', t); }, tokens[role]);
  return c;
}
if (!jobs.length && !as?.some((r) => ROLES.includes(r))) throw new Error('nothing to walk');
if (jobs.some(([w]) => w === 'investor')) await staffToken().then((t) => { tokens.staff = t; }); // the staff row the investor is saved by
for (const role of new Set(jobs.map(([w]) => w))) { const c = await context(role); if (role !== 'investor' || tokens.investor) ctx[role] = c; }

/** What a person would call broken, read from the drawn screen. */
const faults = () => {
  const f = [], vw = innerWidth, root = document.getElementById('root');
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && !e.closest('[aria-hidden="true"]') && getComputedStyle(e).visibility !== 'hidden' && e.checkVisibility?.({ opacityProperty: true }) !== false; };
  const scroller = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true; } return false; };
  const words = (e) => (e.textContent ?? '').trim().slice(0, 60);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = '';
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const e = n.parentElement, t = n.textContent.trim();
    if (!t || !seen(e)) continue;
    text += `${t}\n`;
    if (/css-175oi2r/.test(e.className)) f.push(`text outside Text: ${t.slice(0, 40)}`);
    const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect();
    if ((b.right > vw + 1 || b.left < -1) && !scroller(e)) f.push(`off the screen: ${t.slice(0, 40)}`);
    const cs = getComputedStyle(e);
    if (cs.overflowX === 'hidden' && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)) f.push(`cut: ${t.slice(0, 60)}`);
  }
  for (const e of root.querySelectorAll('[role=button],[role=link],[role=tab],[role=switch],input,textarea')) { if (!seen(e)) continue; const b = e.getBoundingClientRect(); if (b.height < 40 && !/, back$/.test(e.getAttribute('aria-label') ?? '') && e.getAttribute('role') !== 'switch' && e.type !== 'checkbox') f.push(`small target ${Math.round(b.height)}: ${words(e) || e.getAttribute('aria-label')}`); if (b.right > vw + 1 && !scroller(e)) f.push(`control off the screen: ${words(e)}`); }
  if (/\bundefined\b|\bNaN\b|\[object /.test(text)) f.push(`bad value: ${/.{0,20}(\bundefined\b|\bNaN\b|\[object ).{0,20}/.exec(text)[0]}`);
  if (/Something went wrong|does not exist|Update the app|did not work\. Try again|Too many requests/.test(text)) f.push(`error screen: ${text.slice(0, 80).replace(/\n/g, ' / ')}`);
  if (text.length < 40) f.push(`empty screen: ${text.replace(/\n/g, ' / ')}`);
  return { faults: [...new Set(f)], text };
};
const report = [];
async function one([role, path]) {
  await sql`delete from app.rate_limit_hits`; // the walk opens more pages in a minute than a person may
  if (!ctx[role]) return report.push({ role, path, faults: ['no session for this role in the test stack'] });
  const p = await ctx[role].newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(`script error: ${String(e).slice(0, 200)}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errs.push(`console: ${m.text().slice(0, 200)}`); });
  p.on('response', (r) => { if (r.status() >= 500) errs.push(`${r.status()} ${r.url().slice(0, 100)}`); });
  await p.goto(path);
  await p.waitForFunction(() => !document.querySelector('[aria-label="Loading"]') && (document.getElementById('root')?.innerText.length ?? 0) > 20, null, { timeout: 20000 }).catch(() => errs.push('never finished loading'));
  await p.waitForTimeout(300);
  const name = `${size}-${role}-${path.replace(/[^a-z0-9]+/gi, '_').slice(0, 70)}`;
  await p.screenshot({ path: join(out, `${name}.png`) });
  if (!args.includes('--top')) { // the whole screen, drawn tall
    const h = await p.evaluate(() => Math.max(innerHeight, ...[...document.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight + 160)));
    if (h > H) { await p.setViewportSize({ width: W, height: Math.min(h, 6000) }); await p.waitForTimeout(500); await p.screenshot({ path: join(out, `${name}-full.png`) }); }
  }
  const r = await p.evaluate(faults).catch((e) => ({ faults: [`could not be read: ${String(e).slice(0, 100)}`], text: '' }));
  const allowed = path === '/nope' ? /does not exist|error screen/ : null;
  report.push({ role, path, name, faults: [...new Set([...errs, ...r.faults])].filter((x) => !allowed?.test(x)), text: r.text });
  await p.close();
}
const walk = (queue) => Promise.all(Array.from({ length: Number(opt('jobs', 3)) }, async () => { for (let j = queue.shift(); j; j = queue.shift()) await one(j); }));
await walk([...jobs]);
// one staff person, each role in turn: today, the menu, and every page that role's menu lists
for (const role of ROLES) {
  if (as && !as.includes(role)) continue;
  const c = await context(role);
  await sql`update app.staff set role = ${role}, owner = false`;
  const menu = await (await fetch(`${s.base}/api/m/v1/v/staff/menu`, { headers: { authorization: `Bearer ${tokens[role]}` } })).json();
  const links = JSON.stringify(menu).match(/"\/staff[a-z/-]*"/g)?.map((x) => x.slice(1, -1)) ?? [];
  ctx[role] = c;
  await walk([...new Set(['/', '/staff', '/staff/menu', ...links])].filter((p) => !only || only.test(p)).map((p) => [role, p]));
}
await sql`update app.staff set role = 'admin'`;
await sql.end();
await browser.close(); srv.close(); srv.closeAllConnections();
writeFileSync(join(out, `report-${size}.json`), JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.faults.length);
for (const r of bad) console.log(`${r.role} ${r.path}\n  ${r.faults.slice(0, 8).join('\n  ')}`);
console.log(`${report.length} screens at ${W}x${H}, ${bad.length} with faults`);
process.exit(bad.length ? 1 : 0);

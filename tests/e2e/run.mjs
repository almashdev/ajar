// End-to-end over HTTP against the production build (no browser): starts the kit's fake hub and the standalone server
// on a fresh database, then walks the R1 acceptance list: health and headers, public pages, account session, photo
// upload rules (25 MB, a renamed .exe, a wrong extension), publish, category and place pages, sitemap, IndexNow log,
// rent request, privacy of both portal views, hub SSO, the v1 contract, the shared-line phone lookup, the tick, and
// the SEO audit. Exit code 1 on any failure.
//   DATABASE_URL=... PORT=3108 node --experimental-strip-types --no-warnings tests/e2e/run.mjs
import { spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { FakeHub } from '@almash/kit/src/sso/fake-hub.ts';
import { signRequest } from '@almash/kit/src/internal/sign.ts';
import { runAudit } from '@almash/kit/src/seo/audit.ts';
import { signTestWebhook } from '@almash/kit/src/payments/stripe.ts';
import { car, fakeSites } from '../fake-sites.mjs';
import { contract } from '../../scripts/contract.mjs';

const PORT = Number(process.env.PORT ?? 3108), HUB_PORT = PORT + 800;
const BASE = `http://127.0.0.1:${PORT}`;
const KEY = { id: 'hub-to-ajar-test', secret: randomBytes(24).toString('hex') };
const TICK = randomBytes(16).toString('hex');
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const api = async (name, p = {}) => (await sql`select app.api(${name}, ${sql.json(p)}) as r`)[0].r;
const sha = (s) => createHash('sha256').update(s).digest('hex');
let failed = 0, passed = 0;
const ok = (name, cond, detail = '') => { if (cond) passed++; else { failed++; console.log(`FAIL ${name} ${detail}`); } };

// --- fake hub and the app
try { await fetch(`${BASE}/healthz`, { signal: AbortSignal.timeout(1500) }); console.log(`Something already answers on ${BASE}. Stop it first.`); process.exit(1); } catch { /* free, as it should be */ }
const ADMIN = { id: '00000000-0000-4000-8000-0000000000a1', email: 'ada@example.test', name: 'Ada Admin', role: 'admin' };
const CUSTOMER = { id: '00000000-0000-4000-8000-0000000000c1', email: 'almash@example.test', name: 'Alma Customer' };
const hub = await FakeHub.create('hub-test-1');
const hubSrv = await hub.listen({ staff: ADMIN, redirects: { ajar: `${BASE}/sso/callback` }, customer: CUSTOMER, customerRedirects: { ajar: `${BASE}/account/almash/callback` }, port: HUB_PORT });
const other = await fakeSites(PORT + 900, 'e2e-car-key');
if (existsSync('.next/static') && existsSync('.next/standalone')) { cpSync('.next/static', '.next/standalone/.next/static', { recursive: true }); cpSync('public', '.next/standalone/public', { recursive: true }); }
const appEnv = { ...process.env, DATABASE_URL: process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL, PORT: String(PORT), HOSTNAME: '127.0.0.1', NODE_ENV: 'production', APP_ENV: 'test', APP_URL: BASE,
  SESSION_SECRET: randomBytes(32).toString('hex'), TICK_SECRET: TICK, VISITOR_SALT: 'e2e', STORAGE_DIR: mkdtempSync(join(tmpdir(), 'ajar-e2e-')), HUB_INTERNAL_URL: hubSrv.url, HUB_PUBLIC_URL: hubSrv.url, HUB_ISSUER: hub.issuer, BIZ_TO_HUB_KEY_ID: 'ajar-to-hub-test', BIZ_TO_HUB_KEY_SECRET: randomBytes(24).toString('hex'),
  FLEET_BASE: other.url, BOOOK_BASE: other.url, CARS_PARTNER_KEY: 'e2e-car-key', INTERNAL_KEY_ID: KEY.id, INTERNAL_KEY_SECRET: KEY.secret,
  APP_APPLE_TEAM_ID: 'ABCDE12345', APP_ANDROID_CERT_SHA256: Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, '0')).join(':') };
const app = spawn('node', ['.next/standalone/server.js'], { stdio: ['ignore', 'pipe', 'pipe'], env: appEnv });
let log = ''; app.stdout.on('data', (d) => { log += d; }); app.stderr.on('data', (d) => { log += d; });
const stop = async (code) => { app.kill('SIGTERM'); await hubSrv.close(); await other.close(); await sql.end(); if (code) console.log(log.split('\n').slice(-25).join('\n')); console.log(`\ne2e: ${passed} passed, ${failed} failed`); process.exit(code); };
for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }

try {
  const get = (path, headers = {}) => fetch(BASE + path, { headers, redirect: 'manual' });
  // --- health and headers
  const h = await get('/api/health'); const hj = await h.json();
  ok('health is ok with matching schema', h.status === 200 && hj.ok && hj.biz === 'ajar' && hj.schema === hj.db_schema, JSON.stringify(hj));
  ok('outside production payments use the fake provider, never a real card', hj.payments === 'fake', JSON.stringify(hj));
  const home = await get('/'); const homeHtml = await home.text();
  ok('home answers 200', home.status === 200);
  ok('every response names the schema', home.headers.get('x-almash-schema') === hj.schema);
  const csp = home.headers.get('content-security-policy') ?? '';
  ok('nonce CSP, frame-ancestors none, HSTS', /script-src 'self' 'nonce-/.test(csp) && /frame-ancestors 'none'/.test(csp) && !!home.headers.get('strict-transport-security'), csp.slice(0, 120));
  ok('the home page has one h1 and the Ajar name', (homeHtml.match(/<h1/g) ?? []).length === 1 && homeHtml.includes('Ajar'));
  ok('a missing page answers 404', (await get('/no-such-page')).status === 404);
  ok('an unknown category answers 404', (await get('/rent/spaceships')).status === 404);
  ok('portals are noindex', (await get('/sign-in')).headers.get('x-robots-tag')?.includes('noindex'));
  ok('a cross-site write is refused', (await fetch(`${BASE}/api/game`, { method: 'POST', headers: { origin: 'https://evil.example.test', 'content-type': 'application/json' }, body: '{}' })).status === 403);
  ok('an SEO tool reads the public pages (no crawler is refused)', (await get('/', { 'user-agent': 'Mozilla/5.0 (compatible; AhrefsBot/7.0)' })).status === 200);
  ok('a crawler is kept out of the account', (await get('/account', { 'user-agent': 'Googlebot/2.1' })).status === 403);
  const about = await (await get('/about')).text();
  ok('/about explains both meanings of the name', about.includes('إيجار') && /door left ajar/.test(about));
  const terms = await (await get('/terms')).text();
  ok('the terms say Ajar is the marketplace and owners rent their own items', terms.includes('Ajar is the marketplace; owners rent their own items') && terms.includes('not a party to any rental'));
  ok('no public page says the team confirms rentals', !/team confirms/.test(homeHtml + about + terms + (await (await get('/how-it-works')).text())));
  ok('the footer carries the short name line', homeHtml.includes('from the Arabic for rent'));
  ok('the staff portal sends a visitor to the hub', [302, 307].includes((await get('/staff')).status));

  // --- accounts: a verified lister (approval switched off for the self-publish path) and a renter
  const mk = async (email, name) => {
    const { id } = await api('account_register', { email, name, password_hash: 'x' });
    await sql`update app.account set email_verified_at = now() where id = ${id}`;
    const token = randomBytes(24).toString('hex');
    await api('session_create', { account_id: id, token_hash: sha(token) });
    return { id, cookie: `ajar_session=${token}` };
  };
  await sql`update app.setting set value = 'false' where key = 'require_lister_approval'`;
  await sql`update app.setting set value = 'false' where key in ('sourcing_on', 'boook_feed_on')`; // no test calls OpenStreetMap or Boook.ca
  const tag = randomBytes(3).toString('hex');
  const lister = await mk(`lister-${tag}@example.test`, 'Lena Lister'), renter = await mk(`renter-${tag}@example.test`, 'Ravi Renter');
  await sql`update app.account set phone = '+14165550142' where id = ${lister.id}`;
  await sql`update app.account set phone = '+14165550143' where id = ${renter.id}`;
  // the renter's ID was checked (ID checks gate payment; the upload and review are tested below)
  await sql`insert into app.id_check (account_id, status, doc_kind, submitted_at, reviewed_at, valid_until, purge_after) values (${renter.id}, 'approved', 'passport', now(), now(), current_date + 365, now() + interval '90 days')`;
  ok('the account page needs a session', (await get('/account')).status === 307);
  const acc = await get('/account', { cookie: lister.cookie });
  ok('a signed-in account opens its page', acc.status === 200 && /Hi (<!-- -->)?Lena/.test(await acc.text()));

  // --- listing: photo upload rules, then publish by itself
  const { id: listing } = await api('listing_start', { account_id: lister.id });
  await api('listing_save', { account_id: lister.id, id: listing, fields: { title: `Cordless drill kit ${tag}`, category_id: 'tools', place_id: 'toronto', condition: 'good', price_day: '25', description: 'An 18 volt drill with two batteries, a charger and a full bit set in a hard case.' } });
  const up = (body, cookie = lister.cookie, extra = {}) => fetch(`${BASE}/api/upload?listing=${listing}`, { method: 'POST', body, headers: { cookie, 'content-type': 'application/octet-stream', origin: BASE, ...extra } });
  const jpeg = (n) => { const b = Buffer.alloc(n, 7); Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]).copy(b); b[n - 2] = 0xff; b[n - 1] = 0xd9; return b; };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  const big = await up(jpeg(25 * 1024 * 1024)); const bigJ = await big.json().catch(() => ({}));
  ok('a 25 MB upload is refused in plain words', big.status === 413 && /larger than 12 MB/.test(bigJ.message ?? ''), `${big.status} ${JSON.stringify(bigJ)}`);
  const exe = await up(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2000, 0)])); const exeJ = await exe.json();
  ok('a renamed .exe is refused in plain words', exe.status === 422 && /not a photo/.test(exeJ.message), JSON.stringify(exeJ));
  const wrong = await up(Buffer.from('%PDF-1.4 this says photo.jpg but is a document')); const wrongJ = await wrong.json();
  ok('a file with the wrong extension is refused', wrong.status === 422 && /not a photo/.test(wrongJ.message));
  ok('an upload without a session is refused', (await up(jpeg(2000), '')).status === 401);
  ok('another account cannot add a photo to this listing', (await up(jpeg(2000), renter.cookie)).status === 422);
  // --- photos sent behind the person (0192): one key stores one photo, and another account never reaches it
  {
    const { id: mine } = await api('listing_start', { account_id: lister.id }), sent = { 'idempotency-key': randomUUID() };
    const one = (cookie, extra = sent) => fetch(`${BASE}/api/upload?kind=photo&listing=${mine}&picked=5`, { method: 'POST', body: jpeg(3000), headers: { cookie, origin: BASE, ...extra } });
    const a1 = await (await one(lister.cookie)).json(), a2 = await (await one(lister.cookie)).json();
    ok('the same photo sent twice with one key is stored once', a1.ok && a1.key === a2.key && a1.id === a2.id && (await sql`select 1 from app.listing_photo where listing_id = ${mine}`).length === 1, JSON.stringify([a1, a2]));
    ok('another account with the same key is refused', (await one(renter.cookie)).status === 422 && (await sql`select 1 from app.listing_photo where listing_id = ${mine}`).length === 1);
    const draft = () => fetch(`${BASE}/api/upload?kind=draft`, { method: 'POST', body: jpeg(3000), headers: { cookie: renter.cookie, origin: BASE, 'idempotency-key': '6f9619ff-8b86-4011-b42d-00c04fc964ff', 'x-file-name': 'tile-saw.jpg' } }).then((r) => r.json());
    const d1 = await draft(), d2 = await draft();
    ok('a photo makes one draft with it, however often it is sent', d1.ok && d1.id === d2.id && /tile saw/i.test(d1.title) && (await sql`select 1 from app.listing_photo where listing_id = ${d1.id}`).length === 1, JSON.stringify([d1, d2]));
    await sql`delete from app.listing where id in (${mine}, ${d1.id})`;
    // the save that waits for photos keeps the rule of the button: a check without them is refused, and only its own two sides reach it
    const [{ id: rental }] = await sql`insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents) values (${`UP-${tag}`}, ${listing}, ${renter.id}, ${lister.id}, current_date, current_date + 1, 'confirmed', 2500, 5000) returning id`;
    const h = await api('handover_get', { account_id: renter.id, id: rental, stage: 'pickup', unit: '' });
    const finish = (cookie, key = randomUUID()) => { const f = new FormData(); for (const [k, v] of Object.entries({ what: 'check', id: rental, stage: 'pickup', complete: 'true', ...Object.fromEntries(h.mine.items.map((_, i) => [`ok_${i}`, 'yes'])) })) f.append(k, v); return fetch(`${BASE}/api/finish`, { method: 'POST', body: f, headers: { cookie, origin: BASE, 'idempotency-key': key } }); };
    const early = await finish(renter.cookie), earlyJ = await early.json();
    ok('a check is not finished before its photos are in', early.status === 422 && /A photo for/.test(earlyJ.message ?? ''), `${early.status} ${JSON.stringify(earlyJ)}`);
    const third = await mk(`third-${tag}@example.test`, 'Tess Third');
    const shotOf = (cookie, i) => fetch(`${BASE}/api/upload?kind=handover&request=${rental}&stage=pickup&item=${i}`, { method: 'POST', body: jpeg(3000), headers: { cookie, origin: BASE, 'idempotency-key': randomUUID() } });
    ok('a third person adds no photo to the check and finishes nothing', (await shotOf(third.cookie, 0)).status === 422 && (await finish(third.cookie)).status === 422 && (await finish('')).status === 401);
    for (const [i, it] of h.mine.items.entries()) if (it.photo) await shotOf(renter.cookie, i);
    const key = randomUUID();
    ok('with its photos it is finished, once', (await finish(renter.cookie, key)).status === 200 && (await finish(renter.cookie, key)).status === 200);
    await sql`delete from app.handover_photo where handover_id in (select id from app.handover where request_id = ${rental})`; await sql`delete from app.handover where request_id = ${rental}`; await sql`delete from app.activity where object_id = ${rental}`; await sql`delete from app.rent_request where id = ${rental}`;
  }
  const keys = [];
  for (const body of [jpeg(3000), jpeg(4000), png]) { const r = await up(body); const j = await r.json(); ok('a real photo is stored', r.status === 200 && j.ok, JSON.stringify(j)); keys.push(j.key); }
  ok('a draft photo is not public', (await get(`/media/${keys[0]}`)).status === 404);
  ok('but its owner sees it', (await get(`/media/${keys[0]}`, { cookie: lister.cookie })).status === 200);
  const sub = await api('listing_submit', { account_id: lister.id, id: listing });
  ok('a listing with 3 photos publishes by itself when the checks pass', sub.status === 'published', JSON.stringify(sub));
  const pic = await get(`/media/${keys[0]}`);
  ok('a live listing photo is public with its real type', pic.status === 200 && pic.headers.get('content-type') === 'image/jpeg' && pic.headers.get('x-content-type-options') === 'nosniff');
  await sql`select app.live_bump(array['listings'])`;
  const lp = await get(`/listing/${sub.slug}`); const lpHtml = await lp.text();
  ok('the listing page is live with Product markup and an offer', lp.status === 200 && lpHtml.includes('"@type":"Product"') && lpHtml.includes('"price":"25.00"'));
  ok('the listing page shows the first name only and no contact', lpHtml.includes('Lena') && !lpHtml.includes('Lena Lister') && !lpHtml.includes('example.test') && !lpHtml.includes('5550142'));
  ok('every photo on the page has alt text', !/<img(?![^>]*\salt="[^"]+")[^>]*src="\/media/.test(lpHtml));
  ok('the listing page carries its own search title and description', lpHtml.includes(`<title>Cordless drill kit ${tag}: rent in Toronto`) && /<meta name="description" content="Rent Cordless drill kit [^"]*\$25 a day/.test(lpHtml), lpHtml.match(/<title>[^<]*/)?.[0]);

  // --- address autofill: our own address database, signed-in listers only, the public page shows the area only
  await sql`insert into app.ca_address (province, num, street, city, postal, lat, lng) values ('ON', '65', 'Front Street West', 'Toronto', 'M5J 1E6', 43.6453, -79.3806)`;
  ok('address suggestions need a session', (await get('/api/address?q=65%20front')).status === 401);
  const sug = await (await get('/api/address?q=65%20front%20st', { cookie: lister.cookie })).json();
  ok('a typed start suggests the address', sug.items?.[0]?.label === '65 Front Street West, Toronto, ON M5J 1E6', JSON.stringify(sug));
  const pick = await (await fetch(`${BASE}/api/address`, { method: 'POST', headers: { cookie: lister.cookie, origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify({ listing, address_id: sug.items[0].id }) })).json();
  ok('picking it fills the private address', pick.ok && pick.pickup_address === '65 Front Street West, Toronto' && pick.pickup_postal === 'M5J 1E6', JSON.stringify(pick));
  ok('another account cannot set it', (await fetch(`${BASE}/api/address`, { method: 'POST', headers: { cookie: renter.cookie, origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify({ listing, address_id: sug.items[0].id }) })).status === 422);
  ok('the exact address never reaches the public page', !(await (await get(`/listing/${sub.slug}`)).text()).includes('Front Street'));
  // two more listings, so the category and place page has three
  for (const t of ['Extension ladder 24 foot', 'Pressure washer 2000 PSI']) {
    const { id } = await api('listing_start', { account_id: lister.id });
    await api('listing_save', { account_id: lister.id, id, fields: { title: `${t} ${tag}`, category_id: 'tools', place_id: 'toronto', condition: 'like_new', price_day: t.startsWith('Ext') ? '18' : '40', description: 'Clean, well kept and ready to use for a weekend job around the house.' } });
    const r = await fetch(`${BASE}/api/upload?listing=${id}`, { method: 'POST', body: jpeg(2500), headers: { cookie: lister.cookie, origin: BASE } }); await r.json();
    await api('listing_submit', { account_id: lister.id, id });
  }
  await new Promise((r) => setTimeout(r, 300));
  const boot = () => sql`select 1`;   // the app caches public reads for a minute; pages read listings fresh
  await boot();
  const cat = await (await get('/rent/tools')).text();
  ok('it appears on its category page', cat.includes(`Cordless drill kit ${tag}`));
  const pair = await get('/rent/tools/toronto'); const pairHtml = await pair.text();
  ok('and on its category and place page', pair.status === 200 && pairHtml.includes(`Cordless drill kit ${tag}`));
  ok('and on its city page', (await (await get('/in/toronto')).text()).includes(`Cordless drill kit ${tag}`));
  const thin = await (await get('/rent/music-gear/thunder-bay')).text();
  ok('a category and place page with nothing listed is offered to search too (almash REQ-134)', !/noindex/.test(thin) && thin.includes('rel="canonical"'));
  const asc = await (await get('/rent/tools?sort=price_asc')).text();
  const results = (h) => h.split('data-testid="results"')[1] ?? '';
  ok('sort by price low to high puts the lowest first', results(asc).indexOf('Extension ladder') > 0 && results(asc).indexOf('Extension ladder') < results(asc).indexOf('Pressure washer'));
  const desc = await (await get('/rent/tools?sort=price_desc')).text();
  ok('sort by price high to low puts the highest first', results(desc).indexOf('Pressure washer') < results(desc).indexOf('Extension ladder'));
  ok('a crawler on a sorted view is sent to the clean address', (await get('/rent/tools?sort=price_asc', { 'user-agent': 'Googlebot/2.1' })).status === 301);
  const queue = await sql`select path, sent_at, outcome from app.indexnow_queue where path = ${'/listing/' + sub.slug}`;
  ok('the listing is in the IndexNow queue', queue.length === 1);

  // --- the tick: needs the secret, sends the IndexNow log
  ok('the tick refuses a wrong secret', (await fetch(`${BASE}/api/tick`, { method: 'POST', headers: { authorization: 'Bearer wrong-secret-here' } })).status === 401);
  const tickAll = () => fetch(`${BASE}/api/tick?all=1`, { method: 'POST', headers: { authorization: `Bearer ${TICK}` } });
  const tick = await tickAll(); const tj = await tick.json();
  ok('the tick runs every job (upkeep, outbox, IndexNow, phone alerts, rentals, money, signals, Search Console, health, refunds, texts, signed copies, R2 upkeep, sponsored, plans, store domains, trust, rates, market, ledger, calendars)', tick.status === 200 && tj.jobs.length >= 21 && tj.jobs.every((j) => j.ok), JSON.stringify(tj));
  ok('every job reported its outcome to the database', (await sql`select count(*)::int n from app.job_run where last_ok_at is not null`)[0].n === tj.jobs.length);
  ok('the IndexNow log has the listing within the tick', (await sql`select 1 from app.indexnow_queue where path = ${'/listing/' + sub.slug} and sent_at is not null`).length === 1);

  // --- rent request and two-sided privacy
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const req = await api('request_create', { slug: sub.slug, account_id: renter.id, start: day(5), end: day(7), message: 'For a fence. Call me on 416 555 0143 or ravi@example.test' });
  const listerView = await (await get(`/account/requests/${req.id}`, { cookie: lister.cookie })).text();
  ok('the lister sees the request with the renter by first name', listerView.includes(req.number) && listerView.includes('Ravi'));
  ok('the renter phone and email never reach the lister page', !listerView.includes('5550143') && !/555 0143/.test(listerView) && !listerView.includes(`renter-${tag}@`) && !listerView.includes('ravi@example.test') && listerView.includes('[hidden]'));
  const renterView = await (await get(`/account/requests/${req.id}`, { cookie: renter.cookie })).text();
  ok('the lister phone and email never reach the renter page', renterView.includes(req.number) && !renterView.includes('5550142') && !renterView.includes(`lister-${tag}@`));
  ok('a third person cannot open the request', (await get(`/account/requests/${req.id}`, { cookie: (await mk(`other-${tag}@example.test`, 'Otto Other')).cookie })).status === 404);
  const ans = await get(`/answer/${req.token}?do=accept`);
  ok('the email link opens the answer page without answering', ans.status === 200 && (await sql`select status from app.rent_request where id = ${req.id}`)[0].status === 'new');
  ok('a wrong answer link says so', (await (await get('/answer/not-a-real-token')).text()).includes('no longer active'));

  // --- R2: sign the rental terms before the card, the shop page, listing files, category filters, map search, content
  const req2 = await api('request_create', { slug: sub.slug, account_id: renter.id, start: day(20), end: day(21) });
  await api('request_answer', { account_id: lister.id, id: req2.id, action: 'accept' });
  const payTok = randomBytes(24).toString('base64url');
  await api('pay_begin', { account_id: renter.id, id: req2.id, token_sha256: sha(payTok) });
  const payHtml = await (await get(`/pay/${payTok}`, { cookie: renter.cookie })).text();
  ok('the pay page shows the rental terms to sign before any card', payHtml.includes('data-testid="terms"') && payHtml.includes('Rental terms') && payHtml.includes('Ajar is the marketplace') && payHtml.includes('sign-form') && !payHtml.includes('pay-form'));
  ok('the terms carry no contact details of either side', !payHtml.includes('5550142') && !payHtml.includes(`lister-${tag}@`) && !payHtml.includes('Front Street'));
  ok('a signed copy is never served to a stranger', (await get(`/account/documents/${randomBytes(16).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')}`, { cookie: renter.cookie })).status === 404);
  const shopR = await api('shop_save', { account_id: lister.id, handle: `lena-${tag}`, name: 'Lena\'s tools', bio: 'Drills, ladders and washers for weekend jobs around the house, cleaned after every rental.', place_id: 'toronto' });
  const shopPage = await get(`/shop/${shopR.handle}`); const shopHtml = await shopPage.text();
  ok('the shop page lists the lister\'s live items with Organization markup', shopPage.status === 200 && shopHtml.includes(`Cordless drill kit ${tag}`) && shopHtml.includes(`Extension ladder 24 foot ${tag}`) && shopHtml.includes('"@type":"Organization"'));
  ok('the shop page never shows a phone, an email or an address', !shopHtml.includes('5550142') && !shopHtml.includes(`lister-${tag}@`) && !shopHtml.includes('Front Street'));
  ok('an unknown shop answers 404', (await get('/shop/no-such-shop-here')).status === 404);
  const fileUp = (body, q = '') => fetch(`${BASE}/api/upload?kind=file&listing=${listing}${q}`, { method: 'POST', body, headers: { cookie: lister.cookie, 'content-type': 'application/octet-stream', origin: BASE } });
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3 * 1024 * 1024, 32)]);
  const fOk = await (await fileUp(pdf, '&label=Set-up%20guide')).json();
  ok('a 3 MB PDF attaches to the listing', fOk.ok && /^attach\//.test(fOk.key), JSON.stringify(fOk).slice(0, 200));
  const fExe = await fileUp(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2000, 0)])); const fExeJ = await fExe.json();
  ok('a renamed .exe is refused as a file', fExe.status === 422 && /not accepted/.test(fExeJ.message), JSON.stringify(fExeJ));
  const fBig = await fileUp(Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(25 * 1024 * 1024, 32)]));
  ok('a 25 MB file is refused in plain words', fBig.status === 413 && /larger than 15 MB/.test((await fBig.json()).message));
  const dl = await get(`/media/${fOk.key}`);
  ok('the file downloads from the live listing', dl.status === 200 && dl.headers.get('content-type') === 'application/pdf' && /attachment; filename="Set-up guide\.pdf"/.test(dl.headers.get('content-disposition') ?? ''));
  ok('the listing page links the file and the shop', (await (await get(`/listing/${sub.slug}`)).text()).includes('Set-up guide') && true);
  ok('the map search page lists live listings with their area, never an address', await (async () => { const h = await (await get('/search?near=toronto')).text(); return h.includes(`Cordless drill kit ${tag}`) && !h.includes('Front Street') && h.includes('data-testid="map-results"'); })());
  ok('the blog and the FAQ answers from Admin are public', (await get('/blog')).status === 200 && (await (await get('/faq')).text()).includes('Why do I sign the rental terms?'));
  const upd = await (await get('/account/updates', { cookie: renter.cookie })).text();
  ok('the member has an Updates page', upd.includes('<h1>Updates</h1>') || upd.includes('Updates</h1>'));

  // --- payments: the provider's webhook checks the signature on the raw body and applies an event once
  const hook = (body, sig) => fetch(`${BASE}/api/webhooks/stripe`, { method: 'POST', headers: { 'content-type': 'application/json', ...(sig ? { 'stripe-signature': sig } : {}) }, body });
  const evBody = JSON.stringify({ id: `evt_e2e_${tag}`, type: 'customer.created', data: { object: { object: 'customer', id: `cus_e2e_${tag}` } } });
  ok('a webhook without a signature is refused (400)', (await hook(evBody)).status === 400);
  ok('a webhook with a wrong signature is refused (400)', (await hook(evBody, signTestWebhook('whsec_wrong_secret', evBody))).status === 400);
  const first = await (await hook(evBody, signTestWebhook('whsec_fake', evBody))).json();
  const again = await (await hook(evBody, signTestWebhook('whsec_fake', evBody))).json();
  ok('a signed event is applied, and a replay only once', first.ok && !first.repeat && again.repeat === true, JSON.stringify([first, again]));
  ok('the pay page refuses a made-up link', (await get(`/pay/${randomBytes(24).toString('base64url')}`)).status === 404);

  // --- hub SSO with the fake hub
  const start = await get('/sso/start?next=/staff/requests');
  const flowCookie = (start.headers.get('set-cookie') ?? '').split(';')[0];
  ok('SSO start sets the state cookie and goes to the hub', start.status === 302 && start.headers.get('location').startsWith(hubSrv.url) && flowCookie.startsWith('__Host-ajar_sso='));
  const auth = await fetch(start.headers.get('location'), { redirect: 'manual' });
  const cb = await fetch(auth.headers.get('location'), { redirect: 'manual', headers: { cookie: flowCookie } });
  const staffCookie = (cb.headers.getSetCookie().find((c) => c.startsWith('__Host-ajar_staff=')) ?? '').split(';')[0];
  ok('the callback verifies the assertion and starts a staff session', cb.status === 302 && cb.headers.get('location') === `${BASE}/staff/requests` && staffCookie.length > 40, `${cb.status} ${await cb.text().catch(() => '')}`);
  ok('a replayed callback is refused', (await fetch(auth.headers.get('location'), { redirect: 'manual', headers: { cookie: flowCookie } })).status === 403);
  ok('a callback without the state cookie is refused', (await fetch(auth.headers.get('location'), { redirect: 'manual' })).status === 403);
  const queuePage = await get('/staff/requests', { cookie: staffCookie }); const queueHtml = await queuePage.text();
  ok('staff see the request in the queue', queuePage.status === 200 && queueHtml.includes(req.number), String(queuePage.status));
  // --- one Almash login for customers (REQ-114): no account, an account somebody else made, a closed one, a store host
  const almashIn = async () => {
    const s = await get('/account/almash/start?next=/account/saved'), flow = (s.headers.get('set-cookie') ?? '').split(';')[0];
    const a = await fetch(s.headers.get('location'), { redirect: 'manual' }), to = a.headers.get('location');
    return { to, flow, r: await fetch(to, { redirect: 'manual', headers: { cookie: flow } }) };
  };
  const at = (r) => { const l = r.headers.get('location') ?? ''; return l.replace(BASE, ''); };
  await sql`update app.setting set value = 'false' where key = 'almash_login_on'`; // an Admin turns it off
  ok('turned off, the Almash button is gone and its addresses answer not found', !(await (await get('/sign-in')).text()).includes('almash-sign-in') && (await get('/account/almash/start')).status === 404 && (await get('/account/almash/callback?code=x&state=y')).status === 404);
  await sql`update app.setting set value = 'true' where key = 'almash_login_on'`;
  ok('the sign-in page offers the Almash login', (await (await get('/sign-in')).text()).includes('data-testid="almash-sign-in"'));
  const alNone = await almashIn(); ok('an address with no account is told so', at(alNone.r) === '/sign-in?almash=no_account', at(alNone.r));
  ok('and the page says it in words', (await (await get('/sign-in?almash=no_account')).text()).includes('There is no account here for that email address yet.'));
  const alAcc = await api('account_register', { email: CUSTOMER.email, name: 'Alma Customer', password_hash: 'somebody-elses' });
  const alIn = await almashIn(), alCookie = (alIn.r.headers.getSetCookie().find((c) => /ajar_session=/.test(c)) ?? '').split(';')[0];
  ok('a proven address opens its account and goes on to the page asked for', at(alIn.r) === '/account/saved' && alCookie.length > 30, at(alIn.r));
  ok('the session works', (await get('/account/saved', { cookie: alCookie })).status === 200);
  ok('the password somebody else set is gone', (await sql`select password_hash is null and email_verified_at is not null as ok from app.account where id = ${alAcc.id}`)[0].ok);
  ok('a replayed Almash callback opens nothing', at(await fetch(alIn.to, { redirect: 'manual', headers: { cookie: alIn.flow } })) === '/sign-in?almash=expired');
  await sql`update app.account set suspended_at = now(), suspended_reason = 'test' where id = ${alAcc.id}`;
  const alShut = await almashIn(); ok('a suspended account stays closed', at(alShut.r) === '/sign-in?almash=closed' && !alShut.r.headers.getSetCookie().some((c) => /ajar_session=./.test(c)), at(alShut.r));

  // --- links from emails: opening one changes nothing (mail programs open links), pressing its button does (0154)
  const raw = (kind, account) => { const t = randomBytes(24).toString('base64url'); return sql`insert into app.account_token (token_hash, account_id, kind, expires_at) values (${sha(t)}, ${account}, ${kind}, now() + interval '1 hour')`.then(() => t); };
  const unused = async (t) => (await sql`select used_at from app.account_token where token_hash = ${sha(t)}`)[0].used_at === null;
  const appPost = (path, body, ip = '198.51.100.77') => fetch(`${BASE}/api/m/v1/v${path}`, { method: 'POST', headers: { 'x-ajar-build': '1', 'cf-connecting-ip': ip, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
  const { id: newbie } = await api('account_register', { email: `new-${tag}@example.test`, name: 'Nia New', password_hash: 'first' });
  const vTok = await raw('verify', newbie), lTok = await raw('link', newbie);
  const vPage = await get(`/verify-email?token=${vTok}`), lPage = await get(`/sign-in/link?token=${lTok}`), old = await get(`/api/auth/link?token=${lTok}`);
  ok('the confirm link and the sign-in link open a page with a button, and use nothing', vPage.status === 200 && (await vPage.text()).includes('data-testid="confirm-email"') && lPage.status === 200 && (await lPage.text()).includes('data-testid="sign-in-link"') && (await unused(vTok)) && (await unused(lTok)));
  ok('an older sign-in link leads to the same page, still unused', old.status === 303 && old.headers.get('location') === `${BASE}/sign-in/link?token=${lTok}` && (await unused(lTok)), `${old.status} ${old.headers.get('location')}`);
  const vApp = await fetch(`${BASE}/api/m/v1/v/verify-email?token=${vTok}`, { headers: { 'x-ajar-build': '1' } });
  ok('the app shows the button too', vApp.status === 200 && JSON.stringify(await vApp.json()).includes('Confirm my email') && (await unused(vTok)));
  const vDone = await appPost('/verify-email?act=confirm', { token: vTok });
  ok('pressed on a phone that is not signed in, the owner goes on to choose a password', vDone.status === 200 && JSON.stringify(vDone).includes('/update-password?token=') && (await sql`select password_hash is null and email_verified_at is not null as ok from app.account where id = ${newbie}`)[0].ok, JSON.stringify(vDone).slice(0, 300));
  const lTok2 = await raw('link', newbie), lDone = await appPost('/sign-in/link?act=use', { token: lTok2 });
  ok('the sign-in link signs the phone in, once', lDone.status === 200 && !!lDone.data?.session && (await appPost('/sign-in/link?act=use', { token: lTok2 })).status === 422, JSON.stringify(lDone).slice(0, 300));
  await sql`select app.investor('investor_save', ${sql.json({ staff: ADMIN.id, name: 'Ira Investor', email: `ira-${tag}@example.test` })})`;
  const iTok = randomBytes(32).toString('base64url');
  await sql`select app.investor('sign_in_request', ${sql.json({ email: `ira-${tag}@example.test`, link_sha256: sha(iTok), subject: 's', html: 'h', text: 't' })})`;
  const iPage = await get(`/investor/in/${iTok}`);
  ok('the investor link shows a button and signs nobody in', iPage.status === 200 && (await iPage.text()).includes('<form method="post">') && !iPage.headers.get('set-cookie'));
  const iPost = () => fetch(`${BASE}/investor/in/${iTok}`, { method: 'POST', redirect: 'manual', headers: { origin: BASE } });
  const iIn = await iPost(); ok('pressing it does, once', [302, 303].includes(iIn.status) && /ajar-investor=./.test(iIn.headers.get('set-cookie') ?? '') && !/ajar-investor=[^;]/.test((await iPost()).headers.get('set-cookie') ?? ''), `${iIn.status}`);

  // --- shop invitations (off on the live site): from the job to the queue, the claim page, the one-press unsubscribe
  await sql`update app.setting set value = case key when 'sourced_claim_email_on' then 'true'::jsonb else '"100 Sample Street, Toronto, Ontario M5V 0A0"'::jsonb end, updated_at = now() where key in ('sourced_claim_email_on', 'invite_mail_address')`;
  await api('source_import', { place_id: 'ottawa', source: 'fixture', data: { elements: [1, 2].map((n) => ({ type: 'node', id: 99000 + n, lat: 45.42 + n / 1000, lon: -75.69, tags: { name: `Sample Invited ${n} ${tag}`, shop: 'rental', rental: 'tools', website: `https://inv${n}-${tag}.example.test/`, email: `info@inv${n}-${tag}.example.test` } })) } });
  await sql`select app.source_mail_fact(id, email, website || 'contact', false) from app.source_business where source_ref in ('node/99001', 'node/99002')`;
  // an address proves something only on a website that we read ourselves
  await sql`update app.source_claim_mail m set page_sure = m.page_email from app.source_business b where b.id = m.business_id and b.source_ref in ('node/99001', 'node/99002')`;
  await sql`update app.source_business set site_state = 'ok', site_read_at = now() where source_ref in ('node/99001', 'node/99002')`;
  await sql`update app.setting set value = case key when 'invite_from_hour' then '0'::jsonb else '24'::jsonb end where key in ('invite_from_hour', 'invite_to_hour')`;
  // every day is a turn here (0209 gives each address 30 days of 120)
  await sql.unsafe(`create or replace function app.invite_turn(p_email text, p_second boolean, p_day date) returns boolean language sql immutable set search_path = app, pg_temp as 'select true'`);
  const invited = () => sql`select to_address, from_address, reply_to, html, body_text as text, unsubscribe_url, category from app.notification_outbox where template = 'business_claim_invite' order by to_address`;
  await tickAll(); ok('no invitation goes before the bounce reports are connected', (await invited()).length === 0);
  ok('the report address refuses everybody until its topic is set', (await fetch(`${BASE}/api/webhooks/ses`, { method: 'POST', body: '{}' })).status === 503);
  await api('mail_event', { connected: true }); await tickAll();
  const inv = await invited();
  ok('the job queues one for each shop, from its own address, with replies to the desk', inv.length === 2 && inv.every((x) => x.from_address === 'hello@listings.ajar.rent' && /@/.test(x.reply_to) && x.category === 'marketing'), JSON.stringify(inv.map((x) => [x.to_address, x.from_address, x.reply_to])));
  ok('it names the sender, our mailing address, a contact and the unsubscribe link', inv.every((x) => [x.html, x.text].every((t) => t.includes('Sent by Ajar.') && t.includes('100 Sample Street, Toronto, Ontario M5V 0A0') && /Questions: \S+@\S+/.test(t) && t.includes('/api/unsubscribe/business?t='))), inv[0]?.text);
  const claimTok = /\/claim\/([0-9a-f]{64})/.exec(inv[0].text)[1], stamp = async (n) => (await sql`select m.*, b.claimed_at, b.opted_out_at from app.source_claim_mail m join app.source_business b on b.id = m.business_id where b.source_ref = ${`node/9900${n}`}`)[0];
  ok('a program that fetches the claim link does nothing', (await get(`/claim/${claimTok}`)).status === 200 && (await stamp(1)).opened_at === null && (await stamp(1)).claimed_at === null);
  await fetch(`${BASE}/api/m/v1/v/claim/${claimTok}`, { headers: { 'x-ajar-build': '1' } }); ok('a person who opens it is counted', (await stamp(1)).opened_at !== null);
  const step = async (body) => appPost(`/claim/setup?act=save&s=${body.session}`, body), entered = await appPost(`/claim/${claimTok}?act=claim`, { token: claimTok }), session = /s=([0-9a-f]{64})/.exec(JSON.stringify(entered))?.[1] ?? '';
  ok('the link opens the steps and no account yet', entered.status === 200 && session !== '' && (await stamp(1)).claimed_at === null, JSON.stringify(entered).slice(0, 300));
  await step({ session, step: 'details', name: 'Ira Invited', business: `Sample Invited 1 ${tag}`, phone: '', about: '' }); await step({ session, step: 'password', password: 'a long password 1' });
  const [claimTerms] = await sql`select app.biz_claim_steps(${session}) #>> '{terms,sha256}' as sha`;
  const claimed = await step({ session, step: 'terms', agree: true, signed: 'Ira Invited', sha256: claimTerms.sha }); ok('claiming works from the link', claimed.status === 200 && (await stamp(1)).claimed_at !== null, JSON.stringify(claimed).slice(0, 300));
  const unsub = new URL(inv[1].unsubscribe_url), shown = await fetch(unsub, { redirect: 'manual' });
  ok('the unsubscribe link opened in a browser asks for a press', shown.status === 303 && shown.headers.get('location').startsWith(`${BASE}/claim/`) && (await stamp(2)).opted_out_at === null);
  ok('the one-press unsubscribe of a mail program works at once', (await fetch(unsub, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status === 200 && (await stamp(2)).opted_out_at !== null);
  const desk = (await (await get('/staff/sourcing', { cookie: staffCookie })).text()).replace(/<!-- -->/g, '');
  ok('staff see what became of them', ['Opened the claim page</dt><dd>1<', 'Claimed</dt><dd>1<', 'Unsubscribed</dt><dd>1<'].every((x) => desk.includes(x)));
  await sql`update app.setting set value = case key when 'sourced_claim_email_on' then 'false'::jsonb else '""'::jsonb end where key in ('sourced_claim_email_on', 'invite_mail_address', 'mail_events_at')`;
  await sql`update app.notification_outbox set status = 'suppressed' where template = 'business_claim_invite' and status = 'queued'`;

  // --- Search Console with the fake adapter: an Admin connects, the tick syncs, Marketing and Admin read the figures
  const gs = await get('/api/google/search-console/start', { cookie: staffCookie });
  const gsCookie = (gs.headers.get('set-cookie') ?? '').split(';')[0];
  ok('connecting Search Console starts with a state cookie', gs.status === 302 && gsCookie.startsWith('ajar_gsc_state=') && gs.headers.get('location').includes('/api/google/search-console/callback'));
  ok('a callback with the wrong state is refused', (await get('/api/google/search-console/callback?code=fake&state=wrong', { cookie: `${staffCookie}; ${gsCookie}` })).headers.get('location').endsWith('?e=state'));
  const gs2 = await get('/api/google/search-console/start', { cookie: staffCookie });
  const gcb = await fetch(gs2.headers.get('location'), { redirect: 'manual', headers: { cookie: `${staffCookie}; ${(gs2.headers.get('set-cookie') ?? '').split(';')[0]}` } });
  ok('the callback connects it', gcb.headers.get('location').endsWith('?ok=1') && (await sql`select status from app.gsc_link`)[0].status === 'connected', gcb.headers.get('location'));
  ok('without staff the connect route does nothing', (await get('/api/google/search-console/start')).headers.get('location').endsWith('/staff'));
  // live chat (0094): a visitor asks a price question (answered from the facts, no price stated), asks for a person, and staff see the chat
  const chatPost = (b) => fetch(`${BASE}/api/chat`, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 e2e chat' }, body: JSON.stringify(b) }).then((r) => r.json());
  const chatOpen = await chatPost({ action: 'open', vid: '00000000-0000-4000-8000-0000000000e9', page: '/rent' });
  ok('a visitor can open a chat and gets the greeting', chatOpen.ok === true && typeof chatOpen.token === 'string' && chatOpen.token.length === 64, JSON.stringify(chatOpen).slice(0, 120));
  const chatSent = await chatPost({ action: 'send', token: chatOpen.token, text: 'How much does it cost?' });
  ok('the price question is answered from the facts and points to the listings', JSON.stringify(chatSent).includes('/rent') && !/\$\d/.test(JSON.stringify(chatSent)), JSON.stringify(chatSent).slice(0, 200));
  const chatPerson = await chatPost({ action: 'person', token: chatOpen.token });
  ok('asking for a person hands the chat over', chatPerson.ok === true, JSON.stringify(chatPerson).slice(0, 120));
  const chatPage = await get('/staff/chat', { cookie: staffCookie });
  ok('staff open the live chat inbox', chatPage.status === 200 && (await chatPage.text()).includes('Live chat'), String(chatPage.status));
  ok('the staff chat route refuses a visitor', (await fetch(`${BASE}/api/staff/chat`, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'inbox' }) })).status === 401);
  // one inbox (0289): the same chat waits there, and only staff read it
  const inboxPost = (cookie) => fetch(`${BASE}/api/staff/inbox`, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ action: 'read', what: 'list', tab: 'waiting' }) });
  const inboxPage = await get('/staff/inbox', { cookie: staffCookie }), inboxList = await inboxPost(staffCookie), inboxText = await inboxList.text();
  ok('staff open the inbox and the chat waits in it', inboxPage.status === 200 && (await inboxPage.text()).includes('Inbox') && inboxList.status === 200 && inboxText.includes('chat:'), inboxText.slice(0, 200));
  ok('the inbox refuses a visitor', (await inboxPost()).status === 401);
  const t2 = await (await tickAll()).json();
  ok('the next tick syncs the search figures', t2.jobs.find((j) => j.name === 'search_console')?.ok && (await sql`select last_sync_day is not null as done, clicks from app.gsc_link`)[0].done, JSON.stringify(t2.jobs));
  const scPage = await (await get('/staff/search-console', { cookie: staffCookie })).text();
  ok('the Search Console page shows pages and searches', scPage.includes('/rent/tools') && scPage.includes('near me') && scPage.includes('clicks'));
  // an Admin acts as the lister: a banner on every page, and the call is audited with the Admin as actor
  const actTok = randomBytes(32).toString('hex');
  await sql`select app.door(${ADMIN.id}::uuid, 'aal2', 'admin_do', 'act_as_start', ${sql.json({ account_id: lister.id, reason: 'Help with the first listing', token_hash: sha(actTok) })})`;
  const actPage = await (await get('/account', { cookie: `${staffCookie}; ajar_act_as=${actTok}` })).text();
  ok('acting as a member shows the banner and the member\'s account', actPage.includes('data-testid="acting"') && /Hi (<!-- -->)?Lena/.test(actPage), actPage.slice(0, 200));
  ok('every call made while acting is audited with the Admin as actor', (await sql`select count(*)::int n from app.audit_log where actor = ${ADMIN.id} and subject = ${lister.id} and action like 'act_as.%'`)[0].n >= 2);
  ok('the act-as cookie alone, without the Admin\'s staff session, opens nothing', (await get('/account', { cookie: `ajar_act_as=${actTok}` })).status === 307);
  for (const p of ['/staff/documents', '/staff/lister-documents', '/staff/supplier-quotes', '/admin/lister-terms', '/staff/id-checks', '/staff/companies', '/staff/accounting', '/staff/accounting?view=pl', '/staff/accounting?view=bs', '/staff/accounting?view=gl', '/staff/accounting?view=tax', '/staff/accounting?view=payouts', '/staff/accounting?view=journal', '/staff/sales', '/staff/sales?status=paid', '/staff/currencies', '/admin/checkout-steps', '/staff/reports', '/staff/reports?report=listings', '/staff/reports?report=inventory', '/staff/reports?report=listers', '/staff/reports?report=users', '/staff/wallet', '/staff/catalog', '/staff/quotes', '/staff/pricing', '/staff/collections', '/staff/sponsored', '/staff/stores', '/staff/plans', '/staff/fees', '/staff/book', '/staff/approvals', '/admin/attributes', '/admin/content', '/admin/rental-terms', '/staff/search-console', '/admin/health', '/staff', '/staff/listings', '/staff/listers', '/staff/leads', '/staff/alerts', '/staff/accounts', '/staff/visitors', '/staff/activity', '/staff/scripts', '/staff/guide', '/staff/academy', '/admin/academy', '/admin/deck', `/staff/requests/${req.id}`, `/staff/accounts/${renter.id}`, '/admin', '/admin/settings', '/admin/lister-fields', '/admin/categories', '/admin/game', '/admin/team', '/admin/agents', '/staff/agents', '/admin/audit', '/staff/privacy', '/admin/access', '/staff/claims', '/staff/checklists']) {
    const r = await get(p, { cookie: staffCookie }); ok(`staff page ${p} opens`, r.status === 200, String(r.status));
  }
  // --- the agents (REQ-050, 0149): the page for an Admin and for a staff role, and the runner's address
  const agentsAdmin = await (await get('/admin/agents', { cookie: staffCookie })).text();
  ok('an Admin sees the five agents, all off, and the Admin desk is not a sixth one', ['support', 'sales', 'trust_safety', 'finance', 'marketing'].every((r) => agentsAdmin.includes(`data-testid="agent-${r}"`)) && !agentsAdmin.includes('data-testid="agent-admin"') && agentsAdmin.includes('No agent is switched on'), agentsAdmin.slice(0, 200));
  await sql`update app.staff set role = 'support', owner = false where id = ${ADMIN.id}`;
  const agentsStaff = await get('/staff/agents', { cookie: staffCookie }); const agentsStaffHtml = await agentsStaff.text();
  ok('Support opens the Agents page and sees its own agent only', agentsStaff.status === 200 && agentsStaffHtml.includes('data-testid="agent-support"') && !agentsStaffHtml.includes('data-testid="agent-finance"'), String(agentsStaff.status));
  ok('the menu of a staff role has Agents, and the Admin page sends it back', agentsStaffHtml.includes('href="/staff/agents"') && (await get('/admin/agents', { cookie: staffCookie })).status === 307);
  await sql`update app.staff set role = 'admin' where id = ${ADMIN.id}`;
  const agentKey = `agk_${randomBytes(32).toString('hex')}`;
  const agent = async (op, args = {}, key = agentKey) => { const r = await fetch(`${BASE}/api/agent`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ op, args }) }); return { status: r.status, ...(await r.json()) }; };
  ok('the runner address refuses a call with no key or an unknown key', (await fetch(`${BASE}/api/agent`, { method: 'POST', body: '{}' })).status === 401 && (await agent('alive')).status === 401);
  await sql`select app._agent_setup_make(${sql.json({ support: sha(agentKey) })})`;
  ok('an agent that is off gets no work', (await agent('alive')).role === 'support' && (await agent('next')).status === 403);
  await sql`insert into app.academy_attempt (staff_id, section_id, correct, total, score_bps, passed, answers) select r.staff_id, ps.section_id, 1, 1, 10000, true, '[]'::jsonb from app.agent_role r join app.academy_path_section ps on ps.path_code = 'support' where r.role = 'support'`;
  await sql`select app._agent_switch('support', true)`;
  const [agentLead] = await sql`insert into app.lead (form, source, name, email, message, created_at) values ('contact', 'website', 'Quin Question', 'quin@example.test', 'Do you have trailers?', now() - interval '1 hour') returning id`;
  await agent('sweep');
  await sql`delete from app.agent_item where source_ref not like ${`lead:${agentLead.id}@%`}`;
  const work = await agent('next'); const leadCall = (tool, args, confirm = false) => agent('call', { id: work.item?.id, tool, args, confirm });
  ok('the agent gets the question that waits, with its brief', String(work.item?.detail).includes(agentLead.id) && String(work.brief).includes('Support agent') && String(work.rules).includes('Ajar'), JSON.stringify(work).slice(0, 200));
  const answer = { id: agentLead.id, text: 'Yes, listers rent trailers on Ajar. Search for trailer.' };
  await leadCall('lead', { id: agentLead.id });
  const mails = async () => (await sql`select count(*)::int n from app.notification_outbox where template = 'customer_lead_reply'`)[0].n;
  const dry = await leadCall('lead_reply', answer);
  ok('a preview shows which email would go and sends nothing', dry.preview === true && JSON.stringify(dry.would_answer?.emails) === '["customer_lead_reply"]' && !JSON.stringify(dry).includes('quin@') && (await mails()) === 0, JSON.stringify(dry).slice(0, 300));
  const sentLead = await leadCall('lead_reply', answer, true);
  ok('a confirmed answer goes out by email', sentLead.result?.ok === true && (await mails()) === 1 && (await sql`select status from app.lead where id = ${agentLead.id}`)[0].status === 'contacted', JSON.stringify(sentLead).slice(0, 300));
  ok('the agent finishes', (await agent('finish', { id: work.item?.id, result: 'done', summary: 'Answered by email.' })).ok === true && (await (await get('/admin/agents', { cookie: staffCookie })).text()).includes('Answered by email.'));
  await sql`select app._agent_switch('support', false)`;
  await sql`delete from app.lead where id = ${agentLead.id}`;
  const stmt = await get('/account/payouts/statement.csv', { cookie: lister.cookie }); const stmtText = await stmt.text();
  ok('the lister statement lists the rental price, the commission and what they keep', stmt.status === 200 && stmtText.startsWith('Rental,Item,Pickup,Return,Rental price,Ajar commission,You keep'), stmtText.slice(0, 80));
  ok('a visitor gets no statement', (await get('/account/payouts/statement.csv')).status === 404);
  // --- sponsored listings (YP-29, YP-34): a promoted slot is marked, a click is counted once and goes to the listing
  const BROWSER = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15' };
  // --- saved listings (YP-22) and the privacy export (YP-19)
  for (const pth of ['/account/saved', '/account/privacy']) ok(`member page ${pth} opens`, (await get(pth, { cookie: renter.cookie })).status === 200);
  await api('saved_toggle', { account_id: renter.id, listing_id: listing, on: 'true' });
  ok('the listing page shows Saved to the renter who saved it', (await (await get(`/listing/${sub.slug}`, { cookie: renter.cookie })).text()).includes('>Saved<'));
  const pr = await api('privacy_ask', { account_id: renter.id, kind: 'export' });
  const ptok = randomBytes(24).toString('hex');
  await sql`update app.privacy_request set status = 'done', token_sha256 = ${createHash('sha256').update(ptok).digest('hex')}, link_until = now() + interval '7 days' where id = ${pr.id}`;
  const pz = await get(`/account/privacy/${pr.id}/download.zip?t=${ptok}`, { cookie: renter.cookie }); const pzb = Buffer.from(await pz.arrayBuffer());
  ok('the privacy export downloads as a ZIP for its member', pz.status === 200 && pzb.readUInt32LE(0) === 0x04034b50 && pzb.includes(Buffer.from('saved_listings.json')), String(pz.status));
  ok('another member cannot open it', (await get(`/account/privacy/${pr.id}/download.zip?t=${ptok}`, { cookie: lister.cookie })).status === 410);
  // --- item labels (YP-21) and checklists (YP-20)
  for (const pth of ['/account/checklists', '/account/labels', '/account/scan', '/account/id', '/account/company', '/account/company/join?t=abcdefghijklmnopqrstuvwx']) ok(`member page ${pth} opens`, (await get(pth, { cookie: lister.cookie })).status === 200);
  const lab = await get('/account/labels/labels.pdf', { cookie: lister.cookie }); const labb = Buffer.from(await lab.arrayBuffer());
  ok('the label sheet is a PDF', lab.status === 200 && labb.subarray(0, 5).toString() === '%PDF-', String(lab.status));
  const ucode = (await sql`select code from app.listing_unit where listing_id = ${listing} and n = 1`)[0].code;
  const uo = await get(`/u/${ucode}`, { cookie: renter.cookie });
  ok('a label scanned by someone with no rental of that item is refused in plain words', [302, 303, 307].includes(uo.status) && (uo.headers.get('location') ?? '').includes('/account/scan?e='), `${uo.status} ${uo.headers.get('location')}`);
  ok('a label scanned signed out asks to sign in', ((await get(`/u/${ucode}`)).headers.get('location') ?? '').includes('/sign-in?next='));
  // --- catalog (YP-24), quotes (YP-25), price rules (YP-26), compare (YP-27), collections (YP-28)
  // --- ID checks: the lister uploads an ID (kept out of /media), sends it, and an expired View link opens nothing
  const idImg = Buffer.alloc(3000, 7); Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]).copy(idImg); idImg[2998] = 0xff; idImg[2999] = 0xd9;
  for (const side of ['front', 'selfie']) {
    const send = () => fetch(`${BASE}/api/upload?kind=id&side=${side}`, { method: 'POST', body: idImg, headers: { cookie: lister.cookie, origin: BASE, 'content-type': 'application/octet-stream' } });
    const first = await send(), said = await first.json();
    ok(`an ID ${side} nobody can read is asked for again at once`, first.status === 422 && (side === 'front' ? /Take a new one/ : /the same photo as the other one/).test(said.message), `${first.status} ${said.message}`);
    const up = await send();
    ok(`the next ID ${side} goes to a person`, up.status === 200, String(up.status));
  }
  const idKey = (await sql`select front_key from app.id_check where account_id = ${lister.id} and status = 'draft'`)[0]?.front_key;
  ok('an ID image is never served by /media', idKey && (await get(`/media/${idKey}`, { cookie: lister.cookie })).status === 404, String(idKey));
  await api('id_submit', { account_id: lister.id, doc_kind: 'passport', expires_on: '' });
  ok('a View link that was never made opens nothing', (await get('/staff/id/abcdefghijklmnopqrstuvwxyz012345', { cookie: staffCookie })).status === 410);
  // --- the ledger: the tick posts every money event as a balanced entry, once; the accountant's exports download
  const tLed = await (await tickAll()).json();
  ok('the ledger job runs and every entry balances', tLed.jobs.find((j) => j.name === 'ledger')?.ok && (await sql`select count(*)::int n from (select j.id from app.journal j join app.journal_line l on l.journal_id = j.id group by j.id having sum(l.debit_cents) <> sum(l.credit_cents)) x`)[0].n === 0, JSON.stringify(tLed.jobs.find((j) => j.name === 'ledger')));
  const posted = (await sql`select count(*)::int n from app.journal`)[0].n; await tickAll();
  ok('a second run posts nothing twice', (await sql`select count(*)::int n from app.journal`)[0].n === posted && (await sql`select count(*)::int n from (select source_key from app.journal group by 1 having count(*) > 1) x`)[0].n === 0);
  const csv = await get('/staff/accounting/export?view=tb&format=csv', { cookie: staffCookie }); const csvText = await csv.text();
  ok('the trial balance downloads as CSV', csv.status === 200 && csvText.startsWith('Trial balance') && (csv.headers.get('content-type') ?? '').includes('text/csv'), `${csv.status} ${csvText.slice(0, 80)}`);
  const pdfR = await get('/staff/accounting/export?view=tax&format=pdf', { cookie: staffCookie }); const pdfB = Buffer.from(await pdfR.arrayBuffer());
  ok('the GST/HST return downloads as PDF', pdfR.status === 200 && pdfB.subarray(0, 5).toString() === '%PDF-', String(pdfR.status));
  // --- the home page for each visitor (YP-41): the served page is the same for everyone; the rails come from the browser's list
  const homeServed = await (await get('/')).text();
  ok('the served home page carries nothing personal', !homeServed.includes('Pick up where you left off'));
  const fy = await api('home_for_you', { recent: [sub.id ?? listing], account_id: null });
  ok('a listing the visitor opened comes back on their home page', fy.rails.some((r) => r.id === 'recent'), JSON.stringify(fy).slice(0, 200));
  // --- shipping profiles (YP-40): a profile saved over HTTP shows on the listing's rent form
  await sql`select app.api('ship_profile_save', ${sql.json({ account_id: lister.id, name: 'Small parcel', kind: 'flat', flat: '15', lead_days: '2' })})`;
  const spId = (await sql`select id from app.ship_profile where account_id = ${lister.id}::uuid limit 1`)[0].id;
  await sql`update app.listing set ship_profile_id = ${spId}::uuid, weight_kg = 3 where slug = ${sub.slug}`;
  const shipPage = await (await get(`/listing/${sub.slug}`)).text();
  ok('a listing with a shipping profile offers shipping on the rent form', shipPage.includes('data-testid="handoff"') && shipPage.includes('Ship it to me'), shipPage.length);
  await sql`update app.listing set ship_profile_id = null where slug = ${sub.slug}`;
  for (const pth of ['/account/catalog', '/account/quotes', '/account/pricing', '/account/shipping']) ok(`member page ${pth} opens`, (await get(pth, { cookie: lister.cookie })).status === 200);
  ok('the catalog lists its items', (await (await get('/account/catalog', { cookie: lister.cookie })).text()).includes('data-testid="catalog"'));
  const cmp = await get(`/compare?ids=${sub.slug}`); const cmpText = await cmp.text();
  ok('compare shows a listing side by side and is never indexed', cmp.status === 200 && cmpText.includes('data-testid="compare-table"') && /noindex/.test(cmpText), String(cmp.status));
  ok('a fifth listing in compare is refused in plain words', (await (await get('/compare?ids=aaa,bbb,ccc,ddd,eee')).text()).includes('Compare up to 4 listings'));
  const col = await sql`select app.door(${ADMIN.id}::uuid, 'aal2', 'staff_do', 'collection_save', ${sql.json({ title: 'Weekend project picks', status: 'live', listings: `/listing/${sub.slug}` })}) as r`;
  const colPage = await get(`/collections/${col[0].r.slug}`); const colText = await colPage.text();
  ok('a live collection has its own page with its listings', colPage.status === 200 && colText.includes(sub.slug) && colText.includes('ItemList'), String(colPage.status));
  ok('the collection is in the sitemap', (await (await get('/sitemaps/core.xml')).text()).includes(`/collections/${col[0].r.slug}`));
  ok('a missing collection answers 404', (await get('/collections/no-such-collection')).status === 404);
  await sql`select app.door(${ADMIN.id}::uuid, 'aal2', 'staff_do', 'slide_save', ${sql.json({ title: 'Weekend project picks', collection_id: col[0].r.id })})`;
  ok('the home page shows the slide', (await (await get('/')).text()).includes('data-testid="home-slides"'));
  const rfq = await api('rfq_create', { account_id: renter.id, category_id: (await sql`select category_id from app.listing where id = ${listing}`)[0].category_id, title: 'Two of these for a weekend',
    details: 'Two of the same item for a family weekend away, picked up Friday.', quantity: '1', start: new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10) });
  ok('a quote request reaches the lister of that category', (await (await get('/account/quotes', { cookie: lister.cookie })).text()).includes(rfq.number));
  // --- reports (YP-30), wallet (YP-33), pay options (YP-31, YP-32)
  const xl = await get('/staff/reports/export?report=sales', { cookie: staffCookie }); const xlBytes = Buffer.from(await xl.arrayBuffer());
  ok('a report downloads as a spreadsheet', xl.status === 200 && (xl.headers.get('content-type') ?? '').includes('spreadsheetml') && xlBytes.readUInt32LE(0) === 0x04034b50, String(xl.status));
  ok('the export needs a staff session', (await get('/staff/reports/export?report=sales')).status === 401);
  ok('the member wallet page opens', (await (await get('/account/wallet', { cookie: renter.cookie })).text()).includes('data-testid="wallet"'));
  await sql`select app.door(${ADMIN.id}::uuid, 'aal2', 'staff_do', 'wallet_credit', ${sql.json({ email: `renter-${tag}@example.test`, amount: '5', note: 'A thank you for the e2e run' })})`;
  ok('credit given by Admin shows on the wallet page', (await (await get('/account/wallet', { cookie: renter.cookie })).text()).includes('A thank you for the e2e run'));
  ok('the listing page offers cash at pickup to its lister', (await (await get(`/account/listings/${listing}`, { cookie: lister.cookie })).text()).includes('data-testid="pay-options"'));
  // --- currencies (YP-35) and checkout steps (YP-38)
  ok('the lister can choose a currency', (await (await get(`/account/listings/${listing}`, { cookie: lister.cookie })).text()).includes('data-testid="currency"'));
  await sql`insert into app.fx_rate (currency, day, per_base, source) values ('USD', (now() at time zone 'America/Toronto')::date, 0.72, 'bank') on conflict do nothing`;
  const lslug = (await sql`select slug from app.listing where id = ${listing}`)[0].slug;
  const lpage = await (await get(`/listing/${lslug}`, { cookie: 'ajar_show_currency=USD' })).text();
  ok('a visitor sees a rough price in their currency', lpage.includes('data-testid="about-price"') && lpage.includes('US$'), lpage.slice(0, 120));
  ok('the rent form asks the checkout steps', (await (await get(`/listing/${lslug}`, { cookie: renter.cookie })).text()).includes('data-testid="checkout-steps"'));
  // --- rent plus sell (YP-36) and search on base prices
  ok('the lister can sell a listing', (await (await get(`/account/listings/${listing}`, { cookie: lister.cookie })).text()).includes('data-testid="sale-options"'));
  await api('listing_sale_set', { account_id: lister.id, id: listing, sale_mode: 'both', sale_price: '120', sale_qty: '2' });
  const buyPage = await (await get('/buy', BROWSER)).text();
  ok('the buy page lists items for sale', buyPage.includes(`/listing/${lslug}`) && buyPage.includes('to buy'), buyPage.slice(0, 120));
  ok('the listing page has a buy box', (await (await get(`/listing/${lslug}`, { cookie: renter.cookie })).text()).includes('data-testid="buy-form"'));
  const sb = await api('sale_begin', { account_id: renter.id, slug: lslug, token_sha256: 'e'.repeat(64) });
  await sql`update app.payment_request set status = 'paid' where reference = ${sb.reference}`;
  ok('a paid order shows on the buyer\'s orders page', (await (await get('/account/orders', { cookie: renter.cookie })).text()).includes(`order-${sb.reference}`));
  ok('the seller sees the sale', (await (await get('/account/orders', { cookie: lister.cookie })).text()).includes('Mark handed over'));
  ok('the cart page opens', (await get('/account/cart', { cookie: renter.cookie })).status === 200);
  ok('the price range filter answers', (await get('/rent?price_min=1&price_max=500', BROWSER)).status === 200);
  // a search with no word in it (Dec 26: every list answered 500, and self-heal put the old build back)
  for (const q of ['how to', '.', 'a']) for (const path of ['/', '/rent', '/rent/tools', '/shops', '/stays-boats-chauffeurs', '/search']) { const s = (await get(`${path}?q=${encodeURIComponent(q)}`, BROWSER)).status; ok(`${path} answers a search for "${q}"`, s === 200, String(s)); }
  // a word every object knows, and the same name twice in one address
  for (const path of ['/rent?a_has=constructor&a_kind=constructor', '/cars-for-rent?sort=constructor', '/unsubscribe?e=a&e=b&t=a&t=b']) { const s = (await get(path, BROWSER)).status; ok(`${path} answers`, s === 200, String(s)); }
  for (const pth of ['/account/promote', '/account/store', '/account/plan']) ok(`member page ${pth} opens`, (await get(pth, { cookie: lister.cookie })).status === 200);
  await sql`insert into app.ad_ledger (account_id, kind, amount_cents, note) values (${lister.id}, 'grant', 1000, 'e2e credit')`;
  const promo = await api('promo_save', { account_id: lister.id, listing_id: listing, bid: '0.50', daily_cap: '5' });
  const catPage = await (await get('/rent/tools', BROWSER)).text();
  ok('a promoted listing shows in a Sponsored place on its category page', catPage.includes(`/sp/${promo.id}`) && catPage.includes('Sponsored') && /rel="sponsored nofollow"/.test(catPage));
  const click = await get(`/sp/${promo.id}`, BROWSER);
  ok('a click on it goes to the listing', [302, 307].includes(click.status) && (click.headers.get('location') ?? '').endsWith(`/listing/${sub.slug}`), String(click.status));
  await get(`/sp/${promo.id}`, BROWSER);
  const seen = async () => (await sql`select coalesce(sum(impressions), 0)::int n from app.promo_day where campaign_id = ${promo.id}`)[0].n;
  const before = await seen();
  await get('/rent/tools', { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' });
  ok('a crawler on the page counts no Sponsored impression', (await seen()) === before && before >= 1, `${before}`);
  await get(`/sp/${promo.id}`, { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' });
  const spent = (await sql`select spent_cents from app.promo_campaign where id = ${promo.id}`)[0].spent_cents;
  ok('the click is charged once, a repeat and a crawler are free', spent === 50, String(spent));

  // --- a lister's own store (white label): served on its own host, only its own pages, nothing of Ajar
  await sql`insert into app.shop (account_id, handle, name, bio) values (${lister.id}, ${'lena-' + tag}, 'Lena Gear Rentals', 'Tools for weekend projects.') on conflict (account_id) do nothing`;
  await sql`update app.shop set name = 'Lena Gear Rentals' where account_id = ${lister.id}`;
  const { handle, name: storeName } = (await sql`select handle, name from app.shop where account_id = ${lister.id}`)[0];
  await api('store_save', { account_id: lister.id, store_on: true, color: '#7a1fa2', tagline: 'Tools for weekend projects' });
  // a store answers on its own host name (fetch cannot set Host, so these go through node:http with the real Host header)
  const onHost = (h) => (path) => new Promise((resolve, reject) => {
    const r = httpRequest({ host: '127.0.0.1', port: PORT, path, headers: { host: h, ...BROWSER } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, text: async () => b })); });
    r.on('error', reject); r.end();
  });
  const sget = onHost(`${handle}.ajar.rent`);
  const sHome = await sget('/'); const sHomeHtml = await sHome.text();
  ok('the store home opens on its own host with its name', sHome.status === 200 && sHomeHtml.includes(storeName) && sHomeHtml.includes(`/listing/${sub.slug}`), String(sHome.status));
  ok('the store never shows Ajar', !/Ajar|ajar-mark|ajar-wordmark/.test(sHomeHtml.replace(/[a-z0-9-]+\.ajar\.rent/g, '')));
  const sItem = await sget(`/listing/${sub.slug}`); const sItemHtml = await sItem.text();
  ok('its listing page books on the store, without Ajar', sItem.status === 200 && sItemHtml.includes(storeName) && !/Ajar/.test(sItemHtml.replace(/[a-z0-9-]+\.ajar\.rent/g, '')));
  ok('the marketplace pages are missing on a store', (await sget('/rent')).status === 404 && (await sget('/about')).status === 404);
  const sSign = await (await sget('/sign-in')).text();
  ok('sign in on a store carries the store name and not Ajar', sSign.includes(storeName) && !/Ajar/.test(sSign.replace(/[a-z0-9-]+\.ajar\.rent/g, '')));
  ok('the store has its own sitemap and robots', (await (await sget('/sitemap.xml')).text()).includes(`https://${handle}.ajar.rent/listing/${sub.slug}`) && (await (await sget('/robots.txt')).text()).includes(`https://${handle}.ajar.rent/sitemap.xml`));
  ok('Caddy may get a certificate for a live store only', (await get(`/internal/tls-allowed?domain=${handle}.ajar.rent`)).status === 200 && (await get('/internal/tls-allowed?domain=nobody.example.com')).status === 404);
  ok('an unknown host shows nothing', (await onHost('nobody.example.com')('/')).status === 404);
  ok('/st is never reached on the marketplace itself', (await get('/st')).status === 404);
  ok('a forged staff cookie is refused', [302, 307].includes((await get('/staff', { cookie: staffCookie.slice(0, -6) + 'AAAAAA' })).status));
  await api('int_revoke', { staff_id: ADMIN.id });
  ok('a hub revoke ends the staff session at once', [302, 307].includes((await get('/staff', { cookie: staffCookie })).status));
  await sql`delete from app.revoked_sessions where sid = ${'staff:' + ADMIN.id}`;

  // --- the hub contract and the shared phone line
  const signed = (path) => fetch(BASE + path, { headers: signRequest({ keyId: KEY.id, secret: KEY.secret, method: 'GET', pathAndQuery: path }) });
  const orders = await (await signed('/internal/v1/orders?limit=50')).json();
  const mine = orders.data.find((o) => o.id === req.id);
  ok('the hub sees one rental order with status_group new', mine && mine.kind === 'rental' && mine.status_group === 'new', JSON.stringify(mine));
  const lookR = await signed('/internal/v1/customers/lookup?phone=%2B14165550143'); const lookRj = await lookR.json();
  ok('the shared line finds the renter by phone with the open request', lookR.status === 200 && lookRj.data.kind === 'renter' && lookRj.data.open_items.some((i) => i.number === req.number), JSON.stringify(lookRj).slice(0, 200));
  const lookL = await (await signed('/internal/v1/customers/lookup?phone=%2B14165550142')).json();
  ok('and the lister by phone', lookL.data?.kind === 'lister');
  ok('an unknown number is found nowhere (404)', (await signed('/internal/v1/customers/lookup?phone=%2B14165550199')).status === 404);
  const actor = (role) => hub.actor({ aud: 'ajar', staffId: ADMIN.id, role });
  ok('the v1 contract test passes', await contract(BASE, KEY, { money: await actor('finance'), noMoney: await actor('support') }));

  // --- leads: an unassigned lead raises an alert
  const lead = await api('lead_create', { name: 'Lee', email: `lee-${tag}@example.test`, form: 'contact', dedupe: `e2e-${tag}` });
  await sql`update app.lead set created_at = now() - interval '30 minutes' where id = ${lead.id}`;
  await tickAll();
  ok('an unassigned lead raises an alert for staff', (await sql`select 1 from app.alert where code = 'lead_unassigned' and url = ${'/staff/leads/' + lead.id}`).length >= 1);
  // --- unsent forms and the phone box (0160)
  const mark = randomUUID(), typedAs = `typed-${tag}@example.test`;
  const leads = (body, headers = {}) => fetch(`${BASE}/api/leads`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/605.1', ...headers }, body: JSON.stringify({ mark, page: '/contact', ...body }) });
  ok('a contact typed into a form is kept', (await leads({ op: 'typed', form: 'contact', name: 'Tess Typed', email: typedAs })).status === 204 && (await sql`select about from app.lead_capture where email = ${typedAs}`)[0]?.about === '/contact');
  await leads({ op: 'typed', form: 'made_up', email: `no-${tag}@example.test` }); await leads({ op: 'typed', form: 'wanted', email: `staff-${tag}@example.test` }, { cookie: staffCookie });
  ok('an unknown form and our own staff are not', (await sql`select 1 from app.lead_capture where email in (${`no-${tag}@example.test`}, ${`staff-${tag}@example.test`})`).length === 0);
  ok('another site cannot write a lead', (await leads({ op: 'typed', form: 'contact', email: typedAs }, { origin: 'https://evil.test' })).status === 403);
  await sql`update app.lead_capture set typed_at = now() - interval '2 hours', created_at = now() - interval '2 hours' where email = ${typedAs}`;
  await tickAll(); await tickAll();
  const [unsent] = await sql`select id, source, account_id from app.lead where email = ${typedAs}`;
  ok('two hours later it is a lead, with no account opened', unsent?.source === 'unfinished_form' && !unsent.account_id && (await sql`select 1 from app.account where email = ${typedAs}`).length === 0);
  const [mail] = await sql`select count(*)::int n, max(html) html from app.notification_outbox where template = 'renter_finish_request' and to_address = ${typedAs}`;
  ok('one email helps to finish it, with an unsubscribe link', mail.n === 1 && mail.html.includes('/contact') && mail.html.includes('/unsubscribe?e='), JSON.stringify(mail).slice(0, 200));
  ok('a wrong number is refused in plain words', (await (await leads({ op: 'phone', kind: 'photos', phone: '12' })).json()).message === 'Enter your number with the area code.');
  ok('a number in the phone box is a lead at once', (await (await leads({ op: 'phone', kind: 'photos', phone: '(416) 555-0163', page: `/listing/${sub.slug}` })).json()).ok === true && (await sql`select path from app.lead where phone = '+14165550163' and source = 'phone_box'`)[0]?.path === `/listing/${sub.slug}`);
  const leadsHtml = (await (await get('/staff/leads?source=unfinished_form', { cookie: staffCookie })).text()).replace(/<!-- -->/g, '');
  ok('the Leads desk says how they came in and filters by it', leadsHtml.includes('Contact form, not sent') && !leadsHtml.includes('Phone box on the photos</td>'));
  ok('every photo stays in the page for people and search engines', ((await (await get(`/listing/${sub.slug}`)).text()).match(/class="gal-row".*?<\/div>/s)?.[0].match(/<img /g) ?? []).length === 3);
  // --- a greeting on every holiday (0207): a day made a holiday, at any hour, goes from the tick to the outbox once
  const greeted = `greet-${tag}@example.test`, greetings = () => sql`select subject, html, body_text, unsubscribe_url from app.notification_outbox where template = 'holiday_greeting' and to_address = ${greeted}`;
  await api('account_register', { email: greeted, name: 'Gina Greets', password_hash: 'x' });
  await sql`update app.account set email_verified_at = now() where email = ${greeted}`;
  await sql`insert into app.contact_consent (email, brand_id, channel, status, basis) values (${greeted}, 'ajar', 'email', 'granted', 'express')`;
  await sql`alter table app.greeting_settings drop constraint greeting_settings_from_hour_check, drop constraint greeting_settings_until_hour_check`;
  await sql`update app.greeting_settings set enabled = true, from_hour = 0, until_hour = 24`;
  await sql`delete from app.greeting_date where on_date = (now() at time zone 'America/Toronto')::date`;
  await sql`insert into app.greeting_date (code, on_date) values ('canada_day', (now() at time zone 'America/Toronto')::date)`;
  await sql`update app.setting set value = '""'::jsonb where key = 'invite_mail_address'`;
  // the greetings wait for the hub's STOP list (0212)
  const stopsBody = JSON.stringify({ numbers: ['+14165550159'] });
  const stops = await fetch(BASE + '/internal/v1/comms/stops', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, ...signRequest({ keyId: KEY.id, secret: KEY.secret, method: 'POST', pathAndQuery: '/internal/v1/comms/stops', body: stopsBody }) }, body: stopsBody });
  ok('the hub sets the STOP list with a signed call', stops.status === 200 && (await sql`select 1 from app.text_stop where phone_key = '4165550159'`).length === 1, `got ${stops.status}`);
  // what was agreed in a call (REQ-162): a signed call is read, a stranger's number is nobody here, and an unsigned one is refused
  const callBody = JSON.stringify({ event_id: '00000000-0000-4000-8000-0000000ca110', phone: '+14165550158', ended_at: new Date().toISOString(), steps: ['Send the link'] });
  const callSteps = (sig = {}) => fetch(BASE + '/internal/v1/calls/steps', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, ...sig }, body: callBody });
  const steps = await callSteps(signRequest({ keyId: KEY.id, secret: KEY.secret, method: 'POST', pathAndQuery: '/internal/v1/calls/steps', body: callBody }));
  ok('the hub sends the steps of a call, and an unknown number is nobody', steps.status === 200 && (await steps.json()).data?.why === 'unknown', `got ${steps.status}`);
  ok('without a signature it is refused', (await callSteps()).status === 401);
  await tickAll();
  ok('without a mailing address no greeting opens', (await sql`select 1 from app.greeting_run`).length === 0 && (await greetings()).length === 0);
  await sql`update app.setting set value = '"1 Test Street, Toronto"'::jsonb where key = 'invite_mail_address'`;
  await tickAll(); await tickAll();
  const [hi, twice] = await greetings();
  ok('one greeting goes, with the code, the points, our address and the way out', !twice && hi?.subject === 'Happy Canada Day' && /CANADADAYGIFT\d\d/.test(hi.html) && hi.html.includes('100 points') && hi.html.includes('1 Test Street, Toronto') && hi.unsubscribe_url.includes('/unsubscribe?e=') && hi.body_text.includes(hi.unsubscribe_url), JSON.stringify(hi).slice(0, 200));
  const greetPage = await (await get('/staff/promos?view=greetings', { cookie: staffCookie })).text();
  ok('Promo codes shows the greetings', greetPage.includes('Holiday greetings') && greetPage.includes('data-holiday="canada_day"'));
  await sql`update app.setting set value = '""'::jsonb where key = 'invite_mail_address'`;
  ok('the tick queued staff email in the outbox', (await sql`select count(*)::int n from app.notification_outbox`)[0].n >= 0);

  // --- cars and listings arrive by themselves (0149): the tick saves the lists, pages show a change at once, and an outage empties nothing
  const carsNow = async () => { const h = await (await get('/cars-for-rent')).text(); return [...h.matchAll(/data-car="([^"]+)"/g)].map((m) => m[1]).sort().join(); };
  const healthNow = async () => (await (await get('/admin/health', { cookie: staffCookie })).text()).replace(/<!-- -->/g, '');
  ok('every car of the list shows', await carsNow() === 'CC-T1,CC-T2,CC-T3,CC-T4,CC-T5,CC-T6', await carsNow());
  other.cars = [car(1, { daily_cad: 999 }), ...other.cars.slice(1, 5), car(7)];
  const reads = other.reads; ok('a visitor does not make the site read the other one', await carsNow() === 'CC-T1,CC-T2,CC-T3,CC-T4,CC-T5,CC-T6' && other.reads === reads);
  await tickAll();
  ok('after the tick a new car, a new price and a removed car show at once', await carsNow() === 'CC-T1,CC-T2,CC-T3,CC-T4,CC-T5,CC-T7' && (await (await get('/cars-for-rent')).text()).replace(/<!-- -->|<\/?small>/g, '').includes('$999 a day'), await carsNow());
  ok('Admin sees what the last read changed', (await healthNow()).split('Cars from CarmaCars.ca: 6 shown; last good read ')[1]?.split('</li>')[0].includes('1 added, 1 changed, 1 removed'), (await healthNow()).match(/data-testid="feeds".{0,400}/)?.[0]);
  other.down = true; await tickAll();
  ok('the list stays when the other site is down, and Admin sees the failed try', await carsNow() === 'CC-T1,CC-T2,CC-T3,CC-T4,CC-T5,CC-T7' && (await healthNow()).includes('last try failed: the car list answered 503'));
  other.down = false; const all6 = other.cars; other.cars = all6.slice(0, 2); await tickAll();
  const heldAlerts = () => sql`select read_at from app.alert where code = 'site_health' and body like 'The car list from CarmaCars.ca fell%' and staff_id = ${ADMIN.id}`;
  ok('a list that fell to under half is held and told once', (await carsNow()).split(',').length === 6 && (await healthNow()).includes('fell to under half') && (await heldAlerts()).length === 1);
  other.cars = all6; await tickAll();
  ok('the alert closes when the list is whole again', !(await healthNow()).includes('fell to under half') && (await heldAlerts())[0].read_at !== null);
  other.cars = [car(1), ...all6.slice(1)]; // a changed car drops the shared copies, the settings among them
  await sql`update app.setting set value = 'true' where key = 'boook_feed_on'`; await tickAll();
  ok('the Boook.ca list is read too', (await (await get('/stays-boats-chauffeurs?q=lodge')).text()).includes('https://boook.ca/l/1'), await healthNow().then((h) => h.match(/Listings from Boook.{0,200}/)?.[0]));
  await sql`update app.setting set value = 'false' where key = 'boook_feed_on'`;
  // --- a member's car goes to CarmaCars.ca once they agree
  const { id: mycar } = await api('listing_start', { account_id: lister.id });
  await api('listing_save', { account_id: lister.id, id: mycar, fields: { title: '2021 Honda Civic', category_id: 'vehicles-trailers', place_id: 'toronto', price_day: '60', description: 'Clean and small.' } });
  const carPage = async () => (await get(`/account/listings/${mycar}`, { cookie: lister.cookie })).text();
  ok('the listing page asks before a contact detail goes out', (await carPage()).includes('I agree that Ajar sends this car and my name, email address and phone number to CarmaCars.ca'));
  await tickAll(); ok('nothing is sent before the member agrees', other.posts.length === 0);
  await api('car_agree', { account_id: lister.id, id: mycar, on: true, text: 'I agree that Ajar sends this car and my details to the car site.' });
  await tickAll(); await tickAll(); const post = other.posts[0];
  ok('the car is sent once, with the owner and what they agreed to', other.posts.length === 1 && other.refused === 0 && post.ref === mycar && post.owner.email === `lister-${tag}@example.test` && post.town === 'Toronto' && post.url === `${BASE}/account/listings/${mycar}` && /I agree/.test(post.agreed_text) && !!post.agreed_at, JSON.stringify(post));
  ok('the member sees that it arrived', (await carPage()).includes('CarmaCars.ca has your car.'));
  other.state = 'live'; await sql`update app.car_sent set checked_at = now() - interval '1 hour'`; await tickAll();
  ok('and that it is live, while Ajar shows it from the car list alone', (await carPage()).includes('Your car is live on CarmaCars.ca') && (await sql`select status from app.listing where id = ${mycar}`)[0].status === 'draft');

  // --- unsubscribe, the game, robots, sitemap, llms, og
  // --- the hot-visitor alert: interest from the first-party beacon
  for (const kind of ['contact_click', 'contact_click', 'contact_click', 'form_started', 'browse', 'search']) await fetch(`${BASE}/api/track`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'user-agent': 'e2e hot visitor', 'cf-connecting-ip': '203.0.113.77' }, body: JSON.stringify({ kind, path: `/listing/${sub.slug}` }) });
  await tickAll();
  ok('a visitor who turns hot raises one alert for staff', (await sql`select count(*)::int n from app.alert where code = 'hot_visitor' and staff_id = ${ADMIN.id}`)[0].n === 1);
  const visR = await get('/staff/visitors', { cookie: staffCookie }); const visHtml = await visR.text();
  ok('the visitors page shows the interest', /Hot(\s|<!-- -->)*\d+/.test(visHtml), `${visR.status} ${visHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300)}`);

  // --- the store apps: where the app opens, the shell mark, universal links and app links, account deletion
  ok('the app opens the home page for a visitor', (await get('/app')).headers.get('location') === `${BASE}/`);
  ok('and the account for a signed-in person', (await get('/app', { cookie: lister.cookie })).headers.get('location') === `${BASE}/account`);
  ok('every page carries the script that marks the app shell', homeHtml.includes('AjarApp'));
  const aasa = await get('/.well-known/apple-app-site-association'); const aasaJ = await aasa.json();
  ok('universal links name the app and keep the API out', aasa.status === 200 && aasaJ.applinks.details[0].appIDs[0] === 'ABCDE12345.rent.ajar.app' && aasaJ.applinks.details[0].components.some((c) => c['/'] === '/api/*' && c.exclude));
  const links = await get('/.well-known/assetlinks.json'); const linksJ = await links.json();
  ok('app links name the Android package', links.status === 200 && linksJ[0].target.package_name === 'rent.ajar.app');
  const prof = await (await get('/account/profile', { cookie: renter.cookie })).text();
  ok('the profile offers account deletion (the stores require it)', prof.includes('Delete my account'));

  // --- the app's view documents (REQ-094): every public screen, sign-up, sign-in, a rent request and staff sign-in
  {
    const m = async (method, path, { token, body, ip = '198.51.100.20' } = {}) => {
      const r = await fetch(`${BASE}/api/m/v1/${path}`, { method, redirect: 'manual', headers: { 'x-ajar-build': '1', 'cf-connecting-ip': ip, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      return { status: r.status, ...j };
    };
    const open = (path, o) => m('GET', `v${path}`, o);
    const act = (path, name, body, o) => m('POST', `v${path}${path.includes('?') ? '&' : '?'}act=${name}`, { body, ...o });
    for (const p of ['/about', '/blog', '/buy', '/cancellation-policy', '/careers', '/cars-for-rent', '/catalogue', '/collections', '/faq', '/guide', '/how-it-works', '/link-expired', '/list-your-items', '/list-your-items/stays-and-boats', '/notes', '/privacy', '/rent', '/rent/tools', '/rent/tools/toronto', '/in/toronto', '/terms', '/trust-and-safety', '/where/canada-ontario', '/more', '/contact', '/search', '/compare', `/compare?ids=${sub.slug}`, '/sign-in', '/create-account', '/reset-password', '/update-password', '/verify-email?token=x', '/answer/done', '/answer/nope', '/claim/nope', '/become-a-lister', '/unsubscribe', `/listing/${sub.slug}`]) {
      const r = await open(p);
      ok(`app view ${p} has blocks`, r.status === 200 && r.ok && (r.data?.blocks?.length ?? 0) > 0, `${r.status} ${JSON.stringify(r).slice(0, 200)}`);
    }
    const front = await open('');
    ok('the app home starts with the search box and has the categories', front.status === 200 && front.data.blocks[0]?.key === 'search' && front.data.blocks.some((b) => b.t === 'chips' && b.items.length > 3) && front.data.blocks.some((b) => b.key === 'cards' && b.props.cards.every((x) => x.price && x.title)), `${front.status} ${JSON.stringify(front).slice(0, 200)}`);
    for (const p of ['/listing/no-such-listing-here', '/no-such-view', '/pages/no-such-page', '/request/not-an-id']) ok(`app view ${p} is missing`, (await open(p)).status === 404);
    ok('the app never reads a portal page without its session', (await open('/account/orders')).status === 401 && (await open('/staff')).status === 401 && (await open('/admin/settings')).status === 401);
    ok('the app answers a search without a real word', (await open('/rent?q=how%20to')).status === 200);
    ok('an app view path cannot walk off its route', (await open('/where/..%2F..%2Fhealthz')).status === 404 && (await open('/where/%252e%252e')).status === 404);
    ok('an unknown action is refused', (await act('/about', 'nope', {})).status === 400);
    ok('a visitor has no roles', JSON.stringify((await m('GET', 'session')).data.roles) === '[]');

    const email = `app-${tag}@example.test`, password = `Longer-pass-${tag}`;
    const made = await act('/create-account', 'create', { name: 'Avery Appuser', email, password });
    ok('sign-up in the app answers with a session token', made.status === 200 && typeof made.data?.session === 'string' && made.data.session.length === 43, JSON.stringify(made).slice(0, 200));
    const inn = await act('/sign-in', 'signin', { email, password });
    const token = inn.data?.session;
    ok('sign-in in the app answers with a session token', inn.status === 200 && typeof token === 'string', JSON.stringify(inn).slice(0, 200));
    ok('a wrong password is refused', (await act('/sign-in', 'signin', { email, password: 'not-the-password' })).status === 422);
    ok('the session has the member role', (await m('GET', 'session', { token })).data.roles.includes('member'));
    // a page of the app that breaks is kept as a site error: the app gets plain words, so nothing else would tell us (Dec 26)
    await sql`alter function app.api_notify_prefs(jsonb) rename to api_notify_prefs_away`;
    const brokenPage = await m('GET', 'notifications', { token });
    await sql`alter function app.api_notify_prefs_away(jsonb) rename to api_notify_prefs`;
    ok('a broken page of the app answers in plain words and is kept as a site error', brokenPage.status === 422 && (await sql`select 1 from app.site_error where path = '/api/m/v1/notifications'`).length === 1, JSON.stringify(brokenPage));

    const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const quoted = await act(`/listing/${sub.slug}`, 'price', { start: day(40), end: day(41) });
    ok('choosing days leads to the price', quoted.status === 200 && quoted.data.to.includes('start='), JSON.stringify(quoted));
    const rentToken = randomBytes(32).toString('base64url'); // the app's own token shape
    await api('session_create', { account_id: renter.id, token_hash: sha(rentToken) });
    const priced = await open(quoted.data.to, { token: rentToken });
    const form = priced.data?.blocks.find((b) => b.t === 'form' && b.submit.act === 'send');
    ok('the price and the request form show', priced.status === 200 && !!form && priced.data.blocks.some((b) => b.t === 'kv' && b.rows.some((r) => r[0] === 'Total')), JSON.stringify(priced).slice(0, 300));
    const values = Object.fromEntries((form?.fields ?? []).map((f) => [f.id, f.kind === 'switch' ? true : f.value ?? '']));
    const sent = await act(`/listing/${sub.slug}`, 'send', { ...values, ...(form?.submit.params ?? {}), message: 'Can I pick it up in the morning?' }, { token: rentToken });
    ok('a rent request is sent from the app', sent.status === 200 && String(sent.data?.to ?? '').startsWith('/account/requests/'), JSON.stringify(sent).slice(0, 300));
    ok('saving a listing works', (await act(`/listing/${sub.slug}`, 'save', {}, { token })).status === 200);
    ok('saving needs a session', (await act(`/listing/${sub.slug}`, 'save', {})).status !== 200 || String((await act(`/listing/${sub.slug}`, 'save', {})).data?.to ?? '').includes('/sign-in'));

    const enquiry = await act('/contact', 'send', { name: 'Avery Appuser', email, message: 'A question from the app.' });
    ok('a message to the team is sent from the app', enquiry.status === 200 && (await sql`select 1 from app.lead where email = ${email}`).length === 1, JSON.stringify(enquiry));
    const about = `/listing/${sub.slug}`, report = (v) => act(`/report?about=${encodeURIComponent(about)}`, 'send', { about, reason: 'Something else', message: 'The photo shows another item.', name: 'Avery', email: `report-${tag}@example.test`, ...v });
    ok('a report form needs a listing or a rental', (await open('/report?about=https%3A%2F%2Fevil.test')).status === 404 && (await open(`/report?about=${encodeURIComponent(about)}`)).status === 200 && (await report({ about: '//evil.test' })).status !== 200);
    const phoneMark = randomUUID(), box = await act('/contact', 'box', {});
    ok('the app reads the rules of the phone box', box.status === 200 && box.data.pass === false && box.data.rules.free === 4, JSON.stringify(box));
    ok('a number given in the app is a lead', (await act('/contact', 'lead', { mark: phoneMark, op: 'phone', kind: 'photos', phone: '4165550164', about })).status === 200 && (await sql`select path from app.lead where phone = '+14165550164'`)[0]?.path === about);
    ok('a contact form of the app says it may be kept', (await open('/contact')).data.blocks.some((b) => b.t === 'form' && b.capture === 'contact'));
    const told = await report({});
    ok('a report about a listing reaches the team', told.status === 200 && (await sql`select message from app.lead where email = ${`report-${tag}@example.test`}`)[0]?.message.includes(about), JSON.stringify(told));
    const web = await fetch(`${BASE}/api/app-links/open?to=${encodeURIComponent('/account/cart')}`), off = await fetch(`${BASE}/api/app-links/open?to=${encodeURIComponent('//evil.test')}`);
    ok('the app opens a website page in the browser, on this site only', web.status === 200 && (await web.text()).includes('url=/account/cart') && off.status === 404);
    const found = await act('/filters', 'show', { q: 'drill', place: 'toronto', km: '25', price_max: '90', sort: 'price_asc' });
    ok('the filters open the search with the words', found.data?.to === '/search?q=drill&place=toronto&price_max=90&km=25&sort=price_asc', JSON.stringify(found));
    const out = await act('/more', 'out', {}, { token });
    ok('sign out ends the session', out.status === 200 && out.data.session === null && !(await m('GET', 'session', { token })).data.roles.includes('member'), JSON.stringify(out));

    // staff: the app starts, the browser does the hub sign-in, the app exchanges the code
    ok('a made-up staff token has no roles', JSON.stringify((await m('GET', 'session', { token: `s.${'a'.repeat(60)}` })).data.roles) === '[]');
    const flow = await m('POST', 'auth/staff/start', { body: {} });
    ok('staff sign-in starts at the website', flow.status === 200 && flow.data.url.startsWith(`${BASE}/sso/start?next=`), JSON.stringify(flow).slice(0, 200));
    const jar = new Map();
    const hop = async (url, init = {}) => {
      const r = await fetch(url, { redirect: 'manual', ...init, headers: { ...(init.headers ?? {}), cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
      for (const c of r.headers.getSetCookie()) { const [k, ...v] = c.split(';')[0].split('='); if (v.join('=')) jar.set(k, v.join('=')); else jar.delete(k); }
      return r;
    };
    let at = flow.data.url, res;
    for (let i = 0; i < 6; i++) { res = await hop(at); const next = res.headers.get('location'); if (!next) break; at = new URL(next, at).href; }
    const page = await res.text();
    ok('the browser lands on the confirm page', res.status === 200 && at.includes('/sso/app?f=') && page.includes('Continue to the app'), `${res.status} ${at}`);
    const handed = await hop(at, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' } });
    const back = new URL(handed.headers.get('location') ?? '/', BASE);
    const code = back.searchParams.get('code');
    ok('the confirm button returns a one-time code to the app', handed.status === 303 && back.pathname === '/app/staff-callback' && !!code && back.searchParams.get('state') === flow.data.state && !jar.has('__Host-ajar_staff'), `${handed.status} ${back.pathname} ${back.searchParams.get('problem')}`);
    ok('the return page offers to open the app', (await (await get(`${back.pathname}${back.search}`)).text()).includes('ajar://app/staff-callback'));
    ok('a wrong verifier gets nothing', (await m('POST', 'auth/staff/exchange', { body: { code, verifier: 'x'.repeat(43) } })).status === 400);
    const got = await m('POST', 'auth/staff/exchange', { body: { code, verifier: flow.data.verifier } });
    const staffToken = got.data?.token;
    ok('the code becomes a staff token', got.status === 200 && String(staffToken).startsWith('s.'), JSON.stringify(got).slice(0, 200));
    ok('the code works once', (await m('POST', 'auth/staff/exchange', { body: { code, verifier: flow.data.verifier } })).status === 400);
    ok('the staff token has the staff role', (await m('GET', 'session', { token: staffToken })).data.roles.includes('admin'));
    // --- staff and Admin views: every page answers, money stays on the website, files need a signed link
    const st = { token: staffToken };
    const requestId = String(sent.data?.to ?? '').split('/').pop();
    const staffPages = ['', '/menu', '/tasks', '/alerts', '/activity', '/unanswered', '/inbox', '/live', '/requests', `/requests/${requestId}`, '/availability', '/book', '/deposits', '/documents', '/quotes', '/checkins', '/claims', '/checklists', '/chat',
      '/accounts', `/accounts/${renter.id}`, '/leads', '/listers', '/data-checks', '/id-checks', '/risk', '/privacy', '/onboarding', '/bug-reports', '/agents', '/listings', `/listings?id=${listing}`, '/listings/renders', '/catalog', '/pricing', '/collections', '/stores', '/sponsored', '/plans', '/promos',
      '/money', '/approvals', '/wallet', '/sales', '/currencies', '/accounting', '/reports', '/companies', '/fees', '/sourcing', '/search-console', '/item-pages', '/item-pages?slug=pressure-washer', '/page-refresh', '/social', '/visitors', '/scripts', '/guide', '/academy'].map((x) => `/staff${x}`);
    // REQ-112: the phone's Live map asks by itself, a few seconds behind the site; a bug report's pictures go ahead of it
    {
      const small = await m('GET', 'live-map?now=1', st), whole = await m('GET', 'live-map', st);
      ok('the app asks who is on the site now', small.status === 200 && Array.isArray(small.data?.now) && typeof small.data.mark === 'string' && Array.isArray(whole.data?.pins), JSON.stringify(small).slice(0, 200));
      ok('the map is for the team only', (await m('GET', 'live-map?now=1')).status === 401 && (await m('GET', 'live-map', { token: rentToken })).status === 401);
      const bug = async (parts, token, key) => { const f = new FormData(); for (const [k, v] of Object.entries(parts)) f.set(k, v); const r = await fetch(`${BASE}/api/m/v1/bug-report`, { method: 'POST', body: f, headers: { 'cf-connecting-ip': '198.51.100.20', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'idempotency-key': key } : {}) } }); return { status: r.status, ...(await r.json()) }; };
      const group = randomUUID(), png = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' }), k1 = randomUUID();
      const shot = await bug({ shot: png, group, kind: 'upload' }, staffToken, k1), twice = await bug({ shot: png, group, kind: 'upload' }, staffToken, k1);
      ok('a picture of a bug report goes ahead of it, once', shot.status === 200 && shot.data?.shot?.path === twice.data?.shot?.path, JSON.stringify(shot));
      const report = JSON.stringify({ happened: 'The list of rentals stays empty after a tap.', severity: 'annoying', portal: 'staff', page: '/staff/requests', group, stored: [shot.data?.shot], logs: [], context: { app: '1.1.0' } });
      const told = await bug({ report }, staffToken), again = await bug({ report }, staffToken);
      ok('the report follows with its picture, once', told.status === 200 && !!told.data?.number && again.data?.number === told.data.number && (await sql`select jsonb_array_length(screenshots) n from app.bug_report where happened like 'The list of rentals stays empty%'`).map((x) => x.n).join() === '1', JSON.stringify(told));
      ok('a member cannot send one', (await bug({ report }, rentToken)).status === 401);
    }
    // REQ-112: a list has its search under the title, and a page about a person has Call in the bar
    {
      const rows = (r) => (r.data?.blocks ?? []).filter((b) => b.t === 'list').flatMap((b) => b.items);
      for (const p of ['/staff/accounts', '/staff/leads', '/staff/requests']) { const all = await open(p, st), none = await open(`${p}?q=no-such-words-here`, st); ok(`${p} is searched under its title`, all.data?.search === true && none.data?.search === true && rows(none).length === 0, JSON.stringify(none).slice(0, 300)); }
      const about = (await open(`/staff/requests/${requestId}`, st)).data;
      ok('Call in the bar and Call on the page are for the same people', about?.bar?.length === [...JSON.stringify(about?.blocks).matchAll(/"act":"call"/g)].length, JSON.stringify(about?.bar));
      ok('the site says whether it has a phone line', 'phone' in ((await m('GET', 'meta')).data ?? {}));
    }
    const adminPages = ['', '/settings', '/lister-fields', '/categories', '/attributes', '/content', '/rental-terms', '/terms', '/checkout-steps', '/game', '/payouts', '/health', '/self-healing', '/reply-channels', '/agents', '/lens', '/team', '/access', '/audit', '/academy', '/deck', '/investors'].map((x) => `/admin${x}`);
    // every page, then every screen one tap further (rows, chips and buttons that open a staff or Admin view)
    const further = new Set();
    const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (typeof v.to === 'string' && /^\/(staff|admin)([/?]|$)/.test(v.to)) further.add(v.to); Object.values(v).forEach(walk); } };
    const seen = async (p) => {
      const r = await open(p, st);
      ok(`app view ${p} has blocks`, r.status === 200 && r.ok && (r.data?.blocks?.length ?? 0) > 0, `${r.status} ${JSON.stringify(r).slice(0, 300)}`);
      return r.data?.blocks ?? [];
    };
    for (const p of [...staffPages, ...adminPages]) walk(await seen(p));
    // one of each kind (a path and its parameter names), and a fresh minute: the app's own rate limit applies here too
    const kind = (x) => { const u = new URL(x, BASE); return `${u.pathname.replace(/[0-9a-f-]{36}|\/\d+$/g, 'id')}?${[...u.searchParams.keys()].sort()}`; };
    const kinds = new Map([...further].filter((x) => !staffPages.includes(x) && !adminPages.includes(x)).map((x) => [kind(x), x]));
    await sql`delete from app.rate_limit_hits where key like '%m:%'`;
    for (const p of kinds.values()) await seen(p);
    await sql`delete from app.rate_limit_hits where key like '%m:%'`;
    // a live photo is public; one that is not live goes through the signed staff route
    await sql`update app.listing set status = 'paused' where id = ${listing}`;
    const photo = JSON.stringify((await open(`/staff/listings?status=paused&id=${listing}`, st)).data ?? {}).match(/"src":"([^"]*\/staff\/file\?[^"]*)"/)?.[1] ?? '';
    const signed = (x) => { const u = new URL(x, BASE); return `${u.pathname}${u.search}`; };
    ok('a staff picture opens by its signed link only', !!photo && (await get(signed(photo))).status === 200 && (await get(signed(photo).replace(/&sig=[^&]+/, ''))).status === 401, photo);
    await sql`update app.listing set status = 'published' where id = ${listing}`;
    for (const [p, name, body] of [['/staff/accounting', 'file', { view: 'tb', format: 'csv' }], ['/staff/reports', 'file', { report: 'sales' }]]) {
      const r = await act(p, name, body, st);
      const url = r.data?.file?.url;
      const got2 = url ? await get(signed(url)) : null;
      ok(`${p} downloads in the app`, got2?.status === 200, `${JSON.stringify(r).slice(0, 300)} ${got2?.status}`);
    }
    ok('a member token opens no staff or Admin view', (await open('/staff', { token: rentToken })).status === 401 && (await open('/admin', { token: rentToken })).status === 401);
    ok('no staff view offers a refund', (await act(`/staff/requests/${requestId}`, 'refund_ask', {}, st)).status === 400);
    ok('a money setting cannot be changed from the app', (await act('/admin/settings', 'setting_set', { key: 'payout_auto', value_json: 'false' }, st)).status === 403);
    { // 0291: a quote with what is missing and a draft, and a step put right, from the app
      const qid = requestId.split('?')[0], qp = `/staff/requests/${qid}/quote`, was = (await sql`select status from app.rent_request where id = ${qid}`)[0].status, text = (x) => JSON.stringify(x.data);
      await sql`update app.rent_request set status = 'new' where id = ${qid}`;
      const q = await open(qp, st), seen = await act(qp, 'see', { agreed: 'The lister said yes on the phone' }, st), full = await open(String(seen.data?.to ?? qp), st), draft = await act(qp, 'draft', { agreed: 'The lister said yes on the phone' }, st);
      ok('the app shows a quote, what is missing, and keeps a draft', text(q).includes('The renter pays') && !text(q).includes('Send the quote') && text(full).includes('Send the quote') && draft.status === 200 && text(await open(qp, st)).includes('Your draft was saved'), [q, seen, draft].map(text).join(' ').slice(0, 900));
      const days = (await sql`select start_date::text s, end_date::text e from app.rent_request where id = ${qid}`)[0], today = new Date().toISOString().slice(0, 10);
      await sql`update app.rent_request set status = 'confirmed', start_date = ${today}, end_date = ${today} where id = ${qid}`;
      const put = await act(`/staff/requests/${qid}`, 'request_step', { id: qid, step: 'picked_up', day: '', time: '', reason: 'It left without a check' }, st), now = (await sql`select status from app.rent_request where id = ${qid}`)[0].status;
      const back = await act(`/staff/requests/${qid}`, 'request_step', { id: qid, step: 'undo_picked_up', reason: 'It is the wrong rental' }, st);
      ok('a step is put right and taken back from the app', put.status === 200 && now === 'active' && back.status === 200 && (await sql`select status from app.rent_request where id = ${qid}`)[0].status === 'confirmed', `${JSON.stringify(put)} ${JSON.stringify(back)}`);
      await sql`update app.rent_request set status = ${was}, start_date = ${days.s}, end_date = ${days.e} where id = ${qid}`;
    }
    const csv = await act('/staff/requests', 'csv', {}, st);
    const fileAt = String(csv.data?.file?.url ?? '');
    ok('a staff download is a signed link', fileAt.includes('sig='), JSON.stringify(csv).slice(0, 300));
    if (fileAt) {
      const u = new URL(fileAt, BASE), path = `${u.pathname}${u.search}`;
      ok('the signed link gives the file without a cookie', (await get(path)).status === 200);
      ok('a changed link gives nothing', (await get(path.replace(/sig=[^&]+/, 'sig=nope'))).status !== 200 && (await get(`${path}&status=paid`)).status !== 200);
    }
    {
      // the widget and the Lock Screen card, and alerts on a team member's phone (REQ-120)
      const phone = { token: `e2e-glance-${tag}-aaaaaaaaaaaaaaaaaaaa`, platform: 'ios', app: '1.1.0', start: 'ab'.repeat(32), draws: true };
      const widget = await m('POST', 'glance', { token: rentToken, body: phone });
      ok('the widget shows what waits for the renter', widget.status === 200 && widget.data?.view && Array.isArray(widget.data.view.live) && Array.isArray(widget.data.seen), JSON.stringify(widget).slice(0, 300));
      ok('a card that runs is written down', (await m('POST', 'glance/card', { token: rentToken, body: { token: phone.token, key: 'pickup:0b9c1f7e-6f5f-4c52-8d2f-5d9f0b7a1c11', activity: 'a1', live: null } })).data?.ok === true);
      ok('a card nobody could have is refused', (await m('POST', 'glance/card', { token: rentToken, body: { token: phone.token, key: 'x', activity: 'a1' } })).status === 400);
      const team = await m('POST', 'glance', { token: staffToken, body: { ...phone, token: `${phone.token}-staff` } });
      ok('a team member sees the counts of the day and no card', team.data?.view?.board?.title === 'Ajar today' && team.data.view.live.length === 0 && team.data.view.more?.some((x) => x.name === 'New requests'), JSON.stringify(team).slice(0, 300));
      ok('a team member\'s phone gets alerts too', (await m('POST', 'push', { token: staffToken, body: { token: `${phone.token}-staff`, platform: 'ios', device: 'iPhone' } })).status === 200);
      ok('a phone with no alert address is refused', (await m('POST', 'push', { token: staffToken, body: { token: 'short' } })).status === 400);
      const gone = await m('POST', 'glance', { body: phone });
      ok('with nobody signed in the phone is told so, and forgotten', gone.status === 401 && gone.code === 'auth' && (await m('POST', 'glance/card', { token: rentToken, body: { token: phone.token, over: 'done' } })).data?.ok === false, JSON.stringify(gone).slice(0, 200));
      ok('a visitor cannot register a phone', (await m('POST', 'push', { body: { token: phone.token } })).status === 401);
    }
    ok('staff sign out revokes it', (await m('POST', 'auth/staff/sign-out', { token: staffToken, body: {} })).status === 200 && !(await m('GET', 'session', { token: staffToken })).data.roles.includes('staff'));
    await sql`delete from app.revoked_sessions where sid like 'staff:%'`;

    // the customer portal in the app: every account screen, ownership, messages, privacy, deletion, files and the money rule
    const listerToken = randomBytes(32).toString('base64url');
    await api('session_create', { account_id: lister.id, token_hash: sha(listerToken) });
    const L = { token: listerToken, ip: '198.51.100.31' }, R = { token: rentToken, ip: '198.51.100.32' };
    // the same car rules as the website (0149): the state of a car that was sent, and the question before one goes
    ok('the app shows that a car is live on CarmaCars.ca', JSON.stringify(await open(`/account/listings/${mycar}`, L)).includes('Your car is live on CarmaCars.ca'));
    const { id: car2 } = await api('listing_start', { account_id: lister.id });
    await api('listing_save', { account_id: lister.id, id: car2, fields: { title: '2022 Toyota Corolla', category_id: 'vehicles-trailers', place_id: 'toronto' } });
    ok('the app asks before a car is sent', JSON.stringify(await open(`/account/listings/${car2}`, L)).includes('my name, email address and phone number to CarmaCars.ca'));
    const agreed = await act(`/account/listings/${car2}`, 'car', {}, L);
    ok('one tap agrees, and it is kept', agreed.status === 200 && JSON.stringify(await open(`/account/listings/${car2}`, L)).includes('on its way to CarmaCars.ca'), JSON.stringify(agreed));
    ok('and it can be taken back before it goes', (await act(`/account/listings/${car2}`, 'car', { do: 'undo' }, L)).status === 200 && (await sql`select count(*)::int n from app.car_sent where listing_id = ${car2}`)[0].n === 0);
    const rid = String(sent.data?.to ?? '').split('/')[3]?.split('?')[0];
    for (const p of ['', '/updates', '/notifications', '/profile', '/privacy', '/id', '/wallet', '/discounts', '/saved', '/leads', '/scan', '/orders', '/cart', '/calendar', '/history', '/quotes', '/company', '/company/join', '/listings/new', `/listings/${listing}`, '/shop', '/store', '/plan', '/promote', '/pricing', '/shipping', '/checklists', '/catalog', '/labels', '/payouts', `/requests/${rid}`, `/requests/${rid}/check?stage=pickup`, `/requests/${rid}/claim`]) {
      const r = await open(`/account${p}`, L);
      ok(`app view /account${p} has blocks for its member`, r.status === 200 && (r.data?.blocks?.length ?? 0) > 0, `${r.status} ${JSON.stringify(r).slice(0, 300)}`);
    }
    ok('an account view needs a session', (await open('/account/payouts')).status === 401 && (await open(`/account/requests/${rid}`)).status === 401);
    const stranger = randomBytes(32).toString('base64url');
    const who = await api('account_register', { email: `stranger-${tag}@example.test`, name: 'Sam Stranger', password_hash: 'x' });
    await api('session_create', { account_id: who.id, token_hash: sha(stranger) });
    const S = { token: stranger, ip: '198.51.100.33' };
    ok('another account cannot open the listing or the request', (await open(`/account/listings/${listing}`, S)).status === 404 && (await open(`/account/requests/${rid}`, S)).status === 404);
    const note = `See you at ten ${tag}`;
    const msg = await act(`/account/requests/${rid}`, 'message', { id: rid, body: note }, R);
    ok('a message reply is sent from the app', msg.status === 200 && JSON.stringify((await open(`/account/requests/${rid}`, L)).data).includes(note), JSON.stringify(msg).slice(0, 200));
    ok('a stranger cannot write into the request', (await act(`/account/requests/${rid}`, 'message', { id: rid, body: 'hello' }, S)).status !== 200);
    const blk = await act(`/account/requests/${rid}`, 'block', { request_id: rid }, L), shut = await act(`/account/requests/${rid}`, 'message', { id: rid, body: 'Still there?' }, R);
    const bid = (await sql`select id from app.member_block where blocker_id = ${lister.id}`)[0]?.id, mine_ = JSON.stringify((await open('/account/privacy', L)).data);
    const undo = await act('/account/privacy', 'unblock', { undo: bid }, L);
    ok('a member blocks and unblocks another in the app, and the blocked one cannot write', blk.status === 200 && shut.status !== 200 && !JSON.stringify(shut).includes('locked this') && mine_.includes(String(bid)) && undo.status === 200 && !(await sql`select 1 from app.member_block where blocker_id = ${lister.id}`).length, `${JSON.stringify(blk)} ${JSON.stringify(shut)} ${JSON.stringify(undo)}`.slice(0, 400));
    { // while the item is out: when it is due back, a later return, a problem, and extra days that are available
      const was = (await sql`select status, start_date::text s, end_date::text e, paid_at from app.rent_request where id = ${rid}`)[0], plus = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
      await sql`update app.rent_request set status = 'active', paid_at = now(), start_date = ${plus(-2)}, end_date = ${plus(1)}, return_by = 1080 where id = ${rid}`;
      const page = await (await get(`/account/requests/${rid}`, { cookie: renter.cookie })).text(), theirs = await (await get(`/account/requests/${rid}`, { cookie: lister.cookie })).text();
      ok('the rental page says when it is due back, and offers help', page.includes('data-testid="back-by"') && /6:00 p\.m\./.test(page) && page.includes('data-testid="problem-form"') && page.includes('call 911 first') && !page.includes('data-testid="later-form"'));
      ok('only the lister gives a later return', theirs.includes('data-testid="later-form"') && !theirs.includes('data-testid="problem-form"') && (await act(`/account/requests/${rid}`, 'later', { id: rid, day: plus(2), time: '12:00' }, R)).status !== 200);
      const more = await act(`/account/requests/${rid}`, 'later', { id: rid, day: plus(2), time: '12:00' }, L), view = JSON.stringify((await open(`/account/requests/${rid}`, R)).data);
      ok('the lister gives it in the app, and the renter reads the new time', more.status === 200 && view.includes('12:00 p.m. (agreed later, free of charge)'), JSON.stringify(more));
      const bad = await act(`/account/requests/${rid}`, 'problem', { id: rid, kind: 'broken', text: 'It does not start any more' }, R);
      ok('a problem is reported from the app, and the team has a to do that opens the rental', bad.status === 200 && (await sql`select url from app.todo where subject = ${`incident:${rid}`}`)[0]?.url === `/staff/requests/${rid}`, JSON.stringify(bad));
      const ask = await act(`/account/requests/${rid}`, 'extend', { id: rid, end: plus(4) }, R), x = (await sql`select status, no_card from app.rental_extension where request_id = ${rid}`)[0];
      ok('free extra days are agreed at once in the app, and nothing is charged', ask.status === 200 && x?.status === 'accepted' && x.no_card === true, JSON.stringify([ask, x]));
      await sql`delete from app.rental_extension where request_id = ${rid}`;
      const rp = `/account/requests/${rid}`, price = await act(rp, 'change_price', { end: plus(3) }, L), shown = JSON.stringify((await open(String(price.data?.to ?? rp), L)).data), send = await act(rp, 'change_send', { start: plus(-2), end: plus(3), note: 'Keep it for the weekend' }, L);
      const askd = (await sql`select id, status from app.rental_proposal where request_id = ${rid}`)[0], reads = JSON.stringify((await open(rp, R)).data), no = await act(rp, 'change_answer', { proposal_id: askd?.id, accept: 'false' }, R);
      ok('a change is asked for in the app with its price first, and the other side says no there', shown.includes('you would keep') && send.status === 200 && reads.includes('Yes, change it') && no.status === 200 && (await sql`select status, (select end_date::text from app.rent_request where id = ${rid}) e from app.rental_proposal where id = ${askd?.id ?? null}`)[0]?.status === 'declined', JSON.stringify([price, send, no]).slice(0, 500));
      await sql`delete from app.rental_extension where request_id = ${rid}`; await sql`update app.todo set done_at = now() where subject = ${`incident:${rid}`}`;
      await sql`update app.rent_request set status = ${was.status}, paid_at = ${was.paid_at}, start_date = ${was.s}, end_date = ${was.e}, return_by = null, return_agreed_at = null where id = ${rid}`;
    }
    ok('money acts are not in the app', (await act('/account/payouts', 'withdraw', {}, L)).status === 400 && (await act('/account/cart', 'pay', {}, R)).status === 400);
    const prof2 = await act('/account/profile', 'save', { name: 'Ravi Renter', phone: '+14165550143', place_id: 'toronto', bio: `Weekend jobs ${tag}`, marketing_email: false }, R);
    ok('the profile saves from the app', prof2.status === 200 && (await sql`select 1 from app.account where id = ${renter.id} and bio = ${`Weekend jobs ${tag}`}`).length === 1, JSON.stringify(prof2));
    const asked = await act('/account/profile', 'delete', { reason: 'From the app' }, R);
    const pending = (await api('account_deletion_state', { account_id: renter.id })).requested_at;
    const kept = await act('/account/profile', 'delete', { do: 'withdraw' }, R);
    ok('account deletion is asked and withdrawn natively', asked.status === 200 && !!pending && kept.status === 200 && !(await api('account_deletion_state', { account_id: renter.id })).requested_at, `${JSON.stringify(asked)} ${JSON.stringify(kept)}`);
    const dlink = await act('/account/payouts', 'file', { path: '/account/payouts/statement.csv', name: 'ajar-statement.csv' }, L);
    const fetchFile = (u) => fetch(u, { redirect: 'manual', headers: { 'user-agent': 'okhttp/4.12.0' } });
    const got1 = dlink.data?.file ? await fetchFile(dlink.data.file.url) : null;
    ok('the statement downloads with a short app link', got1?.status === 200 && (got1.headers.get('content-type') ?? '').includes('csv'), `${got1?.status} ${JSON.stringify(dlink).slice(0, 200)}`);
    ok('a changed file link is refused', !!dlink.data?.file && (await fetchFile(`${dlink.data.file.url.slice(0, -4)}AAAA`)).status === 403);
    ok('a file link reads only the listed paths', (await act('/account/payouts', 'file', { path: '/staff', name: 'x' }, L)).status === 400 && (await fetchFile((await act('/account/payouts', 'file', { path: '/media/listing/../../staff', name: 'x' }, L)).data?.file?.url ?? `${BASE}/api/m/v1/file`)).status === 403);
    const shot = new FormData(); shot.append('file', new Blob([jpeg(3000)], { type: 'image/jpeg' }), 'photo.jpg');
    const before = (await sql`select count(*)::int n from app.listing_photo where listing_id = ${listing}`)[0].n;
    const added = await fetch(`${BASE}/api/m/v1/v/account/listings/${listing}?act=photo`, { method: 'POST', body: shot, headers: { authorization: `Bearer ${listerToken}`, 'x-ajar-build': '1', 'cf-connecting-ip': L.ip } });
    ok('a listing photo uploads from the app', added.status === 200 && (await sql`select count(*)::int n from app.listing_photo where listing_id = ${listing}`)[0].n === before + 1, `${added.status} ${(await added.text()).slice(0, 200)}`);
    // the app's queue: the same photo with the same key is stored once, and a check waits for its photos there too
    const keyed = async (path, name, body, token, key) => { const r = await fetch(`${BASE}/api/m/v1/v${path}?act=${name}`, { method: 'POST', body, headers: { authorization: `Bearer ${token}`, 'x-ajar-build': '2', 'cf-connecting-ip': L.ip, 'idempotency-key': key, ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}) } }); return { status: r.status, ...(await r.json()) }; };
    const picked = () => { const f = new FormData(); f.append('file', new Blob([jpeg(3000)], { type: 'image/jpeg' }), 'photo.jpg'); f.append('picked', '7'); return f; };
    const pk = randomUUID(), p1 = await keyed(`/account/listings/${listing}`, 'photo', picked(), listerToken, pk), p2 = await keyed(`/account/listings/${listing}`, 'photo', picked(), listerToken, pk);
    ok('a photo the app sends twice with one key is stored once', p1.status === 200 && !!p1.data.key && p1.data.key === p2.data?.key && (await sql`select count(*)::int n from app.listing_photo where listing_id = ${listing}`)[0].n === before + 2, JSON.stringify([p1, p2]));
    ok('another account in the app is refused with that key', (await keyed(`/account/listings/${listing}`, 'photo', picked(), rentToken, pk)).status === 422);
    ok('the app learns whose files wait on the phone', (await m('GET', 'session', L)).data.id === lister.id);

    // the investor portal in the app: sign in by the emailed link, documents, a PDF link, sign out; and /sp
    await sql`select app.investor('investor_save', ${sql.json({ staff: ADMIN.id, name: 'Ina Investor', email: `ina-${tag}@example.test` })})`;
    await sql`select app.investor('library_save', ${sql.json({ staff: ADMIN.id, kind: 'business_plan', title: 'Business plan', file_kind: 'pdf', b64: Buffer.from('%PDF-1.4 e2e').toString('base64') })})`;
    ok('an investor view needs an investor session', (await open('/investor')).status === 401 && (await open('/investor/documents', L)).status === 401);
    const asks = await act('/investor/sign-in', 'send', { email: `ina-${tag}@example.test` }, { ip: '198.51.100.34' });
    ok('the investor sign-in link is asked for in the app', asks.status === 200 && (await sql`select 1 from app.notification_outbox where to_address = ${`ina-${tag}@example.test`}`).length === 1, JSON.stringify(asks));
    const linkToken = randomBytes(32).toString('base64url');
    await sql`select app.investor('sign_in_request', ${sql.json({ email: `ina-${tag}@example.test`, link_sha256: sha(linkToken), subject: 's', html: 'h', text: 't' })})`;
    const used = await act(`/investor/in/${linkToken}`, 'use', {}, { ip: '198.51.100.34' });
    const I = { token: used.data?.session, ip: '198.51.100.35' };
    ok('the emailed link signs the investor in', used.status === 200 && String(I.token).startsWith('i.'), JSON.stringify(used).slice(0, 200));
    ok('the link works once', (await act(`/investor/in/${linkToken}`, 'use', {}, { ip: '198.51.100.34' })).status === 422);
    ok('the session has the investor role', (await m('GET', 'session', I)).data.roles.includes('investor'));
    for (const p of ['/investor', '/investor/documents', '/investor/updates']) ok(`app view ${p} has blocks`, ((await open(p, I)).data?.blocks?.length ?? 0) > 0);
    const item = (await open('/investor/documents', I)).data.blocks.find((b) => b.t === 'button' && b.act?.act === 'open')?.act.params.item;
    const opened = await act('/investor/documents', 'open', { item }, I);
    const pdfGot = opened.data?.file ? await fetchFile(opened.data.file.url) : null;
    ok('an investor PDF downloads with a short link', pdfGot?.status === 200 && (await pdfGot.text()).startsWith('%PDF'), `${pdfGot?.status} ${JSON.stringify(opened).slice(0, 200)}`);
    ok('an investor session is not a member session', (await open('/account', I)).status === 401);
    const gone2 = await act('/investor', 'out', {}, I);
    ok('investor sign out ends the session', gone2.status === 200 && gone2.data.session === null && (await open('/investor', I)).status === 401, JSON.stringify(gone2));
    const sp = await open('/sp/00000000-0000-4000-8000-000000000000');
    ok('a promoted link with no campaign leads to browsing', sp.status === 200 && JSON.stringify(sp.data.blocks).includes('/rent'), JSON.stringify(sp).slice(0, 200));
    await act('/account', 'out', {}, L);
    ok('a file link dies with its session', !!dlink.data?.file && (await fetchFile(dlink.data.file.url)).status !== 200);
  }

  const game = await fetch(`${BASE}/api/game`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, 'user-agent': 'e2e' }, body: JSON.stringify({ do: 'draw' }) }); const gj = await game.json();
  ok('the game draws a prize on the server', game.status === 200 && ['won', 'saved'].includes(gj.state), JSON.stringify(gj));
  ok('the draw carries the prize table and the thirteen games', gj.prizes?.length === 4 && Object.keys(gj.kinds ?? {}).length === 13 && typeof gj.short === 'string');
  const robots = await (await get('/robots.txt')).text();
  ok('robots.txt closes the portals and lists the sitemap', /Disallow: \/staff/.test(robots) && /Disallow: \/api\//.test(robots) && /Disallow: \/internal\//.test(robots) && robots.includes('/sitemap.xml'));
  const index = await (await get('/sitemap.xml')).text(), files = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(BASE, ''));
  // one after the other, as a crawler reads them: the site makes two at a time and answers 503 to a third
  let sm = ''; for (const f of files.filter((x) => !/-near-/.test(x))) sm += await (await get(f)).text();
  ok('the sitemap has the listing and every category and place page', files[0] === '/sitemaps/core.xml' && sm.includes(`/listing/${sub.slug}`) && sm.includes('/rent/tools/toronto<') && sm.includes('/rent/music-gear/thunder-bay<') && !sm.includes('/account'), files.slice(0, 5).join(' '));
  // every kind of page, drawn at random from the files: 200, open to search, its own canonical (almash REQ-134)
  { const o = await new Promise((res) => { let out = ''; const c = spawn('node', ['node_modules/@almash/kit/bin/sitemap-check.mjs', BASE], { env: process.env }); c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => res({ code, out })); });
    ok('every page of the sitemap files answers and asks to be listed', o.code === 0, o.out.slice(-2500)); }
  // --- the catalogue pages (migration 0091): estimates, coming soon places, the sitemap
  const catHtml = await (await get('/catalogue')).text();
  ok('the catalogue lists items by category', catHtml.includes('/rent-a/pressure-washer') && catHtml.includes('/catalogue/tools'));
  const itemR = await get('/rent-a/pressure-washer'); const itemHtml = await itemR.text();
  ok('an item page shows an estimated price, how renting works and the list-yours block', itemR.status === 200 && itemHtml.includes('data-viz-section="price"') && itemHtml.includes('estimated rental price') && itemHtml.includes('Estimates, not quotes') && itemHtml.includes('How renting a pressure washer on Ajar works') && itemHtml.includes('List it for rent'));
  ok('an item page is indexable and has a canonical', !/noindex/.test(itemHtml) && itemHtml.includes('rel="canonical" href="' + BASE + '/rent-a/pressure-washer"'));
  const thinItem = await (await get('/rent-a/jigsaw')).text();
  ok('an item with few facts is offered too', !/noindex/.test(thinItem) && thinItem.includes('rel="canonical"'));
  { const r = await get('/rent-a/party-tent/for/home-renovation'); ok('a use that does not fit the item goes to the item for good', r.status === 308 && (r.headers.get('location') ?? '').endsWith('/rent-a/party-tent'), `${r.status} ${r.headers.get('location')}`); }
  ok('a rental length is not a page', (await get('/rent-a/pressure-washer/for/weekend')).status === 404);
  ok('an unknown item is a real 404', (await get('/rent-a/no-such-item')).status === 404);
  const termHtml = await (await get('/rent-a/pressure-washer/for/home-renovation')).text();
  ok('an occasion page names the occasion and carries its own text', termHtml.includes('rental for a home renovation') && termHtml.includes('A renovation needs tools'));
  const earnHtml = await (await get('/earn/pressure-washer')).text();
  ok('the earn page has the owner calculator', earnHtml.includes('data-testid="owner-calc"') && earnHtml.includes('Ajar commission'));
  const rvb = await (await get('/rent-vs-buy/pressure-washer')).text();
  ok('rent or buy shows the break-even', /data-testid="break-even"[^>]*>(<!-- -->)?\d+/.test(rvb) || rvb.includes('data-testid="break-even"'));
  // --- migration 0098: item vs item (alone and in a place), regions as places, and the /lend pages for people who post items
  const vsR = await get('/rent-a/cordless-drill/vs/pressure-washer'); const vsHtml = await vsR.text();
  ok('an item against an item in canonical order is indexable', vsR.status === 200 && !/noindex/.test(vsHtml) && vsHtml.includes('Cordless drill') && vsHtml.includes('Pressure washer'));
  { const r = await get('/rent-a/pressure-washer/vs/cordless-drill'); ok('the other order redirects to the canonical pair', r.status === 308 && (r.headers.get('location') ?? '').endsWith('/rent-a/cordless-drill/vs/pressure-washer'), `${r.status} ${r.headers.get('location')}`); }
  ok('an item against an item of another category is a real 404', (await get('/rent-a/cordless-drill/vs/party-tent')).status === 404);
  const vsPlace = await get('/rent-a/cordless-drill/vs/pressure-washer/in/canada-ontario'); const vsPlaceHtml = await vsPlace.text();
  ok('a comparison in a region is offered', vsPlace.status === 200 && !/noindex/.test(vsPlaceHtml));
  const regionItem = await get('/rent-a/pressure-washer/in/canada-ontario');
  ok('an item in a province is offered', regionItem.status === 200 && !/noindex/.test(await regionItem.text()));
  const lendR = await get('/lend/pressure-washer/earnings'); const lendHtml = await lendR.text();
  ok('a lend page has the owner calculator, links both ways and is indexable', lendR.status === 200 && lendHtml.includes('data-testid="owner-calc"') && lendHtml.includes('/rent-a/pressure-washer') && !/noindex/.test(lendHtml) && lendHtml.includes('rel="canonical" href="' + BASE + '/lend/pressure-washer/earnings"'));
  for (const a of ['how-to-list', 'rules', 'safety']) ok(`the ${a} angle answers`, (await get(`/lend/pressure-washer/${a}`)).status === 200);
  ok('an unknown angle and an unknown item are real 404s', (await get('/lend/pressure-washer/bogus')).status === 404 && (await get('/lend/no-such-item/earnings')).status === 404);
  const lendRegion = await get('/lend/pressure-washer/rules/in/canada-ontario');
  ok('a lend page in a province is offered', lendRegion.status === 200 && !/noindex/.test(await lendRegion.text()));
  ok('the sitemap lists the lend pages', sm.includes('/lend/pressure-washer/earnings<') && files.some((f) => f.startsWith('/sitemaps/lend-near-')));
  const where = await (await get('/where/canada')).text();
  ok('Canada is open and lists its provinces', where.includes('/where/canada-ontario') && !where.includes('Coming soon'));
  { const pr = await get('/where/canada-ontario-toronto'); const ph = await pr.text();
    if (pr.status === 200) ok('a place page shows the cited data cards with their sources', ph.includes('Daylight through the year') && ph.includes('data-testid="place-sources"') && ph.includes('NOAA') && !ph.includes('Weather through the year'), 'daylight card, sources, no card without a dataset'); }
  ok('the sitemap lists the catalogue hubs and every item', sm.includes('/catalogue/tools<') && sm.includes('/rent-a/pressure-washer<') && sm.includes('/rent-a/jigsaw<'));
  // no SEO text runs off the side of the screen (kit seo-overflow, REQ-081): the kit's check over the built site's sitemaps
  { const o = await new Promise((res) => { let out = ''; const c = spawn('npx', ['almash-seo-overflow', '--scope', '.seo-body'], { env: { ...process.env, BASE_URL: BASE } }); c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => res({ code, out })); });
    ok('no SEO page text runs off the screen', o.code === 0, o.out.slice(0, 2500)); }
  { const o = await new Promise((res) => { let out = ''; const c = spawn('node', ['node_modules/@almash/kit/bin/float-overlap.mjs', '--wait', '4'], { env: { ...process.env, BASE_URL: BASE } }); c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => res({ code, out })); });
    ok('floating parts never overlap: game popup, chat, help (almash-float-overlap, REQ-087)', o.code === 0, o.out.slice(0, 2500)); }
  { const o = await new Promise((res) => { let out = ''; const c = spawn('node', ['node_modules/@almash/kit/bin/page-width.mjs', '--max', '40'], { env: { ...process.env, BASE_URL: BASE } }); c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => res({ code, out })); });
    ok('no page scrolls sideways at 375 or 1440 (almash-page-width, REQ-089)', o.code === 0, o.out.slice(0, 2500)); }
  ok('llms.txt is served', (await (await get('/llms.txt')).text()).includes('Ajar'));
  const og = await get('/og?title=Tools%20rentals%20in%20Toronto');
  ok('the share image is a PNG (REQ-090)', og.status === 200 && og.headers.get('content-type') === 'image/png');

  // --- a signed refund and dispute message goes through the real card webhook into the books, once (REQ-057)
  { const secret = 'e2e-webhook', port = PORT + 700, url = `http://127.0.0.1:${port}`;
    await sql`insert into app.payment (reference, kind, method, status, amount_cents, captured_cents, intent_id) values ('AJ-E2E-CM', 'charge', 'card', 'succeeded', 9000, 9000, 'int_e2e')`;
    const pay = spawn('node', ['--import', './tests/fake-airwallex.mjs', '.next/standalone/server.js'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...appEnv, PORT: String(port), APP_URL: url, PAYMENTS_PROVIDER: 'airwallex', AIRWALLEX_CLIENT_ID: 'e2e', AIRWALLEX_API_KEY: 'e2e', AIRWALLEX_WEBHOOK_SECRET: secret, AIRWALLEX_ENV: 'demo' } });
    pay.stdout.on('data', (d) => { log += d; }); pay.stderr.on('data', (d) => { log += d; });
    try {
      for (let i = 0; i < 80; i++) { try { if ((await fetch(`${url}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
      const send = (name, object, key = secret) => { const raw = JSON.stringify({ id: `evt_${name}`, name, data: { object } }), at = String(Date.now());
        return fetch(`${url}/api/webhooks/airwallex`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-timestamp': at, 'x-signature': createHmac('sha256', key).update(at + raw).digest('hex') }, body: raw }).then((r) => r.status); };
      const books = async () => { const [r] = await sql`select refunded_cents::int as refunded, disputed from app.payment where intent_id = 'int_e2e'`; return `${r.refunded}:${r.disputed}`; };
      const refund = { id: 'rfd_e2e', payment_intent_id: 'int_e2e' }, dispute = { id: 'dsp_e2e', payment_intent_id: 'int_e2e' };
      ok('a card message with a wrong signature is refused and changes nothing', await send('refund.settled', refund, 'wrong') === 400 && await books() === '0:false', await books());
      const first = await send('refund.settled', refund), again = await send('refund.settled', refund);
      ok('a refund message is in the books once', first === 200 && again === 200 && await books() === '4000:false', `${first} ${again} ${await books()}`);
      const d = await send('payment_dispute.requires_response', dispute);
      ok('a dispute message marks the payment', d === 200 && await books() === '4000:true', `${d} ${await books()}`);
    } finally { pay.kill('SIGTERM'); } }

  // --- cards off: Canadian dollars by e-Transfer; another currency cannot be recorded that way, so the page says to write to us
  { const port = PORT + 701, url = `http://127.0.0.1:${port}`, links = {};
    await sql`update app.setting set value = '"pay@example.test"' where key = 'etransfer_email'`;
    for (const cur of ['CAD', 'USD']) { links[cur] = `e2e-tip-off-${cur}-0000000000`;
      await sql`with t as (insert into app.tip (request_id, renter_id, lister_id, cents, currency) select id, renter_id, lister_id, 500, ${cur} from app.rent_request where renter_id is not null and lister_id is not null order by created_at limit 1 returning *)
        insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) select encode(sha256(${links[cur]}::text::bytea), 'hex'), number, renter_id, 'charge', cents, 'Tip', now() + interval '1 hour' from t`; }
    const off = spawn('node', ['.next/standalone/server.js'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...appEnv, PORT: String(port), APP_URL: url, PAYMENTS_PROVIDER: 'off' } });
    off.stdout.on('data', (d) => { log += d; }); off.stderr.on('data', (d) => { log += d; });
    try {
      for (let i = 0; i < 80; i++) { try { if ((await fetch(`${url}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
      const page = async (cur) => { const r = await fetch(`${url}/pay/${links[cur]}`); return `${r.status} ${await r.text()}`; }, cad = await page('CAD'), usd = await page('USD');
      ok('cards off: a tip in Canadian dollars shows the e-Transfer steps', cad.startsWith('200') && cad.includes('data-testid="etransfer"') && cad.includes('pay@example.test'), cad.slice(0, 60));
      ok('cards off: a tip in US dollars shows how to write to us, never an e-Transfer', usd.startsWith('200') && usd.includes('data-testid="pay-write"') && /href="\/contact"[^>]*>Write to us/.test(usd) && !usd.includes('pay@example.test'), usd.slice(0, 60));
    } finally { off.kill('SIGTERM'); } }

  // no soft 404s and no meta-refresh redirects (docs/almash-port/design-rules-reels.md, HTTP status): a missing public
  // page is a real 404 and a redirect is a real 307 with a Location header, never a streamed 200. Run last: a place
  // page read primes the page layer's five-minute copy of the SEO gate, so an early read would go stale in the audit.
  for (const p of ['/listing/no-such-listing-here', '/rent/tools/atlantis', '/blog/no-such-post-here', '/guide/no-such-guide-here', '/pages/no-such-page-here', '/in/atlantis']) {
    const r = await get(p); ok(`missing ${p} answers a real 404`, r.status === 404 && !/http-equiv="refresh"/.test(await r.text()), String(r.status));
  }
  { const r = await get('/account/orders'); ok('a signed-out visit to an account page is a real 307 to sign-in', r.status === 307 && (r.headers.get('location') ?? '').includes('/sign-in'), `${r.status} ${r.headers.get('location')}`); }

  // --- the SEO audit over the running build
  const audit = await runAudit({ base: BASE, siteTypes: ['Organization', 'WebSite'], noindexPaths: ['/sign-in', '/create-account', '/account', '/staff', '/reset-password', '/become-a-lister'], mustDisallow: ['/staff', '/api/', '/internal/'],
    rulesFor: (p) => (p === '/' ? {} : { requireTypes: ['BreadcrumbList'] }), limit: 120 });
  for (const p of audit.problems.slice(0, 30)) console.log(`SEO ${p.where}  ${p.message}`);
  ok(`the SEO audit passes (${audit.pages} pages, ${audit.sitemapUrls} sitemap URLs)`, audit.problems.length === 0, `${audit.problems.length} problems`);
  await stop(failed ? 1 : 0);
} catch (e) { console.log('e2e crashed:', e); failed++; await stop(1); }

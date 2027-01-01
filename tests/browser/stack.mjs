// The stack the browser tests run against: a fresh database (made by scripts/e2e-browser.sh), the kit's fake hub, the
// production build, and seed data (a lister with three live listings and a draft, a renter, a rent request, an
// address to suggest). Writes tests/browser/.state.json for the specs and keeps running until it is stopped.
//   DATABASE_URL=... PORT=3108 node --experimental-strip-types --no-warnings tests/browser/stack.mjs
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, existsSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { FakeHub } from '@almash/kit/src/sso/fake-hub.ts';
import { cookieName, newSession, seal } from '@almash/kit/src/sso/session.ts';
import { seedDesks, STAFF } from './desks.mjs';
import { fakeSites } from '../fake-sites.mjs';
writeFileSync(new URL('./.state.json', import.meta.url), ''); // the last run's sessions are not this run's

const PORT = Number(process.env.PORT ?? 3108), HUB_PORT = PORT + 800, BASE = `http://127.0.0.1:${PORT}`;
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const api = async (name, p = {}) => (await sql`select app.api(${name}, ${sql.json(p)}) as r`)[0].r;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const ADMIN = { id: '00000000-0000-4000-8000-0000000000a1', email: 'ada@example.test', name: 'Ada Admin', role: 'admin' };
const CUSTOMER = { id: '00000000-0000-4000-8000-0000000000c1', email: 'almash@example.test', name: 'Alma Customer' };
const hub = await FakeHub.create('hub-test-1');
const hubSrv = await hub.listen({ staff: ADMIN, redirects: { ajar: `${BASE}/sso/callback` }, customer: CUSTOMER, customerRedirects: { ajar: `${BASE}/account/almash/callback` }, port: HUB_PORT });
// the shared line takes a text (the kit's fake hub only knows sign-in); every other call goes on to it
const line = createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  if (req.url === '/internal/v1/comms/text') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: { id: randomUUID() } })); }
  const r = await fetch(`${hubSrv.url}${req.url}`, { method: req.method, headers: { 'content-type': 'application/json' }, ...(body ? { body } : {}) });
  res.writeHead(r.status, { 'content-type': 'application/json' }); res.end(await r.text());
}).listen(HUB_PORT + 1, '127.0.0.1');
if (existsSync('.next/static') && existsSync('.next/standalone')) { cpSync('.next/static', '.next/standalone/.next/static', { recursive: true }); cpSync('public', '.next/standalone/public', { recursive: true }); }
// another car list may be given (FLEET_BASE); then no key, so no test ever sends a car to it
const other = process.env.FLEET_BASE ? null : await fakeSites(PORT + 900, 'browser-car-key');
const FILES = mkdtempSync(join(tmpdir(), 'ajar-browser-'));
const TICK = randomBytes(16).toString('hex'), SESSION_SECRET = randomBytes(32).toString('hex');
const app = spawn('node', ['.next/standalone/server.js'], { stdio: 'inherit', env: { ...process.env, ...(other ? { FLEET_BASE: other.url, BOOOK_BASE: other.url, CARS_PARTNER_KEY: 'browser-car-key' } : { CARS_PARTNER_KEY: '' }), DATABASE_URL: process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL, PORT: String(PORT), HOSTNAME: '127.0.0.1', NODE_ENV: 'production', APP_ENV: 'test', APP_URL: BASE,
  SESSION_SECRET, TICK_SECRET: TICK, VISITOR_SALT: 'browser', STORAGE_DIR: FILES, HUB_INTERNAL_URL: `http://127.0.0.1:${HUB_PORT + 1}`, HUB_PUBLIC_URL: hubSrv.url, HUB_ISSUER: hub.issuer, BIZ_TO_HUB_KEY_ID: 'ajar-to-hub-test', BIZ_TO_HUB_KEY_SECRET: randomBytes(24).toString('hex'),
  INTERNAL_KEY_ID: 'hub-to-ajar-test', INTERNAL_KEY_SECRET: randomBytes(24).toString('hex') } });
const stop = async () => { app.kill('SIGTERM'); line.close(); await hubSrv.close().catch(() => {}); await other?.close(); await sql.end().catch(() => {}); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }

// --- seed
await sql`update app.setting set value = 'false' where key = 'require_lister_approval'`;
// one lister makes the listings of every test file at both widths: more than the 10 of the Free plan
await sql`update app.lister_package set listing_limit = 200 where listing_limit < 200`;
await sql`update app.setting set value = 'false' where key in ('sourcing_on', 'boook_feed_on')`; // no test calls OpenStreetMap or Boook.ca
// requests are passed on at any hour in the tests
await sql`update app.setting set value = case key when 'chase_from_hour' then '0'::jsonb else '24'::jsonb end where key in ('chase_from_hour', 'chase_to_hour')`;
// the seeded listings have two photos: the second one asks for a phone number
await sql`update app.setting set value = '1' where key = 'phone_box_free'`;
// the game shows on the first page in the tests, as often as they ask
await sql`update app.setting set value = ${sql.json({ on: true, pages: 1, seconds: 1, exit: false, per_day: 100, claim_days: 0 })} where key = 'game_cfg'`;
const mk = async (email, name) => {
  const { id } = await api('account_register', { email, name, password_hash: 'x' });
  await sql`update app.account set email_verified_at = now() where id = ${id}`;
  const token = randomBytes(24).toString('hex');
  await api('session_create', { account_id: id, token_hash: sha(token) });
  return { id, email, token };
};
const lister = await mk('lister@example.test', 'Lena Lister'), renter = await mk('renter@example.test', 'Ravi Renter'), fresh = await mk('fresh@example.test', 'Farah Fresh');
// the lister's and renter's IDs were checked (ID checks gate payment); fresh has none, for the ID page test
for (const who of [lister, renter]) await sql`insert into app.id_check (account_id, status, doc_kind, submitted_at, reviewed_at, valid_until, purge_after) values (${who.id}, 'approved', 'passport', now(), now(), current_date + 365, now() + interval '90 days')`;
const jpeg = (n) => { const b = Buffer.alloc(n, 7); Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]).copy(b); b[n - 2] = 0xff; b[n - 1] = 0xd9; return b; };
const listings = [];
for (const [title, price, cat] of [['Cordless drill kit', '25', 'tools'], ['Extension ladder 24 foot', '18', 'tools'], ['Pressure washer 2000 PSI', '40', 'tools'], ['Four person camping tent', '30', 'outdoor-camping']]) {
  const { id } = await api('listing_start', { account_id: lister.id });
  await api('listing_save', { account_id: lister.id, id, fields: { title, category_id: cat, place_id: 'toronto', condition: 'good', price_day: price, description: 'Clean, complete and ready to use. Comes with everything you need for a weekend job or trip.' } });
  for (let i = 0; i < 2; i++) await fetch(`${BASE}/api/upload?listing=${id}`, { method: 'POST', body: jpeg(3000 + i), headers: { cookie: `ajar_session=${lister.token}`, origin: BASE, 'content-type': 'application/octet-stream' } });
  const sub = await api('listing_submit', { account_id: lister.id, id });
  listings.push({ id, title, slug: sub.slug, price: Number(price) });
}
// the tent is out for three days, so the rent form has something to say about taken days
await sql`insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, renter_fee_cents, tax_cents, total_cents, commission_bps, commission_cents, lister_earnings_cents, paid_at, payment_mode)
  values ('AJ-29001', ${listings[3].id}, ${renter.id}, ${lister.id}, current_date + 90, current_date + 92, 'confirmed', 3000, 9000, 900, 117, 10017, 1000, 900, 8100, now(), 'card')`;
const { id: draft } = await api('listing_start', { account_id: lister.id });
await sql`insert into app.ca_address (province, num, street, city, postal, lat, lng) values ('ON', '65', 'Front Street West', 'Toronto', 'M5J 1E6', 43.6453, -79.3806)`;
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const request = await api('request_create', { slug: listings[1].slug, account_id: renter.id, start: day(12), end: day(13), message: 'For cleaning the eavestroughs. Call me on 416 555 0143' });
// rental shops as the open data import brings them in: made-up names, nothing of a real shop
const shop = (id, lat, lon, name, rental, extra = {}) => ({ type: 'node', id, lat, lon, tags: { name, shop: 'rental', rental, ...extra } });
await api('source_import', { place_id: 'toronto', source: 'fixture', data: { elements: [
  shop(7001, 43.655, -79.38, 'Sample Party Supply', 'party;tent', { phone: '+1 555 010 7001', website: 'https://party.example.test/', email: 'shop-party@example.test' }),
  shop(7002, 43.67, -79.4, 'Sample Tent and Table', 'party;tent;furniture'), shop(7003, 43.64, -79.42, 'Sample Tool Library', 'tools', { phone: '+1 555 010 7003' }),
  shop(7004, 43.7, -79.35, 'Sample Equipment Yard with a Rather Long Trading Name of Etobicoke and North York', 'equipment;tools'), shop(7005, 43.66, -79.34, 'Sample Bike Co-op', 'bicycle'),
  shop(7006, 43.65, -79.45, 'Sample Formal Hire', 'formal_wear;costume'), shop(7007, 43.72, -79.4, 'Sample Sound and Light', 'av'), shop(7008, 43.63, -79.39, 'Sample Sofa Loan', 'furniture'),
  shop(7009, 43.71, -79.3, 'Sample Corner Tools', 'tool_hire'), shop(7010, 43.589, -79.644, 'Sample Mississauga Events', 'party'), shop(7011, 43.59, -79.65, 'Sample Port Credit Tools', 'tools'),
  shop(7012, 43.5, -79.6, 'Sample Lake Boats', 'boat') ] } });
// a town with shops only, in another province, and what three shops show on their own websites (0140)
const fn = async (name, p) => (await sql`select ${sql('app.' + name)}(${sql.json(p)}::jsonb) as v`)[0].v;
await fn('source_towns', { region: 'BC', towns: [{ name: 'Sampleville', lat: 49.28, lng: -123.12, shops: 3 }] });
await api('source_import', { place_id: 'toronto', region: 'BC', source: 'fixture', data: { elements: [
  shop(7101, 49.281, -123.121, 'Sample Coast Party', 'party', { website: 'https://coast.example.test/' }), shop(7102, 49.282, -123.13, 'Sample Coast Tools', 'tools'), shop(7103, 49.283, -123.11, 'Sample Coast Bikes', 'bicycle')] } });
const save = async (ref, items) => { const [b] = await sql`select id from app.source_business where source_ref like ${'%' + ref}`; await fn('source_site_save', { ids: [b.id], state: 'ok', whole: true, rents: true, items }); };
const thing = (n, title, tag, price = {}) => ({ ref: `sampleitem${String(n).padStart(4, '0')}`, title, tag, url: `https://party.example.test/${n}`, ...price });
await save('7001', [thing(1, 'Sample frame tent 20x40', 'party', { day: 45000, week: 90000 }), thing(2, 'Sample bouncy castle with a slide, a ball pit and a rather long name for a card', 'bouncy', { weekend: 25000 }), thing(3, 'Sample folding chair', 'party', { flat: 250 }), thing(4, 'Sample popcorn machine', 'kitchen'),
  ...Array.from({ length: 50 }, (_, i) => thing(10 + i, `Sample table linen ${i + 1}`, 'linen', { flat: 1500 + i * 10 }))]);
await save('7101', [thing(1, 'Sample coast marquee', 'party', { day: 30000 })]);
await sql`select app.live_bump(array['listings'])`;
// one person of every other role. The fake hub signs in one person whoever asks (the Admin), so each of these gets the
// session cookie the callback would have written, sealed with the same secret, after the same database sign-in.
const staff = {};
for (const [role, [id, name]] of Object.entries(STAFF)) {
  const sid = randomUUID();
  await api('staff_signin', { sub: id, email: `${role.replace('_', '.')}@example.test`, name, role, owner: false, functions: [], mv: 1, sid });
  staff[role] = { id, name, cookie: { name: cookieName('ajar'), value: await seal(newSession({ sid, sub: id, role, functions: [], aal: 'aal2', sfa: Math.floor(Date.now() / 1000), mv: 1 }), SESSION_SECRET) } };
}
const desks = await seedDesks(sql, api);
writeFileSync(new URL('./.state.json', import.meta.url), JSON.stringify({ base: BASE, files: FILES, hub: hubSrv.url, lister, renter, fresh, listings, draft, request: { id: request.id, number: request.number }, tick: TICK, staff, desks }, null, 1));
console.log('browser stack ready');

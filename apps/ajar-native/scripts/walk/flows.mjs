// The main jobs of the app, done with taps in Chromium against the test stack: join and send a rent request, answer it as
// the lister, send the photos of a check behind the renter, keep a place in a tab, lose the connection. Run after build.mjs, with the site up and walk.mjs's server:
//   DATABASE_URL=<the stack's database> node scripts/walk/flows.mjs <repo root> <out folder> [work folder of build.mjs]
import { randomBytes, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { people } from './people.mjs';
import { serve } from './serve.mjs';

const [root, out, work] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const { chromium } = createRequire(join(root, 'package.json'))('@playwright/test');
const sql = createRequire(join(root, 'package.json'))('postgres')(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
const s = JSON.parse(readFileSync(join(root, 'tests/browser/.state.json'), 'utf8'));
const { base, close } = serve(s.base, work);
const browser = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
let bad = 0, n = 0;
const errs = [];
const page = async (token) => {
  const c = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  if (token) await c.addInitScript((t) => { if (!localStorage.getItem('ajar.token')) localStorage.setItem('ajar.token', t); }, token);
  const p = await c.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errs.push(String(e)));
  return p;
};
const ok = async (name, p, fn) => {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { bad++; console.log(`FAIL ${name}\n     ${String(e).split('\n').slice(0, 6).join('\n     ')}`); }
  await p.screenshot({ path: join(out, `${String(++n).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 50)}.png`) });
};
// the words a person sees: tabs and earlier screens that stay loaded are not on the screen
const see = (p, t) => p.getByText(t).filter({ visible: true }).first().waitFor();
const tap = async (p, role, name) => { const b = p.getByRole(role, { name }).filter({ visible: true }).last(); await b.waitFor(); await b.click(); };
const day = (k) => { const d = new Date(Date.now() + k * 86400000); return { m: d.toLocaleString('en-CA', { month: 'long' }), d: d.getDate(), later: (d.getFullYear() * 12 + d.getMonth()) - (new Date().getFullYear() * 12 + new Date().getMonth()) }; };
// the calendar of the last day opens on the first day's month, so the month is turned only until the day is there
const pick = async (p, label, k) => { const t = day(k), name = new RegExp(`^${t.m} ${t.d}$`); await tap(p, 'button', new RegExp(`^${label}`)); await p.getByRole('button', { name: 'Month after' }).filter({ visible: true }).last().waitFor(); for (let i = 0; i < t.later && !(await p.getByRole('button', { name }).filter({ visible: true }).count()); i++) await tap(p, 'button', 'Month after'); await tap(p, 'button', name); };

const g = await page(), email = `walk-${randomBytes(4).toString('hex')}@example.test`;
await g.goto('/');
await ok('search from the home screen', g, async () => { await g.getByLabel('What do you need?').first().fill('tent'); await tap(g, 'button', 'Search rentals'); await tap(g, 'link', /Four person camping tent/); await see(g, 'Choose your days'); });
await ok('choose days on a calendar and see the price', g, async () => { await pick(g, 'First day', 40); await pick(g, 'Last day', 41); await tap(g, 'button', 'See the price'); await see(g, 'Service fee'); });
await ok('join on the way, and come back to the item', g, async () => {
  await tap(g, 'button', 'Sign in to send your request'); await tap(g, 'button', 'New here? Create an account');
  await g.getByLabel('Your name').fill('Wanda Walker'); await g.getByLabel('Email', { exact: true }).last().fill(email); await g.getByLabel('Password (at least 10 characters)').fill('a long walk 42');
  await tap(g, 'button', 'Create my account'); await see(g, 'Message to the lister');
});
await ok('send the rent request', g, async () => { await g.getByLabel('Message to the lister').last().fill('For a weekend at the lake.'); await tap(g, 'button', /^Send/); await see(g, /Request AJ-|Confirm your email|email/i); });
await ok('back never returns to the sign-in form', g, async () => { for (let i = 0; i < 8 && !(await g.getByRole('tab', { name: 'My Ajar' }).filter({ visible: true }).count()); i++) { if (await g.getByRole('button', { name: 'Create my account' }).filter({ visible: true }).count()) throw new Error('the form came back'); await g.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).last().click(); await g.waitForTimeout(400); } await tap(g, 'tab', 'My Ajar'); await see(g, 'Hi Wanda'); });

const q = await page();
await ok('the chat asks before an AI reads the words', q, async () => { await q.goto('/chat'); await q.getByLabel(/^Your message/).filter({ visible: true }).last().fill('Can I rent a drill for two days?'); await tap(q, 'button', 'Send'); await see(q, 'AI helps us answer here'); await tap(q, 'button', 'Allow and send'); await see(q, 'Can I rent a drill for two days?'); });

const token = randomBytes(32).toString('base64url');
await sql`select app.api('session_create', ${sql.json({ account_id: s.lister.id, token_hash: createHash('sha256').update(token).digest('hex') })})`;
const l = await page(token);
await l.goto('/');
await ok('a lister sees the request first', l, async () => { await see(l, 'Waiting for you'); await see(l, 'Your turn'); });
await ok('a tab keeps what was typed', l, async () => { await tap(l, 'tab', 'Search'); await l.getByRole('textbox', { name: 'What do you need?' }).filter({ visible: true }).first().fill('ladder'); await tap(l, 'tab', 'Home'); await tap(l, 'tab', 'Search'); if ((await l.getByRole('textbox', { name: 'What do you need?' }).filter({ visible: true }).first().inputValue()) !== 'ladder') throw new Error('the words are gone'); await tap(l, 'tab', 'Home'); });
await ok('accept with one tap', l, async () => { await tap(l, 'link', /Ravi wants to rent it/); await tap(l, 'button', 'Accept'); await see(l, /confirmed as soon as the renter pays/); });
await ok('home is up to date after going back', l, async () => { await l.getByRole('button', { name: 'Back', exact: true }).last().click(); await l.getByText(/Ravi wants to rent it/).first().waitFor({ state: 'detached' }); });
await ok('a choice opens as a list', l, async () => { await tap(l, 'tab', 'Search'); await tap(l, 'button', 'Filters'); await tap(l, 'button', /^Near(?!est)/); await l.getByLabel('Find', { exact: true }).filter({ visible: true }).last().fill('Mississ'); await tap(l, 'button', 'Mississauga'); await see(l, /Mississauga/); await l.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).last().click(); });
await ok('no connection says so and offers to try again', l, async () => { await l.context().setOffline(true); await tap(l, 'tab', 'Updates'); await see(l, /No connection/); await l.context().setOffline(false); await tap(l, 'button', 'Try again'); await see(l, 'Everything we emailed you about your rentals, listings and payments.'); });
await ok('sign out leaves no member screen', l, async () => { await tap(l, 'tab', 'More'); await tap(l, 'button', 'Sign out'); await l.getByRole('tab', { name: 'My Ajar' }).waitFor({ state: 'detached' }); await tap(l, 'tab', 'Earn'); });
// REQ-112: many photos at once, sent while the renter goes on; the check is sent once they are in
const rTok = randomBytes(32).toString('base64url'), rid = s.desks.rentals.pickup.id;
await sql`select app.api('session_create', ${sql.json({ account_id: s.desks.noor, token_hash: createHash('sha256').update(rTok).digest('hex') })})`;
const r = await page(rTok), photo = { name: 'p.jpg', mimeType: 'image/jpeg', buffer: readFileSync(join(root, 'tests/browser/photo.jpg')) };
const kept = async () => (await sql`select count(*)::int n from app.handover_photo p join app.handover h on h.id = p.handover_id where h.request_id = ${rid}`)[0].n;
let open; const gate = new Promise((go) => { open = go; });
await r.route('**/check?act=photo', async (x) => { await gate; await x.continue(); });
await r.goto(`/account/requests/${rid}/check?stage=pickup`);
let picks = 0;
await ok('many photos of a check at once', r, async () => {
  await see(r, 'Pickup check'); await see(r, /^Photos: /);
  const items = await r.getByRole('button', { name: 'Choose photos' }).filter({ visible: true }).count();
  for (let i = 0; i < items; i++) { const [c] = await Promise.all([r.waitForEvent('filechooser'), r.getByRole('button', { name: 'Choose photos' }).filter({ visible: true }).nth(i).click()]); const n = i ? 1 : 3; await c.setFiles(Array(n).fill(photo)); picks += n; await r.getByRole('button', { name: /^Remove photo/ }).nth(picks - 1).waitFor(); }
});
await ok('the check is taken while they are sent', r, async () => {
  for (const b of await r.getByRole('button', { name: 'Fine', exact: true }).filter({ visible: true }).all()) await b.click();
  await tap(r, 'button', 'Finish the pickup check'); await see(r, /saves when its photos arrive/);
  if (await kept()) throw new Error('a photo arrived before it was let through');
});
await ok('the check is finished once they are in', r, async () => {
  open();
  await r.getByText(/saves when its photos arrive/).waitFor({ state: 'detached', timeout: 20000 });
  const [h] = await sql`select completed_at from app.handover where request_id = ${rid} and stage = 'pickup' and completed_at is not null`;
  if (!h || (await kept()) !== picks) throw new Error(`finished ${!!h}, ${await kept()} of ${picks} photos`);
});
// REQ-112: the bar at the top, the Live map that asks by itself, and a bug report with its pictures behind it
const team = await people(root, s, browser), t = await page(await team.staffToken());
await t.goto('/');
await ok('the bar switches between the portals', t, async () => { await tap(t, 'button', /^Switch portal/); await tap(t, 'menuitem', 'Admin'); await tap(t, 'tab', 'Health'); await tap(t, 'button', /^Switch portal/); await tap(t, 'menuitem', 'Team'); await tap(t, 'tab', 'Requests'); });
await ok('the search under the title finds a request', t, async () => { const f = t.getByLabel('Search', { exact: true }).filter({ visible: true }).last(); await f.fill('no such rental'); await f.press('Enter'); await see(t, 'Nothing here right now.'); await f.fill(''); await f.press('Enter'); await see(t, /^AJ-/); });
await ok('someone who opens the site shows on the map by themselves', t, async () => {
  await tap(t, 'tab', 'Menu'); await tap(t, 'link', 'Visitors'); await see(t, /^0 on the site now/);
  await sql`select app.visit_seen(${sql.json({ session: 'walk-session-1', visitor: 'walk-visitor-1', event: 'page', path: '/rent/tools', lat: '43.70', lng: '-79.42', city: 'Toronto', region: 'ON', country: 'CA', device: 'phone' })})`;
  await t.getByText(/^1 on the site now/).first().waitFor({ timeout: 25000 });
});
await ok('a bug report goes with many pictures', t, async () => {
  await tap(t, 'button', 'Report a bug');
  await t.getByLabel('What happened?').fill('The map stays empty after I open it from the menu.'); await tap(t, 'button', 'Annoying');
  const [c] = await Promise.all([t.waitForEvent('filechooser'), tap(t, 'button', 'Add pictures')]); await c.setFiles([photo, photo, photo]);
  await t.getByRole('button', { name: /^Remove photo/ }).nth(2).waitFor(); await tap(t, 'button', 'Send report'); await see(t, /^Thank you/);
  for (let i = 0; ; i++) { const [b] = await sql`select jsonb_array_length(to_jsonb(b) -> 'screenshots') n, page_path from app.bug_report b where happened like 'The map stays empty%'`; if (b?.n === 3 && b.page_path === '/staff/visitors') break; if (i > 30) throw new Error(`the report has ${JSON.stringify(b)}`); await t.waitForTimeout(500); }
});
await team.sql.end();
await browser.close(); close(); await sql.end();
if (errs.length) { bad += errs.length; console.log(`script errors:\n  ${errs.join('\n  ')}`); }
console.log(bad ? `${bad} failed` : 'every flow works');
process.exit(bad ? 1 : 0);

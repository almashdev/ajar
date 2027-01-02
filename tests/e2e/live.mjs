// The live site with no keys at all (APP_ENV=production): nothing pretend answers, and every public form and sign-in works in
// a real browser. Runs after run.mjs on the same database (scripts/check-all.sh, scripts/e2e.sh). No tick runs here: on
// the live site it calls the outside services. Exit code 1 on any failure.
//   DATABASE_URL=... PORT=3108 node tests/e2e/live.mjs
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import postgres from 'postgres';

const PORT = Number(process.env.PORT ?? 3108), BASE = `http://127.0.0.1:${PORT}`, tag = randomBytes(3).toString('hex');
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const api = async (name, p = {}) => (await sql`select app.api(${name}, ${sql.json(p)}) as r`)[0].r, sha = (s) => createHash('sha256').update(s).digest('hex');
let failed = 0, passed = 0, log = '';
const ok = (name, cond, detail = '') => { if (cond) passed++; else { failed++; console.log(`FAIL ${name} ${detail}`); } };
if (existsSync('.next/static')) { cpSync('.next/static', '.next/standalone/.next/static', { recursive: true }); cpSync('public', '.next/standalone/public', { recursive: true }); }
// before the start: the pages keep their list of towns for a minute
await api('source_import', { place_id: 'ottawa', source: 'fixture', data: { elements: [{ type: 'node', id: 99100, lat: 45.43, lon: -75.68, tags: { name: `Sample Live Tools ${tag}`, shop: 'rental', rental: 'tools' } }] } });
const [{ slug }] = await sql`select slug from app.source_business where source_ref = 'node/99100'`;
// only what the server cannot start without; the stand-ins are even asked for, and must not come. APP_ENV is the image's own
const app = spawn('node', ['.next/standalone/server.js'], { env: { PATH: process.env.PATH, DATABASE_URL: process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL, PORT: String(PORT), HOSTNAME: '127.0.0.1', NODE_ENV: 'production', APP_ENV: 'production', APP_URL: BASE,
  SESSION_SECRET: randomBytes(32).toString('hex'), TICK_SECRET: randomBytes(16).toString('hex'), STORAGE_DIR: mkdtempSync(join(tmpdir(), 'ajar-live-')), PAYMENTS_PROVIDER: 'fake', FX_SOURCE: 'fake', STORAGE: 'memory' } });
app.stdout.on('data', (d) => { log += d; }); app.stderr.on('data', (d) => { log += d; });
for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const visitor = async (ip) => { const c = await browser.newContext({ reducedMotion: 'reduce', extraHTTPHeaders: { 'cf-connecting-ip': ip } }); const p = await c.newPage(); p.setDefaultTimeout(12_000); return p; };
const step = async (name, f) => { try { ok(name, (await f()) !== false); } catch (e) { ok(name, false, String(e.message ?? e).slice(0, 500)); } };
const mail = async (to, code) => (await sql`select body_text as text from app.notification_outbox where to_address = ${to} and template = ${code} order by created_at desc limit 1`)[0]?.text ?? '';
const linkIn = (text, path) => new RegExp(`${path.replace(/[/?]/g, '\\$&')}[^\\s]*`).exec(text)?.[0] ?? '/no-link-in-the-email';
const count = async (q) => Number((await q)[0].n);
try {
  const h = await (await fetch(`${BASE}/api/health`)).json();
  ok('cards are off, not pretend', h.ok && h.payments === 'off', JSON.stringify(h));
  ok('the test processor takes no event', (await fetch(`${BASE}/api/webhooks/stripe`, { method: 'POST', body: '{}' })).status === 503);
  const p = await visitor('203.0.113.10'), email = `live-${tag}@example.test`, pass = 'a long enough pass phrase 7';
  await step('create an account', async () => { await p.goto(`${BASE}/create-account`); const f = p.getByTestId('create-account'); await f.locator('[name=name]').fill('Liv Live'); await f.locator('[name=email]').fill(email); await f.locator('[name=password]').fill(pass); await f.getByRole('button', { name: 'Create my account' }).click(); await p.waitForURL(/\/account/); });
  const [{ id }] = await sql`select id from app.account where email = ${email}`;
  await step('the confirm link, pressed where the member is signed in, keeps the account as it is', async () => {
    await p.goto(BASE + linkIn(await mail(email, 'account_created'), '/verify-email?token=')); await p.getByRole('button', { name: 'Confirm my email' }).click(); await p.getByText('Your email is confirmed.').waitFor();
    return (await count(sql`select count(*) n from app.account where id = ${id} and email_verified_at is not null and password_hash is not null`)) === 1; });
  const q = await visitor('203.0.113.11');
  await step('sign in with the password', async () => { await q.goto(`${BASE}/sign-in`); const f = q.getByTestId('sign-in'); await f.locator('[name=email]').fill(email); await f.locator('[name=password]').fill(pass); await f.getByRole('button', { name: 'Sign in' }).click(); await q.waitForURL(/\/account/); });
  const w = await visitor('203.0.113.12');
  await step('sign in with an emailed link', async () => { await w.goto(`${BASE}/sign-in`); await w.locator('details:has(#si-link-email) summary').click(); await w.locator('#si-link-email').fill(email); await w.getByRole('button', { name: 'Email me a link' }).click();
    let t = ''; for (let i = 0; i < 40 && !t; i++) { await w.waitForTimeout(150); t = await mail(email, 'account_sign_in_link'); }
    await w.goto(BASE + linkIn(t, '/sign-in/link?token=')); await w.getByRole('button', { name: 'Sign me in' }).click(); await w.waitForURL(/\/account$/); });
  const x = await visitor('203.0.113.13');
  await step('a forgotten password', async () => { await x.goto(`${BASE}/reset-password`); await x.locator('#rp-email').fill(email); await x.getByRole('button', { name: 'Email me the link' }).click();
    let t = ''; for (let i = 0; i < 40 && !t; i++) { await x.waitForTimeout(150); t = await mail(email, 'account_password_reset'); }
    await x.goto(BASE + linkIn(t, '/update-password?token=')); await x.locator('[name=password]').fill(`${pass} two`); await x.getByRole('button', { name: 'Save and sign in' }).click(); await x.waitForURL(/\/account/); });
  const v = await visitor('203.0.113.14'); let sent = null;
  v.on('request', (r) => { if (r.method() === 'POST' && r.headers()['next-action'] && r.url().endsWith('/contact')) sent = r; });
  const lead = async (path, form, who, press) => { await v.goto(BASE + path); const f = v.getByTestId(`lead-${form}`); await f.locator('[name=name]').fill('Vic Visitor'); await f.locator('[name=email]').fill(who); await f.locator('[name=message]').fill('A question from the live check.'); await f.getByRole('button', { name: press }).click();
    for (let i = 0; i < 40; i++) { if (await count(sql`select count(*) n from app.lead where email = ${who}`)) return true; await v.waitForTimeout(150); } throw new Error(`no lead: ${(await f.innerText()).slice(-200)}`); };
  await step('the contact form', () => lead('/contact', 'contact', `c-${tag}@example.test`, 'Send message'));
  await step('the form for new listers', () => lead('/list-your-items', 'lister', `l-${tag}@example.test`, 'Ask about listing'));
  await step('the same message from a program is refused', async () => { const h0 = sent.headers(), body = sent.postDataBuffer(), leads = () => count(sql`select count(*) n from app.lead where email = ${`c-${tag}@example.test`}`), before = await leads();
    const post = (extra) => fetch(`${BASE}/contact`, { method: 'POST', body, headers: { 'content-type': h0['content-type'], 'next-action': h0['next-action'], accept: h0.accept ?? '*/*', 'cf-connecting-ip': '203.0.113.99', ...extra } }).then((r) => r.text());
    const bare = await post({}), other = await post({ origin: 'https://other.example.test' });
    return !/"ok":true/.test(bare) && !/"ok":true/.test(other) && (await leads()) === before; });
  await step('tell me when one is listed', async () => { await v.goto(`${BASE}/search?q=zzqx+kayak+rack`); const f = v.getByTestId('wanted-form'); await f.locator('[name=title]').fill(`Kayak rack ${tag}`); await f.getByRole('textbox', { name: 'First day' }).fill(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)); await f.locator('[name=email]').fill(`w-${tag}@example.test`); await f.getByRole('button', { name: 'Tell me when one is listed' }).click(); await v.getByText(/Saved\. We email you/).waitFor(); });
  await step('a note about a shop', async () => { await v.goto(`${BASE}/shops/${slug}`); await v.locator('details.shop-claim summary').click(); const f = v.getByTestId('shop-note'); await f.getByLabel('What can we do?').selectOption('fix'); await f.getByLabel('Your name').fill('Olive Owner'); await f.getByLabel('Your email').fill(`o-${tag}@example.test`); await f.getByRole('button', { name: 'Send to our team' }).click(); await v.getByText(/A person on our team checks this/).waitFor(); });
  await step('claim a shop: the answer comes, and an address that is no proof waits for a person', async () => { await v.goto(`${BASE}/claim?shop=${slug}`); await v.getByLabel('Your work email').fill(`k-${tag}@example.test`); await v.getByLabel('Your name').fill('Kim Keeper'); await v.getByRole('button', { name: 'Send me the link' }).click(); await v.getByTestId('claim-sent').waitFor();
    return (await count(sql`select count(*) n from app.biz_claim where email = ${`k-${tag}@example.test`} and status = 'check'`)) === 1 && (await count(sql`select count(*) n from app.notification_outbox where to_address = ${`k-${tag}@example.test`}`)) === 0; });
  await sql`select app.investor('investor_save', ${sql.json({ staff: '00000000-0000-4000-8000-0000000000a1', name: 'Ivy Investor', email: `ivy-${tag}@example.test` })})`;
  await step('the investor sign-in', async () => { await v.goto(`${BASE}/investor/sign-in`); await v.locator('input[type=email]').fill(`ivy-${tag}@example.test`); await v.locator('main form button, form button').first().click();
    let t = ''; for (let i = 0; i < 40 && !t; i++) { await v.waitForTimeout(150); t = (await sql`select body_text as text from app.notification_outbox where to_address = ${`ivy-${tag}@example.test`}`)[0]?.text ?? ''; }
    await v.goto(BASE + linkIn(t, '/investor/in/')); await v.getByRole('button', { name: 'Open the investor portal' }).click(); await v.waitForURL(/\/investor$/); });
  await step('a payment shows the e-Transfer steps and no card form', async () => {
    await sql`update app.setting set value = '"pay@example.test"' where key = 'etransfer_email'`;
    await x.goto(`${BASE}/account/gift-cards`); const f = x.getByTestId('gift-buy'); await f.locator('[name=recipient_name]').fill('Gia Gift'); await f.locator('[name=recipient_email]').fill(`gift-${tag}@example.test`); await f.getByRole('button', { name: 'Continue to payment' }).click(); await x.waitForURL(/\/pay\//);
    const t = await x.locator('main').innerText();
    return t.includes('Interac e-Transfer') && (await x.getByTestId('etransfer').count()) === 1 && (await x.getByTestId('pay-form').count()) === 0 && !/Pay by card|card details|Test card/.test(t) || (() => { throw new Error(t.slice(0, 400)); })(); });
  ok('the Almash button is hidden', !(await (await fetch(`${BASE}/sign-in`)).text()).includes('almash-sign-in'));
} catch (e) { console.log('live check crashed:', e); failed++; }
await browser.close(); app.kill('SIGTERM'); await sql.end(); if (failed) console.log(log.split('\n').slice(-25).join('\n'));
console.log(`live mode: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);

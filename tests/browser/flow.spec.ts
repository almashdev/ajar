import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { test, expect, type Page } from '@playwright/test';
import { cleanItem } from '@almash/kit/supply';
import { noOverflow, pageIsSound, signInAs, signInStaff, tick, type Who } from './helpers';

// REQ-031: a request nobody answers is passed on until someone says yes; the leads page of a member and of a claimed shop;
// staff phone a shop that has not joined; stays, boats, jet skis and chauffeurs of both sites; a car goes to CarmaCars.ca.
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(async () => { await sql.end(); });
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } }); });
const api = async <T = { id: string }>(name: string, p: Record<string, unknown>) => (await sql`select app.api(${name}, ${sql.json(p as never)}) as r`)[0]!.r as T;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
// the import joins two shops with one phone number, so each run makes its own
const phone = () => `+1 555 01${String(randomBytes(4).readUInt32BE() % 1e7).padStart(7, '0')}`;
const tag = () => randomBytes(4).toString('hex');
const sound = async (page: Page) => { await pageIsSound(page); await noOverflow(page); };
async function member(name: string): Promise<Who> {
  const email = `${name.toLowerCase()}-${tag()}@example.test`, token = randomBytes(24).toString('hex');
  const { id } = await api('account_register', { email, name: `${name} Sample`, password_hash: 'x' });
  await sql`update app.account set email_verified_at = now() where id = ${id}`;
  await api('session_create', { account_id: id, token_hash: createHash('sha256').update(token).digest('hex') });
  return { id, email, token };
}
async function listing(who: Who, title: string, price: string, category = 'music-gear', place = 'ottawa', publish = true) {
  const { id } = await api('listing_start', { account_id: who.id });
  await api('listing_save', { account_id: who.id, id, fields: { title, category_id: category, place_id: place, condition: 'good', price_day: price, description: 'Clean, complete and ready to use. Comes with everything you need for a weekend and a short guide.' } });
  for (let i = 0; i < 3; i++) await sql`insert into app.listing_photo (listing_id, sort, storage_key, content_type, bytes) values (${id}, ${i}, ${`listing/${id}/${i}.jpg`}, 'image/jpeg', 1000)`;
  if (publish) { await sql`select app.listing_publish(${id}::uuid)`; }
  return { id, slug: (await sql`select slug from app.listing where id = ${id}`)[0]!.slug as string };
}
const late = (chain: string) => sql`update app.item_ask set due_at = now() - interval '1 minute' where chain_id = ${chain} and status = 'waiting'`;
const as = async (page: Page, who: Who) => { await page.context().clearCookies(); await signInAs(page.context(), who); };
const press = async (page: Page, name: string, at = page.locator('main')) => { await at.getByRole('button', { name, exact: true }).first().click(); };

test('passed on, a dearer one only with a yes, the first yes wins', async ({ page }) => {
  test.setTimeout(150_000);
  const [r, a, b, c] = [await member('Rhea'), await member('Abel'), await member('Bea'), await member('Cora')], t = tag();
  // each run has its own category, so runs and widths never meet
  await sql`insert into app.category (id, name, blurb, examples, sort) values (${`flow-${t}`}, ${`Flow ${t}`}, 'Things for one test only, made up.', 'nothing', 900)`;
  const cat = `flow-${t}`, la = await listing(a, `Amp stack ${t}`, '30', cat);
  await listing(b, `Small amp ${t}`, '25', cat); await listing(c, `Grand amp ${t}`, '90', cat);
  await as(page, r);
  await page.goto(`/listing/${la.slug}`);
  await expect(page.getByTestId('pass-on')).toContainText('The first yes wins');
  const { id } = await api('request_create', { slug: la.slug, account_id: r.id, start: day(9), end: day(10), message: 'For a small show' });
  await tick(page); await late(id); await tick(page);
  await page.goto('/account/leads');
  const chain = page.getByTestId('chain').first();
  await expect(chain.locator('.chain-steps li')).toHaveCount(2);
  await expect(chain).toContainText('Waiting for confirmation');
  await sound(page);
  await late(id); await tick(page); await page.reload();
  await expect(chain).toContainText(`Grand amp ${t}`);
  await expect(chain.locator('.chain-steps li')).toHaveCount(2);
  await sound(page);
  await press(page, 'Yes, request it', chain);
  await expect(chain).toContainText('Waiting for confirmation');
  await tick(page); await page.reload();
  await expect(chain.locator('.chain-steps li')).toHaveCount(3);
  // the second lister says yes from the leads page
  await as(page, b); await page.goto('/account/leads');
  await expect(page.getByTestId('leads-summary')).toContainText('Waiting for you');
  await sound(page);
  await press(page, 'Yes', page.getByTestId('leads-to-me'));
  await expect(page.getByTestId('leads-to-me')).toContainText('You said yes');
  await as(page, a); await page.goto('/account/leads');
  await expect(page.getByTestId('leads-to-me')).toContainText('Taken by another lister');
  await as(page, r); await page.goto('/account/leads');
  await expect(chain).toContainText('You have a yes');
  await tick(page);
  const codes = (await sql`select template, to_address from app.notification_outbox where to_address = any (${[r.email, a.email, c.email]})`).map((x) => `${x.template}:${String(x.to_address).split('-')[0]}`);
  for (const x of ['renter_request_passed:rhea', 'renter_price_question:rhea', 'lister_request_taken:abel', 'lister_request_taken:cora']) expect(codes).toContain(x);
  await sql`update app.category set active = false where id = ${cat}`;
});

test('a claimed shop offers a price and the renter accepts; an item to finish becomes a draft', async ({ page }) => {
  test.setTimeout(90_000);
  const r = await member('Rio'), s = await member('Sol'), ref = `node/9${Date.now()}`;
  await api('source_import', { place_id: 'ottawa', source: 'fixture', data: { elements: [{ type: 'node', id: Number(ref.slice(5)), lat: 45.42, lon: -75.69, tags: { name: `Sample Sound ${tag()}`, shop: 'rental', rental: 'av', phone: phone() } }] } });
  const [i] = await sql`update app.source_business b set claimed_at = now(), account_id = ${s.id} from app.source_item i where i.business_id = b.id and b.source_ref = ${ref} returning i.id`;
  await as(page, r); await page.goto(`/request/${i!.id}`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Phone', { exact: true }).fill('+1 555 0100124');
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByTestId('ask-sent')).toBeVisible();
  await as(page, s); await page.goto('/account/leads');
  const lead = page.getByTestId('leads-to-me').locator('li').first();
  await lead.getByText('Suggest a price or other days').click();
  await sound(page);
  await lead.getByLabel('Price for all the days ($)').fill('70');
  await press(page, 'Send my offer', lead);
  await expect(lead).toContainText('You answered, the renter decides');
  await page.getByTestId('finish-item').first().getByRole('button').click();
  await expect(page).toHaveURL(/\/account\/listings\/[0-9a-f-]{36}$/);
  await expect(page.getByLabel('Title')).not.toHaveValue('');
  await as(page, r); await page.goto('/account/leads');
  await expect(page.getByTestId('chain').first()).toContainText(/\$70(\.00)? for all the days/);
  await sound(page);
  await press(page, 'Accept', page.getByTestId('chain').first());
  await expect(page.getByTestId('chain').first()).toContainText('You have a yes');
});

test('staff phone a shop that has not joined; the invitations stay off and show the email', async ({ page }) => {
  test.setTimeout(90_000);
  const r = await member('Rae'), name = `Sample Stage ${tag()}`, id = Date.now();
  await api('source_import', { place_id: 'kingston', source: 'fixture', data: { elements: [{ type: 'node', id, lat: 44.23, lon: -76.48, tags: { name, shop: 'rental', rental: 'formal_wear', phone: phone(), email: `stage-${id}@example.test` } }] } });
  const [i] = await sql`select i.id from app.source_item i join app.source_business b on b.id = i.business_id where b.source_ref = ${`node/${id}`}`;
  await api('item_ask_create', { account_id: r.id, item_id: i!.id, start: day(5), end: day(6), phone: '+15550100125' });
  await tick(page);
  await signInStaff(page, '/staff/sourcing');
  await expect(page.getByTestId('invite-state')).toContainText('Off: nothing is sent');
  await page.getByText('See the email').click();
  await expect(page.getByTestId('invite-preview')).toBeVisible();
  await expect(page.frameLocator('[data-testid=invite-preview]').getByText('Remove my business')).toBeVisible();
  await noOverflow(page);
  const row = page.getByTestId('lead-call').locator('.row', { hasText: name });
  page.on('dialog', (x) => void x.accept());
  await row.getByRole('button', { name: 'It said yes' }).click();
  await expect(page.getByTestId('lead-call').locator('.row', { hasText: name })).toHaveCount(0);
  await as(page, r); await page.goto('/account/leads');
  await expect(page.getByTestId('chain').first()).toContainText('You have a yes');
  const [n] = await sql`select count(*)::int as n from app.notification_outbox where to_address = ${`stage-${id}@example.test`}`;
  expect(n!.n, 'nothing is sent to the shop').toBe(0);
});

test('stays, boats, jet skis and chauffeurs of both sites, and our own feed', async ({ page }) => {
  test.setTimeout(120_000);
  const o = await member('Omar'), t = tag(), cabin = await listing(o, `Lake cabin ${t}`, '150', 'stays', 'toronto');
  await listing(o, `Life jackets ${t}`, '9', 'boats-watercraft', 'toronto');
  // this test is the only one that writes the other site's items, and keeps the ones the other width wrote
  const old = (await sql`select id, kind, title, business, town, region, country, lat::float, lng::float, price_cents::int, price_unit, photos, url, claimed, updated_at from app.feed_item where hidden_at is null`) as unknown as Array<Record<string, unknown>>;
  const one = (id: string, kind: string, title: string, price: number | null) => ({ id, kind, title, business: 'Sample Marina', town: 'Toronto', region: 'ON', country: 'CA', lat: 43.65, lng: -79.38, price_cents: price, price_unit: price ? 'day' : null, photos: [], url: `https://boook.ca/l/${id}`, claimed: false, updated_at: '2026-12-01T00:00:00Z' });
  await api('feed_save', { home: 'boook', items: [...old, one(`p-${t}`, 'boat', `Pontoon ${t}`, 30000), one(`j-${t}`, 'jet_ski', `Jet ski ${t}`, null)] });
  await page.goto(`/stays-boats-chauffeurs?q=${t}`);
  const grid = page.getByTestId('results'), cards = grid.locator('.fc');
  await expect(cards, 'the cabin, the life jackets, the pontoon and the jet ski').toHaveCount(4);
  await expect(page.locator('main')).toContainText('The others open on Boook.ca');
  const boat = grid.locator('[data-src=boook]', { hasText: `Pontoon ${t}` });
  await expect(boat.getByRole('link')).toHaveAttribute('href', `https://boook.ca/l/p-${t}`);
  await expect(grid.locator('[data-src=listing]', { hasText: 'Lake cabin' }).getByRole('link')).toHaveAttribute('href', `/listing/${cabin.slug}`);
  await sound(page);
  await page.getByLabel('Kind').getByRole('link', { name: 'Jet skis' }).click();
  await expect(grid).toContainText('Price on request');
  await expect(grid).not.toContainText(`Pontoon ${t}`);
  for (const p of [`/rent?q=${t}`, `/search?q=${t}`, `/rent/boats-watercraft?q=${t}`]) { await page.goto(p); await expect(grid, p).toContainText(`Pontoon ${t}`); await sound(page); }
  await expect(async () => { await page.goto('/'); await expect(grid.locator('[data-src=boook]').first()).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 80_000 });
  await sound(page);
  const f = await page.request.get('/api/public/supply?v=1'); expect(f.status()).toBe(200);
  const j = await f.json() as { v: number; items: Array<Record<string, unknown>>; next: string | null }, mine = j.items.filter((x) => String(x.title).includes(t));
  expect(mine).toHaveLength(1);
  expect(cleanItem(mine[0], 'ajar', new URL(String(mine[0]!.url)).origin)).not.toBeNull();
  expect(JSON.stringify(j)).not.toMatch(/boook\.ca|example\.test/);
  expect((await page.request.get('/api/public/supply?cursor=x')).status()).toBe(400);
});

test('a car is not published here: the lister is sent to the owner page', async ({ page }) => {
  const o = await member('Cal'), l = await listing(o, '2021 Honda Civic', '60', 'vehicles-trailers', 'toronto', false);
  await as(page, o); await page.goto(`/account/listings/${l.id}`);
  await page.getByTestId('publish').click();
  await expect(page.getByTestId('car-note')).toContainText('CarmaCars.ca');
  await expect(page.getByTestId('car-note').getByRole('link')).toHaveAttribute('href', /\/list-your-car$/);
  await noOverflow(page);
  const [s] = await sql`select status from app.listing where id = ${l.id}`;
  expect(s!.status).toBe('draft');
  if (!(await page.getByTestId('car-agree').count())) return; // a car list of another server: nothing is sent from here
  await expect(page.getByTestId('car-agree')).toContainText('my name, email address and phone number');
  await page.getByTestId('car-agree').getByRole('button').click();
  await expect(page.getByTestId('car-state')).toContainText('on its way to CarmaCars.ca');
  await noOverflow(page); await sound(page);
  const [a] = await sql`select agreed_text from app.car_sent where listing_id = ${l.id}`;
  expect(a!.agreed_text).toContain('I agree that Ajar sends this car');
  await page.getByTestId('car-state').getByRole('button').click();
  await expect(page.getByTestId('car-note')).toBeVisible();
});

test('a forbidden thing is refused with a plain reason; a night for a stay', async ({ page }) => {
  const o = await member('Fay'), l = await listing(o, 'Hunting rifle with scope', '60', 'sports', 'toronto', false);
  await as(page, o); await page.goto(`/account/listings/${l.id}`);
  await page.getByTestId('publish').click();
  await expect(page.getByText(/The title says "rifle"\. Ajar does not allow weapons/)).toBeVisible();
  await sound(page);
  expect((await sql`select status from app.listing where id = ${l.id}`)[0]!.status).toBe('draft');
  const s = await listing(o, `Sample cabin ${tag()}`, '80', 'stays', 'toronto');
  await page.goto(`/account/listings/${s.id}`);
  await expect(page.getByText('Price per night (CAD)')).toBeVisible();
  for (const path of [`/listing/${s.slug}`, '/account', '/rent/stays']) { await page.goto(path); await expect(page.locator('main')).toContainText(/\$80(\.00)?\s*a night/); }
});

test('members block each other: no request, no message, no notice, and an undo', async ({ page }) => {
  const o = await member('Bea'), r = await member('Rob'), l = await listing(o, `Sample keyboard ${tag()}`, '25');
  const q = await api<{ id: string }>('request_create', { slug: l.slug, account_id: r.id, start: day(8), end: day(9) });
  await as(page, o); await page.goto(`/account/requests/${q.id}`);
  const b = page.getByTestId('block-member');
  await b.locator('summary').click();
  await sound(page);
  await b.getByRole('button', { name: 'Block this renter' }).click();
  await expect(page.getByText(/Blocked\. Rob cannot ask/).first()).toBeVisible();
  await expect(b).toContainText('You blocked this renter');
  await expect(b.getByRole('button', { name: 'Unblock' })).toBeVisible();
  await as(page, r); await page.goto(`/account/requests/${q.id}`);
  await expect(page.locator('main')).not.toContainText(/blocked/i);
  await page.getByTestId('message-form').getByRole('textbox').fill('Hello there');
  await page.getByTestId('message-form').getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText(/closed to new messages/)).toBeVisible();
  const mail = await sql`select count(*)::int as n from app.notification_outbox where to_jsonb(notification_outbox)::text ilike ${`%${r.email}%`} and to_jsonb(notification_outbox)::text ilike '%block%'`;
  expect(mail[0]!.n).toBe(0);
  await as(page, o); await page.goto('/account/privacy');
  await sound(page);
  await expect(page.getByTestId('blocked')).toContainText('Rob');
  await page.getByTestId('blocked').getByRole('button', { name: 'Unblock' }).click();
  await expect(page.getByTestId('blocked')).toHaveCount(0);
  expect((await sql`select count(*)::int as n from app.member_block where blocker_id = ${o.id}`)[0]!.n).toBe(0);
});

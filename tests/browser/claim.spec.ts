import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { test, expect, type Page } from '@playwright/test';
import { noOverflow, pageIsSound, signInAs, signInStaff, state, tick } from './helpers';

// "Claim this business" (platform REQ-112), as a shop does it: the page of a shop nobody runs yet, the link in the email, the
// steps, and an open account with the request that was waiting. Then what a stranger gets, and Admin's undo.
const S = state();
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const api = async <T,>(name: string, p: Record<string, unknown> = {}) => (await sql`select app.api(${name}, ${sql.json(p as never)}) as r`)[0]!.r as T;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const w = () => test.info().project.name.replace(/\D/g, '');
const sound = async (page: Page) => { await pageIsSound(page); await noOverflow(page); };
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ajar-${w()}-${name}.png`, fullPage: true }); };
let run = '';
const slugOf = (p: string) => `sample-${p}-rentals-${run}`;
async function shop(p: string): Promise<void> {
  const slug = slugOf(p), site = `https://${slug}.example.test/`;
  const [a] = await sql`insert into app.account (email, name, lister_status, lister_type, marketing_email) values (${`b-${randomUUID().replace(/-/g, '').slice(0, 16)}@sourced.ajar.rent`}, ${slug}, 'approved', 'business', false) returning id`;
  const [b] = await sql`insert into app.source_business (source, source_ref, name, place_id, lat, lng, account_id, listed, slug, website, phone, site_state, site_read_at) values ('fixture', ${slug}, ${`Sample ${p[0]!.toUpperCase()}${p.slice(1)} Rentals ${run}`}, 'toronto', 43.65, -79.38, ${a!.id}, true, ${slug}, ${site}, '555-555-0100', 'ok', now()) returning id`;
  await sql`insert into app.source_item (business_id, tag, title, category_id) select ${b!.id}, 'party', label || ' rental', category_id from app.source_tag where tag = 'party'`;
  await sql`insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents) select ${b!.id}, 'party', 'Sample claim tent', category_id, ${`t${slug.replace(/-/g, '')}`}, 5000 from app.source_tag where tag = 'party'`;
}
/** The newest link we emailed to this address. */
const mailed = async (to: string) => { const [m] = await sql`select body_text as t from app.notification_outbox where to_address = ${to} and template like 'shop_claim%' order by created_at desc limit 1`; return /\/claim\/([0-9a-f]{64})/.exec(m?.t ?? '')?.[1] ?? null; };
test.beforeAll(async () => {
  run = `${w()}-${Date.now().toString(36).slice(-4)}`;
  await shop('willow'); await shop('birch');
  const [i] = await sql`select i.id from app.source_item i join app.source_business b on b.id = i.business_id where b.slug = ${slugOf('willow')} and i.ref is null`;
  await api('item_ask_create', { account_id: S.renter.id, item_id: i!.id, start: day(20), end: day(22), message: `Birthday secret ${run}`, phone: '+15550100126' });
});
test.afterAll(async () => { await sql.end(); });
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } }); });
/** The list of shops is held for a minute or two: wait until the site knows this one. */
async function open(page: Page, path: string): Promise<void> { await expect(async () => { expect((await page.goto(path))?.status()).toBe(200); }).toPass({ timeout: 150_000, intervals: [3000] }); }

test('a shop claims its page: link, details, password, terms, and the request that was waiting', async ({ page, context }) => {
  test.setTimeout(300_000);
  const slug = slugOf('willow'), mail = `pat@${slug}.example.test`;
  await open(page, `/shops/${slug}`);
  await sound(page); await shot(page, '1-unclaimed');
  expect(await page.content(), 'nothing of the request shows before a claim').not.toContain('Birthday secret');
  await page.getByTestId('claim-this').getByRole('link', { name: 'Claim this business' }).click();
  await expect(page.getByTestId('claim-start')).toBeVisible();
  await sound(page); await shot(page, '2-start');
  await page.getByLabel('Your work email').fill(mail);
  await page.getByLabel('Your name').fill('Pat Sample');
  await page.getByRole('button', { name: 'Send me the link' }).click();
  await expect(page.getByTestId('claim-sent')).toBeVisible();
  await sound(page); await shot(page, '3-sent');
  await expect(async () => { expect(await mailed(mail)).toBeTruthy(); }).toPass();
  const token = (await mailed(mail))!;

  await page.goto(`/claim/${token}`);
  await expect(page.locator('h1')).toContainText('Willow');
  expect(await page.content()).not.toContain('Birthday secret');
  await sound(page); await shot(page, '4-link');
  await page.getByRole('button', { name: 'Claim my business' }).click();
  await expect(page).toHaveURL(/\/claim\/setup$/);
  await expect(page.getByLabel('Business name')).toHaveValue(/Sample Willow Rentals/);
  await sound(page); await shot(page, '5-details');
  expect((await page.request.get('/account/leads', { maxRedirects: 0 })).status(), 'no account is signed in yet').toBeGreaterThanOrEqual(300);
  await page.getByLabel(/What you do/).fill('Tents and tables for parties.');
  await page.getByRole('button', { name: 'Save and go on' }).click();
  await expect(page.getByLabel(/^Password/)).toBeVisible();

  // they leave and come back on another device: the used link offers a new one, and that one goes on at the same step
  await context.clearCookies();
  await page.goto(`/claim/${token}`);
  await expect(page.getByTestId('claim-again')).toBeVisible(); await shot(page, '6-used-link');
  await sql`update app.biz_claim_link set created_at = created_at - interval '1 hour'`; await sql`update app.biz_claim set last_mail_at = last_mail_at - interval '1 hour'`;
  await page.getByRole('button', { name: 'Send a new link' }).click();
  await expect(async () => { expect(await mailed(mail)).not.toBe(token); }).toPass();
  await page.goto(`/claim/${await mailed(mail)}`);
  await page.getByRole('button', { name: 'Go on where I left off' }).click();
  await page.getByLabel(/^Password/).fill('short');
  await page.getByRole('button', { name: 'Save and go on' }).click();
  await expect(page.getByTestId('claim-steps')).toContainText('Choose a password');
  await sound(page); await shot(page, '7-password');
  await page.getByLabel(/^Password/).fill('a long password 1');
  await page.getByRole('button', { name: 'Save and go on' }).click();
  await expect(page.getByLabel(/I agree to these terms/)).toBeVisible();
  await sound(page); await shot(page, '8-terms');
  await page.getByLabel(/I agree to these terms/).check();
  await page.getByLabel('Type your full name to sign').fill('Pat Sample');
  await page.getByRole('button', { name: 'Sign and open my account' }).click();

  await expect(page).toHaveURL(/\/account\/leads/);
  await expect(page.getByTestId('lead-yes').first()).toBeVisible();
  await expect(page.locator('main'), 'a business reads what was asked for, never the free text').not.toContainText('Birthday secret');
  await expect(page.getByText('Your lister details are incomplete'), 'the steps asked for all that is needed').toHaveCount(0);
  await sound(page); await shot(page, '9-account');
  await page.getByTestId('lead-yes').first().getByRole('button', { name: 'Yes' }).click();
  await expect(async () => { expect((await sql`select status from app.item_ask where message = ${`Birthday secret ${run}`}`)[0]!.status).toBe('answered'); }).toPass();
  await page.reload(); await shot(page, '10-replied');
  // add an item of their own
  await page.goto('/account');
  await expect(page.locator('main')).toContainText('Sample claim tent');
  await sound(page); await shot(page, '11-items');
  await page.goto('/account/listings/new'); await expect(page).toHaveURL(/\/account\/listings\/(?!new)/);
  await page.getByLabel(/^(Title|Name|What)/).first().fill('Folding tables, set of ten'); await sound(page); await shot(page, '12-new-item');
  // the page and the link say so
  await page.goto(`/claim/${token}`); await expect(page.locator('h1')).toHaveText('This page is claimed'); await shot(page, '13-done-link');
  await open(page, `/claim?shop=${slug}`);
  await expect(async () => { await page.goto(`/claim?shop=${slug}`); await expect(page.locator('h1')).toContainText('is on Ajar', { timeout: 1000 }); }).toPass({ timeout: 130_000 });

  // staff see the proof, and Admin takes it back
  await context.clearCookies();
  await signInStaff(page, '/staff/sourcing');
  const row = page.getByTestId('claim-row').filter({ hasText: mail });
  await expect(row).toContainText("link to an address at its website's domain");
  await sound(page); await row.scrollIntoViewIfNeeded(); await shot(page, '14-staff');
  await row.getByText('Undo this claim').first().click();
  await row.getByLabel('What was wrong?').fill('The shop phoned: this was a former helper.');
  page.once('dialog', (d) => void d.accept());
  await row.getByRole('button', { name: 'Undo this claim' }).click();
  const sure = page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: /Undo|Yes/ }); if (await sure.count()) await sure.first().click();
  await expect(async () => { expect((await sql`select claimed_at from app.source_business where slug = ${slug}`)[0]!.claimed_at).toBeNull(); }).toPass();
  expect((await sql`select count(*)::int as n from app.listing where title = 'Folding tables, set of ten' and status <> 'archived' and account_id = (select account_id from app.source_business where slug = ${slug})`)[0]!.n).toBe(0);
});

test('a stranger gets the same answer and no link; a document reaches staff, who send the link', async ({ page, context }) => {
  test.setTimeout(300_000);
  const slug = slugOf('birch'), mail = `birch.${run}@gmail.com`;
  await open(page, `/claim?shop=${slug}`);
  await page.getByLabel('Your work email').fill(mail);
  await page.getByLabel('Your name').fill('Robin Sample');
  await page.getByRole('button', { name: 'Send me the link' }).click();
  await expect(page.getByTestId('claim-sent')).toContainText('If that address belongs to this business, a link is in its inbox now.');
  await page.waitForTimeout(1500);
  expect(await mailed(mail)).toBeNull();
  await page.locator('input[name=doc]').setInputFiles({ name: 'licence.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<html>not a pdf</html>') });
  await page.getByTestId('claim-doc').getByRole('button', { name: 'Send the document' }).click();
  await expect(page.getByTestId('claim-doc')).toContainText('Send a PDF, JPEG or PNG.');
  await page.locator('input[name=doc]').setInputFiles({ name: 'licence.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF') });
  await page.getByTestId('claim-doc').getByRole('button', { name: 'Send the document' }).click();
  await expect(page.getByText('We look at it and answer by email.')).toBeVisible();
  const [c] = await sql`select c.id, f.id as file, f.file ->> 'key' as key from app.biz_claim c join app.biz_claim_file f on f.claim_id = c.id where c.email = ${mail}`;
  expect((await page.request.get(`/media/${c!.key}`)).status()).toBe(404);
  expect((await page.request.get(`/staff/file?kind=claim&id=${c!.file}`)).status()).toBe(401);

  await context.clearCookies();
  await signInStaff(page, '/staff/sourcing');
  const row = page.getByTestId('claim-row').filter({ hasText: mail });
  await expect(row).toContainText('Needs a check'); await shot(page, '15-staff-check');
  expect((await page.request.get(`/staff/file?kind=claim&id=${c!.file}`)).headers()['content-type']).toBe('application/pdf');
  await row.getByText('The document is right: send the link').first().click();
  await row.getByLabel('What does the document show?').fill('A licence in the name of the shop.');
  await row.getByRole('button', { name: 'The document is right: send the link' }).click();
  await expect(async () => { expect(await mailed(mail)).toBeTruthy(); }).toPass();
  // "I did not ask for this" ends it, and the job sends nothing more
  await context.clearCookies();
  const token = await mailed(mail);
  await page.goto(`/claim/${token}?stop=1`); await sound(page);
  await page.getByRole('button', { name: 'Stop these emails' }).click();
  await expect(page.getByText('We will not write to you about this again.')).toBeVisible();
  await sql`update app.biz_claim set remind_from = now() - interval '3 days', last_mail_at = now() - interval '3 days' where id = ${c!.id}`;
  await tick(page);
  expect((await sql`select count(*)::int as n from app.notification_outbox where to_address = ${mail} and template = 'shop_claim_reminder'`)[0]!.n).toBe(0);
});

test('a dead link, and removing the shop from the link', async ({ page, context }) => {
  test.setTimeout(200_000);
  await page.goto(`/claim/${'0'.repeat(64)}`); await expect(page.locator('h1')).toHaveText('This link is no longer active'); await sound(page);
  await page.goto('/claim/setup'); await expect(page.locator('h1')).toHaveText('These steps are closed'); await sound(page);
  const slug = slugOf('birch'), mail = `hello@${slug}.example.test`;
  await open(page, `/claim?shop=${slug}`);
  await page.getByLabel('Your work email').fill(mail); await page.getByLabel('Your name').fill('Robin Sample');
  await page.getByRole('button', { name: 'Send me the link' }).click();
  await expect(async () => { expect(await mailed(mail)).toBeTruthy(); }).toPass();
  await page.goto(`/claim/${await mailed(mail)}?remove=1`);
  await page.getByRole('button', { name: 'Remove my business' }).click();
  await expect(page).toHaveURL(/done=removed/);
  await expect(page.locator('main')).toContainText('The business is removed from Ajar and we will not write again.');
  expect((await sql`select status from app.biz_claim where email = ${mail}`)[0]!.status).toBe('ended');
  // a claimed shop stays: the page says so, and its link opens where the items are
  await signInAs(context, S.lister);
  await page.goto('/claim/x?done=stays'); await expect(page.locator('main')).toContainText('so it stays');
  const to = await page.getByRole('link', { name: 'Sign in to take its items down' }).getAttribute('href');
  expect((await page.goto(new URL(to!, S.base).searchParams.get('next')!))?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: /My listings/ })).toBeVisible();
});

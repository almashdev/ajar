import { createHash, randomBytes, randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { test, expect, type Page } from '@playwright/test';
import { pageIsSound, readNews, signInAs, signInRole, signInStaff, state, type Who } from './helpers';

// Accounts and lister papers (0293) at both widths: two accounts of one person become one, a lister's document is sent back and sent
// again, program terms are signed, an Admin looks at every page and changes nothing, and Finance sees the end of a number.
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const api = async <T,>(name: string, p: Record<string, unknown>) => (await sql`select app.api(${name}, ${sql.json(p as never)}) as r`)[0]!.r as T;
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true }) : null);
const set = (key: string, v: boolean) => sql`update app.setting set value = ${String(v)}::jsonb where key = ${key}`;
async function member(name: string, lister = false): Promise<Who> {
  const email = `${name.split(' ')[0]!.toLowerCase()}-${randomUUID().slice(0, 8)}@example.test`, { id } = await api<{ id: string }>('account_register', { email, name, password_hash: 'x' }), token = randomBytes(24).toString('hex');
  await sql`update app.account set email_verified_at = now(), password_hash = null, phone = '+15550100123', lister_status = ${lister ? 'approved' : 'none'} where id = ${id}`;
  await api('session_create', { account_id: id, token_hash: sha(token) });
  return { id, email, token };
}

test('a member joins a second account, and changes the address', async ({ page, context }) => {
  const a = await member('Jo Main'), b = await member('Jo Second'), slug = state().listings[0]!.slug;
  await sql`insert into app.saved_listing (account_id, listing_id) select ${b.id}, id from app.listing where slug = ${slug}`;
  await signInAs(context, a);
  await page.goto('/account/emails');
  await page.getByLabel('The other email address').fill(b.email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByText(`We sent a link to ${b.email}`).first()).toBeVisible();
  const link = async (to: string) => /\/account\/link\/([A-Za-z0-9_-]+)/.exec(String((await sql`select html from app.notification_outbox where to_address = ${to} and html like '%/account/link/%' order by created_at desc limit 1`)[0]?.html))![1]!;
  await pageIsSound(page); await shot(page, 'emails');
  await page.goto(`/account/link/${await link(b.email)}`);
  await expect(page.getByTestId('join-look')).toContainText('1 saved item');
  await pageIsSound(page); await shot(page, 'join');
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Join the two accounts' }).click();
  await expect(page).toHaveURL(/\/account\/emails$/);
  await expect(page.getByTestId('addresses')).toContainText(b.email);
  await page.goto('/account/saved');
  await expect(page.getByText(state().listings[0]!.title).first()).toBeVisible();
  const c = `new-${randomUUID().slice(0, 8)}@example.test`;
  await page.goto('/account/emails');
  await page.getByLabel('The other email address').fill(c);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByText(`We sent a link to ${c}`).first()).toBeVisible();
  await page.goto(`/account/link/${await link(c)}`);
  await pageIsSound(page); await shot(page, 'choose');
  await page.getByRole('button', { name: 'Sign in with it from now on' }).click();
  await expect(page).toHaveURL(/\/account\/emails$/);
  await expect(page.getByTestId('addresses').locator('li').first()).toContainText(c);
});

test('a document of a lister is sent back, sent again and approved', async ({ page, context }) => {
  const a = await member('Lou Lister', true), pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  await signInAs(context, a);
  const send = async (until: string) => {
    await page.goto('/account/lister-documents');
    await page.getByLabel('What the document is').selectOption('insurance');
    if (until) await page.getByRole('textbox', { name: /Last day it is good for/ }).fill(until);
    await expect(page.getByTestId('lister-doc').getByRole('button', { name: 'Choose a file' })).toBeEnabled();
    await page.getByTestId('lister-doc-input').setInputFiles({ name: 'paper.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(page.getByTestId('lister-docs').getByText('Waiting for a look')).toBeVisible();
  };
  await send('');
  await pageIsSound(page); await shot(page, 'lister-documents');
  const file = await page.request.get((await page.getByRole('link', { name: 'Open the file' }).getAttribute('href'))!);
  expect([file.status(), file.headers()['content-type'], file.headers()['cache-control']]).toEqual([200, 'application/pdf', 'private, no-store']);
  await signInRole(context, 'support');
  const row = page.getByTestId('lister-doc-row').filter({ has: page.locator(`a[href="/staff/accounts/${a.id}"]`) });
  await page.goto('/staff/lister-documents'); await readNews(page);
  await pageIsSound(page); await shot(page, 'staff-lister-documents');
  await row.getByText('Send back').click();
  await row.getByLabel(/What to change/).fill('The second page is missing.');
  await row.getByRole('button', { name: 'Send it back' }).click();
  await expect(row.filter({ hasText: 'Sent back' }).first()).toBeVisible();
  await page.goto('/account/lister-documents');
  await expect(page.getByText('The second page is missing.')).toBeVisible();
  await send('2030-06-30');
  await page.goto('/staff/lister-documents');
  await row.filter({ hasText: 'Waiting for a look' }).getByRole('button', { name: 'Approve' }).click();
  await expect(row.filter({ hasText: 'Approved' }).first()).toBeVisible();
  expect((await sql`select count(*)::int as n from app.notification_outbox where to_address = ${a.email} and template like 'lister_document%'`)[0]!.n).toBe(2);
});

test('a lister signs the program terms once they are on', async ({ page, context }) => {
  const a = await member('Tess Terms', true);
  await signInAs(context, a);
  await page.goto('/account/lister-terms');
  await expect(page.getByText('There is nothing to sign.')).toBeVisible();
  await set('lister_terms_on', true);
  try {
    await page.goto('/account');
    await page.getByTestId('terms-asked').getByRole('link', { name: 'Read and sign' }).click();
    await expect(page.getByTestId('terms')).toContainText('Tess Terms');
    await pageIsSound(page); await shot(page, 'lister-terms');
    await page.getByLabel(/Type your full name/).fill('Tess Terms');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Sign the terms' }).click();
    await expect(page.getByTestId('signed')).toContainText('You signed version 1');
  } finally { await set('lister_terms_on', false); }
  await signInStaff(page, '/admin/lister-terms');
  await expect(page.getByTestId('terms-off')).toContainText('draft');
  await pageIsSound(page); await shot(page, 'admin-lister-terms');
});

const PAGES = ['', '/updates', '/profile', '/emails', '/notifications', '/id', '/company', '/privacy', '/saved', '/quotes', '/gift-cards', '/cart', '/orders', '/listings/new', '/listings/import', '/wanted', '/calendar', '/leads', '/history', '/checklists', '/labels', '/scan', '/shop', '/store', '/catalog', '/pricing', '/shipping', '/promote', '/plan', '/payouts', '/earnings', '/wallet', '/discounts', '/lister-documents', '/lister-terms'];
test('an Admin looks at every page of an account and changes nothing', async ({ page }) => {
  test.setTimeout(180_000);
  const { lister, listings, request } = state();
  await signInStaff(page, `/staff/accounts/${lister.id}`);
  await pageIsSound(page); await shot(page, 'staff-account');
  const box = page.getByTestId('view-as');
  await box.locator('summary').click();
  await box.getByLabel(/Why/).fill('Member says a page is empty');
  await box.getByRole('button', { name: 'Look at the account' }).click();
  await expect(page.getByTestId('acting')).toContainText('is looking at the account of Lena Lister');
  await expect(page).toHaveURL(/\/account$/);
  await page.waitForLoadState('networkidle');
  await pageIsSound(page); await shot(page, 'view-as');
  const before = await sql`select name, bio, updated_at from app.account where id = ${lister.id}`;
  const rows = async () => (await sql`select (select count(*) from app.listing where account_id = ${lister.id})::int as l, (select count(*) from app.rent_request)::int as r, (select count(*) from app.notification_outbox)::int as m`)[0];
  const had = await rows();
  const wrong: string[] = [];
  for (const p of [...PAGES.map((x) => `/account${x}`), `/account/listings/${listings[0]!.id}`, `/account/requests/${request.id}`, `/listing/${listings[0]!.slug}`, '/', '/rent', '/search', '/become-a-lister']) {
    const r = await page.goto(p);
    await page.waitForTimeout(700);   // a page that broke has lost its banner by then
    if (r!.status() !== 200 || !await page.getByTestId('acting').isVisible() || !await page.locator('main h1, #main h1, h1').count()) wrong.push(`${p} ${r!.status()}`);
  }
  expect(wrong, 'pages that do not open while an Admin only looks').toEqual([]);
  await page.goto('/account/profile');
  const form = page.getByTestId('profile');
  await form.getByLabel('Name', { exact: false }).first().fill('Changed');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByRole('alert')).toContainText('You are only looking at this account. Nothing was changed.');
  const up = await page.evaluate(async (id) => { const r = await fetch(`/api/upload?listing=${id}`, { method: 'POST', body: new Uint8Array(50) }); return [r.status, await r.text()]; }, listings[0]!.id);
  expect(up[0]).toBe(403); expect(up[1]).toContain('only looking');
  expect(await sql`select name, bio, updated_at from app.account where id = ${lister.id}`).toEqual(before);
  expect(await rows()).toEqual(had);
  await page.getByRole('button', { name: 'Stop looking' }).click();
  await expect(page).toHaveURL(/\/staff\/accounts/);
  await page.goto(`/staff/accounts/${lister.id}`);
  await expect(page.getByText(/Looked only/).first()).toBeVisible();
  // the look ends while a page is open: what is pressed then does not land on the Admin's own member account, and no page opens as it
  const own = await member('Ada Own');
  await box.locator('summary').click();
  await box.getByLabel(/Why/).fill('Member says a page is empty');
  await box.getByRole('button', { name: 'Look at the account' }).click();
  await expect(page.getByTestId('acting')).toBeVisible();
  await signInAs(page.context(), own);
  await page.goto('/account/profile');
  await expect(page.getByTestId('acting')).toBeVisible();
  await form.getByLabel('Name', { exact: false }).first().fill('Changed');
  await sql`update app.act_as set ended_at = now() where ended_at is null`;
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/\/staff\/accounts/);
  expect((await sql`select name from app.account where id = ${own.id}`)[0]!.name).toBe('Ada Own');
  expect((await page.context().cookies()).filter((c) => c.name.endsWith('ajar_act_as'))).toEqual([]);
  await page.goto('/account/profile');
  await expect(form.getByLabel('Name', { exact: false }).first()).toHaveValue('Ada Own');
  // the same for a link that is pressed, and for an address that is opened
  for (const go of [() => page.getByRole('link', { name: 'My account' }).first().click(), () => page.goto('/')]) {
    await page.goto(`/staff/accounts/${lister.id}`);
    await box.locator('summary').click();
    await box.getByLabel(/Why/).fill('Member says a page is empty');
    await box.getByRole('button', { name: 'Look at the account' }).click();
    await expect(page.getByTestId('acting')).toBeVisible();
    await page.goto('/account/profile');
    await sql`update app.act_as set ended_at = now() where ended_at is null`;
    await go();
    await expect(page).toHaveURL(/\/staff\/accounts/);
    await expect(page.locator('h1').first()).toHaveText('Accounts');
    expect((await page.context().cookies()).filter((c) => c.name.endsWith('ajar_act_as'))).toEqual([]);
  }
});

test('Finance sees the end of a number and can show it', async ({ page, context }) => {
  const a = await member('Nia Number');
  await signInRole(context, 'finance');
  await page.goto(`/staff/accounts/${a.id}`); await readNews(page);
  await expect(page.getByTestId('phone-line')).toContainText('•••-•••-••23');
  expect(await page.content()).not.toContain('5550100123');
  await pageIsSound(page); await shot(page, 'number');
  await page.getByRole('button', { name: 'Show the number' }).click();
  await expect(page.getByText('1 555 010 0123').first()).toBeVisible();
});

test('supplier quotes open for a lead', async ({ page, context }) => {
  const lead = (await sql`insert into app.lead (source, form, name, email, status) values ('website', 'contact', 'Quinn Quote', ${`quinn-${randomUUID().slice(0, 6)}@example.test`}, 'new') returning id`)[0]!.id as string;
  await signInRole(context, 'support');
  await page.goto(`/staff/leads/${lead}`); await readNews(page);
  await page.getByRole('link', { name: 'Ask suppliers for a price' }).click();
  await expect(page).toHaveURL(new RegExp(`lead=${lead}`));
  await expect(page.locator('input[value="For Quinn Quote"]')).toBeVisible();
  await pageIsSound(page); await shot(page, 'quotes-new');
  const door = (name: string, p: Record<string, unknown>) => sql`select app.door(${state().staff.support.id}::uuid, 'aal2', 'staff_do', ${name}, ${sql.json(p as never)}) as r`;
  const item = (await door('sourcing_item_save', { title: `Canoe ${lead.slice(0, 6)}`, quantity: 2, work: false }))[0]!.r as { id: string };
  await door('sourcing_quote_save', { item_id: item.id, supplier: `North Boats ${lead.slice(0, 6)}`, kind: 'other', card: 'yes', unit_price: '120', currency: 'CAD', price_terms: 'all_in', moq: '1', asked: [] });
  await door('sourcing_quote_save', { item_id: item.id, supplier: `South Boats ${lead.slice(0, 6)}`, kind: 'other', card: 'not_asked', currency: '', asked: ['unit_price'] });
  await sql`update app.sourcing_quote set created_at = now() - interval '5 days' where item_id = ${item.id}`;
  await page.goto('/staff/supplier-quotes');
  await expect(page.getByTestId('quotes-due')).toContainText(`South Boats ${lead.slice(0, 6)}`);
  await pageIsSound(page); await shot(page, 'quotes');
});

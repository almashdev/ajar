import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { samplePdf } from '@almash/kit/sign-docs/sample';
import { roleOpens, type Role } from '../../src/features/staff/menu';
import { readNews, signInRole, signInStaff, state, tick } from './helpers';

// The shared staff tools, used by a person of every role that has them (platform REQ-046): messages, live chat, leads hottest
// first, a PDF sent and signed, the call helper, and a tip after a rental. Proven elsewhere: which role is refused which desk
// (desks.spec), two signers and dead links (documents.spec), every prize game and its switch (games.spec, staff.spec).
const S = state(), ROLES: Role[] = ['admin', 'support', 'trust_safety', 'finance', 'marketing'];
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(async () => { await sql.end(); });
test.beforeEach(() => { test.skip(test.info().project.name.includes('phone'), 'the work is the same at every width'); });
const main = (page: Page) => page.locator('main');
const guest = async (browser: Browser) => (await browser.newContext({ baseURL: S.base })).newPage();

async function chat(page: Page, role: Role) {
  const name = `Vic ${role}`, [{ token }] = await sql`select app.chat_open(${sql.json({ vid: crypto.randomUUID(), page: '/rent/tools' })}) ->> 'token' as token`;
  await sql`select app.chat_contact(${token}, ${sql.json({ name })})`;
  await sql`select app.chat_visitor_message(${token}, 'Is the ladder free on Saturday? A person please.')`;
  await sql`select app.chat_handoff(${token}, 'asked for a person')`;
  await page.goto('/staff/chat');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByRole('log')).toContainText('Is the ladder free');
  await page.getByLabel('Reply', { exact: true }).fill(`Yes, it is free. This is ${role}.`);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('log')).toContainText(`This is ${role}.`);
  await expect.poll(async () => JSON.stringify(await sql`select * from app.chat_message where body = ${`Yes, it is free. This is ${role}.`}`)).toContain('This is');
}
async function messages(page: Page, role: Role) {
  const r = S.desks.rentals.pickup;
  await page.goto('/staff/messages');
  const row = page.locator('tbody tr').filter({ hasText: r.number });
  await expect(row).toContainText('Needs a reply');
  await row.getByRole('link', { name: r.number }).click();
  await expect(main(page)).toContainText('Can I pick it up after six today?');
  await page.getByLabel(/^Staff note/).fill(`Called the lister, six is fine. ${role}`);
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(page.locator('ul.thread')).toContainText(`six is fine. ${role}`);
  expect(await sql`select 1 from app.rent_request_message where request_id = ${r.id} and staff_only and body like ${`%${role}`}`).toHaveLength(1);
  // the answer to both sides: in the conversation, and one email each, with contact details hidden
  const team = page.getByTestId('team-message');
  if (!['admin', 'support', 'trust_safety'].includes(role)) return void await expect(team).toHaveCount(0);
  await team.getByLabel(/^Write to both/).fill(`Six is fine, says ${role}. Write to sam@example.test.`);
  await team.getByRole('button', { name: 'Send the message' }).click();
  await expect(page.locator('ul.thread')).toContainText(`Six is fine, says ${role}. Write to [hidden].`);
  await expect.poll(async () => (await sql`select 1 from app.notification_outbox where template = 'rental_team_message' and body_text like ${`%Six is fine, says ${role}.%`}`).length).toBe(2);
  await page.goto('/staff/messages');
  await expect(page.locator('tbody tr').filter({ hasText: r.number })).not.toContainText('Needs a reply');
  await sql`insert into app.rent_request_message (request_id, from_role, body) values (${r.id}, 'renter', 'Thank you!')`;
}
async function leads(page: Page, role: Role) {
  // one that just called, and one that came in later but was answered: the later one is not first
  const own = role === 'marketing' ? S.staff.marketing.id : null, add = async (name: string, more: object) => { const [{ id }] = await sql`insert into app.lead ${sql({ name, form: 'contact', owner_id: own, ...more })} returning id`; return id as string; };
  const hot = await add(`Hana Hot ${role}`, { source: 'missed_call', phone: '+15550100171', created_at: new Date(Date.now() - 60_000) });
  await add(`Cody Cool ${role}`, { source: 'website', email: `cody.${role}@example.test`, status: 'contacted', last_contact_at: new Date() });
  await page.goto('/staff/leads');
  const rows = page.getByRole('region', { name: 'Table' }).locator('tbody tr'), at = async (w: string) => (await rows.allInnerTexts()).findIndex((t) => t.includes(w));
  await expect(rows.first()).toContainText('Hot: just came in, called us, left a phone number');
  expect(await at(`Hana Hot ${role}`)).toBeLessThan(await at(`Cody Cool ${role}`));
  await page.goto('/staff/leads?sort=new');
  await expect(rows.first()).toContainText(`Cody Cool ${role}`);
  await page.goto('/staff/leads');
  await rows.filter({ hasText: `Hana Hot ${role}` }).getByRole('link').first().click();
  const form = page.getByTestId('lead-outcome');
  await form.getByLabel('What happened?').selectOption({ index: 1 });
  await form.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await sql`select last_contact_at is not null as done from app.lead where id = ${hot}`)[0]!.done).toBe(true);
  await page.goto('/staff/leads');
  await expect(rows.first()).not.toContainText(`Hana Hot ${role}`);
}
async function document(page: Page, browser: Browser, role: Role) {
  const mail = `sign.${role}@example.test`, title = `Agreement ${role}`;
  await page.goto('/staff/documents');
  await page.getByLabel(/^PDF, up to/).setInputFiles({ name: 'agreement.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
  await page.getByLabel('Title, as the signer sees it').fill(title);
  await page.getByLabel('Full name').fill('Sia Signer'); await page.getByLabel('Email').fill(mail);
  await page.getByRole('button', { name: 'Upload and find the places' }).click();
  await expect(page.getByText(/^Found \d+ places/)).toBeVisible();
  await page.getByRole('button', { name: 'Send to be signed' }).click();
  await expect(page.getByTestId('doc-next')).toContainText('Waiting for their signature');
  const [m] = await sql`select body_text as t from app.notification_outbox where to_address = ${mail} and template = 'document_to_sign'`, g = await guest(browser);
  await g.goto(/\/sign\/[0-9a-f]{64}/.exec(String(m?.t))![0]);
  await expect(g.getByRole('heading', { level: 1 })).toHaveText(title);
  for (const f of await g.locator('#sg-fill ~ label input:not([type=checkbox])').all()) if (!(await f.inputValue())) await f.fill('12 Sample Street');
  await g.getByLabel(/^Your full name/).fill('Sia Signer'); await g.getByRole('checkbox').last().check();
  await g.getByRole('button', { name: 'Sign and finish' }).click();
  await expect(g.getByTestId('sign-done')).toContainText('You signed this');
  await g.context().close();
  await tick(page); await page.reload();
  await expect(page.getByTestId('doc-next')).toContainText('Signed');
  await expect(page.getByRole('link', { name: 'Download the signed PDF' })).toBeVisible();
  expect(await sql`select 1 from app.sign_doc_signer where email = ${mail} and signed_at is not null`).toHaveLength(1);
}

for (const role of ROLES) test(`${role} works with every shared tool it has`, async ({ page, context, browser }) => {
  test.setTimeout(120_000);
  if (role === 'admin') await signInStaff(page); else { await signInRole(context, role); await page.goto('/staff'); await readNews(page); }
  // the call helper: the steps of each situation and the quick answers, as the database holds them
  const scripts = await sql`select title from app.call_script`;
  await page.goto('/staff/scripts');
  expect(scripts.length).toBeGreaterThan(3);
  for (const s of scripts) await expect(main(page).getByRole('heading', { level: 3, name: s.title, exact: true })).toBeVisible();
  await expect(main(page).locator('.card ol li').first()).not.toBeEmpty();
  if (roleOpens(role, '/staff/messages')) await messages(page, role);
  if (roleOpens(role, '/staff/chat')) await chat(page, role);
  if (roleOpens(role, '/staff/leads')) await leads(page, role);
  await document(page, browser, role);
});

test('a renter tips the lister after the rental: paid by card, seen by the lister and by Finance', async ({ page, context, browser }) => {
  const id = S.desks.scratched[1]!.id, token = randomBytes(24).toString('hex'), url = `/account/requests/${id}`;
  const member = async (t: string) => { const g = await guest(browser); await g.context().addCookies([{ name: 'ajar_session', value: t, url: S.base, httpOnly: true, sameSite: 'Lax' }]); return g; };
  await sql`select app.api('session_create', ${sql.json({ account_id: S.desks.dana, token_hash: createHash('sha256').update(token).digest('hex') })})`;
  const renter = await member(S.desks.noorToken), lister = await member(token);
  await renter.goto(url);
  const tip = renter.getByTestId('tip-view');
  await tip.getByLabel('Other amount', { exact: true }).check();
  await tip.getByLabel('Other amount (optional)').fill('12.50');
  await tip.getByRole('button', { name: 'Tip the lister' }).click();
  await expect(renter).toHaveURL(/\/pay\//);
  await renter.getByTestId('pay-form').getByRole('button', { name: /^Pay \$12\.50/ }).click();
  await expect(renter.getByTestId('paid')).toContainText('All of it goes to the lister.');
  await expect(renter.getByRole('link', { name: 'Open my rental' })).toHaveAttribute('href', `${url}#tip`);
  const [t] = await sql`select number, cents, status, payment_id from app.tip where request_id = ${id}`;
  expect(t).toMatchObject({ cents: 1250, status: 'paid' }); expect(t!.payment_id).toBeTruthy();
  await lister.goto(url);
  await expect(lister.getByTestId('tip-view')).toContainText('$12.50'); await expect(lister.getByTestId('tip-view')).toContainText('Tips are all yours');
  await signInRole(context, 'finance'); await page.goto('/staff/money'); await readNews(page);
  await expect(main(page)).toContainText(t!.number as string);
  await renter.context().close(); await lister.context().close();
});

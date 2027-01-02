import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';
import { noOverflow, pageIsSound, readNews, signInAs, signInRole, signInStaff, state } from './helpers';

// 0292: booked calls, call first, one email to everybody, lead finders.
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(async () => { await sql.end(); });
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); localStorage.setItem('ajar-cookie-choice', 'essential'); } catch { /* no storage */ } }); });
const w = () => test.info().project.name.replace(/\D/g, '');
const shot = async (page: Page, name: string) => { await pageIsSound(page); await noOverflow(page); await page.screenshot({ path: `test-results/lead-gaps/${name}-${w()}.png`, fullPage: true }); };

test('a person books a call, reads it and cancels it', async ({ page }) => {
  await sql`update app.setting set value = 'false' where key = 'meetings_on'`;
  await page.goto('/book-a-call');
  await expect(page.getByText('No times are open now.')).toBeVisible(); await pageIsSound(page);
  await sql`update app.setting set value = 'true' where key = 'meetings_on'`;
  await sql`insert into app.meeting_hours select d, '09:00', '17:00' from generate_series(0, 6) d on conflict do nothing`;
  await page.goto('/book-a-call'); await shot(page, 'book');
  const form = page.getByTestId('book-call');
  await form.getByLabel('Time (Toronto)').selectOption({ index: w() === '375' ? 20 : 40 });
  await form.getByLabel('Your name').fill('Kay Call'); await form.getByLabel('Phone number we call').fill(`416 555 01${w().slice(-2)}`); await form.getByLabel('Email').fill(`kay-${w()}@example.test`);
  await form.getByLabel('What is it about?').selectOption('listing'); await form.getByRole('button', { name: 'Book the call' }).click();
  await expect(page.getByRole('heading', { name: 'Your call is booked' })).toBeVisible(); await shot(page, 'booked');
  const ics = await page.request.get(`${page.url()}/calendar.ics`); expect(ics.status()).toBe(200); expect(await ics.text()).toContain('SUMMARY:Call with the Ajar team');
  expect((await sql`select template from app.notification_outbox where to_address = ${`kay-${w()}@example.test`}`).length).toBe(1);
  const mine = page.url();
  await signInStaff(page, '/staff/leads?view=calls'); await expect(page.getByRole('link', { name: 'Kay Call' }).first()).toBeVisible(); await shot(page, 'calls');
  await page.goto(mine); page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Cancel the call' }).click(); await expect(page.getByRole('heading', { name: 'This call is cancelled' })).toBeVisible();
});
test('a number and no message: call before you write', async ({ page }) => {
  const [l] = await sql`insert into app.lead (name, email, phone, source, form, brand_id) values ('Cal First', ${`cal-${w()}@example.test`}, ${`+1555010${w().padStart(4, '0')}`}, 'website', 'contact', 'ajar') returning id`;
  await signInStaff(page, `/staff/leads/${l!.id}`);
  await expect(page.getByTestId('write-stop')).toContainText('Call them first.'); await shot(page, 'call-first');
  await page.getByRole('button', { name: 'Take it' }).click(); await expect(page.getByRole('button', { name: 'Give it back' })).toBeVisible();
  const out = page.getByTestId('lead-outcome'); await out.getByLabel('What happened?').selectOption('no_answer'); await out.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('write-stop')).toHaveCount(0);
});
test('one email to everybody needs a second person', async ({ page, context }) => {
  await sql`update app.setting set value = '"1 Test Street, Toronto"' where key = 'invite_mail_address'`;
  await sql`insert into app.contact_consent (email, brand_id, channel, status, basis, at) select email, 'ajar', 'email', 'granted', 'express', now() from app.account where id = ${state().renter.id}`;
  const subject = `Tents for the summer ${w()}`;
  await signInRole(context, 'marketing'); await page.goto('/staff/promos?view=mails'); await readNews(page);
  await expect(page.getByTestId('mail-people')).toContainText('agreed to news and offers'); page.on('dialog', (d) => void d.accept());
  const write = page.locator('form').filter({ has: page.getByRole('button', { name: 'Save the draft' }) });
  await write.getByLabel('Subject').fill(subject); await write.getByLabel('Message').fill('Tents and stoves are on the site for the summer.'); await write.getByLabel('Day', { exact: true }).fill(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
  await write.getByRole('button', { name: 'Save the draft' }).click();
  const mail = page.getByTestId('promo-mail').filter({ hasText: subject });
  await mail.getByRole('button', { name: 'Ask for approval' }).click(); await expect(mail).toHaveAttribute('data-state', 'waiting');
  await expect(mail.getByRole('button', { name: /^Approve/ })).toHaveCount(0); await shot(page, 'mails');
  await context.clearCookies(); await signInStaff(page, '/staff/promos?view=mails');
  await mail.getByRole('button', { name: /^Approve/ }).click(); await expect(mail).toHaveAttribute('data-state', 'approved');
});
test('a lead finder brings a business and Finance settles the fee', async ({ page, context }) => {
  const who = state().fresh, name = `Example Tools ${w()}`, phone = `+1416555${w().padStart(4, '0')}`;
  await sql`insert into app.lead_finder (account_id, fee_cents) values (${who.id}, 5000) on conflict do nothing`;
  await signInAs(context, who); await page.goto('/account/finder');
  const form = page.getByTestId('finder-bring'); await form.getByLabel('Name of the business').fill(name); await form.getByLabel('Their phone number').fill(phone); await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: 'Send' }).click(); await expect(page.getByTestId('finder-rows')).toContainText(name); await shot(page, 'finder');
  await sql`update app.lead set status = 'won' where phone = ${phone}`;
  await signInRole(context, 'finance'); await page.goto('/staff/finders'); await readNews(page); page.on('dialog', (d) => void d.accept());
  const row = page.getByRole('row').filter({ hasText: name }); await expect(row).toContainText('the fee is to be paid'); await shot(page, 'finders');
  await row.getByRole('button', { name: 'I paid it' }).click(); await expect(row).toContainText('Paid');
});

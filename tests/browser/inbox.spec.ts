import postgres from 'postgres';
import { test, expect } from '@playwright/test';
import { pageIsSound, readNews, signInRole } from './helpers';

// One inbox and the emails that were set aside (0285), at both widths: Support reads why each is there, says "This is a customer" once, and
// answers that person in the inbox.
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());
const mail = (id: string, from: string, subject: string, body: string, why?: string) => sql`select app.inbox_mail_in(${sql.json({ message_id: `<${id}>`, from, to: 'hello@ajar.rent', subject, body, words: body, received_at: new Date().toISOString(), ...(why ? { why } : {}) })})`;
const shot = (page: import('@playwright/test').Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true }) : null);

test('an email that was set aside becomes a lead in the inbox', async ({ page, context }) => {
  const n = test.info().project.name, from = `lost-${n}@example.test`;
  await mail(`aside-${n}`, from, 'Partner news', 'Do you still have the long ladder for the weekend of the 16th? We can pick it up on Friday.', 'pitch');
  await mail(`bank-${n}`, `bank-${n}@example.test`, 'Your statement is ready', 'Balance of the account', 'bank');
  await signInRole(context, 'support');
  await page.goto('/staff/leads?view=aside');
  await readNews(page);
  const row = page.getByTestId('mail-aside').locator('li').filter({ hasText: from }), bank = page.getByTestId('mail-aside').locator('li').filter({ hasText: `bank-${n}@` });
  await expect(row).toContainText('Somebody who sells to us');
  await expect(bank).toContainText('From the bank');
  await expect(bank.getByRole('button')).toHaveCount(0);
  await pageIsSound(page);
  await shot(page, 'aside');
  await row.getByRole('button', { name: 'This is a customer' }).click();
  await expect(row.getByRole('status')).toContainText('It is a lead now');
  await row.getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/staff\/inbox\?c=lead/);
  await expect(page.getByText('Do you still have the long ladder').filter({ visible: true }).first()).toBeVisible();
  await pageIsSound(page);
  await shot(page, 'thread');
  await page.goto('/staff/inbox');
  await expect(page.getByText(from).filter({ visible: true }).first()).toBeVisible();
  await pageIsSound(page);
  await shot(page, 'inbox');
});

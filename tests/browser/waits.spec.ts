import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { test, expect, type Page } from '@playwright/test';
import { noOverflow, pageIsSound, readNews, signInAs, signInRole, signInStaff, state, tick } from './helpers';

// 0228: a pickup check starts from the last return; staff mark a customer only a person writes to, see a dead email address, and
// site health says when a job last did work.
const S = state() as ReturnType<typeof state> & { files: string }, R = S.desks.rentals;
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());
const w = () => test.info().project.use.viewport?.width;
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/waits-${w()}-${name}.png`, fullPage: true }); };

test('the pickup check of a lister starts from the last return', async ({ page, context }) => {
  const token = randomBytes(24).toString('hex');
  await sql`select app.api('session_create', ${sql.json({ account_id: S.desks.dana, token_hash: createHash('sha256').update(token).digest('hex') })})`;
  await signInAs(context, { id: S.desks.dana, email: '', token });
  const check = `/account/requests/${R.pickup.id}/check?stage=pickup`;
  await page.goto(check);
  const [mine] = await sql`select id, items, checklist_name from app.handover where request_id = ${R.pickup.id} and stage = 'pickup' and by_role = 'lister'`;
  await sql`delete from app.handover_photo where handover_id = ${mine!.id}`;   // each width starts with an empty check
  await sql`update app.handover set results = '{}', completed_at = null where id = ${mine!.id}`;
  await sql`delete from app.handover where request_id = ${R.waiting.id}`;
  const items = mine!.items as unknown[];
  const [last] = await sql`insert into app.handover (request_id, stage, by_role, checklist_name, items, results, completed_at) values (${R.waiting.id}, 'return', 'lister', ${mine!.checklist_name as string}, ${sql.json(items as never)},
    ${sql.json(Object.fromEntries(items.map((_, i) => [i, { ok: true, note: 'A private note about the last renter' }])))}, now() - interval '2 days') returning id`;
  for (const i of items.keys()) {
    const key = `handover/${R.waiting.id.replace(/-/g, '')}/${randomBytes(8).toString('hex')}.jpg`, to = join(S.files, key);
    mkdirSync(dirname(to), { recursive: true }); copyFileSync(fileURLToPath(new URL('./photo.jpg', import.meta.url)), to);
    await sql`insert into app.handover_photo (handover_id, item, storage_key, content_type, bytes) values (${last!.id}, ${i}, ${key}, 'image/jpeg', 1000)`;
  }
  await page.goto(check);
  const box = page.getByTestId('last-return');
  await expect(box).toBeVisible(); await expect(box.locator('img')).toHaveCount(items.length);
  await expect(page.locator('main')).not.toContainText('private note');
  await pageIsSound(page); await noOverflow(page); await shot(page, 'last-return');
  await box.getByRole('button').first().click();
  await expect(box).toHaveCount(0);
  await expect(page.getByText('The last return is in your check. Look it over')).toBeVisible();
  await expect(page.locator('input[value=yes]:checked')).toHaveCount(items.length); await shot(page, 'taken-over');
  await page.getByRole('button', { name: 'Finish the pickup check' }).click();
  await page.waitForURL(/check=done/); await noOverflow(page); await shot(page, 'finished');
  await page.goto(check);
  await expect(page.getByText('Your check (complete)')).toBeVisible();
});
test('Support marks a customer only a person writes to, and sees that an address does not work', async ({ page, context }) => {
  await signInRole(context, 'support');
  await sql`insert into app.email_suppression (address, reason) select lower(email), 'bounce' from app.account where id = ${S.desks.noor} on conflict do nothing`;
  await page.goto('/staff'); await readNews(page);
  await page.goto(`/staff/accounts/${S.desks.noor}`);
  await expect(page.locator('main')).toContainText('Emails to this address come back');
  const mark = page.getByTestId('person-only');
  await mark.getByText('Only a person writes to them').click();
  await mark.locator('[name=reason]').fill('Asked for one person');
  await shot(page, 'person-only-form');
  await mark.getByRole('button', { name: 'Stop automatic messages' }).click();
  await expect(mark).toContainText('Only a person writes to this customer.'); await expect(mark).toContainText('Asked for one person');
  await pageIsSound(page); await noOverflow(page); await shot(page, 'person-only');
  await page.goto(`/staff/requests/${R.accepted.id}`);
  await expect(page.locator('main')).toContainText('Emails to this address come back'); await noOverflow(page); await shot(page, 'rental');
  await page.goto(`/staff/accounts/${S.desks.noor}`);
  await mark.getByRole('button', { name: 'Let the site write again' }).click();
  await expect(mark).toContainText('Only a person writes to them');
  await sql`delete from app.email_suppression where address = (select lower(email) from app.account where id = ${S.desks.noor})`;
});
test('site health says when a job last did work', async ({ page }) => {
  await signInStaff(page, '/admin/health');
  await tick(page); await page.reload();
  await expect(page.locator('main')).toContainText('Last did work');
  await pageIsSound(page); await noOverflow(page); await shot(page, 'health');
});

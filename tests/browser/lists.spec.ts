import { test, expect } from '@playwright/test';
import postgres from 'postgres';
import { pageIsSound, signInStaff } from './helpers';

// The tools above a staff list (REQ-112): find, filter and sort, the sort kept for the person, and one search for the desk.
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.beforeAll(async () => {
  await sql`insert into app.account (email, name, lister_status, email_verified_at, created_at) select 'list' || n || '@example.test', 'Listed Person ' || lpad(n::text, 2, '0'), case when n % 3 = 0 then 'approved' else 'none' end, now(), now() - n * interval '1 day'
    from generate_series(1, 70) n on conflict do nothing`;
});
test.afterAll(async () => { await sql.end(); });

test('a staff list is filtered and sorted, and the sort is there on the next visit', async ({ page }) => {
  await signInStaff(page);
  await page.goto('/staff/accounts');
  const rows = page.locator('table.tbl tbody tr'), list = page.locator('[data-list]').first();
  await expect(rows).toHaveCount(50);
  await expect(list.getByTestId('list-sort')).toHaveValue('newest');
  await pageIsSound(page);
  await list.getByTestId('list-more').click();
  expect(await rows.count()).toBeGreaterThan(70);
  await list.getByTestId('list-filter').first().selectOption({ index: 1 });
  await expect(list.getByTestId('list-count')).toContainText(' of ');
  await page.reload();
  await expect(list.getByTestId('list-count')).toContainText(' of ');
  await list.getByTestId('list-clear').click();
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/list-sort'));
  await list.getByTestId('list-sort').selectOption('az');
  expect((await saved).status()).toBe(204);
  const first = await rows.first().innerText();
  await page.reload();
  await expect(list.getByTestId('list-sort')).toHaveValue('az');
  expect(await rows.first().innerText()).toBe(first);
  await list.getByTestId('list-sort').selectOption('newest');
});

test('a name that is no page opens the desk search', async ({ page }) => {
  await signInStaff(page);
  await page.keyboard.press('/');
  await page.getByTestId('portal-jump').fill('Listed Person 07');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/staff\/search\?q=Listed%20Person%2007$/);
  await expect(page.getByTestId('found-account')).toContainText('list7@example.test');
  await pageIsSound(page);
  await page.getByTestId('found-account').getByRole('link').click();
  await expect(page.locator('h1')).toContainText('Listed Person 07');
});

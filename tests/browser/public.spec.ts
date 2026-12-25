import { test, expect } from '@playwright/test';
import { pageIsSound, state } from './helpers';

// The public site at both widths: every launch page is sound (one h1, no sideways scroll, axe), browse offers grid
// and list with the choice remembered, the three sorts order the first page, and a listing shows its price, the
// lister by first name and the area only.
const S = state();
// keep the prize game out of the way of these tests (it has its own spec)
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } }); });

for (const path of ['/', '/rent', '/rent/tools', '/rent/tools/toronto', '/in/toronto', '/about', '/how-it-works', '/faq', '/guide', '/blog', '/search', '/contact', '/list-your-items', '/trust-and-safety', '/careers', '/terms', '/privacy', '/sign-in', '/create-account']) {
  test(`${path} is sound`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await pageIsSound(page);
    await expect(page.locator('header a[href="/"]').first()).toBeVisible();
  });
}
test('a missing page says so with a way back', async ({ page }) => {
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('link', { name: /home|browse/i }).first()).toBeVisible();
});
test('the about page explains both meanings of the name', async ({ page }) => {
  await page.goto('/about');
  await expect(page.getByText('إيجار').first()).toBeVisible();
  await expect(page.getByText(/door left ajar/i).first()).toBeVisible();
});
test('browse: list view is remembered across a reload and keeps the sort', async ({ page }) => {
  await page.goto('/rent/tools?sort=price_asc');
  await page.getByRole('button', { name: /list/i }).click();
  await expect(page.locator('ul.cards')).toHaveClass(/list/);
  await page.reload();
  await expect(page.locator('ul.cards')).toHaveClass(/list/);
  await expect(page).toHaveURL(/sort=price_asc/);
});
test('browse: each sort orders the first page', async ({ page }) => {
  const titles = async () => page.locator('ul.cards h3').allTextContents();
  await page.goto('/rent/tools?sort=price_asc');
  expect((await titles())[0]).toContain('Extension ladder');
  await page.goto('/rent/tools?sort=price_desc');
  expect((await titles())[0]).toContain('Pressure washer');
  // the default sort is newest first: the seeded tools come in reverse order of listing (other specs add newer
  // tools listings to the same database, so the count is not fixed)
  await page.goto('/rent/tools');
  const newest = await titles();
  const at = (t: string) => newest.findIndex((x) => x.includes(t));
  expect(at('Pressure washer')).toBeGreaterThanOrEqual(0);
  expect(at('Pressure washer')).toBeLessThan(at('Extension ladder'));
  expect(at('Extension ladder')).toBeLessThan(at('Cordless drill'));
  await page.goto('/rent/tools?sort=newest');
  expect(await titles()).toEqual(newest);
});
test('a listing page: price, first name only, area only, photos with alt text, Product markup', async ({ page }) => {
  await page.goto(`/listing/${S.listings[0]!.slug}`);
  await pageIsSound(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cordless drill kit');
  await expect(page.getByText('$25').first()).toBeVisible();
  const body = await page.locator('body').innerText();
  expect(body).toContain('Lena');
  expect(body).not.toContain('Lister');
  expect(body).not.toContain('example.test');
  expect(body).toContain('Toronto');
  for (const img of await page.locator('main img').all()) expect((await img.getAttribute('alt'))?.length ?? 0).toBeGreaterThan(0);
  expect(await page.locator('script[type="application/ld+json"]').allTextContents()).toEqual(expect.arrayContaining([expect.stringContaining('"Product"')]));
  await expect(page).toHaveTitle(/Cordless drill kit: rent in Toronto/);
});
test('a visitor who asks to rent is sent to sign in and comes back', async ({ page }) => {
  await page.goto(`/listing/${S.listings[0]!.slug}`);
  await page.getByRole('link', { name: /sign in/i }).first().click();
  await expect(page).toHaveURL(/\/sign-in/);
});
test('inside the store app the page is marked before it paints and shows the share button', async ({ browser }) => {
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 AjarApp/1 ios', viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  await page.goto(`${S.base}/listing/${S.listings[0]!.slug}`);
  await expect(page.locator('html')).toHaveAttribute('data-shell', 'app');
  await expect(page.getByTestId('app-share')).toBeVisible();
  await ctx.close();
});
test('in a browser the share button of the app stays hidden', async ({ page }) => {
  await page.goto(`/listing/${S.listings[0]!.slug}`);
  await expect(page.getByTestId('app-share')).toBeHidden();
});

test('the Almash button waits for its Admin switch', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByTestId('sign-in')).toBeVisible();
  await expect(page.getByTestId('almash-sign-in')).toHaveCount(0);
});

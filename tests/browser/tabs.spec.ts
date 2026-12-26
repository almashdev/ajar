import { test, expect } from '@playwright/test';
import { noOverflow, pageIsSound, signInAs, state } from './helpers';

// The account on a phone has the app's five buttons along the bottom; a page with its own bar of buttons keeps that one alone.
const S = state(), w = () => test.info().project.use.viewport?.width ?? 0;
test('the account has the buttons of the app at the bottom of a phone', async ({ page, context }) => {
  await signInAs(context, S.lister);
  await page.goto('/account/wallet');
  const bar = page.getByRole('navigation', { name: 'Main buttons' });
  if (w() > 959) { await expect(bar).toBeHidden(); return; }
  await expect(bar.getByRole('link')).toHaveText(['Home', 'Search', 'My Ajar', /^Updates/, 'More']);
  const top = (await bar.boundingBox())!.y;
  for (const over of await page.locator('[data-ak-float], .ckbar, .ckbar-chip').all()) { const b = await over.boundingBox(); if (b) expect(b.y + b.height, 'nothing lies on the bar').toBeLessThanOrEqual(top); }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tabs-1.png` });
  await bar.getByRole('link', { name: /^Updates/ }).click();
  await expect(page).toHaveURL(/\/account\/updates$/); await expect(bar.getByRole('link', { name: /^Updates/ })).toHaveAttribute('aria-current', 'page');
  await pageIsSound(page); await noOverflow(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tabs-2.png` });
  await bar.getByRole('link', { name: 'More' }).click();
  await expect(page).toHaveURL(/\/account#everything$/); await expect(page.getByRole('region', { name: 'Everything in your account' })).toBeInViewport();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tabs-3.png` });
  await page.goto(`/account/listings/${S.listings[0]!.id}`);
  await page.evaluate(() => window.scrollTo(0, 500));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tabs-4.png` });
  await page.goto('/account/profile'); await page.evaluate(() => window.scrollTo(0, 1e6)); await page.waitForTimeout(400);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tabs-5.png` });
});

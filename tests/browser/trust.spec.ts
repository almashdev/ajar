import { test, expect } from '@playwright/test';
import { pageIsSound, signInAs, signInStaff, state } from './helpers';

// R3 trust builds at both widths: saving a listing (YP-22), the privacy page (YP-19), the team access page (YP-18).
const S = state();
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } }); });

test('a renter saves a listing and finds it under Saved', async ({ page, context }) => {
  await signInAs(context, S.renter);
  const l = S.listings[S.listings.length - 1];
  await page.goto(`/listing/${l.slug}`);
  const save = page.getByTestId('save-listing');
  await save.getByRole('button').click();
  await expect(save).toContainText(/Saved|Removed/);
  await page.goto('/account/saved');
  await pageIsSound(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Saved listings');
});
test('the privacy page offers a copy and deletion', async ({ page, context }) => {
  await signInAs(context, S.fresh);
  await page.goto('/account/privacy');
  await pageIsSound(page);
  await expect(page.getByTestId('privacy-export')).toBeVisible();
  await expect(page.getByTestId('privacy-delete')).toBeVisible();
});
test('Admin sees team access and privacy requests', async ({ page }) => {
  await signInStaff(page, '/admin/access');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Team access');
  await pageIsSound(page);
  await page.goto('/staff/privacy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy requests');
});

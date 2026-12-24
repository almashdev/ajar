import { test, expect } from '@playwright/test';
import { labelsInButtons, noOverflow, panelFits, signInAs, signInStaff, state } from './helpers';

// Release 46 port (phone layout): at 375 and 320 px the public pages, the member account and the staff portal do not
// scroll sideways, the top row's labels stay inside their links, and the portal menu opens inside the screen. Phone
// project only (the widths are the point).
const S = state();
const isPhone = () => test.info().project.name.includes('phone');

test('public pages and the member account fit a phone at 375 and 320', async ({ page, context }) => {
  test.skip(!isPhone(), 'phone widths only');
  await signInAs(context, S.lister);
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 740 });
    for (const path of ['/', '/rent', `/listing/${S.listings[0]!.slug}`, '/account', '/account/calendar', '/account/payouts']) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await noOverflow(page);
      await labelsInButtons(page, '.top');
    }
  }
});

test('the staff portal top row and menu fit a phone at 375 and 320', async ({ page }) => {
  test.skip(!isPhone(), 'phone widths only');
  await signInStaff(page);
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 740 });
    for (const path of ['/staff', '/staff/requests', '/staff/money', '/admin/settings', '/admin/agents', '/staff/agents']) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await noOverflow(page);
      await labelsInButtons(page, '.top');
    }
    await page.getByTestId('portal-menu').click();
    await panelFits(page, page.locator('#portal-menu'));
    await labelsInButtons(page, '#portal-menu');
    await page.getByTestId('portal-menu').click();
    await expect(page.getByTestId('portal-menu')).toHaveText('Menu');
  }
});

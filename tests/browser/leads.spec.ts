import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { state } from './helpers';

// Almash REQ-123: the phone box on the photos never traps anyone, and the photos stay in the page.
test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36' });
test('photos after the free ones ask for a number, with a way out', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('ajar-cookie-choice', 'essential'); document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '.game{display:none!important}'; document.head.append(s); }); });
  await page.goto(`/listing/${state().listings[1]!.slug}`);
  await expect(page.locator('.gal-row img')).toHaveCount(2);
  const next = page.getByRole('button', { name: 'Next photo' }).first(), box = page.getByTestId('phone-box'), count = page.locator('.gal-count');
  // on a busy machine the first press can come before the box listens: that photo is open already, so the page starts again
  await expect(async () => { if (await next.isDisabled()) await page.reload(); await next.focus(); await page.keyboard.press('Enter'); await expect(box.getByLabel('Mobile number')).toBeFocused({ timeout: 1500 }); }).toPass({ timeout: 20_000 });
  expect((await new AxeBuilder({ page }).include('.akpb').analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0); await expect(next).toBeFocused(); await expect(count).toHaveText('1 of 2');
  // only the photos after the free ones ask
  const opens = () => page.evaluate(() => [0, 1].map((index) => window.dispatchEvent(new CustomEvent('ajar:photo', { cancelable: true, detail: { index, total: 2 } }))));
  expect(await opens()).toEqual([true, false]);
  await expect(box).toBeVisible(); await page.keyboard.press('Escape'); await expect(box).toHaveCount(0);
  await next.click(); await expect(box.getByRole('checkbox')).not.toBeChecked();
  await box.getByLabel('Mobile number').fill('12'); await box.getByRole('button', { name: 'Continue' }).click();
  await expect(box.getByRole('alert')).toHaveText('Enter your number with the area code.');
  await box.getByRole('button', { name: 'Skip for now' }).click();
  await expect(box).toHaveCount(0); await expect(count).toHaveText('2 of 2');
  expect(await opens()).toEqual([true, true]);
});
test('the first months are open to everyone, a later one asks once', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ajar-cookie-choice', 'essential'));
  await page.goto(`/listing/${state().listings[1]!.slug}`);
  const cal = page.getByTestId('calendar'), later = cal.getByRole('button', { name: 'Later month' }), month = cal.locator('h3').first(), box = page.getByTestId('phone-box');
  await later.click(); await later.click(); await expect(box).toHaveCount(0);
  const third = await month.textContent();
  await later.click(); await expect(box).toBeVisible(); await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0); await expect(month).toHaveText(third!);
  await later.click(); await box.getByRole('button', { name: 'Skip for now' }).click();
  await expect(month).not.toHaveText(third!); await later.click(); await expect(box).toHaveCount(0);
});

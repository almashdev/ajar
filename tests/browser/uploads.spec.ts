import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { noOverflow, pageIsSound, signInAs, state } from './helpers';

// Several photos at once, sent while the person is on another page; the check that needs them is saved when they are in (0192).
const S = state();
const w = () => test.info().project.use.viewport?.width;
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/uploads-${w()}-${name}.png` }); };
const photo = readFileSync(new URL('./photo.jpg', import.meta.url));

test('photos of a check are sent while the renter moves on, and the check is saved with them', async ({ page, context }) => {
  // each width has a rental of its own
  const [r, stage] = w() === 375 ? [S.desks.rentals.pickup, 'pickup'] : [S.desks.rentals.out, 'return'];
  await signInAs(context, { id: S.desks.noor, email: '', token: S.desks.noorToken });
  let open: () => void = () => {};
  const gate = new Promise<void>((ok) => { open = ok; });
  await page.route('**/api/upload?*', async (x) => { await gate; await x.continue(); });
  await page.goto(`/account/requests/${r.id}/check?stage=${stage}`);
  const inputs = page.locator('[data-testid^="check-photo-"][data-testid$="-input"]'), n = await inputs.count();
  expect(n).toBeGreaterThan(0);
  await expect(page.getByTestId('check-photo-0').getByRole('button', { name: 'Choose photos' })).toBeEnabled();
  for (let i = 0; i < n; i++) await page.getByTestId(`check-photo-${i}-input`).setInputFiles(Array.from({ length: i ? 1 : 4 }, (_, k) => ({ name: `p${k}.jpg`, mimeType: 'image/jpeg', buffer: photo })));
  await expect(page.getByTestId('check-photo-0').locator('.akup-item')).toHaveCount(4);
  await page.getByTestId('check-photo-0').scrollIntoViewIfNeeded(); await shot(page, '1-picked');
  await pageIsSound(page); await noOverflow(page);
  for (const x of await page.getByTestId('handover-form').getByRole('radio', { name: 'Fine', exact: true }).all()) await x.check();
  await page.getByRole('button', { name: `Finish the ${stage} check` }).click();
  // the form is taken and the person is on the rental; then on another page
  await expect(page).toHaveURL(new RegExp(`/account/requests/${r.id}$`));
  await expect(page.getByTestId('upload-tray')).toContainText('saves when its photos arrive'); await shot(page, '2-moved-on');
  await page.goto('/account/saved');
  await expect(page.getByTestId('upload-tray')).toContainText('Sending'); await shot(page, '3-another-page');
  open();
  await expect(page.getByTestId('upload-tray')).toHaveCount(0, { timeout: 25_000 });
  await page.goto(`/account/requests/${r.id}/check?stage=${stage}`);
  await expect(page.getByText('Your check (complete)')).toBeVisible();
  await expect(page.locator('main img[alt$="photo"]')).toHaveCount(n + 3); await shot(page, '4-saved');
});
test('signing out leaves no photo on the device', async ({ page, context }) => {
  await signInAs(context, S.lister);
  await page.route('**/api/upload?*', (x) => x.abort());
  await page.goto(`/account/listings/${S.draft}`);
  await expect(page.getByTestId('photo').getByRole('button', { name: 'Choose photos' })).toBeEnabled();
  await page.getByTestId('photo-input').setInputFiles([1, 2, 3].map((k) => ({ name: `p${k}.jpg`, mimeType: 'image/jpeg', buffer: photo })));
  const kept = () => page.evaluate(() => new Promise<number>((ok) => { const r = indexedDB.open('ajar-uploads'); r.onsuccess = () => { const q = r.result.transaction('rows').objectStore('rows').count(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; }));
  await expect.poll(kept).toBe(3);
  await page.route('**/account/**', (x) => (x.request().method() === 'POST' ? x.fulfill({ status: 200, contentType: 'text/plain', body: '' }) : x.continue()));   // the seeded session stays for the other tests
  if (w() === 375) await page.getByTestId('account-menu').click();
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect.poll(kept).toBe(0);
});

import { test, expect } from '@playwright/test';
import { pageIsSound, signInAs, state } from './helpers';

// A lister and a renter at both widths: the one page listing form (autosave, a reload keeps the draft, Publish names
// what is missing, a photo from the phone, the address suggestion), the rent request both ways with neither side
// seeing the other's contact details, and the profile (account deletion).
const S = state();
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } }); });

test('the account page lists my listings and requests', async ({ page, context }) => {
  await signInAs(context, S.lister);
  await page.goto('/account');
  await pageIsSound(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Lena');
  await expect(page.getByRole('link', { name: S.request.number })).toBeVisible();
});
test('the listing form: one page, autosave, the draft survives a reload, Publish names what is missing', async ({ page, context, viewport }) => {
  await signInAs(context, S.fresh);
  await page.goto('/account/listings/new');
  await expect(page.getByTestId('listing-editor')).toBeVisible();
  const title = `Stand mixer ${viewport?.width}`;
  await page.getByLabel('Title').fill(title);
  await expect(page.getByText('Saved as you type')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Title')).toHaveValue(title);
  await page.getByTestId('publish').click();
  const missing = page.getByTestId('missing');
  await expect(missing).toBeVisible();
  for (const m of ['Category', 'Condition', 'Price per day', 'Pickup area', 'At least 1 photo']) await expect(missing).toContainText(m);
  await pageIsSound(page);
});
test('a listing is made in one page from start to live, with a photo and the address suggestion', async ({ page, context, viewport }) => {
  await signInAs(context, S.lister);
  await page.goto('/account/listings/new');
  const title = `Tile saw with stand ${viewport?.width}`;
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Category').selectOption('tools');
  await page.getByLabel('Condition').selectOption('good');
  await page.getByLabel('Description').fill('A wet tile saw with a folding stand and a fresh blade, cleaned after every job.');
  await page.getByLabel('Price per day (CAD)').fill('35');
  // a tiny real PNG as the photo from the phone
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.getByTestId('photo-input').setInputFiles({ name: 'saw.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByLabel('Describe photo 1')).toBeVisible();
  await page.getByTestId('pickup-address').fill('65 front st');
  await page.getByRole('option', { name: /65 Front Street West, Toronto/ }).click();
  await expect(page.getByTestId('pickup-address')).toHaveValue('65 Front Street West, Toronto');
  await expect(page.getByLabel('Postal code (private)')).toHaveValue('M5J 1E6');
  await expect(page.getByLabel('Area shown on the listing')).toHaveValue('toronto');
  await page.getByTestId('publish').click();
  await expect(page).toHaveURL(/\/listing\/tile-saw-with-stand-.*new=1/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  expect(await page.locator('body').innerText()).not.toContain('Front Street');
});
test('a renter sends a rent request; the lister reads it without the renter contact and accepts', async ({ browser, viewport }) => {
  const item = S.listings[viewport?.width === 375 ? 2 : 3]!;
  const r = await browser.newContext({ viewport });
  await signInAs(r, S.renter);
  const rp = await r.newPage();
  await rp.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } });
  await rp.goto(`${S.base}/listing/${item.slug}`);
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const form = rp.getByTestId('request-form');
  await form.getByRole('textbox', { name: /first day/i }).fill(day(20));
  await form.getByRole('textbox', { name: /last day/i }).fill(day(22));
  await form.getByLabel(/message/i).fill('For the weekend. My number is 416 555 0143.');
  await form.getByRole('button', { name: 'Send rent request' }).click();
  await expect(rp).toHaveURL(/\/account\/requests\//);
  const url = rp.url();
  await expect(rp.locator('body')).not.toContainText('lister@example.test');
  await r.close();

  const l = await browser.newContext({ viewport });
  await signInAs(l, S.lister);
  const lp = await l.newPage();
  await lp.goto(url);
  const text = await lp.locator('body').innerText();
  expect(text).toContain('Ravi');
  expect(text).not.toContain('555 0143');
  expect(text).not.toContain('renter@example.test');
  expect(text).toContain('[hidden]');
  await lp.getByRole('button', { name: /^accept/i }).click();
  await expect(lp.getByText(/accepted/i).first()).toBeVisible();
  await l.close();
});
test('the profile: save, and ask for the account to be deleted then keep it', async ({ page, context }) => {
  await signInAs(context, S.fresh);
  await page.goto('/account/profile');
  await pageIsSound(page);
  const card = page.getByTestId('delete-account');
  page.once('dialog', (d) => void d.accept());
  await card.getByRole('button', { name: 'Ask to delete my account' }).click();
  await expect(card.getByText(/You asked us to delete your account/)).toBeVisible();
  await page.reload();
  await page.getByTestId('delete-account').getByRole('button', { name: 'Keep my account' }).click();
  await expect(page.getByTestId('delete-account').getByRole('button', { name: 'Ask to delete my account' })).toBeVisible();
});
test('the account pages need a session', async ({ page }) => {
  await page.goto('/account');
  await expect(page).toHaveURL(/\/sign-in\?next=/);
});

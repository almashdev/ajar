import { expect, test } from '@playwright/test';
import { noOverflow, pageIsSound, signInAs, state } from './helpers';

// The complete item page (0159): photos, prices, the calendar with a live total, who you rent from, and a question with its answer.
const S = state();
const item = S.listings[1]!;
const DAY = 86_400_000;

test('a listing has photos, prices, a calendar, the lister and its facts, and a press on the calendar gives the price', async ({ page }) => {
  await page.goto(`/listing/${item.slug}`);
  const gal = page.getByTestId('gallery');
  await expect(gal.locator('.gal-count')).toHaveText('1 of 2');
  await gal.getByRole('button', { name: 'Next photo' }).first().click();
  await page.getByTestId('phone-box').getByRole('button', { name: 'Skip for now' }).click(); // the photo then opens by itself
  await expect(gal.locator('.gal-count')).toHaveText('2 of 2');
  for (const name of ['Who you rent from', 'Questions to']) await expect(page.getByRole('heading', { name })).toBeVisible();
  const cal = page.getByTestId('calendar'), rent = page.locator('#rent');
  await cal.getByRole('button', { name: 'Later month' }).click();
  const free = cal.locator('.cal-m').first().locator('button.cal-d--free');
  await free.nth(9).click();
  await free.nth(11).click();
  await expect(rent.getByRole('textbox', { name: 'First day' })).not.toHaveValue('');
  const [a, b] = [await rent.locator('input[name=start]').inputValue(), await rent.locator('input[name=end]').inputValue()];
  expect((Date.parse(b) - Date.parse(a)) / DAY).toBe(2);
  await expect(rent.getByText(/Total/).first()).toBeVisible();
  await noOverflow(page); await pageIsSound(page);
});

test('a photo can be held back by a listener, which the phone number box needs', async ({ page }) => {
  await page.goto(`/listing/${item.slug}`);
  await expect(page.locator('.gal-count')).toHaveText('1 of 2');
  await page.evaluate(() => window.addEventListener('ajar:photo', (e) => e.preventDefault()));
  await page.getByTestId('gallery').getByRole('button', { name: 'Next photo' }).first().click();
  await expect(page.locator('.gal-count')).toHaveText('1 of 2');
});

test('a renter asks a question, the lister answers it, and everyone reads both', async ({ browser, viewport }) => {
  const ask = `Does it come with a case, size ${viewport!.width}?`, answer = `Yes, a hard case for size ${viewport!.width}.`;
  const renter = await browser.newContext({ viewport }); await signInAs(renter, S.renter);
  const r = await renter.newPage(); await r.goto(`${S.base}/listing/${item.slug}#questions`);
  await r.getByLabel('Your question').fill(ask);
  await r.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(r.getByTestId('questions')).toContainText('We email you the answer');
  const lister = await browser.newContext({ viewport }); await signInAs(lister, S.lister);
  const l = await lister.newPage(); await l.goto(`${S.base}/account/listings/${item.id}`);
  const row = l.locator('.qa-own').filter({ hasText: ask });
  await row.locator('textarea').fill(answer);
  await row.getByRole('button', { name: 'Answer', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Save the answer' })).toBeVisible();
  const page = await browser.newPage(); await page.goto(`${S.base}/listing/${item.slug}`);
  await expect(page.getByTestId('questions')).toContainText(answer);
  await page.close(); await renter.close(); await lister.close();
});

test('the page of a shop item gives an estimate from the published price only, and says what is not known', async ({ page }) => {
  await page.goto('/search?q=frame+tent');
  await page.locator('a[href^="/request/"]').first().click();
  await expect(page).toHaveURL(/\/request\//);
  await expect(page.locator('h1')).toContainText('Sample frame tent');
  const d = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
  await page.getByRole('textbox', { name: 'First day' }).fill(d(20)); await page.getByRole('textbox', { name: 'Last day' }).fill(d(21));
  await expect(page.getByTestId('estimate')).toContainText('$900');
  await expect(page.getByTestId('estimate')).toContainText('before tax and any deposit');
  await expect(page.getByTestId('calendar')).toHaveCount(0);
  await noOverflow(page); await pageIsSound(page);
});

test('a page can be reported from its link', async ({ page }) => {
  await page.goto(`/listing/${item.slug}`);
  await page.locator('a[href^="/report?about="]').first().click();
  await expect(page).toHaveURL(/\/report\?about=/);
  await noOverflow(page); await pageIsSound(page);
});

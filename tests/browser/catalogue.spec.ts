import { test, expect } from '@playwright/test';
import { pageIsSound, signInStaff } from './helpers';

// The item catalogue at both widths: what a visitor sees, what happens to a hidden item, the staff screen that hides and shows,
// the pages to refresh, and the words and links around them. Runs on the seeded items; each test puts back what it changed.
for (const path of ['/catalogue', '/catalogue/tools', '/rent/tools', '/rent-a/extension-ladder', '/rent-a/four-person-tent/in/canada-ontario', '/rent-vs-buy/pressure-washer', '/earn/pressure-washer', '/lend/pressure-washer/how-to-list', '/blog', '/blog/set-a-fair-day-price', '/notes', '/in/toronto'])
  test(`${path} is sound`, async ({ page }) => { expect((await page.goto(path))?.status()).toBe(200); await pageIsSound(page); });

test('an item page answers first, with the right article and plain sources', async ({ page }) => {
  await page.goto('/rent-a/extension-ladder');
  await expect(page.getByTestId('answer')).toContainText('Renting an extension ladder costs an estimated $');
  const text = await page.locator('main').innerText();
  expect(text).toContain('New price: Ajar estimate of a typical new price in Canadian dollars.');
  expect(text).not.toMatch(/\ba extension|\ba dslr|the new price is ajar/i);
});
test('staff hide an item: it leaves the site, its address moves to the category, and it comes back', async ({ page }) => {
  await signInStaff(page, '/staff/item-pages');
  await page.goto('/staff/item-pages?q=jigsaw');
  await page.getByTestId('item-rows').getByRole('link', { name: /^Jigsaw/ }).first().click();
  await page.getByRole('button', { name: 'Hide it' }).click();
  await expect(page.getByRole('button', { name: 'Show it' })).toBeVisible();
  const r = await page.request.get('/rent-a/jigsaw', { maxRedirects: 0 });
  expect(r.status()).toBe(308); expect(r.headers().location).toMatch(/\/catalogue\/tools$/);
  await page.goto('/catalogue/tools');
  await expect(page.getByTestId('catalogue-items').getByRole('link', { name: 'Jigsaw', exact: true })).toHaveCount(0);
  await page.goto('/staff/item-pages?slug=jigsaw');
  await page.getByRole('button', { name: 'Let the rule decide' }).click();
  await expect(page.getByRole('button', { name: 'Hide it' })).toBeVisible();
  expect((await page.request.get('/rent-a/jigsaw', { maxRedirects: 0 })).status()).toBe(200);
});
test('staff set a new price and it feeds the estimate', async ({ page }) => {
  await signInStaff(page, '/staff/item-pages');
  await page.goto('/staff/item-pages?slug=hedge-trimmer');
  const was = await page.getByLabel(/New price in dollars/).inputValue();
  const save = async (v: string) => { await page.getByLabel(/New price in dollars/).fill(v); await page.getByRole('button', { name: 'Save the price' }).click(); await expect(page.getByText('Saved.').first()).toBeVisible(); };
  await save('1000'); await page.reload(); await expect(page.getByText(/At \$1,000 new, the page shows about/)).toBeVisible();
  await save(was);
});
test('the staff screens fit both widths', async ({ page }) => {
  await signInStaff(page, '/staff/item-pages');
  for (const p of ['/staff/item-pages', '/staff/item-pages?state=hidden', '/staff/item-pages?slug=pressure-washer', '/staff/page-refresh']) { await page.goto(p); await pageIsSound(page); }
});
test('a page to refresh changes only when a person approves', async ({ page }) => {
  await signInStaff(page, '/staff/page-refresh');
  await page.getByText(/^A backyard party/).first().click();
  const add = page.getByRole('button', { name: 'Add to the list' }).locator('visible=true');
  if (await add.count()) await add.first().click();
  await page.getByTestId('refresh-queue').getByRole('link', { name: /A backyard party/ }).click();
  await expect(page.getByText('No AI writer is set up on this server.')).toBeVisible();
  await pageIsSound(page);
  const body = page.locator('textarea[name=body]'), text = await body.inputValue(), mark = `Checked at ${page.viewportSize()!.width}.`;
  await body.fill(`${text}\n\n${mark}`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Draft by a person' })).toBeVisible();
  expect(await (await page.request.get('/blog/backyard-party-rental-checklist')).text()).not.toContain(mark);
  await page.getByLabel('Approve and publish it now').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Pages to refresh' })).toBeVisible();
});
test('the footer, the blog and the AI files name the same pages', async ({ page }) => {
  await page.goto('/blog');
  const foot = page.locator('footer.foot');
  await expect(foot.getByRole('link', { name: 'Catalogue', includeHidden: true })).toHaveAttribute('href', '/catalogue');
  await expect(foot.getByRole('link', { name: 'Notes on how Ajar works', includeHidden: true })).toHaveAttribute('href', '/notes');
  await page.goto('/blog/set-a-fair-day-price');
  await expect(page.getByRole('link', { name: 'list the item' })).toHaveAttribute('href', '/list-your-items');
  for (const f of ['/llms.txt', '/llms-full.txt']) { const t = await (await page.request.get(f)).text(); expect(t).toContain('/catalogue'); expect(t).toContain('/blog/set-a-fair-day-price'); }
});

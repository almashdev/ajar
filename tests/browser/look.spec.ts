import postgres from 'postgres';
import { test, expect, type Page } from '@playwright/test';
import { pageIsSound, signInAs, state } from './helpers';

// The look and ease of the public site and the member account (REQ-031): the account home says what needs you now, the
// menu is on every inner page, renters see no lister tools, fields are never bare browser boxes, days are one tap, and
// the bars at the bottom of a phone take turns.
const S = state();
const phone = () => test.info().project.name.includes('phone');
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } }); });
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());
const cookiesDone = (page: Page) => page.addInitScript(() => { try { localStorage.setItem('ajar-cookie-choice', 'essential'); } catch { /* no storage */ } });

test('a renter gets a hub without lister tools; an inner page has the menu and one line for what is missing', async ({ page, context }) => {
  await cookiesDone(page);
  await sql`update app.account set phone = null where id = ${S.renter.id}`;   // an earlier test asked for an item, which keeps the number
  await signInAs(context, S.renter);
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'My rent requests' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: /^Start lending/ }).first()).toBeAttached();
  for (const tool of ['/account/checklists', '/account/labels', '/account/payouts', '/account/pricing']) await expect(page.locator(`main a[href="${tool}"]`)).toHaveCount(0);
  await page.goto('/account/wallet');
  await expect(page.getByTestId('data-checks')).toHaveCount(1);
  expect((await page.getByTestId('data-checks').boundingBox())!.height, 'one line, not a stack of notices').toBeLessThan(60);
  if (phone()) {
    const menu = page.getByTestId('account-menu');
    await expect(menu).toHaveText('Wallet');
    await menu.click();
    const panel = page.getByRole('navigation', { name: 'Account pages' });
    await panel.getByText('Renting', { exact: true }).click();
    await panel.getByRole('link', { name: 'Saved' }).click();
    await expect(page).toHaveURL(/\/account\/saved$/);
    await expect(panel).toBeHidden();
  } else await expect(page.getByRole('navigation', { name: 'Account', exact: true }).getByRole('link', { name: 'Wallet' })).toHaveAttribute('aria-current', 'page');
});
test('a lister sees what needs an answer first, and goes straight to it', async ({ page, context }) => {
  await cookiesDone(page);
  await signInAs(context, S.lister);
  await page.goto(`/account/requests/${S.request.id}`);
  await expect(page.getByTestId('next-step')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Where this rental is' }).locator('[aria-current=step]')).toHaveCount(1);
  await pageIsSound(page);
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'My listings' })).toBeVisible();
  await pageIsSound(page);
});
test('no page shows a bare browser field: every text field is 44 px high with 16 px text', async ({ page, context }) => {
  await signInAs(context, S.lister);
  for (const path of ['/account/profile', '/account/company', '/account/shipping', '/account/shop', '/account/store', '/account/pricing', '/account/payouts', `/account/listings/${S.listings[0]!.id}`, '/account/quotes', '/contact', '/search']) {
    await page.goto(path);
    const bare = await page.evaluate(() => [...document.querySelectorAll('main input, main select, main textarea')].filter((e) => !/^(hidden|checkbox|radio|range|file|color|submit|button)$/.test((e as HTMLInputElement).type) && (e as HTMLElement).offsetParent)
      .filter((e) => e.getBoundingClientRect().height < 43 || parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => (e as HTMLInputElement).name || e.outerHTML.slice(0, 80)));
    expect(bare, path).toEqual([]);
  }
});
test('a listing: one tap picks the days and shows the full price with the fee; on a phone the price stays in reach', async ({ page, context }) => {
  await cookiesDone(page);
  await signInAs(context, S.renter);
  await page.goto(`/listing/${S.listings[1]!.slug}`);
  await expect(page.getByTestId('quote')).toContainText('service fee');
  await page.getByRole('button', { name: 'Next weekend' }).click();
  await expect(page.getByRole('textbox', { name: 'Last day' })).not.toHaveValue('');
  await expect(page.getByTestId('quote')).toContainText('Total');
  await expect(page.getByTestId('quote')).toContainText('Service fee');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bar = page.getByTestId('rent-bar');
  if (!phone()) { await expect(bar).toBeHidden(); return; }
  await expect(bar).toBeVisible();
  const b = (await bar.boundingBox())!;
  for (const e of await page.locator('[data-ak-float]:visible').all()) { const f = (await e.boundingBox())!; expect(f.y + f.height, 'the chat button is above the bar').toBeLessThanOrEqual(b.y + 1); }
  await bar.getByRole('link').click();
  await expect(bar).toBeHidden();
});
test('the footer: short groups on a phone, and every link is in the page either way', async ({ page }) => {
  await cookiesDone(page);
  await page.goto('/about');
  const link = page.locator('footer a[href="/how-it-works"]');
  await expect(link).toHaveCount(1);
  if (!phone()) { await expect(link).toBeVisible(); return; }
  await expect(link).toBeHidden();
  await page.locator('footer').getByRole('button', { name: 'Ajar' }).click();
  await expect(link).toBeVisible();
});
test('the drawn categories and what an item can earn stand on the listing page, not on the home page', async ({ page }) => {
  await page.goto('/list-your-items');
  await expect(page.getByTestId('earn-calc')).toBeVisible();
  const net = page.getByTestId('earn-net'), before = await net.innerText();
  await page.getByTestId('earn-calc').getByRole('slider').press('End');
  await expect(net).not.toHaveText(before);
  await expect(page.locator('.tiles .tile svg').first()).toBeVisible();
  await page.goto('/');
  await expect(page.getByTestId('results').locator('.fc img').first()).toBeVisible();
  await expect(page.locator('main').getByTestId('earn-calc')).toHaveCount(0);
  await pageIsSound(page);
});
test('choosing a checklist saves it', async ({ page, context }) => {
  await signInAs(context, S.lister);
  await page.goto('/account/checklists');
  const pick = page.getByLabel(S.listings[3]!.title);
  await pick.selectOption({ index: 1 });
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await page.reload();
  await expect(pick).not.toHaveValue('');
});
test('blocks keep their spacing: a card title starts at the top, nothing is glued below, a catalog card lies on its side', async ({ page, context }) => {
  await cookiesDone(page);
  await signInAs(context, S.lister);
  await page.goto('/account/catalog');
  const card = page.getByTestId('catalog').locator('.lcard').first();
  const ph = (await card.locator('.ph').boundingBox())!, body = (await card.locator('.body').boundingBox())!;
  expect(body.x, 'the words stand beside the picture').toBeGreaterThanOrEqual(ph.x + ph.width - 1);
  await page.goto('/earn/acoustic-guitar');
  const calc = page.getByTestId('owner-calc');
  const gap = (await calc.locator('h2').boundingBox())!.y - (await calc.boundingBox())!.y;
  expect(gap, 'no empty band above the card title').toBeLessThan(26);
  await page.goto('/account/plan');
  const below = await page.evaluate(() => { const p = [...document.querySelectorAll('main p')].find((e) => e.textContent!.startsWith('Paid by card'))!; return p.getBoundingClientRect().top - p.previousElementSibling!.getBoundingClientRect().bottom; });
  expect(below, 'the note is not glued to the plans').toBeGreaterThanOrEqual(10);
});

import { expect, test, type Browser } from '@playwright/test';
import { noOverflow, pageIsSound, signInAs, signInStaff, state, type Who } from './helpers';

// Gift cards, the lister's import and earnings pages, planned holiday codes (0133 to 0136), at both widths.
const S = state();
type V = { width: number; height: number } | null;
const as = async (b: Browser, v: V, who: Who) => { const c = await b.newContext({ baseURL: S.base, viewport: v, reducedMotion: 'reduce' }); await signInAs(c, who); return { c, p: await c.newPage() }; };

test('a gift card: bought by one member, added once by another', async ({ browser, viewport }) => {
  const R = await as(browser, viewport, S.renter), dollars = viewport?.width === 1440 ? '60' : '50';
  await R.p.goto('/account/gift-cards');
  await pageIsSound(R.p); await noOverflow(R.p);
  const f = R.p.getByTestId('gift-buy');
  await f.getByLabel(/amount/i).fill(dollars); await f.getByLabel('Who it is for').fill('Lena'); await f.getByLabel('Their email').fill('lister@example.test');
  await f.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(R.p).toHaveURL(/\/pay\//);
  await pageIsSound(R.p);
  await R.p.getByTestId('pay-form').getByRole('button', { name: /^Pay / }).click();
  await expect(R.p.getByTestId('paid')).toContainText('The code goes to them by email');
  await R.p.getByRole('link', { name: 'See my gift cards' }).click();
  const row = R.p.getByTestId('gift-bought').locator('li').filter({ hasText: `$${dollars}` });
  const code = /AJAR-\w{4}-\w{4}-\w{4}/.exec(await row.innerText())![0];
  await R.c.close();

  const L = await as(browser, viewport, S.lister);
  await L.p.goto(`/account/gift-cards?code=${code}`);
  await L.p.getByTestId('gift-use').getByRole('button', { name: 'Add it to my wallet' }).click();
  await expect(L.p.getByText(new RegExp(`\\$${dollars} added`)).first()).toBeVisible();
  await L.p.goto(`/account/gift-cards?code=${code}`);
  await L.p.getByTestId('gift-use').getByRole('button', { name: 'Add it to my wallet' }).click();
  await expect(L.p.getByText(/added this card already/).first()).toBeVisible();
  await L.p.goto('/account/wallet');
  await expect(L.p.locator('body')).toContainText('Gift card');
  await L.c.close();
});

test('a lister pastes two items and gets two drafts; earnings and the new pages fit', async ({ browser, viewport }) => {
  const L = await as(browser, viewport, S.lister);
  await L.p.goto('/account/listings/import');
  await pageIsSound(L.p); await noOverflow(L.p);
  await L.p.locator('textarea').first().fill(`title,category,price_day\nTile saw ${viewport?.width},tools,35\nFloor sander ${viewport?.width},tools,45`);
  await L.p.getByRole('button', { name: /^Add/ }).first().click();
  await expect(L.p.locator('main')).toContainText(/2 (items|drafts)/);
  for (const u of ['/account/earnings', '/account/wallet', '/account/discounts']) { await L.p.goto(u); await pageIsSound(L.p); await noOverflow(L.p); }
  await L.c.close();
});

test('Marketing plans a holiday code; a code running now shows on the home page', async ({ page, viewport }) => {
  await signInStaff(page, '/staff/promos');
  await pageIsSound(page);
  const got = page.getByRole('button', { name: 'Got it' }); if (await got.isVisible().catch(() => false)) await got.click();
  const h = page.locator('details').filter({ hasText: /^(?!.*\(made\)).*Plan / }).nth(1);
  await h.locator('summary').click();
  const code = `HOME${viewport?.width}`, today = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await h.getByLabel('Code').fill(code); await h.getByLabel('First day').fill(today); await h.getByLabel('Last day').fill(new Date(Date.now() + 86_400_000 * 2).toISOString().slice(0, 10));
  await h.getByRole('button', { name: /^Plan / }).click();
  await expect(page.getByRole('cell', { name: code })).toBeVisible();
  await page.goto('/');
  await expect(page.getByTestId('promo-live')).toContainText(/HOME\d+/);
  await noOverflow(page);
  for (const u of ['/staff/wallet', '/staff/money', '/staff/risk']) { await page.goto(u); await pageIsSound(page); await noOverflow(page); }
});

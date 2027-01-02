import { test, expect, type Browser, type ViewportSize } from '@playwright/test';
import { pageIsSound, signInAs, signInStaff, state, tick, type Who } from './helpers';

// R2 at both widths, with the fake payments provider (no real card anywhere): the lister counter-offers, the renter
// accepts and pays on one page, the rental is booked and its days block the calendar; a declined card says so in
// plain words; the lister sets up the payout account and sees the balance without the renter's fee; Finance opens Money.
const S = state();
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } }); });
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
async function as(browser: Browser, viewport: ViewportSize | null, who: Who) {
  const c = await browser.newContext({ viewport: viewport ?? undefined });
  await signInAs(c, who);
  await c.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } });
  return { c, p: await c.newPage() };
}
async function request(browser: Browser, viewport: ViewportSize | null, slug: string, from: number, to: number): Promise<string> {
  const { c, p } = await as(browser, viewport, S.renter);
  await p.goto(`${S.base}/listing/${slug}`);
  const form = p.getByTestId('request-form');
  await form.getByRole('textbox', { name: /first day/i }).fill(day(from));
  await form.getByRole('textbox', { name: /last day/i }).fill(day(to));
  await form.getByLabel(/message/i).fill('For a weekend project.');
  await form.getByRole('button', { name: 'Send rent request' }).click();
  await expect(p).toHaveURL(/\/account\/requests\//);
  const url = p.url();
  await c.close();
  return url;
}

/** Sign the rental terms on the pay page: the renter's full name as the page shows it, and the consent box. */
async function signTerms(p: import('@playwright/test').Page) {
  const form = p.getByTestId('sign-form');
  const name = (await form.innerText()).match(/As it appears above: ([^\n]+?)\./)?.[1] ?? '';
  await form.getByLabel(/type your full name/i).fill(name);
  await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: /sign and continue/i }).click();
}

test('counter-offer, accept, sign the rental terms and pay on one page with a test card: booked, and the days block the calendar', async ({ browser, viewport }) => {
  const wide = viewport?.width === 1440, item = S.listings[0]!;
  const from = wide ? 40 : 30, url = await request(browser, viewport, item.slug, from, from + 2);

  const L = await as(browser, viewport, S.lister);
  await L.p.goto(url);
  await L.p.getByText('Offer other days or another price', { exact: true }).click();
  const offer = L.p.getByTestId('offer-form');
  await offer.getByLabel(/price for the whole rental/i).fill('60');
  await offer.getByLabel(/note to the renter/i).fill('Three days for 60, batteries charged.');
  await offer.getByRole('button', { name: 'Send the offer' }).click();
  await expect(L.p.getByTestId('offer')).toContainText('Your offer is with the renter');

  const R = await as(browser, viewport, S.renter);
  await R.p.goto(url);
  // whole dollars are written without cents ($60), and the sentence ends with one full stop after the time
  await expect(R.p.getByTestId('offer')).toContainText('for $60 (total');
  await expect(R.p.getByTestId('offer')).not.toContainText('..');
  await R.p.getByTestId('offer-accept').getByRole('button').click();
  await expect(R.p.getByTestId('pay-now')).toBeVisible();
  await R.p.getByTestId('pay-now').getByRole('button', { name: 'Sign and pay' }).click();
  await expect(R.p).toHaveURL(/\/pay\//);
  // step 1: the rental terms (Ajar's clauses and the lister's own), signed by typing the renter's name; no card yet
  await expect(R.p.getByTestId('terms')).toContainText('The lister');
  await expect(R.p.getByTestId('pay-form')).toHaveCount(0);
  await pageIsSound(R.p);
  await expect(R.p.locator('body')).not.toContainText('lister@example.test');
  await signTerms(R.p);
  await expect(R.p.getByTestId('terms-signed')).toBeVisible();
  await R.p.getByTestId('pay-form').getByRole('button', { name: /^Pay / }).click();
  await expect(R.p.getByTestId('paid')).toBeVisible();
  await R.p.getByRole('link', { name: 'Open my rental' }).click();
  await expect(R.p.locator('body')).toContainText('This rental is confirmed');
  await R.c.close();

  await L.p.goto(`${S.base}/account/calendar`);
  await pageIsSound(L.p);
  await expect(L.p.locator('body')).toContainText(item.title);
  await L.p.goto(url);
  await expect(L.p.getByTestId('mark-picked-up')).toBeVisible();
  // the lister sees what they keep, never the renter's service fee or the total
  const text = await L.p.locator('body').innerText();
  expect(text).toContain('You keep');
  expect(text).not.toContain('Service fee');
  await L.c.close();
});

test('a declined test card is refused in plain words and the link stays open', async ({ browser, viewport }) => {
  const wide = viewport?.width === 1440, item = S.listings[2]!;
  const from = wide ? 60 : 50, url = await request(browser, viewport, item.slug, from, from + 1);
  const L = await as(browser, viewport, S.lister);
  await L.p.goto(url);
  await L.p.getByRole('button', { name: /^accept/i }).click();
  await expect(L.p.getByText(/confirmed as soon as the renter pays/i)).toBeVisible();
  await L.c.close();

  const R = await as(browser, viewport, S.renter);
  await R.p.goto(url);
  await R.p.getByTestId('pay-now').getByRole('button', { name: 'Sign and pay' }).click();
  await expect(R.p).toHaveURL(/\/pay\//);
  await signTerms(R.p);
  await R.p.getByTestId('pay-form').getByLabel(/test card/i).selectOption('4000000000000002');
  await R.p.getByTestId('pay-form').getByRole('button', { name: /^Pay / }).click();
  await expect(R.p.getByRole('alert').filter({ hasText: /declined/i })).toBeVisible();
  await expect(R.p.getByTestId('paid')).toHaveCount(0);
  await R.c.close();
});

test('a refused deposit: another card holds it, and both sides read whether it is good to go', async ({ browser, viewport }) => {
  const id = S.desks.refused[Number(viewport?.width === 1440)]!.id, url = `${S.base}/account/requests/${id}`;
  const R = await as(browser, viewport, { id: '', email: '', token: S.desks.noorToken });
  await R.p.goto(url);
  await expect(R.p.getByTestId('next-step')).toContainText('Place the deposit');
  await expect(R.p.getByTestId('ready')).toContainText('Not yet');
  await expect(R.p.getByTestId('deposit')).toContainText('Your bank refused the hold of $200');
  await pageIsSound(R.p);
  await R.p.getByTestId('deposit-other').getByRole('button', { name: 'Use another card' }).click();
  await expect(R.p).toHaveURL(/\/pay\//);
  await expect(R.p.locator('h1')).toHaveText('A card for the deposit');
  await expect(R.p.getByTestId('today')).toContainText('$0');
  await pageIsSound(R.p);
  await R.p.getByTestId('pay-form').getByRole('button', { name: 'Save this card' }).click();
  await expect(R.p.getByTestId('deposit-card-saved')).toContainText('$200 is held on your card ending in 4444');
  await R.p.getByRole('link', { name: 'Open my rental' }).click();
  await expect(R.p.getByTestId('deposit')).toHaveAttribute('data-state', 'done');
  await R.p.goto(`${url}/check?stage=pickup`);
  await expect(R.p.getByTestId('ready')).toBeVisible();
  await pageIsSound(R.p);
  await R.c.close();
});
test('days that are taken: the nearest available days and what else is free', async ({ page }) => {
  await page.goto(`/listing/${S.listings[3]!.slug}?start=${day(90)}&end=${day(91)}`);
  const quote = page.getByTestId('quote');
  await expect(quote).toContainText('Those days are already booked.');
  await pageIsSound(page);
  await page.getByTestId('near-days').getByRole('button').first().click();
  await expect(quote).not.toContainText('Those days are already booked.');
  await expect(quote).toContainText('Total');
  await expect(page.getByTestId('near-days')).toHaveCount(0);
});

test('the lister sets up the payout account and reads the balance', async ({ browser, viewport }) => {
  const L = await as(browser, viewport, S.lister);
  await L.p.goto(`${S.base}/account/payouts`);
  await pageIsSound(L.p);
  await expect(L.p.getByTestId('balance')).toContainText('pending');
  await L.p.getByTestId('payout-setup').click();
  await expect(L.p).toHaveURL(/\/account\/payouts/);
  await expect(L.p.getByText('Your payout account is set up.')).toBeVisible();
  expect(await L.p.locator('body').innerText()).not.toContain('Service fee');
  await L.c.close();
});

test('Finance and Admin open Money after a tick', async ({ page }) => {
  await tick(page);
  await signInStaff(page, '/staff/money');
  await pageIsSound(page);
  await expect(page.locator('h1')).toContainText(/money/i);
});

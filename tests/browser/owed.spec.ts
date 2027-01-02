import { test, expect, type Browser, type Page, type ViewportSize } from '@playwright/test';
import { pageIsSound, signInAs, signInStaff, state, type Who } from './helpers';

// What the renter owes (REQ-112), at both widths with the fake payments provider: the lister changes an offer that waits,
// the renter answers the last one and pays; staff make the paid rental dearer and the rest is paid from My account; a
// cheaper price becomes one refund that waits for approval. SHOTS names a folder for pictures of each page.
const S = state();
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const shot = async (p: Page, name: string) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}-${p.viewportSize()?.width}.png`, fullPage: true }); };
async function as(browser: Browser, viewport: ViewportSize | null, who?: Who) {
  const c = await browser.newContext({ viewport: viewport ?? undefined });
  if (who) await signInAs(c, who);
  await c.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } });
  return c.newPage();
}

test('a changed offer, a dearer price after payment and a cheaper one', async ({ browser, viewport }) => {
  test.setTimeout(120_000);
  const wide = viewport?.width === 1440, from = wide ? 90 : 80;
  const R = await as(browser, viewport, S.renter), L = await as(browser, viewport, S.lister), A = await as(browser, viewport);
  await R.goto(`${S.base}/listing/${S.listings[0]!.slug}`);
  const form = R.getByTestId('request-form');
  await form.getByRole('textbox', { name: /first day/i }).fill(day(from));
  await form.getByRole('textbox', { name: /last day/i }).fill(day(from + 2));
  await form.getByLabel(/message/i).fill('For a weekend project.');
  await form.getByRole('button', { name: 'Send rent request' }).click();
  await expect(R).toHaveURL(/\/account\/requests\//);
  const url = R.url(), id = /requests\/([0-9a-f-]{36})/.exec(url)![1]!;

  // the lister offers, then offers again: the renter's page from before cannot accept the older price
  await L.goto(url);
  await L.getByText('Offer other days or another price', { exact: true }).click();
  await L.getByTestId('offer-form').getByLabel(/price for the whole rental/i).fill('60');
  await L.getByRole('button', { name: 'Send the offer' }).click();
  await expect(L.getByTestId('offer')).toContainText('for $60');
  await R.goto(url);
  await expect(R.getByTestId('offer')).toContainText('for $60 (total');
  await L.getByText('Change the offer', { exact: true }).click();
  await L.getByTestId('offer-form').getByLabel(/price for the whole rental/i).fill('90');
  await L.getByTestId('offer-form').getByLabel(/note to the renter/i).fill('With a second battery.');
  await shot(L, 'offer-lister');
  await L.getByRole('button', { name: 'Send the new offer' }).click();
  await expect(L.getByTestId('offer')).toContainText('for $90');
  await R.getByTestId('offer-accept').getByRole('button').click();
  await expect(R.getByText('The offer changed while this page was open.', { exact: false })).toBeVisible();
  await R.goto(url);
  await expect(R.getByTestId('offer')).toContainText('With a second battery.');
  await shot(R, 'offer-renter');
  await R.getByTestId('offer-accept').getByRole('button').click();
  await expect(R.getByTestId('pay-now')).toBeVisible();

  // an accepted rental is the first thing on My account; signing and paying it there
  await R.goto(`${S.base}/account`);
  await expect(R.getByTestId('owed')).toBeVisible();
  await pageIsSound(R); await shot(R, 'account-accepted');
  await R.goto(url);
  await R.getByTestId('pay-now').getByRole('button', { name: 'Sign and pay' }).click();
  await expect(R).toHaveURL(/\/pay\//);
  const sign = R.getByTestId('sign-form');
  await sign.getByLabel(/type your full name/i).fill((await sign.innerText()).match(/As it appears above: ([^\n]+?)\./)?.[1] ?? '');
  await sign.getByRole('checkbox').check();
  await sign.getByRole('button', { name: /sign and continue/i }).click();
  await R.getByTestId('pay-form').getByRole('button', { name: /^Pay / }).click();
  await expect(R.getByTestId('paid')).toBeVisible();

  // staff: 30 dollars more, with a message
  const change = async (price: string, note: string) => {
    await A.goto(`${S.base}/staff/requests/${id}`);
    await A.getByText('Change the days or the price', { exact: true }).click();
    await A.getByLabel(/price for the whole rental, before fees \(now/i).fill(price);
    await A.getByLabel(/message to the renter/i).fill(note);
    if (price === '120') { await pageIsSound(A); await shot(A, 'staff-change'); }
    await A.getByRole('button', { name: 'Save the change' }).click();
    await expect(A.getByText(/^Saved\. The new total is/)).toBeVisible();
  };
  await A.goto(`${S.base}/sso/start?next=${encodeURIComponent('/staff')}`);
  await signInStaff(A);
  await change('120', 'The bigger saw, as you asked.');
  await expect(A.getByTestId('staff-owed')).toBeVisible();

  await R.goto(`${S.base}/account`);
  const row = R.locator('[data-testid="owed"] li', { hasText: S.listings[0]!.title }).filter({ has: R.locator('form') });
  await expect(row).toHaveCount(1);
  await R.goto(url);
  await expect(R.getByTestId('owed')).toBeVisible();
  // the card leads to the list, and only the list says how much; the pickup is not good to go yet
  await expect(R.getByTestId('next-step')).toContainText('Something is still to pay');
  await expect(R.getByTestId('next-step')).not.toContainText('$');
  await expect(R.getByTestId('ready')).toContainText('Not yet');
  await expect(R.getByTestId('ready').getByRole('link', { name: 'See what to pay' })).toHaveAttribute('href', '#owed');
  await pageIsSound(R); await shot(R, 'rental-owed');
  await R.getByTestId('owed').getByRole('button', { name: 'Pay' }).click();
  await expect(R).toHaveURL(/\/pay\//);
  await expect(R.getByTestId('pay-form')).toBeVisible();
  await pageIsSound(R); await shot(R, 'pay-balance');
  await R.getByTestId('pay-form').getByRole('button', { name: /^Pay / }).click();
  await expect(R.getByTestId('paid')).toBeVisible();
  await shot(R, 'pay-balance-done');
  await R.goto(url);
  await expect(R.getByTestId('owed')).toHaveCount(0);

  // cheaper again: nothing goes back by itself
  await change('100', 'We took off the day without the saw.');
  await expect(A.getByTestId('staff-owed')).toHaveCount(0);
  await R.goto(url);
  await expect(R.locator('body')).toContainText('our team checks it first');
  await shot(R, 'rental-credit');
  await A.goto(`${S.base}/staff/approvals`);
  await expect(A.locator('body')).toContainText('went down after it was paid');
  await shot(A, 'approvals');
  for (const p of [R, L, A]) await p.context().close();
});

import postgres from 'postgres';
import { test, expect } from '@playwright/test';
import { pageIsSound, readNews, signInAs, signInRole, state } from './helpers';

// A quote by Marketing, a change that waits for a yes, and a step put right (0291), at both widths.
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());
const shot = (page: import('@playwright/test').Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true }) : null);
const phone = () => test.info().project.name === 'phone-375';
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
async function rental(status: string, from: number, tag: string): Promise<{ id: string; number: string }> {
  const s = state(), number = `AJ-91${tag}${phone() ? 1 : 2}`;
  const day1 = s.listings[0]!.price * 100, c = day1 * 3, fee = Math.round(c / 10), tax = Math.round(fee * 0.13);
  const [r] = await sql`insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, renter_fee_cents, tax_cents, total_cents, commission_bps, commission_cents, lister_earnings_cents, payment_mode, paid_at, created_at)
    values (${number}, ${s.listings[0]!.id}, ${s.renter.id}, ${s.lister.id}, ${day(from)}, ${day(from + 2)}, ${status}, ${day1}, ${c}, ${fee}, ${tax}, ${c + fee + tax}, 1000, ${fee}, ${c - fee}, ${status === 'new' ? null : 'manual'}, ${status === 'new' ? null : sql`now()`}, now() - interval '2 days') returning id`;
  return { id: r!.id as string, number };
}

test('Marketing turns a request into a quote: what is missing, a draft, then sent', async ({ page, context }) => {
  const r = await rental('new', phone() ? 44 : 50, '1');
  await signInRole(context, 'marketing');
  await page.goto(`/staff/requests/${r.id}`);
  await readNews(page);
  await expect(page.getByRole('link', { name: 'Account', exact: true })).toHaveCount(0);
  await pageIsSound(page);
  await page.getByRole('link', { name: 'Make a quote' }).click();
  await expect(page.getByTestId('quote-preview')).toContainText('The renter pays');
  await expect(page.getByRole('button', { name: 'Send the quote' })).toHaveCount(0);
  await pageIsSound(page);
  await shot(page, 'quote-missing');
  await page.getByRole('button', { name: 'Save as a draft' }).click();
  await expect(page.getByText('Your draft was saved')).toBeVisible();
  await page.getByLabel('Who agreed for the lister, and how').fill('The lister said yes on the phone today');
  await page.getByRole('button', { name: 'See the quote' }).click();
  await expect(page.getByRole('button', { name: 'Send the quote' })).toBeVisible();
  await shot(page, 'quote-ready');
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Send the quote' }).click();
  await expect(page).toHaveURL(new RegExp(`/staff/requests/${r.id}$`));
  await expect(page.getByRole('link', { name: 'Change the quote' })).toBeVisible();
  await shot(page, 'request-marketing');
});

test('the lister asks for other days and the renter says yes', async ({ page, context, browser }) => {
  const s = state(), r = await rental('confirmed', phone() ? 60 : 70, '2');
  await signInAs(context, s.lister);
  await page.goto(`/account/requests/${r.id}`);
  const part = page.getByTestId('change');
  await part.getByText('Ask for other days or another price').click();
  await part.getByRole('textbox', { name: 'Last day' }).fill(day((phone() ? 60 : 70) + 3));
  await part.getByRole('button', { name: 'See the new price' }).click();
  await expect(page.getByTestId('change-price')).toContainText('you would keep');
  await pageIsSound(page);
  await page.getByLabel('Why, for the renter (optional)').fill('I am away on that day.');
  await shot(page, 'change-ask');
  await page.getByRole('button', { name: 'Ask the renter' }).click();
  await expect(part).toContainText('You asked the renter');
  const ctx = await browser.newContext({ viewport: page.viewportSize()!, baseURL: s.base }), other = await ctx.newPage();
  await signInAs(ctx, s.renter);
  await other.goto(`/account/requests/${r.id}#change`);
  const theirs = other.getByTestId('change');
  await expect(theirs).toContainText('The lister asks you');
  await expect(theirs).toContainText('I am away on that day.');
  await pageIsSound(other);
  await shot(other, 'change-answer');
  await theirs.getByRole('button', { name: 'Yes, change it' }).click();
  await expect(theirs).toContainText('agreed');
  await expect(theirs.getByRole('button', { name: 'Yes, change it' })).toHaveCount(0);
  await ctx.close();
});

test('Support puts a pickup right without telling anybody', async ({ page, context }) => {
  const r = await rental('confirmed', 0, '3');
  await signInRole(context, 'support');
  await page.goto(`/staff/requests/${r.id}`);
  await readNews(page);
  const form = page.locator('details', { hasText: 'Put a step right' });
  await form.locator('summary').click();
  await form.getByLabel('Day', { exact: true }).fill(day(-1)); await form.getByLabel('Time').fill('10:30');
  await form.getByLabel('Why (kept with the rental)').fill('The lister called: it left early.');
  await pageIsSound(page);
  await shot(page, 'step-right');
  await form.getByRole('button', { name: 'Save it, tell nobody' }).click();
  await expect(page.getByRole('button', { name: 'Mark returned' })).toBeVisible();
});

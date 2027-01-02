import postgres from 'postgres';
import { test, expect } from '@playwright/test';
import { pageIsSound, readNews, signInAs, signInRole, state } from './helpers';

// A held deposit pays a part of an invoice (0299), at both widths: 300.00 and 13% is 339.00, the hold of 200.00 leaves 139.00 to pay.
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());
const shot = (page: import('@playwright/test').Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true }) : null);

test('the held deposit pays a part of an invoice, and the customer pays the rest', async ({ browser, page, context, viewport }) => {
  const S = state(), wide = Number(test.info().project.name.includes('1440')), from = S.desks.refused[wide]!.id, number = `AJ-DI${wide}`;
  const [r] = await sql`insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, renter_fee_cents, tax_cents, total_cents, deposit_cents, commission_bps, commission_cents, lister_earnings_cents, deposit_tries, deposit_error, deposit_tried_at, paid_at, payment_mode)
    select ${number}, listing_id, renter_id, lister_id, start_date, end_date, 'confirmed', price_day_cents, subtotal_cents, renter_fee_cents, tax_cents, total_cents, 20000, commission_bps, commission_cents, lister_earnings_cents, 3, 'Your card was declined.', now(), now(), 'card' from app.rent_request where id = ${from} returning id, renter_id`;
  const mail = (await sql`select email from app.account where id = ${r!.renter_id}`)[0]!.email as string;
  // a real hold, as the renter places it
  const theirs = await browser.newContext({ viewport }), q = await theirs.newPage();
  await signInAs(theirs, { id: '', email: '', token: S.desks.noorToken });
  await q.goto(`/account/requests/${r!.id}`);
  await q.getByTestId('deposit-other').getByRole('button', { name: 'Use another card' }).click();
  await expect(q).toHaveURL(/\/pay\//);
  await q.getByTestId('pay-form').getByRole('button', { name: 'Save this card' }).click();
  await expect(q.getByTestId('deposit-card-saved')).toContainText('$200 is held');
  await sql`update app.rent_request set status = 'closed', closed_at = now() where id = ${r!.id}`;

  await signInRole(context, 'finance');
  page.on('dialog', (d) => d.accept());
  await page.goto(`/staff/requests/${r!.id}#deposit`);
  await readNews(page);
  await page.getByRole('link', { name: 'Use it on an invoice' }).click();
  const form = page.getByTestId('invoice-new');
  await expect(form.getByLabel('Rental number')).toHaveValue(number);
  await expect(form.getByLabel('Use the held deposit')).toBeChecked();
  await form.getByLabel('Name', { exact: true }).fill('Noor Renter');
  await form.getByLabel('Email the invoice goes to').fill('other@partner.example.test');
  await form.getByLabel('Line 1: what it is for').fill('A new case for the speaker');
  await form.getByLabel('Price of one, before tax (CAD)').first().fill('300');
  await pageIsSound(page);
  await shot(page, 'deposit-form');
  await form.getByRole('button', { name: 'Save the draft' }).click();
  await expect(form).toContainText('belongs to another person');
  await form.getByLabel('Email the invoice goes to').fill(mail);
  await form.getByRole('button', { name: 'Save the draft' }).click();
  await expect(page).toHaveURL(/\/staff\/invoices\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('invoice')).toContainText('From the held deposit of rental');
  await expect(page.getByTestId('invoice')).toContainText('$139');
  await pageIsSound(page);
  await shot(page, 'deposit-draft');
  const draft = page.url();
  await page.getByTestId('invoice-rental').getByRole('link').click();
  await expect(page.getByTestId('deposit-invoice')).toContainText('$200 of it is kept for invoice');
  await expect(page.getByRole('button', { name: /Release/ })).toHaveCount(0);
  await pageIsSound(page);
  await page.goto(draft);
  await page.getByRole('button', { name: 'Collect the deposit and send it' }).click();
  await expect(page.getByTestId('invoice')).toContainText('Paid from the deposit of rental');
  await shot(page, 'deposit-sent');
  const [i] = await sql`select view_key, number from app.invoice where deposit_request_id = ${r!.id}`;
  expect((await sql`select body_text from app.notification_outbox where subject = ${`Invoice ${i!.number} from Ajar`}`)[0]!.body_text).toContain('$139');
  // the customer pays the rest, and the rental says what the deposit was used for
  await q.goto(`/invoice/${i!.view_key}`);
  await expect(q.getByTestId('invoice-pay').getByRole('button')).toHaveText('Pay $139');
  await pageIsSound(q);
  await shot(q, 'deposit-customer');
  await q.goto(`/account/requests/${r!.id}`);
  await expect(q.locator('main')).toContainText(`$200 of the deposit was used for invoice ${i!.number}`);
  await expect(q.locator('main')).not.toContainText('Deposit hold (returned)');
  await pageIsSound(q);
  await shot(q, 'deposit-renter');
  // cancelled: the money goes back as a refund
  await page.reload();
  await page.getByText('Cancel this invoice').click();
  await page.getByLabel('Why (only the team reads it)').fill('The case was returned');
  await page.getByRole('button', { name: 'Cancel the invoice' }).click();
  await expect(page.getByTestId('invoice-rental')).toContainText(/goes back to the card after an Admin|on its way back|went back to the card/);
  await theirs.close();
});

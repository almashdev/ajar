import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { test, expect, type Page } from '@playwright/test';
import { pageIsSound, signInAs, state, tick } from './helpers';

// Screens that keep up (0294), at both widths: an open account page shows what is new without a reload and leaves a form alone, and a
// serial number is read by the camera on the lister's item and on a pickup check.
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(() => sql.end());
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true }) : null);
const tell = (account: string, title: string) => sql`insert into app.account_update (account_id, code, title) values (${account}, 'notice', ${title})`;
/** A camera that sees these codes: the browser's own reader is not in this Chromium. */
const camera = (page: Page, codes: Array<{ rawValue: string; format: string }>) => page.addInitScript((c) => {
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => { const k = document.createElement('canvas'); k.width = 320; k.height = 180; k.getContext('2d')!.fillRect(0, 0, 320, 180); return k.captureStream(5); } } });
  (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = class { detect() { return Promise.resolve(c); } };
}, codes);

test('an open page shows what is new by itself, and waits while a form is filled in', async ({ page, context }) => {
  test.setTimeout(90_000); // it waits for two looks of the page
  const S = state(), n = test.info().project.name;
  await signInAs(context, S.fresh);
  let loads = 0;
  page.on('load', () => { loads += 1; });
  const first = page.waitForResponse((r) => r.url().endsWith('/api/live'));
  await page.goto('/account/updates');
  expect((await first).status()).toBe(200);
  await tell(S.fresh.id, `First news ${n}`);
  await expect(page.locator('main').getByText(`First news ${n}`)).toBeVisible({ timeout: 20_000 });
  expect(loads, 'no reload').toBe(1);
  await page.goto('/account/profile');
  const name = page.locator('main form input[type="text"], main form input:not([type])').first();
  await name.fill('Half typed');
  let asked = 0;
  page.on('request', (r) => { if (/_rsc=/.test(r.url()) && /\/account\/profile/.test(r.url())) asked += 1; });
  const look = page.waitForResponse((r) => r.url().endsWith('/api/live'), { timeout: 20_000 });
  await tell(S.fresh.id, `Second news ${n}`);
  await look;
  await page.waitForTimeout(6_000);
  await page.waitForResponse((r) => r.url().endsWith('/api/live'), { timeout: 20_000 });
  await page.waitForTimeout(500);
  expect(asked, 'the page is not read again while a form is filled in').toBe(0);
  await expect(name).toHaveValue('Half typed');
});

test('twelve looks at once are one look in the database, and a stranger gets nothing', async ({ page, context, request }) => {
  expect((await request.get('/api/live')).status()).toBe(401);
  await signInAs(context, state().lister);
  const all = await Promise.all(Array.from({ length: 12 }, () => page.request.get('/api/live')));
  expect(all.map((r) => r.status())).toEqual(Array(12).fill(200));
  const keys = await Promise.all(all.map(async (r) => JSON.stringify(await r.json())));
  expect(new Set(keys).size).toBe(1);
  expect(keys[0]).toMatch(/^\{"key":"[0-9a-f]{32}"\}$/);
});

test('a serial number is read by the camera and compared at the pickup and the return', async ({ page, context }) => {
  // another rental at each width: uploads.spec.ts finishes the check of each one at the same width, later
  const wide = test.info().project.name === 'desktop-1440', stage = wide ? 'return' : 'pickup', r = state().desks.rentals[wide ? 'out' : 'pickup'], no = wide ? 'CAM-7781-W' : 'CAM-7781-P';
  const [q] = await sql`select r.lister_id from app.rent_request r where r.id = ${r.id}`;
const token = randomBytes(32).toString('base64url');
  await sql`insert into app.account_session (token_hash, account_id, expires_at) values (${createHash('sha256').update(token).digest('hex')}, ${q!.lister_id}, now() + interval '1 hour')`;
  await signInAs(context, { id: q!.lister_id as string, email: '', token });
  await camera(page, [{ rawValue: '0885909950805', format: 'ean_13' }, { rawValue: no, format: 'code_128' }, { rawValue: '490154203237518', format: 'code_128' }]);
  await page.goto('/account/labels');
  const box = page.getByTestId('unit-serial');
  const [u] = await sql`select u.code from app.rent_request r join app.listing_unit u on u.listing_id = r.listing_id and u.n = 1 where r.id = ${r.id}`;
  await box.getByLabel('Item').selectOption(u!.code);
  await box.getByTestId('serial-scan').click();
  await expect(box.getByTestId('serial-read')).toHaveCount(2); // the product barcode is no serial number
  await expect(box.getByText('like an IMEI')).toBeVisible();
  await shot(page, 'labels-read');
  await box.getByRole('button', { name: `Use ${no}` }).click();
  await expect(box.getByLabel('Serial number or IMEI')).toHaveValue(no);
  await box.getByRole('button', { name: 'Save the number' }).click();
  await expect(page.getByRole('cell', { name: no })).toBeVisible();
  await pageIsSound(page);
  await shot(page, 'labels');
  await page.goto(`/account/requests/${r.id}/check?stage=${stage}`);
  await expect(page.locator('h1')).toContainText(wide ? 'Return check' : 'Pickup check');
  if (!await page.getByTestId('check-serial').isVisible()) await page.getByText('Serial number (optional)').click();
  const check = page.getByTestId('check-serial');
  await check.getByLabel('Serial number or IMEI').fill('other 123');
  await check.getByRole('button', { name: 'Save the number' }).click();
  await expect(page.getByTestId('check-serial-box')).toContainText('It is not the number we have for this item');
  await shot(page, 'check-other');
  await check.getByLabel('Serial number or IMEI').fill(no.toLowerCase().replaceAll('-', ' '));
  await check.getByRole('button', { name: 'Save the number' }).click();
  await expect(page.getByTestId('check-serial-box')).toContainText('It is the number we have for this item');
  await pageIsSound(page);
  await shot(page, 'check');
});

test('a browser with no barcode reader says so and takes a typed number', async ({ page, context }) => {
  await signInAs(context, state().lister);
  await page.addInitScript(() => { delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector; });
  await page.goto('/account/labels');
  await page.getByTestId('serial-scan').click();
  await expect(page.getByTestId('unit-serial')).toContainText('This browser cannot read a barcode. Type the number as it is printed.');
});

test('the minute run sends nothing new: the two staff summaries are off', async ({ page }) => {
  const r = await tick(page), jobs = ((await r.json()) as { jobs: Array<{ name: string; ok: boolean }> }).jobs;
  expect(jobs.filter((j) => ['outbox', 'upkeep_r2'].includes(j.name)).map((j) => j.ok)).toEqual([true, true]);
  const [n] = await sql`select count(*)::int as n from app.notification_outbox where template in ('staff_evening_digest', 'staff_weekly_digest')`;
  expect(n!.n).toBe(0);
});

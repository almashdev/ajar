import { test, expect } from '@playwright/test';
import { idPicture, pageIsSound, readNews, signInAs, signInRole, signInStaff, state } from './helpers';

// R3 trust builds at both widths: saving a listing (YP-22), the privacy page (YP-19), the team access page (YP-18).
const S = state();
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } }); });

test('a renter saves a listing and finds it under Saved', async ({ page, context }) => {
  await signInAs(context, S.renter);
  const l = S.listings[S.listings.length - 1];
  await page.goto(`/listing/${l.slug}`);
  const save = page.getByTestId('save-listing');
  await save.getByRole('button').click();
  await expect(save).toContainText(/Saved|Removed/);
  await page.goto('/account/saved');
  await pageIsSound(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Saved listings');
});
test('the privacy page offers a copy and deletion', async ({ page, context }) => {
  await signInAs(context, S.fresh);
  await page.goto('/account/privacy');
  await pageIsSound(page);
  await expect(page.getByTestId('privacy-export')).toBeVisible();
  await expect(page.getByTestId('privacy-delete')).toBeVisible();
});
test('Admin sees team access and privacy requests', async ({ page }) => {
  await signInStaff(page, '/admin/access');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Team access');
  await pageIsSound(page);
  await page.goto('/staff/privacy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy requests');
});
test('a lister sees labels, checklists and the scan page', async ({ page, context }) => {
  await signInAs(context, S.lister);
  for (const [path, h1] of [['/account/labels', 'Item labels'], ['/account/checklists', 'My checklists'], ['/account/scan', 'Scan a label']] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(h1);
    await pageIsSound(page);
  }
});
test('Trust and Safety pages: claims and checklists', async ({ page }) => {
  await signInStaff(page, '/staff/claims');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Claims');
  await pageIsSound(page);
  await page.goto('/staff/checklists');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Checklists');
  await pageIsSound(page);
});
test('a lister finds the catalog, quotes and pricing', async ({ page, context }) => {
  await signInAs(context, S.lister);
  for (const [path, h1] of [['/account/catalog', 'List from the catalog'], ['/account/quotes', 'Quotes'], ['/account/pricing', 'My pricing']] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(h1);
    await pageIsSound(page);
  }
});
test('compare holds up to four listings', async ({ page }) => {
  const l = S.listings[S.listings.length - 1];
  await page.goto(`/listing/${l.slug}`);
  await page.getByTestId('compare').getByRole('button').click();
  await page.getByTestId('compare').getByRole('link').click();
  await expect(page.getByTestId('compare-table')).toBeVisible();
  await pageIsSound(page);
});
test('Marketing pages: catalog and price rules', async ({ page }) => {
  await signInStaff(page, '/staff/catalog');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Catalog');
  await pageIsSound(page);
  await page.goto('/staff/pricing');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Price rules');
  await pageIsSound(page);
});
test('Marketing pages: collections and quote requests', async ({ page }) => {
  await signInStaff(page, '/staff/collections');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Collections');
  await pageIsSound(page);
  for (const [path, h1] of [['/staff/quotes', 'Requests and quotes']] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(h1);
    await pageIsSound(page);
  }
});
test('a renter sees the wallet and chooses where refunds go', async ({ page, context }) => {
  await signInAs(context, S.renter);
  await page.goto('/account/wallet');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My wallet');
  await page.getByTestId('refund-to').getByLabel(/Into my wallet/).check();
  await page.getByTestId('refund-to').getByRole('button').click();
  await expect(page.getByTestId('pill')).toContainText('Saved');
  await pageIsSound(page);
});
test('Finance pages: reports and wallets', async ({ page }) => {
  await signInStaff(page, '/staff/reports');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reports');
  await expect(page.getByTestId('report-export')).toBeVisible();
  await pageIsSound(page);
  await page.goto('/staff/wallet');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wallets');
  await pageIsSound(page);
});
test('a renter sees the checkout questions on the rent form', async ({ page, context }) => {
  await signInAs(context, S.renter);
  const l = S.listings[S.listings.length - 1];
  await page.goto(`/listing/${l.slug}`);
  await expect(page.getByTestId('checkout-steps')).toContainText('What will you use it for?');
  await pageIsSound(page);
});
test('Admin and Finance pages: checkout steps and currencies', async ({ page }) => {
  await signInStaff(page, '/admin/checkout-steps');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Checkout steps');
  await pageIsSound(page);
  await page.goto('/staff/currencies');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Currencies');
  await pageIsSound(page);
});
test('the buy page and my orders are sound', async ({ page, context }) => {
  await page.goto('/buy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Buy from listers near you');
  await pageIsSound(page);
  await signInAs(context, S.renter);
  await page.goto('/account/orders');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My orders');
  await pageIsSound(page);
});
test('staff see sales', async ({ page }) => {
  await signInStaff(page, '/staff/sales');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sales');
  await pageIsSound(page);
});
test('the cart is sound', async ({ page, context }) => {
  await signInAs(context, S.renter);
  await page.goto('/account/cart');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My cart');
  await pageIsSound(page);
});
test('a lister adds a shipping profile', async ({ page, context }) => {
  await signInAs(context, S.lister);
  await page.goto('/account/shipping');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My shipping');
  const form = page.getByTestId('ship-new');
  await form.getByLabel('Name', { exact: true }).fill(`Parcel ${Date.now() % 100000}`);
  await form.getByRole('textbox', { name: 'Flat fee' }).fill('12');
  await form.getByRole('button', { name: 'Save the profile' }).click();
  await expect(page.getByText('Saved. Put it on a listing').first()).toBeVisible();
  await pageIsSound(page);
});
test('a renter starts a business account', async ({ page, context }) => {
  await signInAs(context, S.renter);
  await page.goto('/account/company');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My business account');
  const form = page.getByTestId('company-new');
  if (await form.isVisible()) {
    await form.getByLabel('Company name', { exact: true }).fill('Northwind Events');
    await form.getByLabel('GST/HST or tax number', { exact: true }).fill('123456789 RT0001');
    await form.getByRole('button', { name: 'Send for approval' }).click();
  }
  await expect(page.getByTestId('company-facts')).toContainText('Northwind Events');
  await pageIsSound(page);
});
test('a new member adds their ID for checking', async ({ page, context }) => {
  await signInAs(context, S.fresh);
  await page.goto('/account/id');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My ID');
  if (await page.getByTestId('id-submit').isVisible()) {
    // two real pictures: one nobody can read is asked for again at once
    const [front, selfie] = await Promise.all([idPicture(1), idPicture(2)]);
    await expect(page.getByTestId('id-front').getByRole('button', { name: 'Choose a photo' })).toBeEnabled();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await page.getByTestId('id-front-input').setInputFiles({ name: 'id.png', mimeType: 'image/png', buffer: png });
    // a picture nobody can read is asked for again at once, with the reason (0198)
    await expect(page.getByTestId('id-front')).toContainText('too small to read');
    await page.getByTestId('id-front').getByRole('button', { name: /^Remove/ }).click();
    await page.getByTestId('id-front-input').setInputFiles({ name: 'id.jpg', mimeType: 'image/jpeg', buffer: front });
    await expect(page.getByTestId('id-front')).toContainText('Added');
    // the selfie is still on its way when the form is sent: it goes by itself
    await page.getByTestId('id-selfie-input').setInputFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: selfie });
    // an ID never touches the device's own storage
    expect(await page.evaluate(async () => JSON.stringify(await new Promise((ok) => { const r = indexedDB.open('ajar-uploads'); r.onsuccess = () => { const q = r.result.transaction('rows').objectStore('rows').getAll(); q.onsuccess = () => ok(q.result); }; })))).toBe('[]');
    await page.getByTestId('id-submit').getByRole('button', { name: 'Send for checking' }).click();
  }
  await expect(page.getByTestId('id-state')).toContainText('being checked');
  await pageIsSound(page);
});
test('an ID that was turned down asks only for the picture that was wrong', async ({ page, context }, info) => {
  await signInAs(context, S.desks.fix[Number(info.project.name.includes('1440'))]!);
  await page.goto('/account/id');
  if (await page.getByTestId('id-submit').isVisible()) {
    await expect(page.getByTestId('id-state')).toContainText('blurry or too dark');
    await expect(page.getByTestId('id-state')).toContainText('Your selfie was fine');
    await expect(page.getByLabel('Kind of ID')).toHaveValue('passport');
    await pageIsSound(page);
    await expect(page.getByTestId('id-front').getByRole('button', { name: 'Choose a photo' })).toBeEnabled();
    // one that is far too small is refused before a person looks at it
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    expect((await page.request.post('/api/upload?kind=id&side=front', { data: png, headers: { origin: S.base, 'content-type': 'application/octet-stream' } })).status()).toBe(422);
    await page.getByTestId('id-front-input').setInputFiles({ name: 'id.jpg', mimeType: 'image/jpeg', buffer: await idPicture(3) });
    await page.getByTestId('id-submit').getByRole('button', { name: 'Send for checking' }).click();
  }
  await expect(page.getByTestId('id-state')).toContainText('being checked');
});
test('Trust and Safety turns an ID down with the exact fix, and clears a message before a deposit goes back', async ({ page, context }, info) => {
  await signInRole(context, 'trust_safety');
  await page.goto('/staff/id-checks'); await readNews(page);
  // any ID that waits: the desks test may have approved Flora's by now
  const waiting = page.getByRole('row').filter({ has: page.getByText('Turn down', { exact: true }) }).first();
  await waiting.getByText('Turn down', { exact: true }).click();
  await expect(waiting.getByLabel('What is wrong').locator('option', { hasText: 'Blurry or too dark' })).toHaveCount(1);
  await pageIsSound(page);
  await page.goto(`/staff/requests/${S.desks.scratched[Number(info.project.name.includes('1440'))]!.id}#deposit`);
  const waits = page.getByTestId('deposit-waits');
  if (await waits.count()) {
    await expect(waits).toContainText('The lister wrote about damage');
    await pageIsSound(page);
    await waits.getByText('Not damage to charge', { exact: true }).click();
    await waits.getByLabel('Why this is not damage to charge').fill('It was there at the pickup too.');
    await waits.getByRole('button', { name: 'Clear it' }).click();
  }
  await expect(page.getByTestId('deposit')).toContainText('Nothing keeps it');
});
test('finance reads the books and the GST/HST return', async ({ page }) => {
  await signInStaff(page, '/staff/accounting');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accounting');
  await expect(page.getByRole('heading', { name: 'Trial balance', level: 2 })).toBeVisible();
  await page.getByRole('link', { name: 'GST/HST return', exact: true }).click();
  await expect(page.getByRole('cell', { name: /Net tax$/ })).toBeVisible();
  await pageIsSound(page);
});
test('the home page remembers a listing the visitor opened', async ({ page }) => {
  const l = S.listings[S.listings.length - 1];
  await page.goto(`/listing/${l.slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ajar.recent'))).toBeTruthy(); // written once the page is live
  await page.goto('/');
  await expect(page.getByTestId('for-you')).toContainText('Pick up where you left off');
  await page.getByRole('button', { name: 'Forget what I looked at' }).click();
  await expect(page.getByText('Pick up where you left off')).toHaveCount(0);
  await pageIsSound(page);
});
test('a lister adds an add-on and the renter sees it on the rent form', async ({ page, context }) => {
  await signInAs(context, S.lister);
  const l = S.listings[0];
  await page.goto(`/account/listings/${l.id}`);
  const box = page.getByTestId('addon-new');
  await box.getByLabel('Name', { exact: true }).fill('Carry bag');
  await box.getByLabel('Per day', { exact: true }).fill('4');
  await box.getByRole('button', { name: 'Add it' }).click();
  await expect(page.getByTestId('pill')).toContainText('Saved');
  await pageIsSound(page);
  await signInAs(context, S.renter);
  await page.goto(`/listing/${l.slug}`);
  await expect(page.getByTestId('addons')).toContainText('Carry bag');
});
test('staff see the risk queue and the fee preview', async ({ page }) => {
  await signInStaff(page, '/staff/risk');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Risk');
  await pageIsSound(page);
  await page.goto('/staff/fees?amount=120');
  await expect(page.getByTestId('fee-preview-result')).toContainText('Ajar earns');
});
test('each guide topic has its own page', async ({ page }) => {
  await page.goto('/guide');
  await page.getByTestId('guide-topics').getByRole('link', { name: 'Calendar sync' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar sync');
  await pageIsSound(page);
});
test('the rent form offers a tip and a promo code, and My discounts lists points', async ({ page, context }) => {
  await signInAs(context, S.renter);
  await page.goto(`/listing/${S.listings[2].slug}`);
  const tip = page.getByTestId('tip');
  await tip.getByLabel('15%').check();
  await expect(page.getByTestId('promo')).toBeVisible();
  await page.goto('/account/discounts');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My discounts');
  await pageIsSound(page);
});

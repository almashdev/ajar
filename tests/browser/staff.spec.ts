import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { test, expect } from '@playwright/test';
import { pageIsSound, signInRole, signInStaff, state, tick } from './helpers';

// Staff and Admin at both widths: sign-in only through the hub, every portal page opens and is sound (the crawl as
// a role), and the screens added after the first release work: the games table, Search Console with the test
// adapter, site health and a listing's search copy.
const S = state();
const PAGES = ['/staff', '/staff/requests', `/staff/requests/${S.request.id}`, '/staff/listings', '/staff/listings?status=published', '/staff/listers', '/staff/leads', '/staff/inbox', '/staff/messages', '/staff/alerts', '/staff/accounts', `/staff/accounts/${S.lister.id}`, '/staff/visitors', '/staff/activity', '/staff/documents',
  '/staff/scripts', '/staff/search-console', '/admin', '/admin/settings', '/admin/lister-fields', '/admin/categories', '/admin/attributes', '/admin/content', '/admin/rental-terms', '/staff/book', '/staff/approvals', '/admin/game', '/admin/health', '/admin/team', '/admin/agents', '/staff/agents', '/admin/audit'];

test('the staff portal sends a visitor to the hub and back in as staff', async ({ page }) => {
  await signInStaff(page, '/staff/requests');
  await expect(page.locator('.side-who, .top-wide').filter({ hasText: 'Ada Admin' }).first()).toBeAttached();
  await expect(page.getByRole('link', { name: S.request.number })).toBeVisible();
});
test("What's new and Report a bug fit a 360 px phone (kit portal-widgets-width)", async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'the script opens both widths itself');
  test.setTimeout(120_000);
  await signInStaff(page);
  const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
  try {
    execFileSync('node', ['node_modules/@almash/kit/bin/portal-widgets-width.mjs', '--page', '/staff'], { env: { ...process.env, BASE_URL: S.base, PORTAL_COOKIE: cookie }, encoding: 'utf8', stdio: 'pipe' });
  } catch (e) {
    const x = e as { stdout?: string; stderr?: string };
    throw new Error(`portal-widgets-width failed:\n${x.stdout ?? ''}${x.stderr ?? ''}`);
  }
});
test('a bug report takes many pictures at once and follows them by itself (REQ-112)', async ({ page }) => {
  await signInStaff(page, '/staff/alerts');
  let open: () => void = () => {};
  const gate = new Promise<void>((ok) => { open = ok; });
  // the pictures wait; the report comes after them
  await page.route('**/api/bug-report', async (x) => { if (/name="shot"/.test(x.request().postDataBuffer()?.toString('latin1') ?? '')) await gate; await x.continue(); });
  await page.getByRole('button', { name: 'Report a bug' }).filter({ visible: true }).first().click();
  const form = page.getByRole('dialog').last();
  await form.locator('input[type=file]').first().setInputFiles([1, 2, 3].map((k) => ({ name: `p${k}.jpg`, mimeType: 'image/jpeg', buffer: readFileSync(new URL('./photo.jpg', import.meta.url)) })));
  const what = `The alerts stay after I read them (${test.info().project.name}).`;
  await form.getByLabel(/What happened/).fill(what);
  await form.getByText(/annoying/i).first().click();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bug-${test.info().project.name}.png` });
  await form.getByRole('button', { name: /^Send/ }).click();
  await expect(form.getByRole('heading', { name: /on its way/ })).toBeVisible();
  open();
  await expect(async () => { await page.goto('/staff/bug-reports'); await expect(page.getByText(what)).toBeVisible({ timeout: 1000 }); }).toPass({ timeout: 25_000 });
  await page.getByRole('row').filter({ hasText: what }).getByRole('link').first().click();
  await expect.poll(() => page.locator('img[src*="/api/bug-report?id="]').count()).toBeGreaterThanOrEqual(3);
});
test('every staff and Admin page opens and is sound', async ({ page }) => {
  // a crawl of every page with axe on each: its time grows with the page list, so the limit does too
  test.setTimeout(30_000 + PAGES.length * 3_000);
  await signInStaff(page);
  for (const p of PAGES) {
    const res = await page.goto(p);
    expect(res?.status(), p).toBe(200);
    await pageIsSound(page);
  }
});
test('Admin turns a game off and on again', async ({ page }) => {
  await signInStaff(page, '/admin/game');
  const field = page.getByLabel('Weight for Beat the dealer');
  await field.fill('0');
  await field.locator('xpath=ancestor::form').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.').first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Weight for Beat the dealer')).toHaveValue('0');
  await page.getByLabel('Weight for Beat the dealer').fill('1');
  await page.getByLabel('Weight for Beat the dealer').locator('xpath=ancestor::form').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.').first()).toBeVisible();
});
test('Search Console: connect in test mode, the next tick brings the figures', async ({ page }) => {
  await signInStaff(page, '/staff/search-console');
  if (await page.getByRole('link', { name: 'Connect Search Console' }).count()) {
    await page.getByRole('link', { name: 'Connect Search Console' }).click();
    await expect(page.getByText(/Connected\./)).toBeVisible();
  }
  await tick(page);
  await page.goto('/staff/search-console');
  await expect(page.getByText('clicks').first()).toBeVisible();
  await expect(page.getByRole('cell', { name: '/rent/tools' }).first()).toBeVisible();
});
test('site health shows the jobs after a tick', async ({ page }) => {
  // the seeded holds were never at the card company, so one that an earlier test lets go cannot go back there: out of sight for this
  // one run, and back after it (the deposit tests need them)
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const seeded = (from: string, to: string) => sql`update app.payment set status = ${to} where kind = 'hold' and status = ${from} and intent_id like 'int_hold_%'`;
  await seeded('authorized', 'released');
  try {
    await signInStaff(page, '/admin/health');
    await tick(page);
    await page.reload();
    await expect(page.getByRole('cell', { name: 'outbox' })).toBeVisible();
    expect(await page.locator('main .note.bad').allInnerTexts(), 'nothing needs attention').toEqual([]);
    await expect(page.getByText('Every check passes.')).toBeVisible();
  } finally { await seeded('released', 'authorized'); await sql.end(); }
});
test('Marketing copy for a listing: a short title is refused in plain words, a good one is saved', async ({ page }) => {
  await signInStaff(page, '/staff/listings?status=published');
  const card = page.locator('article.card').filter({ hasText: 'Cordless drill kit' });
  await card.getByText(/^Search copy/).click();
  await card.getByLabel('Title (20 to 53 characters)').fill('Drill');
  await card.getByLabel('Description (70 to 160 characters)').fill('An 18 volt cordless drill with two batteries and a bit set, ready for a weekend job. Pick up in Toronto.');
  await card.getByRole('button', { name: 'Save search copy' }).click();
  await expect(card.getByText(/20 to 53 characters/).last()).toBeVisible();
  await card.getByLabel('Title (20 to 53 characters)').fill('Rent a cordless drill kit in Toronto');
  await card.getByRole('button', { name: 'Save search copy' }).click();
  await expect(page.getByTestId('pill').getByText('Saved.')).toBeVisible();
  await page.goto(`/listing/${S.listings[0]!.slug}`);
  await expect(page).toHaveTitle(/Rent a cordless drill kit in Toronto/);
  // back to the copy written from the listing, so the next run starts from the same place
  await page.goto('/staff/listings?status=published');
  const again = page.locator('article.card').filter({ hasText: 'Cordless drill kit' });
  await again.getByText(/^Search copy/).click();
  await again.getByLabel('Title (20 to 53 characters)').fill('');
  await again.getByLabel('Description (70 to 160 characters)').fill('');
  await again.getByRole('button', { name: 'Save search copy' }).click();
  await expect(page.getByTestId('pill').getByText('Saved.')).toBeVisible();
});
// Signing out ends this session: the cookie goes and the session id is revoked, so a copied cookie is dead. (Opening
// /staff again goes back through the hub, which signs a person with a live hub session straight back in: that is single
// sign-on, not a session left open.)
test('signing out ends the staff session and a copied cookie stops working', async ({ page, context }) => {
  await signInStaff(page);
  const old = (await context.cookies()).find((c) => c.name.endsWith('_staff'));
  expect(old, 'the staff session cookie').toBeTruthy();
  // on a phone Sign out is in the menu
  if (await page.getByTestId('portal-menu').isVisible()) await page.getByTestId('portal-menu').click();
  await page.getByRole('button', { name: 'Sign out' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(`${S.base}/`);
  expect((await context.cookies()).some((c) => c.name === old!.name)).toBe(false);
  await context.addCookies([old!]);
  const r = await page.request.get('/staff', { maxRedirects: 0 });
  expect(r.status()).toBe(307);
  expect(r.headers()['location']).toContain('/sso/start');
});
// REQ-116: a button that cannot send says what is missing beside it, a folded summary is big enough to press, and a
// phone page keeps room at its end for the floating chat button.
test('a form sent empty lists what is missing beside the button', async ({ page }) => {
  await signInStaff(page, '/staff/catalog');
  await page.getByRole('button', { name: 'Add to the catalog' }).click();
  const needs = page.getByTestId('form-needs');
  await expect(needs).toContainText('Still needed');
  await expect(needs.getByRole('listitem').first()).toHaveText(/\S/);
});
test('summaries are tall enough to press and a phone page keeps room for the chat button', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('ajar-cookie-choice', 'essential'));
  await page.goto(`/listing/${S.listings[0]!.slug}`);
  const box = await page.getByTestId('protection').first().locator('summary').boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(24);
  if (!info.project.name.includes('phone')) return;
  await page.goto('/about');
  await expect(page.locator('[data-ak-float]').first()).toBeAttached();
  expect(await page.locator('.foot').evaluate((e) => parseFloat(getComputedStyle(e).paddingBottom))).toBeGreaterThanOrEqual(88);
});
// REQ-116: no staff page offers a link that answers "not found" or "your role cannot do this".
test('Support is not offered the dispute kit, and a listing still in review is not linked', async ({ page, context }) => {
  await signInRole(context, 'support');
  await page.goto(`/staff/claims/${S.desks.claim}`);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByRole('link', { name: /dispute kit/ })).toHaveCount(0);
  await page.goto('/staff/listings');
  await expect(page.getByRole('heading', { name: 'Folding tables, set of six' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Folding tables, set of six' })).toHaveCount(0);
});

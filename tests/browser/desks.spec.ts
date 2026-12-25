import { test, expect, type Page } from '@playwright/test';
import { MENU, menuFor, roleOpens, shutWords } from '../../src/features/staff/menu';
import { noOverflow, pageIsSound, signInInvestor, signInRole, signInStaff, state } from './helpers';

// The staff portal by role (0132): each role's menu, every desk opened or refused in plain words, the numbers on Today against
// the desks, the main action of each desk, and every staff and Admin page on a phone with nothing cut or broken mid-word.
const S = state(), DESKS = MENU.flatMap((g) => g.desks.map((d) => d.href)), R = S.desks.rentals;
const phone = () => test.info().project.name.includes('phone');
const row = (page: Page, text: string) => page.locator('table.tbl tbody tr').filter({ hasText: text });
// the What's new pop-up opens once by itself and covers the page
const readNews = async (page: Page) => { await page.waitForLoadState('networkidle'); if (await page.getByTestId('whats-new-dismiss').isVisible()) await page.getByTestId('whats-new-dismiss').click(); };

for (const role of ['support', 'trust_safety', 'finance', 'marketing'] as const) {
  test(`${role} sees and opens only its own desks`, async ({ page, context }) => {
    test.skip(phone(), 'once is enough: the rule is the same at every width');
    test.setTimeout(180_000);
    await signInRole(context, role);
    await page.goto('/staff');
    await readNews(page);
    const own = menuFor(role).flatMap((g) => g.desks.map((d) => d.href));
    const folded = page.locator('#portal-menu .side-group[aria-expanded=false]');
    while (await folded.count()) await folded.first().click();
    expect(await page.locator('#portal-menu > div:not(.side-foot) > a').evaluateAll((all) => all.map((a) => a.getAttribute('href'))), 'the menu').toEqual(own);
    for (const href of DESKS) {
      await page.goto(href, { waitUntil: 'domcontentloaded' });
      if (roleOpens(role, href)) {
        if (!page.url().includes('/staff/academy')) await expect(page, `${role} opens ${href}`).toHaveURL(new RegExp(`${href}$`));
        await expect(page.locator('main h1'), href).toHaveCount(1);
        await expect(page.getByTestId('error-panel'), `${href} has no error panel`).toHaveCount(0);
      } else {
        await expect(page, `${role} is kept out of ${href}`).toHaveURL(`${S.base}/staff?closed=${encodeURIComponent(href)}`);
        await expect(page.getByTestId('desk-closed')).toHaveText(shutWords(href, role));
      }
    }
  });
}

test('the menu jumps to a page by name, with the keyboard alone', async ({ page }) => {
  await signInStaff(page);
  await readNews(page);
  await page.keyboard.press('/');
  const jump = page.getByTestId('portal-jump');
  await expect(jump).toBeFocused();
  await jump.fill('passport');
  await expect(page.locator('#portal-menu > a')).toHaveText([/ID checks/]);
  await jump.press('Enter');
  await expect(page).toHaveURL(/\/staff\/id-checks$/);
});

test('Today leads with what waits, and its numbers are the desks\' numbers', async ({ page }) => {
  test.skip(phone(), 'the numbers are the same on a phone');
  await signInStaff(page);
  const now = async (id: string) => Number(await page.getByTestId(`now-${id}`).locator('b').innerText());
  const n = { late: await now('late'), review: await now('listings_review'), ids: await now('ids_waiting'), claims: await now('claims_decide'), collect: await now('claims_collect'), disputes: await now('disputes_open'), refunds: await now('refunds_waiting'), deposits: await now('deposits_ready'), requests: await now('requests_new'), leads: await now('leads_new') };
  await page.goto('/staff/live'); await expect(page.getByRole('heading', { name: `Late (${n.late})` })).toBeVisible();
  await page.goto('/staff/listings?status=review'); await expect(page.locator('main article')).toHaveCount(n.review);
  await page.goto('/staff/id-checks'); await expect(page.locator('tbody tr').filter({ hasText: 'Waiting' })).toHaveCount(n.ids);
  await page.goto('/staff/claims'); await expect(page.getByRole('region', { name: 'Open claims' }).locator('tbody tr')).toHaveCount(n.claims + n.collect);
  await page.goto('/staff/money'); await expect(page.getByTestId('disputes').locator('tbody tr')).toHaveCount(n.disputes);
  await page.goto('/staff/approvals'); await expect(page.getByRole('region', { name: 'Waiting' }).locator('tbody tr')).toHaveCount(n.refunds);
  await page.goto('/staff/deposits'); await expect(page.getByText('Ready to release')).toHaveCount(n.deposits);
  await page.goto('/staff/requests?status=waiting'); await expect(page.locator('tbody tr')).toHaveCount(n.requests);
  await page.goto('/staff/leads?status=new'); await expect(page.getByRole('region', { name: 'Table' }).locator('tbody tr')).toHaveCount(n.leads);
});

test('a task links to its record, can be taken and finished', async ({ page, context }) => {
  test.skip(phone(), 'one run: it changes the record');
  await signInRole(context, 'trust_safety');
  await page.goto('/staff');
  await readNews(page);
  const task = row(page, 'Call Dana about the torn speaker cover');
  await expect(task.getByRole('link')).toHaveAttribute('href', `/staff/claims/${S.desks.claim}`);
  await task.getByRole('button', { name: 'Take it' }).click();
  await expect(task).toContainText('Tia Trust');
  await task.getByRole('button', { name: 'Done' }).click();
  await expect(task).toHaveCount(0);
});

test('Support answers and hands over; Finance sees the rental without buttons that would refuse it', async ({ page, context }) => {
  test.skip(phone(), 'one run: it changes the record');
  page.on('dialog', (d) => void d.accept());
  await signInRole(context, 'finance');
  await page.goto(`/staff/requests/${R.waiting.id}`);
  await readNews(page);
  await expect(page.getByRole('button', { name: 'Accept for the lister' })).toHaveCount(0);
  await context.clearCookies();
  await signInRole(context, 'support');
  await page.goto(`/staff/requests/${R.waiting.id}`);
  await readNews(page);
  await page.getByRole('button', { name: 'Accept for the lister' }).click();
  await expect(page.locator('dl.kv').first()).toContainText('Accepted, waiting for payment');
  await page.goto(`/staff/requests/${R.late.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Mark returned' }).click();
  await expect(page.locator('dl.kv').first()).toContainText('Returned');
  await page.goto('/staff/live');
  await expect(page.getByRole('heading', { name: 'Late (0)' })).toBeVisible();
});

test('a deposit waits for the claim; the claim is decided by Trust and Safety', async ({ page, context }) => {
  test.skip(phone(), 'one run: it changes the record');
  page.on('dialog', (d) => void d.accept());
  await signInRole(context, 'finance');
  await page.goto(`/staff/requests/${R.damaged.id}`);
  await readNews(page);
  await page.getByRole('button', { name: 'Release the deposit hold' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'A claim on this rental is still open' })).toBeVisible();
  await context.clearCookies();
  await signInRole(context, 'trust_safety');
  await page.goto('/staff/id-checks');
  await readNews(page);
  const flora = row(page, 'Flora Flagged');
  await flora.getByRole('button', { name: 'Approve' }).click();
  await expect(flora).toContainText('Approved');
  await page.goto(`/staff/claims/${S.desks.claim}`, { waitUntil: 'networkidle' });
  await page.locator('form').filter({ has: page.getByRole('button', { name: 'Decline' }) }).getByLabel('Reason both sides read').fill('The pickup photo shows the same tear.');
  await page.getByRole('button', { name: 'Decline' }).click();
  await expect(page.locator('.stats')).toContainText('Declined');
});

test('another Admin approves what Finance asked for, and the audit log says it in words', async ({ page }) => {
  test.skip(phone(), 'one run: it changes the record');
  page.on('dialog', (d) => void d.accept());
  await signInStaff(page, '/staff/approvals');
  await readNews(page);
  await row(page, R.big.number).getByRole('button', { name: 'Decline' }).first().click();
  await expect(page.getByRole('region', { name: 'Recent' }).locator('tbody tr').filter({ hasText: R.big.number })).toContainText('Declined');
  await page.goto('/admin/audit');
  await expect(row(page, 'Declined a refund').first()).toContainText('AJ-');
  await expect(page.locator('main')).not.toContainText(/\b(staff|ops|admin)[ _]do\b|release_seen/);
});

test('Setup lists only what is open, with where to press', async ({ page }) => {
  await signInStaff(page, '/admin');
  await expect(page.locator('main article').first()).toBeVisible();
  await expect(page.locator('main article')).not.toContainText([/Resend|Stripe|GitHub repository/]);
  await expect(page.getByTestId('step-airwallex')).toContainText('Webhooks');
});

/** What a person on a phone would call broken: words past the edge or cut, a word split in two, a sideways table, a squeezed button. */
async function phoneFaults(page: Page, path: string): Promise<string[]> {
  const faults: string[] = [];
  await page.goto(path, { waitUntil: 'load' });
  await expect(page.locator('h1'), path).toHaveCount(1);
  await noOverflow(page);
  // a phone zooms out instead of scrolling when something is too wide: the window itself then grows
  if ((await page.evaluate(() => document.documentElement.scrollWidth)) > 376) faults.push(`${path}: wider than the phone`);
  faults.push(...(await page.evaluate(() => {
    const out: string[] = [], root = (document.getElementById('main') ?? document.querySelector('main') ?? document.body), W = innerWidth;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement!;
      if (!el.checkVisibility() || el.closest('script, style, [aria-hidden="true"], thead, textarea, select, svg, .skip, [href="#main"]')) continue;
      for (const m of (n.textContent ?? '').matchAll(/[A-Za-z]{2,16}/g)) {
        const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        const boxes = [...r.getClientRects()].filter((b) => b.width > 0);
        // a long email or address may wrap; a plain word may not
        const whole = (n.textContent ?? '').slice(0, m.index + 60).split(/\s/).find((w) => w.includes(m[0])) ?? '';
        if (boxes.length > 1 && boxes[1]!.top > boxes[0]!.top + 4 && whole.length < 24) out.push(`"${m[0]}" is broken in two`);
        if (boxes[0] && (boxes[0].right > W + 1 || boxes[0].left < -1) && !el.closest('.scroll, [class*=scroll]')) out.push(`"${m[0]}" is past the edge`);
      }
    }
    for (const e of root.querySelectorAll<HTMLElement>('*')) { const c = getComputedStyle(e); if (/hidden|clip/.test(c.overflowX) && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 1 && (e.innerText ?? '').trim() && !e.closest('thead')) out.push(`cut: "${e.innerText.trim().slice(0, 40)}"`); }
    for (const t of root.querySelectorAll<HTMLElement>('.scroll, [class*="__wrap"]')) if (t.scrollWidth > t.clientWidth + 2 && t.querySelector('table')) out.push('a table scrolls sideways');
    for (const b of root.querySelectorAll<HTMLElement>('button, a.btn, summary.btn')) { const r = b.getBoundingClientRect(); if (r.width && r.width < 60 && r.height > r.width * 1.3) out.push(`a squeezed button: "${b.innerText.trim()}"`); }
    return [...new Set(out)].slice(0, 6);
  })).map((f) => `${path}: ${f}`));
  return faults;
}
test('every staff and Admin page fits a phone: nothing past the edge, no word broken in two', async ({ page }) => {
  test.skip(!phone(), 'phone widths only');
  test.setTimeout(420_000);
  await signInStaff(page);
  const more = [`/staff/requests/${R.damaged.id}`, `/staff/requests/${R.big.id}`, `/staff/claims/${S.desks.claim}`, `/staff/accounts/${S.desks.dana}`, `/staff/accounts/${S.desks.flag}`, '/staff/tasks?role=all', '/staff/leads?view=dashboard', '/staff?closed=%2Fadmin'];
  const faults: string[] = [];
  for (const path of [...DESKS, ...more]) {
    faults.push(...await phoneFaults(page, path));
  }
  expect(faults).toEqual([]);
  // one header row
  expect((await page.locator('header.top').boundingBox())!.height).toBeLessThanOrEqual(64);
});

test('the investor portal: its pages fit, documents open, staff pages stay closed', async ({ page, context }) => {
  await signInInvestor(context);
  const faults: string[] = [];
  for (const path of ['/investor', '/investor/documents', '/investor/updates']) {
    if (phone()) faults.push(...await phoneFaults(page, path)); else await page.goto(path);
    await expect(page, path).toHaveURL(new RegExp(`${path}$`));
    await pageIsSound(page);
  }
  expect(faults).toEqual([]);
  await page.goto('/investor/documents');
  await expect(page.getByText('Business plan for the first year in Ontario')).toBeVisible();
  // an investor session is not a staff session: the staff side asks the hub first
  const r = await page.request.get('/admin/investors', { maxRedirects: 0 });
  expect(r.status()).toBe(307);
  expect(r.headers()['location']).toContain('/sso/start');
  await context.clearCookies();
  await page.goto('/investor/documents');
  await expect(page).toHaveURL(/\/investor\/sign-in/);
  if (phone()) expect(await phoneFaults(page, '/investor/sign-in')).toEqual([]);
});

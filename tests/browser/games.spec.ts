import { test, expect, type Page } from '@playwright/test';
import { state } from './helpers';

// The thirteen prize games: each opens from its small tab, never by itself, plays to the end with a keyboard-reachable control, lands on the
// prize the server drew and hands over a code for an email address (the claim is a lead). Each game runs as its own
// visitor. Motion is reduced in these runs, so every game finishes within a second or two.
const S = state();
const GAMES = ['wheel', 'doors', 'scratch', 'blackjack', 'cups', 'plinko', 'pack', 'coin', 'dice', 'slots', 'drop', 'mystery', 'jar'] as const;

async function play(page: Page, kind: (typeof GAMES)[number]) {
  const stage = page.locator(`[data-game="${kind}"]`);
  await expect(stage).toBeVisible({ timeout: 15_000 });
  if (kind === 'mystery') await page.getByTestId('game-box-2').click();
  else if (kind === 'cups') { await page.getByTestId('game-action').click(); await page.getByTestId('game-cup-2').click(); }
  else if (kind === 'blackjack') { await page.getByTestId('game-action').click(); await page.getByTestId('game-next').click(); }
  else await page.getByTestId('game-action').click();
}
GAMES.forEach((kind, i) => {
  test(`${kind}: plays, wins the server's prize and gives a code`, async ({ browser, viewport }) => {
    const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', extraHTTPHeaders: { 'cf-connecting-ip': `198.51.100.${(viewport!.width > 700 ? 30 : 10) + i}` } });
    await ctx.addInitScript((k) => { try { localStorage.setItem('ajar.game.next', JSON.stringify(k)); } catch { /* no storage */ } }, kind);
    await ctx.addInitScript(() => { try { localStorage.setItem('ajar-cookie-choice', 'essential'); } catch { /* no storage */ } });
  const page = await ctx.newPage();
    const drawn = page.waitForResponse((r) => r.url().endsWith('/api/game') && r.request().postData()?.includes('draw') === true);
    await page.goto(`${S.base}/rent`);
    await page.getByTestId('game-tab').click({ timeout: 15_000 });
    const draw = (await (await drawn).json()) as { state: string; label: string; replay: boolean };
    expect(draw.state).toBe('won');
    await play(page, kind);
    const dialog = page.getByRole('dialog');
    if (draw.replay) {
      await expect(dialog.getByRole('heading', { name: 'You won another go' })).toBeVisible();
    } else {
      await expect(dialog.getByRole('heading', { name: 'You won' })).toBeVisible();
      await expect(dialog.getByText(draw.label).first()).toBeVisible();
      await dialog.getByLabel('First name').fill('Gia');
      await dialog.getByLabel('Email').fill(`gia-${kind}-${viewport?.width}@example.test`);
      await dialog.getByRole('button', { name: 'Send my code' }).click();
      await expect(dialog.getByRole('heading', { name: /^Your code: AJAR-[0-9A-F]{8}$/ })).toBeVisible();
    }
    await ctx.close();
  });
});
test('the game closes with Escape and does not come straight back', async ({ browser, viewport }) => {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', extraHTTPHeaders: { 'cf-connecting-ip': `198.51.100.${viewport!.width > 700 ? 92 : 90}` } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ajar-cookie-choice', 'essential'); } catch { /* no storage */ } });
  const page = await ctx.newPage();
  await page.goto(`${S.base}/rent`);
  const dialog = page.getByRole('dialog'), tab = page.getByTestId('game-tab');
  await expect(tab).toBeVisible({ timeout: 15_000 });
  await expect(dialog).toBeHidden();
  await tab.click();
  await expect(dialog).toBeVisible();
  // a phone held sideways: the whole window can be reached
  await page.setViewportSize({ width: 667, height: 320 });
  const at = await page.locator('.game .box').evaluate((e) => { const r = e.getBoundingClientRect(); return [r.top >= 0, r.bottom <= innerHeight, e.scrollHeight <= e.clientHeight || getComputedStyle(e).overflowY === 'auto']; });
  expect(at).toEqual([true, true, true]);
  await page.setViewportSize(viewport!);
  await page.locator('.game .box').focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.goto(`${S.base}/about`);
  await page.waitForTimeout(2500);
  await expect(tab).toBeHidden();
  await ctx.close();
});
test('the game tab waits for the cookie notice, and never starts beside the price bar of a listing on a phone', async ({ browser, viewport }) => {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', extraHTTPHeaders: { 'cf-connecting-ip': '198.51.100.92' } });
  const page = await ctx.newPage(); const tab = page.getByTestId('game-tab');
  await page.goto(`${S.base}/rent`);
  await expect(page.locator('.ckbar')).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(tab).toBeHidden();
  if (viewport!.width < 900) {
    await page.goto(`${S.base}/listing/${S.listings[0]!.slug}`);
    await page.locator('.ckbar').getByRole('button', { name: 'OK' }).click();
    await page.getByRole('heading', { name: 'Who you rent from' }).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.getByTestId('rent-bar')).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(tab).toBeHidden();
  } else {
    await page.locator('.ckbar').getByRole('button', { name: 'OK' }).click();
    await expect(tab).toBeVisible({ timeout: 15_000 });
  }
  await ctx.close();
});
test('no game on the account pages', async ({ browser, viewport }) => {
  const ctx = await browser.newContext({ viewport, extraHTTPHeaders: { 'cf-connecting-ip': '198.51.100.91' } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ajar-cookie-choice', 'essential'); } catch { /* no storage */ } });
  const page = await ctx.newPage();
  await page.goto(`${S.base}/sign-in`);
  await page.waitForTimeout(2500);
  await expect(page.getByTestId('game-tab')).toBeHidden();
  await ctx.close();
});

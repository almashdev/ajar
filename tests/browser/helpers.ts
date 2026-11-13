import { readFileSync } from 'node:fs';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// What the specs share: the seeded state, signing in as a seeded account (its session cookie) or as staff (through
// the fake hub, as a person would), and the page checks every page must pass at both widths.
export interface Who { id: string; email: string; token: string }
export interface State { base: string; hub: string; lister: Who; renter: Who; fresh: Who; listings: Array<{ id: string; title: string; slug: string; price: number }>; draft: string; request: { id: string; number: string }; tick: string }
export const state = (): State => JSON.parse(readFileSync(new URL('./.state.json', import.meta.url), 'utf8')) as State;

export async function signInAs(context: BrowserContext, who: Who): Promise<void> {
  await context.addCookies([{ name: 'ajar_session', value: who.token, url: state().base, httpOnly: true, sameSite: 'Lax' }]);
}
export async function signInStaff(page: Page, next = '/staff'): Promise<void> {
  await page.goto(`/sso/start?next=${encodeURIComponent(next)}`);
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, '\\$&')}$`));
}
/** One h1, no sideways scroll at this width, nothing serious for a screen reader or a keyboard. */
export async function pageIsSound(page: Page, opts: { axe?: boolean } = {}): Promise<void> {
  await expect(page.locator('h1')).toHaveCount(1);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide, 'the page does not scroll sideways').toBeLessThanOrEqual(1);
  if (opts.axe !== false) {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`), 'no serious accessibility problem').toEqual([]);
  }
}
export const tick = async (page: Page) => page.request.post('/api/tick?all=1', { headers: { authorization: `Bearer ${state().tick}` } });

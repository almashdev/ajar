import { readFileSync } from 'node:fs';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import sharp from 'sharp';

// What the specs share: the seeded state, signing in as a seeded account (its session cookie) or as staff (through
// the fake hub, as a person would), and the page checks every page must pass at both widths.
export interface Who { id: string; email: string; token: string }
export interface State { base: string; hub: string; lister: Who; renter: Who; fresh: Who; listings: Array<{ id: string; title: string; slug: string; price: number }>; draft: string; request: { id: string; number: string }; tick: string;
  staff: Record<'support' | 'trust_safety' | 'finance' | 'marketing', { id: string; name: string; cookie: { name: string; value: string } }>;
  desks: { noorToken: string; fix: Who[]; refused: Array<{ id: string }>; scratched: Array<{ id: string }>; investor: string; claim: string; refund: string | null; dana: string; noor: string; pete: string; flag: string; rentals: Record<'waiting' | 'accepted' | 'pickup' | 'late' | 'out' | 'back' | 'damaged' | 'collect' | 'big' | 'disputed', { id: string; number: string }> } }
/** The site answers before the seed is finished, so this waits (a minute at most) until stack.mjs has written its state. */
export const state = (): State => {
  for (let i = 0; ; i++) {
    try { return JSON.parse(readFileSync(new URL('./.state.json', import.meta.url), 'utf8')) as State; } catch (e) { if (i > 300) throw e; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }
};

export async function signInAs(context: BrowserContext, who: Who): Promise<void> {
  await context.addCookies([{ name: 'ajar_session', value: who.token, url: state().base, httpOnly: true, sameSite: 'Lax' }]);
}
export async function signInStaff(page: Page, next = '/staff'): Promise<void> {
  await page.goto(`/sso/start?next=${encodeURIComponent(next)}`);
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, '\\$&')}$`));
  await readNews(page);
}
/** Another role than the Admin: the session cookie stack.mjs sealed for that person (tests/browser/desks.mjs). */
export async function signInRole(context: BrowserContext, role: keyof State['staff']): Promise<void> {
  await context.addCookies([{ ...state().staff[role].cookie, url: state().base.replace('http:', 'https:'), httpOnly: true, secure: true, sameSite: 'Lax' }]);
}
export async function signInInvestor(context: BrowserContext): Promise<void> {
  for (const name of ['ajar-investor', '__Host-ajar-investor']) await context.addCookies([{ name, value: state().desks.investor, url: state().base.replace('http:', 'https:'), httpOnly: true, secure: true, sameSite: 'Lax' }]);
}
/** One h1, no sideways scroll at this width, nothing serious for a screen reader or a keyboard. */
export async function pageIsSound(page: Page, opts: { axe?: boolean } = {}): Promise<void> {
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page).toHaveTitle(/\S/); // the title of a streamed page can arrive just after its heading
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide, 'the page does not scroll sideways').toBeLessThanOrEqual(1);
  if (opts.axe !== false) {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`), 'no serious accessibility problem').toEqual([]);
  }
}
/** What's new covers every staff page until it was read to its end (kit 0.60): scroll to the end, press Got it. The button
 *  comes from the server switched off only while there is something to read, so a person who has read it does not wait. */
export async function readNews(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  const d = page.getByTestId('whats-new'), ok = page.getByTestId('whats-new-dismiss');
  if (!await d.count() || !(await ok.isDisabled() || await d.isVisible())) return;
  await expect(d).toBeVisible();
  await page.getByTestId('whats-new-body').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && !!r.request().headers()['next-action']);
  await ok.click();
  await expect(d).toBeHidden();
  await saved;
}
/** A clear picture for the ID page, another one for each number (the upload asks again for one nobody can read). */
export const idPicture = (n: number): Promise<Buffer> => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1300" height="900"><rect width="1300" height="900" fill="#dcd6c8"/>${Array.from({ length: 200 }, (_, i) => `<rect x="${60 + (i % 20) * 60}" y="${60 + Math.floor(i / 20) * 80}" width="${12 + ((i * 7 + n) % 30)}" height="${20 + ((i * n) % 40)}" fill="${i % 3 ? '#222' : '#0a5'}"/>`).join('')}</svg>`)).jpeg({ quality: 90 }).toBuffer();
export const tick = async (page: Page) => page.request.post('/api/tick?all=1', { headers: { authorization: `Bearer ${state().tick}` } });

/** Release 46 port: nothing on the page runs past the right edge (the element that does is named). */
export async function noOverflow(page: Page): Promise<void> {
  const net = await page.addStyleTag({ content: 'html, body { overflow-x: visible !important; }' });
  const { over, wide } = await page.evaluate(() => {
    const w = window.innerWidth;
    const wide = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 0.5 && !e.closest('[aria-hidden="true"]'))
      .filter((e, _i, all) => !all.some((o) => o !== e && e.contains(o))).slice(0, 5)
      .map((e) => `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') ?? '').trim().split(/\s+/).join('.')} right=${Math.round(e.getBoundingClientRect().right)} "${(e.textContent ?? '').trim().slice(0, 40)}"`);
    return { over: document.documentElement.scrollWidth - w, wide };
  });
  await net.evaluate((e) => (e as Element).remove());
  expect(over, `horizontal overflow in px; past the edge: ${wide.join(' | ') || 'none found'}`).toBeLessThanOrEqual(0);
}
/** Release 46 port: an open panel is inside the window and nothing in it passes either side. */
export async function panelFits(page: Page, panel: ReturnType<Page['locator']>): Promise<void> {
  await expect(panel).toBeVisible();
  const { box, wide } = await panel.evaluate((root) => {
    const w = window.innerWidth; const r = root.getBoundingClientRect();
    const wide = [...root.querySelectorAll('*')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > w + 0.5 || b.left < -0.5); })
      .filter((e, _i, all) => !all.some((o) => o !== e && e.contains(o))).slice(0, 5).map((e) => `${e.tagName.toLowerCase()} "${(e.textContent ?? '').trim().slice(0, 30)}"`);
    return { box: r.left >= -0.5 && r.right <= w + 0.5 ? null : `the panel ${Math.round(r.left)}..${Math.round(r.right)} in ${w}`, wide };
  });
  expect(box, 'the panel inside the window').toBeNull();
  expect(wide, 'nothing inside the panel past the edge').toEqual([]);
}
/** Release 46 port: each label in the row stays inside its own button or link (it wraps). */
export async function labelsInButtons(page: Page, row: string): Promise<void> {
  const out = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} a, ${sel} button`)].filter((b) => (b as HTMLElement).offsetParent)
    // a label kept for screen readers only (an icon button on a phone) is clipped on purpose
    .filter((b) => ![...b.querySelectorAll('span')].some((x) => getComputedStyle(x).clipPath === 'inset(50%)')).map((b) => {
    const r = b.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(b); const t = range.getBoundingClientRect();
    return t.width > 1 && (t.left < r.left - 0.5 || t.right > r.right + 0.5 || r.right > window.innerWidth + 0.5) ? `"${(b.textContent ?? '').trim()}"` : null;
  }).filter(Boolean), row);
  expect(out, 'labels past their button').toEqual([]);
}

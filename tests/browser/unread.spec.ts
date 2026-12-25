import postgres from 'postgres';
import { test, expect, type Page } from '@playwright/test';
import { readNews, signInRole, signInStaff } from './helpers';

// 0187: two people of the team at two computers. One opens a waiting chat: both menus drop at once, and it still needs a reply.
// An alert one person opens is read on their other device and stays for the colleague.
const count = async (page: Page, href: string) => { await page.goto('/staff'); return Number(await page.locator(`.side a[href="${href}"] .count`).textContent({ timeout: 1500 }).catch(() => '0')); };
test('an opened chat counts for nobody, an opened alert not for the person who opened it', async ({ page: ada, browser }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'the numbers are the same at each width');
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const other = async () => (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const sam = await other(), adaPhone = await other();
  await signInStaff(ada); await signInStaff(adaPhone);
  await signInRole(sam.context(), 'support'); await sam.goto('/staff'); await readNews(sam);
  const before = { chat: await count(sam, '/staff/chat'), ada: await count(ada, '/staff/alerts'), sam: await count(sam, '/staff/alerts') };

  const [{ token }] = await sql`select app.chat_open('{"vid": "00000000-0000-4000-8000-0000000190e2", "page": "/"}') ->> 'token' as token`;
  await sql`select app.chat_contact(${token}, '{"name": "Vera Visitor"}')`;
  await sql`select app.chat_visitor_message(${token}, 'May I speak with a person?')`;
  await sql`select app.chat_handoff(${token}, 'asked for a person')`;
  expect(await count(sam, '/staff/chat')).toBe(before.chat + 1);
  expect(await count(ada, '/staff/chat')).toBe(before.chat + 1);
  await ada.goto('/staff/chat');
  await ada.getByRole('button', { name: /Vera Visitor/ }).click();
  await expect(ada.getByRole('log')).toContainText('May I speak with a person?');
  expect(await count(sam, '/staff/chat')).toBe(before.chat);
  expect(await count(ada, '/staff/chat')).toBe(before.chat);
  expect(await count(sam, '/staff/alerts')).toBe(before.sam);
  await sam.goto('/staff/chat');
  await expect(sam.getByRole('button', { name: /Vera Visitor/ })).toContainText(/waiting|needs a reply/i);

  await sql`insert into app.alert (staff_id, code, tier, title, url) select id, 'test_187', 'normal', 'Look at the listers', '/staff/listers' from app.staff where role in ('admin', 'support') and active`;
  await adaPhone.goto('/staff/alerts');
  await adaPhone.getByRole('link', { name: 'Look at the listers' }).click();
  await expect(adaPhone).toHaveURL(/\/staff\/listers$/);
  await expect.poll(() => count(ada, '/staff/alerts')).toBe(before.ada);
  expect(await count(sam, '/staff/alerts')).toBe(before.sam + 1);
  await sam.goto('/staff/listers');
  // the page counts as seen after about a second on screen: its own menu drops then
  await expect(sam.locator('.side a[href="/staff/alerts"] .count')).toHaveCount(before.sam ? 1 : 0);
  if (before.sam) await expect(sam.locator('.side a[href="/staff/alerts"] .count')).toHaveText(String(before.sam));
  await expect.poll(() => count(sam, '/staff/alerts')).toBe(before.sam);
  await sql.end(); await sam.context().close(); await adaPhone.context().close();
});

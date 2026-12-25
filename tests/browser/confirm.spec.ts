import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { test, expect } from '@playwright/test';
import { pageIsSound, signInAs, type Who } from './helpers';

// The confirm link (0154) at both widths: opening it changes nothing, the button confirms. Signed out, a password comes
// next; signed in to that account, everything on it stays.
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(async () => { await sql.end(); });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const api = async <T>(name: string, p: Record<string, string>) => (await sql`select app.api(${name}, ${sql.json(p)}) as r`)[0]!.r as T;
async function waiting(): Promise<Who & { link: string }> {
  const email = `confirm-${randomBytes(4).toString('hex')}@example.test`, token = randomBytes(24).toString('hex'), mail = randomBytes(24).toString('hex');
  const { id } = await api<{ id: string }>('account_register', { email, name: 'Cora Confirm', password_hash: 'x' });
  await api('session_create', { account_id: id, token_hash: sha(token) });
  await api('token_create', { account_id: id, kind: 'verify', token_hash: sha(mail) });
  await sql`update app.account set bio = 'Weekend builder' where id = ${id}`;
  return { id, email, token, link: `/verify-email?token=${mail}` };
}
const row = async (id: string) => (await sql`select email_verified_at is not null as confirmed, password_hash is not null as password, bio from app.account where id = ${id}`)[0]!;

test('signed out: the button confirms, then a password', async ({ page }) => {
  const a = await waiting();
  await page.goto(a.link);
  await pageIsSound(page);
  expect((await row(a.id)).confirmed).toBe(false);
  await page.getByRole('button', { name: 'Confirm my email' }).click();
  await expect(page).toHaveURL(/\/update-password\?new=1/);
  expect(await row(a.id)).toMatchObject({ confirmed: true, password: false, bio: null });
  await pageIsSound(page);
  await page.getByLabel('Password').fill('a long enough one');
  await page.getByRole('button', { name: 'Save and sign in' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page.goto(a.link);
  await page.getByRole('button', { name: 'Confirm my email' }).click();
  await expect(page.getByText('already used')).toBeVisible();
});
test('signed in to that account: confirmed, and everything stays', async ({ page, context }) => {
  const a = await waiting();
  await signInAs(context, a);
  await page.goto(a.link);
  await page.getByRole('button', { name: 'Confirm my email' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your email is confirmed');
  await pageIsSound(page);
  expect(await row(a.id)).toMatchObject({ confirmed: true, password: true, bio: 'Weekend builder' });
  await page.getByRole('link', { name: 'Open my account' }).click();
  await expect(page).toHaveURL(/\/account$/);
});

import { deflateSync } from 'node:zlib';
import postgres from 'postgres';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { samplePdf } from '@almash/kit/sign-docs/sample';
import { noOverflow, pageIsSound, readNews, signInAs, signInRole, state, tick } from './helpers';

// Documents to sign (REQ-112), as people do it: Support uploads a PDF for a member and a second person, checks the places the tool
// found and sends it. Each opens their own link on a phone or a computer, one types and one draws. The signed PDF reaches everyone.
const S = state();
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(async () => { await sql.end(); });
const w = () => test.info().project.name.replace(/\D/g, '');
const sound = async (page: Page) => { await pageIsSound(page); await noOverflow(page); };
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ajar-${w()}-${name}.png`, fullPage: true }); };
/** The newest link of an email to this address. */
const mailed = async (to: string, code: string) => { const [m] = await sql`select body_text as t from app.notification_outbox where to_address = ${to} and template = ${code} order by created_at desc limit 1`; return /\/sign\/[0-9a-f]{64}/.exec(String(m?.t))?.[0] ?? ''; };
/** A page of somebody with no session, at this width. */
const guest = async (browser: Browser) => (await browser.newContext({ ...test.info().project.use, storageState: undefined })).newPage();
const drawn = (page: Page, n: number) => expect(page.locator('[data-page] canvas')).toHaveCount(n);

test('a PDF is sent to two people, both sign, and everyone gets the signed copy', async ({ page, context, browser }) => {
  test.setTimeout(150_000);
  const guestMail = `cora${w()}@example.test`, title = `Storage agreement ${w()}`;
  await signInRole(context, 'support');
  await page.goto('/staff/documents'); await readNews(page);
  await sound(page);
  await page.getByLabel(/^PDF, up to/).setInputFiles({ name: 'storage-agreement.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
  await expect(page.getByLabel('Title, as the signer sees it')).toHaveValue('storage agreement');
  await page.getByLabel('Title, as the signer sees it').fill(title);
  await page.getByLabel(/^Find a member/).fill(S.renter.email);
  await page.getByTestId('people').getByRole('button').first().click();
  await expect(page.getByTestId('picked-signer')).toHaveText(/Member on file/);
  const name = await page.getByLabel('Full name').first().inputValue();
  await page.getByRole('button', { name: 'Add another signer' }).click();
  await page.getByLabel('Full name').nth(1).fill('Cora Counter'); await page.getByLabel('Email').nth(1).fill(guestMail);
  await shot(page, 'doc-1-upload');
  await page.getByRole('button', { name: 'Upload and find the places' }).click();

  await expect(page.getByText(/^Found \d+ places/)).toBeVisible();
  await drawn(page, 2);
  await expect(page.getByTestId('doc-problems')).toContainText('Cora Counter');
  await page.getByRole('button', { name: 'Add signature' }).click();
  await expect(page.getByTestId('place-panel').getByLabel('Who fills it in')).toHaveValue('1');
  await page.getByLabel(/What we must do once it is signed/).fill('File it');
  await expect(page.getByTestId('doc-problems')).toBeHidden();
  await expect(page.getByTestId('doc-save')).toHaveText('Saved');
  await sound(page); await shot(page, 'doc-2-editor');
  await page.getByRole('button', { name: 'Send to be signed' }).click();
  await expect(page.getByTestId('doc-next')).toContainText('Waiting for signatures');
  await expect(page.getByTestId('signer-row')).toHaveCount(2);
  await sound(page); await shot(page, 'doc-3-sent');

  // the member, on their own link and with no session; the update on an account page never carries the link
  const first = await mailed(S.renter.email, 'document_to_sign'), second = await mailed(guestMail, 'document_to_sign');
  expect(first).not.toBe(second);
  expect((await sql`select url from app.account_update where account_id = ${S.renter.id} and code = 'document_to_sign'`).map((x) => x.url)).toEqual(expect.arrayContaining([null]));
  const one = await guest(browser);
  expect((await one.goto(first))?.headers()['content-security-policy'], 'a scan packed as JPEG 2000 draws').toContain("'wasm-unsafe-eval'");
  await expect(one.getByRole('heading', { level: 1 })).toHaveText(title);
  await drawn(one, 2);
  await sound(one);
  await one.getByRole('button', { name: 'Sign and finish' }).click();
  await expect(one.locator('.sd-bad')).toContainText('Type your full name.');
  for (const f of await one.locator('#sg-fill ~ label input:not([type=checkbox])').all()) if (!(await f.inputValue())) await f.fill('12 Sample Street');
  await one.getByLabel(/^Your full name/).fill(name);
  await one.getByRole('checkbox').last().check();
  await shot(one, 'doc-4-sign');
  await one.getByRole('button', { name: 'Sign and finish' }).click();
  await expect(one.getByTestId('sign-done')).toContainText('One more person has to sign');
  await sound(one); await shot(one, 'doc-5-waiting');

  const two = await guest(browser);
  await two.goto(second); await drawn(two, 2);
  await two.getByLabel(/^Your full name/).fill('Cora Counter');
  await two.getByRole('button', { name: 'Draw my signature' }).click();
  await two.getByTestId('sign-pad').scrollIntoViewIfNeeded();
  const b = (await two.getByTestId('sign-pad').boundingBox())!;
  await two.mouse.move(b.x + 30, b.y + b.height / 2); await two.mouse.down();
  for (let i = 1; i <= 12; i++) await two.mouse.move(b.x + 30 + i * (b.width - 60) / 12, b.y + b.height / 2 + (i % 2 ? -20 : 20));
  await two.mouse.up();
  await two.getByRole('checkbox').last().check();
  await shot(two, 'doc-6-draw');
  await two.getByRole('button', { name: 'Sign and finish' }).click();
  await expect(two.getByTestId('sign-done')).toContainText('You signed this');
  await tick(page);
  await two.reload();
  await expect(two.getByRole('link', { name: 'Download the signed PDF' })).toBeVisible();
  const pdf = await two.request.get(`/api${second}`);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).length).toBeGreaterThan(3000);
  if (process.env.SHOTS) (await import('node:fs')).writeFileSync(`${process.env.SHOTS}/signed-${w()}.pdf`, await pdf.body());
  expect(await mailed(guestMail, 'document_signed')).toBeTruthy();

  // staff: the signed copy, the To do, and no way to withdraw it
  await page.reload();
  await expect(page.getByTestId('doc-next')).toContainText('Signed');
  await expect(page.getByRole('link', { name: 'Download the signed PDF' })).toBeVisible();
  await expect(page.getByText('Withdraw it')).toHaveCount(0);
  await sound(page); await shot(page, 'doc-7-signed');
  await page.goto(`/staff/documents?q=${encodeURIComponent(guestMail)}`);
  await expect(page.getByTestId('doc-row')).toHaveCount(1);
  await sound(page); await shot(page, 'doc-8-list');
  expect(await sql`select 1 from app.todo where role = 'support' and title like '%is signed: File it' and done_at is null`).not.toHaveLength(0);
});

test('a withdrawn, a wrong and an ended link show nothing of the document, and another desk does not see it', async ({ page, context, browser }) => {
  const mail = `dan${w()}@example.test`;
  await signInRole(context, 'support');
  await page.goto('/staff/documents'); await readNews(page);
  // a small file that would unpack to 30 MB is refused by the built site too, in plain words
  const bomb = Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /ObjStm /N 0 /First 0 /Filter /FlateDecode >>\nstream\n'), deflateSync(Buffer.alloc(30 << 20)), Buffer.from('\nendstream\nendobj\n%%EOF')]);
  await page.getByLabel(/^PDF, up to/).setInputFiles({ name: 'packed.pdf', mimeType: 'application/pdf', buffer: bomb });
  await page.getByLabel('Full name').fill('Dan Dock'); await page.getByLabel('Email').fill(mail);
  await page.getByRole('button', { name: 'Upload and find the places' }).click();
  await expect(page.getByText('packed in a way we cannot open safely')).toBeVisible();
  await page.getByLabel(/^PDF, up to/).setInputFiles({ name: 'waiver.pdf', mimeType: 'application/pdf', buffer: await samplePdf() });
  await page.getByLabel('Full name').fill('Dan Dock'); await page.getByLabel('Email').fill(mail);
  await page.getByRole('button', { name: 'Upload and find the places' }).click();
  await expect(page.getByText(/^Found \d+ places/)).toBeVisible();
  await page.getByRole('button', { name: 'Send to be signed' }).click();
  await expect(page.getByTestId('doc-next')).toContainText('Waiting for their signature');
  const at = page.url(), link = await mailed(mail, 'document_to_sign'), g = await guest(browser);
  await g.goto(link); await expect(g.getByRole('heading', { level: 1 })).toHaveText('waiver');
  await sql`update app.sign_doc_signer set link_until = now() - interval '1 minute' where email = ${mail}`;
  await g.reload(); await expect(g.getByRole('heading', { level: 1 })).toHaveText('This link has ended');
  await expect(g.locator('main')).not.toContainText('Dan Dock'); await sound(g);
  await page.reload();
  await page.getByText('Withdraw it').click(); await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(page.getByTestId('doc-next')).toContainText('Not signed');
  for (const to of [link, `/sign/${'0'.repeat(64)}`, '/sign/x']) { await g.goto(to); await expect(g.getByRole('heading', { level: 1 })).toHaveText('This link does not work'); }
  await sound(g);
  expect((await g.request.get(`/api${link}`)).status()).toBe(404);
  // Finance has its own desk
  await context.clearCookies(); await signInRole(context, 'finance');
  await page.goto(at); await expect(page.locator('main')).not.toContainText('Dan Dock'); await expect(page.getByTestId('doc-next')).toHaveCount(0);
  expect((await page.request.get(at.replace('/staff/documents/', '/api/staff/sign-doc/'))).status()).toBe(404);
  await signInAs(g.context(), S.renter);
  expect((await g.request.get(`/api/staff/sign-doc?q=dan`)).status()).toBe(401);
});

import postgres from 'postgres';
import { test, expect, type Page } from '@playwright/test';
import { noOverflow, pageIsSound, signInAs, signInStaff, state, tick } from './helpers';

// Rental shops from open data (REQ-031): they are found wherever a renter looks, the ask flow keeps what a guest typed
// through sign-up, a note about a shop reaches staff, nothing is ever sent to a shop, and a wanted request finds its
// match, stops with one click and shows up for listers nearby.
const S = state();
const SHOP = '/shops/sample-party-supply-toronto';
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
test.afterAll(async () => { await sql.end(); });
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { try { localStorage.setItem('ajar.game', JSON.stringify({ claimedAt: Date.now() })); } catch { /* no storage */ } }); });
// every run and width uses its own words and addresses, since they share one database
const mark = (w: string) => `${w}${test.info().project.name.replace(/\D/g, '')}`;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sound = async (page: Page) => { await pageIsSound(page); await noOverflow(page); };

test('shops show wherever a renter looks, and a boat rental never does', async ({ page }) => {
  test.setTimeout(120_000);
  // in the feed: the real items of a shop; under a town's feed and on the list by town: the shops themselves
  for (const [path, name] of [['/', 'Sample Party Supply'], ['/rent', 'Sample Party Supply'], ['/rent/party-events/toronto', 'Sample Party Supply'], ['/in/toronto', 'Sample Party Supply'], ['/shops', 'Sample Party Supply'], ['/search?q=frame+tent', 'Sample Party Supply'],
    ['/rent/tools/toronto', 'Sample Tool Library'], ['/in/mississauga', 'Sample Port Credit Tools'], ['/rent-a/party-tent', 'Sample Party Supply'], ['/shops/towns', 'Sample'], ['/shops/towns?q=Sample+Bike', 'Sample Bike Co-op'], ['/shops/towns?place=mississauga', 'Sample Port Credit Tools']] as const) {
    await test.step(path, async () => {
      expect((await page.goto(path))?.status(), path).toBe(200);
      await expect(page.locator('.fc, .shop-card, [data-testid=shops] li', { hasText: name }).first()).toBeVisible();
      expect(await page.locator('main').innerHTML(), path).not.toContain('Sample Lake Boats');
      await sound(page);
    });
  }
  await page.goto('/in/toronto');
  await expect(page.getByText(/^[\d,]+ results near Toronto$/)).toBeVisible();
  expect((await page.goto('/shops/sample-lake-boats-toronto'))?.status()).toBe(404);
});

test('a renter picks a kind and days, and lands on the item we picked with the days filled in (REQ-053)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('pick-row').getByRole('link', { name: /Party tent/ })).toContainText('From $');
  await sound(page);
  await page.goto('/pick');
  await sound(page);
  await page.getByTestId('kinds').getByRole('link', { name: /Party tent/ }).click();
  await page.getByRole('textbox', { name: 'First day' }).fill(day(20)); await page.getByRole('textbox', { name: 'Last day' }).fill(day(21));
  await sound(page);
  await page.getByRole('button', { name: 'Show me the pick' }).click();
  await expect(page).toHaveURL(/\/(request|listing)\/.*pick=party_tent/);
  await expect(page.getByTestId('picked')).toContainText('Our pick');
  await expect(page.locator('input[name=start]')).toHaveValue(day(20));
  await sound(page);
  if (process.env.PICK_SHOTS) for (const [n, u] of [['home', '/'], ['pick', '/pick'], ['kind', '/pick?kind=party_tent'], ['picked', page.url()]] as const) { await page.goto(u); await page.screenshot({ path: `${process.env.PICK_SHOTS}/aj-${n}-${page.viewportSize()!.width}.png` }); }
});

test('shops by province first, then town; a town typed without its province opens; a town with no shop shows some', async ({ page }) => {
  await page.goto('/shops');
  await page.locator('.feed-foot').getByRole('link', { name: /British Columbia/ }).click();
  await expect(page).toHaveURL(/\/shops\/towns\?province=BC/);
  await page.goto('/shops/towns');
  await page.getByTestId('provinces').getByRole('link', { name: /British Columbia/ }).click();
  await expect(page).toHaveURL(/province=BC/);
  await expect(page.getByTestId('towns')).toContainText('Sampleville');
  await expect(page.getByTestId('towns')).not.toContainText('Toronto');
  await sound(page);
  await page.getByTestId('towns').getByRole('link', { name: /Sampleville/ }).click();
  await expect(page).toHaveURL(/place=sampleville-bc/);
  await expect(page.locator('.shop-card').first()).toBeVisible();
  await page.goto('/in/sampleville');
  await expect(page).toHaveURL(/\/in\/sampleville-bc$/);
  await page.goto('/in/ottawa');
  await expect(page.getByTestId('shops-around').getByRole('link').first()).toBeVisible();
  await sound(page);
});

test('the search map shows the shops that have the item, and a shop only once', async ({ page }) => {
  await page.goto('/search?near=toronto&q=frame+tent&view=map');
  const list = page.getByTestId('map-shops');
  await expect(list).toContainText('Sample Party Supply');
  await expect(list.locator('li', { hasText: 'Sample Party Supply' })).toHaveCount(1);
  await expect(page.getByTestId('map').locator('.pin--shop').first()).toBeVisible();
  await sound(page);
  await page.goto('/search?near=toronto&q=zzqx&view=map');
  await expect(page.getByTestId('map-shops')).toHaveCount(0);
});

test('on the search map no pin lies on another, and what stands at one place opens as a list', async ({ page }) => {
  await page.goto('/search?near=toronto&view=map');
  const map = page.getByTestId('map'), pins = map.locator('.pin');
  await expect(pins.first()).toBeVisible();
  const apart = () => pins.evaluateAll((all) => { const r = all.map((e) => e.getBoundingClientRect()); return r.every((a, i) => r.slice(i + 1).every((b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)); });
  expect(await apart()).toBe(true);
  // the listings of Toronto stand at one point: zooming in parts the shops from them, then the pin lists them
  const many = map.getByRole('button', { name: /listings here/ }).first(), list = page.getByTestId('pin-list');
  for (let i = 0; i < 4 && !(await list.isVisible()); i++) { await many.click(); await page.waitForTimeout(700); expect(await apart()).toBe(true); }
  await expect(list.getByRole('link').nth(1)).toBeVisible();
  await sound(page);
  await list.getByRole('link').first().click();
  await expect(page).toHaveURL(/\/(listing|shops)\//);
});

test('a shop page: the facts, the credit, no way to reach the shop', async ({ page }) => {
  await page.goto(SHOP);
  await sound(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sample Party Supply');
  await expect(page.getByTestId('claim-this')).toBeVisible();
  await expect(page.getByTestId('shops-credit').first()).toContainText('OpenStreetMap');
  await expect(page.locator('main a[href^="tel:"], main a[href^="mailto:"], main a[href*="party.example.test"]')).toHaveCount(0);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', new RegExp(`${SHOP}$`));
  expect(await page.content()).not.toContain('shop-party@example.test');
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.join('')).toContain('"LocalBusiness"');
  expect(ld.join('')).not.toContain('aggregateRating');
});

test('real items of rental shops show by name, with the price the shop states, and are never sold as ours', async ({ page }) => {
  test.setTimeout(120_000);
  for (const path of ['/rent', '/rent/party-events', '/rent/party-events/toronto', '/in/toronto', '/search?q=frame+tent', '/search?near=toronto&q=sample+frame+tent', '/in/sampleville-bc', '/rent/party-events/sampleville-bc']) {
    await test.step(path, async () => {
      expect((await page.goto(path))?.status(), path).toBe(200);
      const card = page.locator('.fc[data-src=shop]').first();
      await expect(card).toBeVisible();
      await expect(card).toContainText(/Example (photo|picture)/);
      await expect(page.getByTestId('stock-note').first()).toContainText('Prices can change.');
      await sound(page);
    });
  }
  await page.goto('/in/sampleville-bc');
  await expect(page).toHaveTitle(/British Columbia/);
  await expect(page.getByTestId('results').locator('.fc[data-src=shop]', { hasText: 'Sample coast marquee' })).toContainText('$300 a day');
  expect((await page.goto('/search?q=submarine'))?.status()).toBe(200);
  await expect(page.getByTestId('results')).toHaveCount(0);
  await expect(page.getByTestId('feed-near').locator('.fc').first()).toBeVisible();
});

test('the feed goes on by itself and by its links, keeps its place, and stands where the visitor says', async ({ page, browser }) => {
  await page.goto('/rent/party-events');
  const cards = page.getByTestId('results').locator('.fc'), first = await cards.count();
  expect(first).toBeGreaterThan(20);
  await page.locator('.feed-end').scrollIntoViewIfNeeded();
  await expect.poll(() => cards.count()).toBeGreaterThan(first);
  const names = await cards.evaluateAll((l) => l.map((x) => x.querySelector('a')!.getAttribute('href')));
  expect(new Set(names).size, 'no card twice').toBe(names.length);
  // without JavaScript the same pages are links
  const plain = await browser.newContext({ javaScriptEnabled: false, baseURL: new URL(page.url()).origin }), p = await plain.newPage();
  await p.goto('/rent/party-events'); await p.locator('.feed-end a').click();
  await expect(p).toHaveURL(/page=2/); await expect(p.locator('link[rel=canonical]')).toHaveAttribute('href', /\/rent\/party-events$/); await expect(p.locator('.fc').first()).toBeVisible();
  await plain.close();
  // another town of Canada, kept for the next page
  await page.goto('/');
  await page.locator('details.near summary').click();
  await page.getByLabel('Town or city').fill('Sampleville');
  await sound(page);
  await page.getByRole('button', { name: 'Show this town' }).click();
  await expect(page.locator('details.near summary')).toContainText('Near Sampleville');
  await expect(page.getByTestId('results').locator('.fc').first()).toContainText('Sample coast marquee');
  await page.goto('/rent/party-events');
  await expect(page.locator('details.near summary')).toContainText('Near Sampleville');
  // the filters answer at once
  await page.getByLabel('Sort').selectOption('price_desc');
  await expect(page).toHaveURL(/sort=price_desc/);
  await page.getByTestId('filters-open').click(); await page.getByTestId('price-min').fill('100'); await sound(page); await page.getByRole('button', { name: 'Show results' }).click();
  await expect(page).toHaveURL(/price_min=100/);
  await sound(page);
  await page.getByRole('link', { name: 'Clear', exact: true }).click();
  await expect(page).not.toHaveURL(/price_min|sort/);
  // a kind of the category, then another filter from the panel; each comes off by its own chip, and Escape closes the panel
  await page.getByTestId('kinds').getByRole('link', { name: /Tents and canopies/ }).click();
  await expect(page).toHaveURL(/a_kind=Tents/);
  await expect(page.getByTestId('results').locator('.fc').first()).toBeVisible();
  await page.getByTestId('filters-open').click(); await expect(page.getByTestId('filters-panel')).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.getByTestId('filters-panel')).toBeHidden();
  await page.getByTestId('filters-open').click(); await page.getByTestId('filters-panel').getByRole('checkbox', { name: /20 x 40 ft/ }).check(); await page.getByRole('button', { name: 'Show results' }).click();
  await expect(page).toHaveURL(/a_tent=/); await expect(page).toHaveURL(/a_kind=/); await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  await page.getByTestId('filters-on').getByRole('link', { name: /20 x 40/ }).click();
  await expect(page).not.toHaveURL(/a_tent/); await expect(page).toHaveURL(/a_kind=/);
});

test('a shop page groups its items, pages them, and a card opens on the item', async ({ page }) => {
  await page.goto(SHOP);
  const stock = page.getByTestId('shop-stock');
  await expect(stock).toContainText('54 items, page 1 of 2. Prices can change.');
  await page.getByRole('link', { name: 'More items' }).click();
  await expect(page).toHaveURL(/items=2/);
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('.fc[data-src=shop]', { hasText: 'Sample popcorn machine' })).toBeVisible();
  await sound(page);
  await page.getByRole('link', { name: 'Previous items' }).click();
  await expect(page.locator('.fc[data-src=shop]', { hasText: 'Sample frame tent 20x40' })).toBeVisible();
  await sound(page);
  await page.locator('.fc[data-src=shop]', { hasText: 'Sample frame tent 20x40' }).getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sample frame tent 20x40');
  await expect(page.getByTestId('ask-price')).toHaveText('$450 a day');
  await expect(page.getByTestId('example-photo')).toContainText(/Example (photo|picture), not the exact item/);
  await expect(page.getByRole('heading', { name: 'Request this item' })).toBeVisible();
  expect(await page.locator('main').innerText(), 'no word about who asks or how (REQ-052)').not.toMatch(/our team|contacts|asking|ask the shop/i);
  await expect(page.getByTestId('own-items').locator('.fc').first()).toBeVisible();
  await sound(page);
  expect(await page.content()).not.toContain('shop-party@example.test');
});

test('asking as a guest: the whole request on Ajar, Support gets the To do, the shop gets nothing', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(SHOP);
  await page.getByTestId('shop-asks').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/request\//);
  await sound(page);
  expect(await page.locator('main a[href^="tel:"], main a[href^="mailto:"]').count(), 'no way to reach the shop').toBe(0);
  await page.getByRole('textbox', { name: 'First day' }).fill(day(20));
  await page.getByRole('textbox', { name: 'Last day' }).fill(day(22));
  await expect(page.getByLabel('First name')).toBeHidden();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Note/).fill('Two tents for forty people');
  await page.getByLabel('First name').fill('Ada');
  await page.getByLabel('Last name').fill('Asker');
  await page.getByLabel('Email', { exact: true }).fill(`${mark('asker')}-${Date.now()}@example.test`);
  await page.getByLabel('Phone', { exact: true }).fill('+1 555 0100123');
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByTestId('ask-sent')).toBeVisible();
  await expect(page.getByTestId('ask-sent')).toContainText('We will email you to confirm your price and dates.');
  await sound(page);
  await tick(page);
  const [t] = await sql`select count(*)::int as n from app.todo where done_at is null and created_at > now() - interval '2 minutes' and to_jsonb(todo)::text ilike '%Sample Party Supply%'`;
  expect(t!.n, 'Support has a To do').toBeGreaterThan(0);
  const [m] = await sql`select count(*)::int as n from app.notification_outbox where to_jsonb(notification_outbox)::text ilike '%shop-party@example.test%'`;
  expect(m!.n, 'nothing is sent to the shop').toBe(0);
});

test('a note about a shop reaches the staff desk, and Admin makes a claim link by hand for one that asks to claim', async ({ page, context }) => {
  const who = `${mark('Olive Owner ')}`;
  await page.goto('/shops/sample-sofa-loan-toronto');
  await page.locator('details.shop-claim summary').click();
  const f = page.getByTestId('shop-note');
  await f.getByLabel('What can we do?').selectOption('fix');
  await f.getByLabel('Your name').fill(who);
  await f.getByLabel('Your email').fill(`${mark('owner')}@example.test`);
  await sound(page);
  await f.getByRole('button', { name: 'Send to our team' }).click();
  await expect(page.getByText(/A person on our team checks this/)).toBeVisible();
  // the page starts a claim by itself now; an older app still sends it as a note
  await sql`update app.shop_note set kind = 'claim' where name = ${who}`;
  await context.clearCookies();
  await signInStaff(page, '/staff/sourcing');
  const row = page.getByTestId('shop-note-row').filter({ hasText: who });
  await expect(row).toContainText('Sample Sofa Loan');
  await row.locator('summary', { hasText: 'Send the claim link' }).click();
  await row.getByLabel('Who answered, at which number?').fill('Olive answered at the number on the website');
  page.once('dialog', (d) => void d.accept());
  await row.getByRole('button', { name: 'Send the claim link' }).click();
  await expect(row.getByText(new RegExp(`The link is on its way to ${mark('owner')}@example.test`))).toBeVisible();
  expect(await page.content(), 'staff never see the link: whoever opens it signs in as the shop').not.toMatch(/\/claim\/[0-9a-f]{64}/);
  await sound(page);
  await tick(page);
  const [m] = await sql`select count(*)::int as n from app.notification_outbox where to_address = ${`${mark('owner')}@example.test`} and template = 'shop_claim_link'`;
  expect(m!.n, 'it goes to the address in the note').toBe(1);
  await row.getByRole('button', { name: 'Close the note' }).click();
});

test('wanted: a guest asks, a lister nearby sees it without a name and lists it, the stop link works', async ({ page, context }) => {
  test.setTimeout(90_000);
  const what = mark('Kayak rack '), email = `${mark('wanter')}-${Date.now()}@example.test`;
  await page.goto(`/search?q=${encodeURIComponent('zzqx kayak rack')}`);
  const f = page.getByTestId('wanted-form');
  await expect(f).toBeVisible();
  await sound(page);
  await f.getByLabel('What do you need?').fill(what);
  await f.getByLabel('Where?').selectOption('toronto');
  await f.getByRole('textbox', { name: 'First day' }).fill(day(30));
  await expect(f.locator('input[name=end]')).toHaveValue(day(30));
  await f.getByLabel(/Most you want to pay/).fill('40');
  await f.getByLabel('Your email').fill(email);
  await f.getByRole('button', { name: 'Tell me when one is listed' }).click();
  await expect(page.getByText(/Saved\. We email you when a match is listed/)).toBeVisible();
  const [q] = await sql`select stop_key, number from app.quote_request where contact_email = ${email}`;
  expect(q, 'the request is stored').toBeTruthy();

  await signInAs(context, S.lister);
  await page.goto('/account/wanted');
  await sound(page);
  const card = page.getByTestId('wanted-near').locator('li', { hasText: what });
  await expect(card).toContainText('$40');
  expect(await page.locator('main').innerText()).not.toContain(email);
  await card.getByRole('link', { name: /List yours/ }).click();
  await expect(page.locator(`input[value="${what}"]`).first()).toBeVisible();

  await context.clearCookies();
  await page.goto(`/wanted/stop/${q!.stop_key}`);
  await sound(page);
  await page.getByRole('button', { name: 'Stop the emails' }).click();
  await expect(page.getByRole('button', { name: 'Start again' })).toBeVisible();
  expect((await sql`select status from app.quote_request where number = ${q!.number}`)[0]!.status).not.toBe('open');
  await signInStaff(page, '/staff/quotes');
  await expect(page.getByText(what).first()).toBeVisible();
  await sound(page);
});

// a green picture of any size, in place of the shop's website
const PIC = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#2f7d5b"/><text x="20" y="580" font-size="40" fill="#fff">Sample Coast Party</text></svg>');
test('the photos of a shop\u2019s own website: with a credit, all on the item page, the example when they fail, off with one press', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const src = (n: number) => `https://coast.example.test/photos/${n}.jpg`;
  // the page asks our own address for photo n, counted from 0: the browser never talks to the shop
  const at = (n: number) => new RegExp(`^/media/site/[0-9a-f-]{36}/${n - 1}\\?v=[0-9a-f]{8}(&w=(256|480|1280))?$`), direct: string[] = [];
  const [i] = await sql`update app.source_item i set photos = ${[1, 2, 3, 4].map(src)}, photo_url = 'https://coast.example.test/marquee' from app.source_business b where b.id = i.business_id and i.title = 'Sample coast marquee' returning i.id, b.id as shop, b.slug`;
  await sql`update app.source_business set photos_off = false, email = coalesce(email, 'shop-coast@example.test'), claim_token_hash = app.token_hash('abababababababababababababababababababababababababababababababab'), claim_token_expires_at = now() + interval '1 day' where id = ${i!.shop}`;
  let down = false, silent = false;
  page.on('request', (r) => { if (r.url().startsWith('https://coast.example.test/')) direct.push(r.url()); });
  await page.route('**/media/site/**', async (r) => { if (silent) return; return down || new URL(r.request().url()).pathname.endsWith('/1') ? r.abort() : r.fulfill({ contentType: 'image/svg+xml', body: PIC }); });
  const card = page.locator('.fc[data-src=shop]', { hasText: 'Sample coast marquee' }).first();
  await page.goto('/in/sampleville-bc');
  await expect(card.locator('img')).toHaveAttribute('src', at(1));
  await expect(card).toContainText('Sample Coast Party'); await expect(card).not.toContainText('Example p');
  await sound(page);
  await page.goto(`/shops/${i!.slug}`);
  await expect(card).toContainText('Photo: Sample Coast Party');
  await page.goto(`/request/${i!.id}`);
  const shown = page.getByTestId('gallery').filter({ has: page.getByTestId('photo-credit') });
  await expect(shown.locator('.gal-thumbs img'), 'the one that fails is left out').toHaveCount(3);
  await expect(shown.locator('figcaption')).toContainText('Sample Coast Party');
  await expect(shown.locator('figcaption').getByRole('link', { name: 'Sample Coast Party' }), 'the credit is a name, never a way to the shop').toHaveCount(0);
  await expect(shown.getByRole('link', { name: /Remove them/ })).toHaveAttribute('href', /#claim$/);
  await sound(page);
  // by keyboard: it opens large, goes on, and closes back to where it was
  await shown.locator('.gal-slide').first().focus(); await page.keyboard.press('Enter');
  const large = page.getByRole('dialog', { name: /Photos of/ });
  await expect(large).toContainText('1 of 3'); await page.keyboard.press('ArrowRight');
  await page.getByRole('button', { name: 'Skip for now' }).click();   // the phone number box (REQ-123) asks before more photos
  await expect(large).toContainText('2 of 3'); await expect(large.locator('img')).toHaveAttribute('src', at(3));
  await expect(large.locator('img')).toHaveCSS('object-fit', 'contain');
  await sound(page);
  await page.keyboard.press('Escape'); await expect(large).toBeHidden(); await expect(shown.locator('.gal-slide').nth(1)).toBeVisible();
  expect(direct, 'no page talks to the shop').toEqual([]);
  expect(await page.content()).not.toContain('coast.example.test');
  // nothing loads: a labelled example, never a broken picture
  down = true;
  await page.reload(); await expect(page.getByTestId('example-photo')).toContainText(/Example (photo|picture), not the exact item/);
  await page.goto('/in/sampleville-bc'); await expect(card).toContainText(/Example (photo|picture)/); await expect(card.locator('img')).toHaveAttribute('src', /^\/examples\//);
  // the website never answers: the page still finishes loading (goto waits for that), with the example in its place
  silent = true;
  await page.goto('/in/sampleville-bc', { timeout: 30_000 }); await expect(card.locator('img')).toHaveAttribute('src', /^\/examples\//, { timeout: 20_000 });
  // the photo and its credit are in the page itself
  const plain = await browser.newContext({ javaScriptEnabled: false, baseURL: S.base }), p = await plain.newPage();
  await p.route('**/media/site/**', (r) => r.abort());
  await p.goto(`/request/${i!.id}`); await expect(p.locator('.gal-slide img').first()).toHaveAttribute('src', at(1)); await expect(p.getByTestId('photo-credit')).toContainText('Photo: Sample Coast Party');
  await plain.close();
  // three choices, and one press takes them off
  await page.goto('/claim/abababababababababababababababababababababababababababababababab');
  await expect(page.getByRole('button', { name: 'Claim my business' })).toBeVisible(); await expect(page.getByRole('link', { name: 'Remove my business' })).toBeVisible();
  await sound(page);
  await page.goto('/claim/abababababababababababababababababababababababababababababababab?do=photos'); await sound(page);
  await page.getByRole('button', { name: 'Remove my photos' }).click();
  await expect(page.getByText(/are off Ajar/).first()).toBeVisible();
  await page.goto(`/request/${i!.id}`); await expect(page.getByTestId('example-photo')).toBeVisible(); await expect(page.getByTestId('photo-credit')).toHaveCount(0);
  expect((await sql`select photos_off, opted_out_at from app.source_business where id = ${i!.shop}`)[0]).toMatchObject({ photos_off: true, opted_out_at: null });
});

// a person's browser: the lead route leaves robots out
test.describe('a long look', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36' });
  test('a signed in person who stays on an item becomes a lead, and the business is not told who', async ({ page, context }) => {
    await signInAs(context, S.fresh);
    const [i] = await sql`select i.id, i.title from app.source_item i join app.shop_open_item o on o.item_id = i.id join app.source_business b on b.id = i.business_id where b.claimed_at is null order by i.id desc offset ${test.info().project.name.includes('375') ? 1 : 2} limit 1`;
    await page.clock.install();
    await page.goto(`/request/${i!.id}`);
    await sound(page);
    const sent = page.waitForResponse((r) => r.request().method() === 'POST' && (r.request().postData() ?? '').includes('"look"'));
    await page.clock.runFor(95_000);
    await sent;
    await expect.poll(async () => (await sql`select stage from app.biz_lead where item_id = ${i!.id}`).map((r) => r.stage)).toEqual(['look']);
  });
});

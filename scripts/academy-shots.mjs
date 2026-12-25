#!/usr/bin/env node
// The live screens in the academy's "See it" lessons: opens the local build as staff, takes one light picture per
// section (webp, public/academy, at most 150 KB) and writes the scene with its numbered pins into the section file.
// Only seeded example data is on the screens. Run it again after a screen changes, then `npm run learn:build`.
//   needs a running browser stack (tests/browser/stack.mjs writes tests/browser/.state.json)
//   CHROMIUM=/path/to/chromium node scripts/academy-shots.mjs [section ...]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const ROOT = new URL('..', import.meta.url).pathname, W = 1100, H = 760;
const s = JSON.parse(readFileSync(`${ROOT}tests/browser/.state.json`, 'utf8'));
// section: page, heading, alt, pins (what to point at: a selector or the words on it, and the legend)
const SHOTS = {
  'aj-basics': { url: '/staff', heading: 'Today', alt: 'The Today page: the menu on the left and the to do list', pins: [['a:text-is("Today")', 'Today: where each day starts'], ['.portal nav a:has(.count)', 'A number: work waits there'], ['h1', 'What needs you now']] },
  'aj-requests': { url: `/staff/requests/${s.request.id}`, heading: 'One rent request', alt: 'A rent request with its days, both people and the buttons', pins: [['h1', 'The item and the request number'], ['button:has-text("Accept for the lister")', 'Only when the lister asked you to'], ['main :text-is("Rental terms")', 'Whether the renter has signed']] },
  'aj-review': { url: '/staff/listings?status=published', heading: 'Listings', alt: 'The listings page with its filters and items', pins: [['a:text-is("To review")', 'Start here: what waits for you'], ['a:text-is("Photos needed")', 'Sent back for better photos']] },
  'aj-money': { url: '/staff/money', heading: 'Money', alt: 'The Money page: totals, card disputes, the e-Transfer form and payments', pins: [['[data-testid=etransfers] summary', 'An e-Transfer arrived: record it here'], ['h2:text-is("Card disputes to answer")', 'A dispute: answer before its date'], ['h2:text-is("Payments")', 'Card payments and holds']] },
  'aj-trust': { url: '/staff/risk', heading: 'The risk list', alt: 'The Risk page: people with their score and warning signs', pins: [['main table a', 'Open the person for the whole picture'], ['main table td:nth-child(2)', 'The score: higher first'], ['main table td:nth-child(3)', 'Each sign in words']] },
  'aj-line': { url: '/staff/scripts', heading: 'The Call helper', alt: 'The Call helper with its situations and quick answers', pins: [['h1', 'Open it before you pick up']] },
  'aj-marketing': { url: '/staff/leads', heading: 'Leads', alt: 'The Leads page: the next lead button, filters and the list', pins: [['main button:has-text("Take the next lead")', 'It becomes yours to answer'], ['a:text-is("Dashboard")', 'Where leads come from'], ['main a[href*="/staff/leads/"]', 'Open a lead to answer it']] },
  'aj-admin': { url: '/admin/settings', heading: 'Settings', alt: 'The Settings page: each setting with its value and a Save button', pins: [['main input:visible, main select:visible', 'Change the value'], ['main button:has-text("Save")', 'Save: the audit log keeps the old value']] }
};
const only = process.argv.slice(2), browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await (await browser.newContext({ baseURL: s.base, viewport: { width: W, height: H }, reducedMotion: 'reduce' })).newPage();
mkdirSync(`${ROOT}public/academy`, { recursive: true });
// one example lead, so the Leads screen is not empty
await page.goto('/contact');
await page.locator('main form [name=name]').first().fill('Lee Example'); await page.locator('main form [name=email]').first().fill('lee@example.test');
await page.locator('main form [name=message]').first().fill('Do you have folding tables for 40 people?'); await page.locator('main form button.btn--primary').first().click(); await page.waitForTimeout(800);
await page.goto('/sso/start?next=/staff');
for (const [slug, x] of Object.entries(SHOTS)) {
  if (only.length && !only.includes(slug)) continue;
  await page.goto(x.url, { waitUntil: 'networkidle' });
  const news = page.getByRole('button', { name: 'Got it' });
  if (await news.isVisible().catch(() => false)) { await page.getByTestId('whats-new-body').evaluate((e) => { e.scrollTop = e.scrollHeight; }); await news.click(); await page.waitForTimeout(400); }
  // the test uploads are not pictures: show our own drawings of the same kind of item
  await page.evaluate(async (map) => { for (const i of document.querySelectorAll('main img[src^="/media/listing/"]')) { const k = map.find(([w]) => i.alt.toLowerCase().includes(w)); if (k) { i.src = `/examples/drawn/${k[1]}.webp`; await i.decode().catch(() => {}); } } },
    [['tent', 'camping-tent-1'], ['pressure', 'pressure-washer-1'], ['ladder', 'ladder-1'], ['drill', 'drill-1'], ['speaker', 'speaker-1'], ['table', 'folding-table-1'], ['camera', 'camera-1']]);
  const pins = [];
  for (const [sel, label] of x.pins) {
    const b = await page.locator(sel).first().boundingBox({ timeout: 2000 }).catch(() => null);
    if (!b || b.y + b.height > H || b.y < 0) { console.log(`${slug}: ${sel} is not on the first screen, no pin`); continue; }
    pins.push({ n: pins.length + 1, x: Math.round(((Math.max(b.x - 14, 14)) / W) * 1000) / 10, y: Math.round(((b.y + b.height / 2) / H) * 1000) / 10, label });
  }
  const img = await sharp(await page.screenshot({ type: 'png' })).webp({ quality: 72 }).toBuffer();
  if (img.length > 150 * 1024) throw new Error(`${slug}: ${Math.round(img.length / 1024)} KB, the limit is 150`);
  writeFileSync(`${ROOT}public/academy/${slug}.webp`, img);
  const f = `${ROOT}docs/academy/sections/${slug}.json`, d = JSON.parse(readFileSync(f, 'utf8')), see = d.lessons.find((l) => l.title === 'See it');
  see.scenes = [...see.scenes.filter((c) => c.visual?.kind !== 'pic'), { caption: 'The live screen.', visual: { kind: 'pic', heading: x.heading, alt: x.alt, src: `/academy/${slug}.webp`, w: W, h: H, pins } }];
  writeFileSync(f, JSON.stringify(d, null, 2) + '\n');
  console.log(`${slug}: ${Math.round(img.length / 1024)} KB, ${pins.length} pins`);
}
await browser.close();

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

// Every public page shows the whole offer of Ajar, linked (platform REQ-012): every category, cars, shops, buying and listing. A page gets
// it from CategoryBar, or from a part that holds it: Page, Feed or the Trail of the item pages. A new page without one fails here.
const ROOT = new URL('../../', import.meta.url), SITE = new URL('src/app/(site)/', ROOT);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
// sign-in, one person's own pages and the steps of one request: none is offered to search
const PRIVATE = /^(account|answer|claim|create-account|invoice|pay|request|reset-password|review|sign|sign-in|unsubscribe|update-password|verify-email|wanted|offline|compare|become-a-lister)\//;
const shows = (t) => /<CategoryBar \/>/.test(t) || /<(Page|Feed)[ \n]/.test(t) || (/import \{[^}]*\bTrail\b[^}]*\} from '@\/features\/seo\/Blocks'/.test(t) && /<(Trail|Crumb) trail=/.test(t));

test('every public page shows the full list of what Ajar offers', () => {
  const pages = readdirSync(SITE, { recursive: true }).map(String).filter((f) => f.endsWith('page.tsx') && !PRIVATE.test(f));
  assert.ok(pages.length > 30);
  assert.deepEqual(pages.filter((f) => !shows(readFileSync(new URL(f, SITE), 'utf8'))), []);
});
test('the list is whole: every category from the database, and each other offer', () => {
  const offers = read('src/features/site/offers.ts'), bar = read('src/features/site/CategoryBar.tsx'), feed = read('src/features/feed/Feed.tsx');
  for (const p of ['/cars-for-rent', '/shops', '/buy', '/list-your-items']) assert.ok(offers.includes(`'${p}'`), p);
  assert.match(bar, /\.\.\.categories\.map\(/); assert.match(bar, /\.\.\.OFFERS/);
  assert.match(feed, /OFFERS\.map\(/); assert.match(feed, /\{side \? null : <CategoryBar \/>\}/);
  assert.match(read('src/features/site/Page.tsx'), /<CategoryBar \/>/); assert.match(read('src/features/seo/Blocks.tsx'), /<CategoryBar \/>/);
});

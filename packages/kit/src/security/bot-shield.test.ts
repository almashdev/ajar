import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKED_BOT, AI_CRAWLER, RATE_LIMITED_BOT, DEFAULT_PORTAL_SEGMENTS, createShield, isSearchCrawler, shieldResponse } from './bot-shield.ts';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const GOOGLE = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const AHREFS = 'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)';
const HEADLESS = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/130.0 Safari/537.36';
const u = (p: string) => `https://shop.example.test${p}`;
const deepRe = /^\/(t|buy)(\/|$)|^\/items\/[^/]+\/[^/]+\/[^/]+/;
const { shield, keptToScope } = createShield({ portalSegments: DEFAULT_PORTAL_SEGMENTS, queryViewPattern: /^\/(items(\/.*)?|guides\/.+)$/, outOfScope: (p) => deepRe.test(p) });

test('people, headless browsers (the e2e tests) and scripts pass everywhere', () => {
  for (const ua of [CHROME, HEADLESS, 'curl/8.5.0', 'WhatsApp/2.23', null]) {
    for (const p of ['/', '/admin', '/items?make=a', '/items/a/b?utm_source=x']) assert.equal(shield('GET', u(p), ua).kind, 'pass', `${ua} ${p}`);
  }
});

test('SEO tools and scrapers read the public pages by default (0.1.7: no crawler is restricted); refused only when a business opts in', () => {
  assert.equal(shield('GET', u('/items/a/b'), AHREFS).kind, 'pass');
  assert.deepEqual(shield('GET', u('/admin'), AHREFS), { kind: 'refuse', reason: 'portal' });
  const strict = createShield({ portalSegments: DEFAULT_PORTAL_SEGMENTS, refuseSeoTools: true }).shield;
  assert.deepEqual(strict('GET', u('/items/a/b'), AHREFS), { kind: 'refuse', reason: 'blocked' });
  for (const p of ['/robots.txt', '/api/health', '/internal/v1/health']) assert.equal(strict('GET', u(p), AHREFS).kind, 'pass', p);
  assert.equal(strict('POST', u('/items'), AHREFS).kind, 'pass');
});

test('a crawler on a portal or sign-in page: 403; on a public page: pass', () => {
  for (const p of ['/admin/orders/1', '/staff', '/sign-in', '/account/x', '/sso/callback']) assert.deepEqual(shield('GET', u(p), GOOGLE), { kind: 'refuse', reason: 'portal' }, p);
  for (const p of ['/', '/items', '/items/a/b', '/guides/winter', '/sitemap.xml']) assert.equal(shield('GET', u(p), GOOGLE).kind, 'pass', p);
});

test('a crawler on a query-string view: 301 to the clean address', () => {
  assert.deepEqual(shield('GET', u('/items?make=a&from=2026-11-01'), GOOGLE), { kind: 'redirect', location: 'https://shop.example.test/items' });
  assert.equal(shield('GET', u('/items/a?_rsc=1'), GOOGLE).kind, 'pass');
  assert.equal(shield('GET', u('/?ref=x'), GOOGLE).kind, 'pass');
  assert.equal(shield('GET', u('/guides?page=2'), GOOGLE).kind, 'pass');
});

test('the answers: 403 with noindex, cached; 301 cached a day', () => {
  const r = shieldResponse({ kind: 'refuse', reason: 'blocked' }, { 'x-test': '1' });
  assert.equal(r.status, 403);
  assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=86400');
  assert.equal(r.headers.get('x-test'), '1');
  const m = shieldResponse({ kind: 'redirect', location: 'https://shop.example.test/items' }, {});
  assert.equal(m.status, 301);
  assert.equal(m.headers.get('location'), 'https://shop.example.test/items');
});

test('the crawler guard: unnamed crawlers on deep pages only while it is on; search crawlers never unless core', async () => {
  const deep = '/items/a/b/c';
  const off = async () => false, on = async () => true;
  assert.equal(await keptToScope('SomeNewBot/1.0', deep, off, off), false);
  assert.equal(await keptToScope('SomeNewBot/1.0', deep, off, on), true);
  assert.equal(await keptToScope(GOOGLE, deep, off, on), false);
  assert.equal(await keptToScope(GOOGLE, deep, on, on), true, 'core: search crawlers too');
  assert.equal(await keptToScope('SomeNewBot/1.0', '/items/a', off, on), false, 'inside the scope: open to all');
  assert.equal(await keptToScope(CHROME, deep, on, on), false, 'people: every page');
  let reads = 0;
  await keptToScope(GOOGLE, deep, off, async () => { reads++; return true; });
  assert.equal(reads, 0, 'the guard flag is not read for a search crawler');
  assert.equal(isSearchCrawler('Mozilla/5.0 (compatible; Applebot-Extended/1.0)'), false);
  assert.equal(shield('GET', u(deep), GOOGLE, true).kind, 'refuse');
});

test('AI and search crawlers are never refused, Bytespider is only paced', () => {
  for (const b of ['GPTBot/1.2', 'ClaudeBot/1.0', 'PerplexityBot/1.0', 'Google-Extended', 'Applebot/0.1', 'CCBot/2.0', 'Bytespider', 'PetalBot']) {
    const ua = `Mozilla/5.0 (compatible; ${b}; +https://example.test/bot)`;
    assert.equal(BLOCKED_BOT.test(ua), false, b);
    assert.equal(shield('GET', u('/items/a/b'), ua).kind, 'pass', b);
  }
  assert.ok(AI_CRAWLER.test('x GPTBot/1.0'));
  assert.ok(RATE_LIMITED_BOT.test('Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)'));
  assert.equal(RATE_LIMITED_BOT.test(GOOGLE), false);
});

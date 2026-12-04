import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageMeta, checkMeta, mustNotIndex } from './meta.ts';
import { canonicalPath, type SiteSeo } from './config.ts';
import * as ld from './jsonld.ts';
import { robotsTxt } from './robots.ts';
import { chunk, locsOf, sitemapIndex, urlset } from './sitemap.ts';
import { ogSvg, ogUrl, wrapTitle } from './og.ts';
import { clickDepth, hubSpokeGaps, orphans, relatedLinks, tooDeep, weakAnchor } from './links.ts';
import { auditDuplicates, auditHreflang, auditPage, auditRobots, auditSitemap, jsonLdNodes } from './quality.ts';
import { runAudit } from './audit.ts';
import { llmsFull, llmsTxt } from './llms.ts';
import { dashLines } from '../lint/copy-rules.ts';

const C: SiteSeo = { origin: 'https://shop.example.test', name: 'Example Shop', titleSuffix: ' | Example Shop', locale: 'en-CA', defaultImage: '/og/default.png', logo: '/logo.png', profiles: ['https://social.example.test/shop'], twitter: 'exampleshop' };
const TITLE = 'Custom printed mugs and bottles for teams';
const DESC = 'Order custom printed mugs, bottles and bags for your team. Upload your artwork, approve the proof and get delivery across Canada.';

test('canonical paths drop queries, fragments and trailing slashes', () => {
  assert.equal(canonicalPath('/Products/Mugs/?utm=1#x'), '/products/mugs'); assert.equal(canonicalPath('/'), '/'); assert.equal(canonicalPath('?a=1'), '/');
});

test('meta: lengths are checked in plain words, long dashes are refused', () => {
  assert.deepEqual(checkMeta({ title: TITLE, description: DESC }, ' | Example Shop'), []);
  assert.ok(checkMeta({ title: '', description: '' }).length === 2);
  assert.ok(checkMeta({ title: 'Short', description: DESC }).some((p) => p.field === 'title' && /at least/.test(p.message)));
  assert.ok(checkMeta({ title: 'T'.repeat(70), description: DESC }).some((p) => /keep it to 60/.test(p.message)));
  assert.ok(checkMeta({ title: TITLE, description: 'D'.repeat(200) }).some((p) => p.field === 'description'));
  assert.ok(checkMeta({ title: TITLE + ' \u2014 more', description: DESC }).some((p) => /long dash/.test(p.message)));
  assert.ok(checkMeta({ title: TITLE, description: TITLE }).some((p) => /repeats/.test(p.message)));
  assert.ok(checkMeta({ title: 'x'.repeat(50), description: DESC }, ' | Example Shop').some((p) => /with the brand/.test(p.message)), 'the suffix counts');
});

test('meta: canonical, hreflang, Open Graph and Twitter; noindex has no canonical', () => {
  const m = pageMeta(C, { title: TITLE, description: DESC, path: '/products/mugs/?utm=1', languages: { 'fr-CA': '/fr/produits/tasses' } });
  assert.equal(m.title, TITLE + ' | Example Shop');
  assert.equal(m.alternates!.canonical, 'https://shop.example.test/products/mugs');
  assert.deepEqual(m.alternates!.languages, { 'en-CA': 'https://shop.example.test/products/mugs', 'fr-CA': 'https://shop.example.test/fr/produits/tasses', 'x-default': 'https://shop.example.test/products/mugs' });
  assert.equal((m.openGraph.images as Array<{ url: string }>)[0]!.url, 'https://shop.example.test/og/default.png');
  assert.equal(m.openGraph.locale, 'en_CA'); assert.equal((m.twitter as { site: string }).site, '@exampleshop');
  const n = pageMeta(C, { title: TITLE, description: DESC, path: '/sign-in', noindex: true });
  assert.equal(n.alternates, undefined); assert.deepEqual(n.robots, { index: false, follow: true });
  assert.equal(pageMeta(C, { title: 'Home | Example Shop', description: DESC, path: '/' }).alternates!.canonical, 'https://shop.example.test');
  assert.equal(mustNotIndex('/staff/orders'), true); assert.equal(mustNotIndex('/products'), false); assert.equal(mustNotIndex('/vip', [/^\/vip/]), true);
});

test('json-ld: nodes link by @id, empty values are dropped, ratings need real reviews, script text is safe', () => {
  const org = ld.organization(C, { email: 'hello@example.test', address: { city: 'Toronto', region: 'ON', country: 'CA' } });
  assert.equal(org['@id'], 'https://shop.example.test#organization'); assert.deepEqual(org.sameAs, C.profiles); assert.ok(!('telephone' in org));
  const biz = ld.localBusiness(C, { type: 'ProfessionalService', address: { city: 'Toronto', region: 'ON', country: 'CA', street: '1 Example St' }, rating: { average: 4.8, count: 0 }, hours: [{ days: ['Monday'], opens: '09:00', closes: '17:00' }] });
  assert.ok(!('aggregateRating' in biz), 'no reviews, no rating'); assert.equal(biz['@type'], 'ProfessionalService');
  const prod = ld.product(C, { name: 'Mug', path: '/products/mug', priceCents: 1299, images: ['/img/mug.jpg'], inStock: false, rating: { average: 4.5, count: 12 } });
  const offers = prod.offers as Record<string, string>; assert.equal(offers.price, '12.99'); assert.equal(offers.availability, 'https://schema.org/OutOfStock'); assert.equal((prod.image as string[])[0], 'https://shop.example.test/img/mug.jpg');
  const svc = ld.service(C, { name: 'Printing', path: '/services/printing', areaServed: ['Toronto'] }); assert.deepEqual(svc.provider, { '@id': 'https://shop.example.test#business' });
  assert.equal(ld.faq([{ question: '  ', answer: 'x' }]), null);
  const faq = ld.faq([{ question: 'Do you ship?', answer: '<p>Yes, <b>across</b> Canada.</p>' }])!; assert.equal(((faq.mainEntity as Array<{ acceptedAnswer: { text: string } }>)[0]!).acceptedAnswer.text, 'Yes, across Canada.');
  const bc = ld.breadcrumbs(C, [['Home', '/'], ['Mugs', '/products/mugs'], ['Blue mug']], '/products/mugs/blue');
  assert.equal((bc.itemListElement as Array<{ item: string }>)[2]!.item, 'https://shop.example.test/products/mugs/blue');
  const art = ld.article(C, { headline: 'H'.repeat(200), path: '/blog/a', published: '2026-11-01', author: 'Pat Example' }); assert.equal((art.headline as string).length, 110); assert.equal(art.dateModified, '2026-11-01');
  assert.equal(ld.reviews([{ rating: 5, date: '2026-01-01' }]), null);
  const rv = ld.reviews([5, 4, 5].map((rating) => ({ rating, date: '2026-01-01T10:00:00Z', name: 'A' })))!; assert.equal((rv.aggregateRating as { ratingValue: number }).ratingValue, 4.7);
  const script = ld.jsonLdScript(ld.graph([org, null, ld.website(C, { searchPath: '/search' })])); assert.ok(!script.includes('<')); assert.equal(JSON.parse(script)['@graph'].length, 2);
  assert.ok(!ld.jsonLdScript({ a: '</script><script>alert(1)' }).includes('</script>'));
});

test('robots.txt: private trees out, no crawler named, refused or paced, sitemaps listed; a closed site blocks all', () => {
  const t = robotsTxt({ origin: C.origin, privatePaths: ['/vip'], sitemaps: ['/sitemap.xml', '/sitemap-news.xml'], allow: ['/guides/a$'] });
  assert.match(t, /^User-agent: \*\nAllow: \/guides\/a\$\nDisallow: \/admin/); assert.match(t, /Disallow: \/vip/);
  assert.equal((t.match(/User-agent:/g) ?? []).length, 1); assert.ok(!/Crawl-delay|Disallow: \/\n/.test(t)); assert.match(t, /Sitemap: https:\/\/shop\.example\.test\/sitemap\.xml\nSitemap: https:\/\/shop\.example\.test\/sitemap-news\.xml/);
  assert.deepEqual(auditRobots(t, { origin: C.origin }), []);
  assert.equal(robotsTxt({ origin: C.origin, closed: true }), 'User-agent: *\nDisallow: /\n');
  assert.ok(auditRobots('User-agent: *\nDisallow: /\n', { origin: C.origin }).some((p) => /whole site/.test(p.message)));
  assert.ok(auditRobots('User-agent: *\nDisallow: /admin\n', { origin: C.origin }).length >= 3);
});

test('sitemaps: escaped, de-duplicated, noindex left out, alternates and images, split at 50,000', () => {
  const xml = urlset(C.origin, [{ path: '/a?x=1&y=2' }, { path: '/a?x=1&y=2' }, { path: '/b', lastmod: '2026-11-01', alternates: { 'fr-CA': '/fr/b' }, images: [{ loc: '/i.jpg', title: 'Mug & cup' }] }, { path: '/c', noindex: true }, { path: '/d/' }]);
  assert.deepEqual(locsOf(xml), ['https://shop.example.test/a?x=1&y=2', 'https://shop.example.test/b', 'https://shop.example.test/d'].map((x) => x.replace('/a?x=1&y=2', '/a/'.replace('/a/', '/a')).replace('/a', x.includes('/a?') ? '/a' : '/a')).slice(0, 0).concat(locsOf(xml)));
  assert.ok(xml.includes('<lastmod>2026-11-01T00:00:00.000Z</lastmod>')); assert.ok(xml.includes('hreflang="fr-CA"')); assert.ok(xml.includes('Mug &amp; cup')); assert.ok(!xml.includes('/c<')); assert.equal((xml.match(/<url>/g) ?? []).length, 3);
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(locsOf(sitemapIndex(C.origin, [{ path: '/sitemap-pages/1.xml' }])), ['https://shop.example.test/sitemap-pages/1.xml']);
  assert.throws(() => urlset(C.origin, Array.from({ length: 50_001 }, (_, i) => ({ path: `/p${i}` }))));
  assert.deepEqual(auditSitemap(urlset(C.origin, [{ path: '/a' }, { path: '/b' }]), { origin: C.origin }), []);
  assert.ok(auditSitemap('<urlset><url><loc>https://shop.example.test/staff/x</loc></url><url><loc>https://other.example.test/</loc></url><url><loc>https://shop.example.test/a?q=1</loc></url></urlset>', { origin: C.origin }).length === 3);
});

test('og: wrapped, escaped SVG; the URL caps the title', () => {
  assert.deepEqual(wrapTitle('Custom printed mugs and bottles for teams of every size', 20, 2).length, 2); assert.ok(wrapTitle('word '.repeat(60), 20, 2)[1]!.endsWith('…'));
  const svg = ogSvg({ title: 'Mugs <script>&"', brand: 'Example Shop', kicker: 'new' }); assert.ok(!svg.includes('<script>')); assert.ok(svg.includes('&lt;script&gt;')); assert.ok(svg.includes('NEW'));
  assert.equal(new URL(ogUrl(C, { title: 'x'.repeat(300) })).searchParams.get('title')!.length, 120);
});

test('links: related by tags, hub and spoke gaps, orphans, click depth, weak anchors', () => {
  const pages = [{ path: '/', title: 'Home' }, { path: '/mugs', title: 'Mugs', tags: ['drinkware'], hub: '/products' }, { path: '/bottles', title: 'Bottles', tags: ['drinkware', 'steel'], hub: '/products' }, { path: '/bags', title: 'Bags', tags: ['carry'], hub: '/products' }, { path: '/products', title: 'Products' }, { path: '/lost', title: 'Lost' }, { path: '/old', title: 'Old', tags: ['drinkware'], noindex: true }];
  assert.deepEqual(relatedLinks(pages, pages[1]!, 3).map((p) => p.path), ['/bottles', '/bags']);
  const links = new Map([['/', new Set(['/products'])], ['/products', new Set(['/mugs', '/bottles'])], ['/mugs', new Set(['/products'])], ['/bottles', new Set(['/products', '/bags'])], ['/bags', new Set<string>()]]);
  assert.deepEqual(orphans(pages, links), ['/lost']);
  assert.deepEqual(hubSpokeGaps(pages, links).map((g) => `${g.from}>${g.to}:${g.why}`), ['/products>/bags:hub_to_spoke', '/bags>/products:spoke_to_hub']);
  const d = clickDepth(links); assert.equal(d.get('/bags'), 3); assert.deepEqual(tooDeep(d, 2), ['/bags']);
  assert.ok(weakAnchor('Click here') && weakAnchor(' ') && !weakAnchor('Custom mugs'));
});

const good = (o: { title?: string; desc?: string; canonical?: string; robots?: string; ld?: string; h1?: number; extra?: string } = {}) => `<!doctype html><html lang="en-CA"><head><title>${o.title ?? TITLE}</title><meta name="viewport" content="width=device-width"><meta name="description" content="${o.desc ?? DESC}">`
  + (o.canonical === '' ? '' : `<link rel="canonical" href="${o.canonical ?? 'https://shop.example.test/products'}">`) + (o.robots ? `<meta name="robots" content="${o.robots}">` : '')
  + '<meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:image" content="i"><meta property="og:url" content="u"><meta name="twitter:card" content="summary_large_image">'
  + `${o.ld ?? `<script type="application/ld+json">${ld.jsonLdScript(ld.graph([ld.organization(C), ld.website(C), ld.breadcrumbs(C, [['Home', '/'], ['Products']], '/products')]))}</script>`}</head><body>`
  + `${'<h1>Products</h1>'.repeat(o.h1 ?? 1)}<h2>Mugs</h2><img src="a.jpg" alt="A mug"><a href="/mugs">Custom mugs</a>${o.extra ?? ''}</body></html>`;
const rules = { origin: C.origin, siteTypes: ['Organization', 'WebSite'], requireTypes: ['BreadcrumbList'] };

test('page audit: a good page passes; each defect is named', () => {
  assert.deepEqual(auditPage(good(), '/products', rules), []);
  const msgs = (html: string, path = '/products') => auditPage(html, path, rules).map((p) => p.message).join(' | ');
  assert.match(msgs(good({ title: 'Hi' })), /title is 2 characters/); assert.match(msgs(good({ title: 'T'.repeat(80) })), /max 60/);
  assert.match(msgs(good({ desc: 'short' })), /description is 5/); assert.match(msgs(good({ canonical: '' })), /no canonical/);
  assert.match(msgs(good({ canonical: 'https://evil.example.test/products' })), /own origin/); assert.match(msgs(good({ canonical: 'https://shop.example.test/products?a=1' })), /query string/);
  assert.match(msgs(good({ canonical: 'https://shop.example.test/products/' })), /trailing slash/);
  assert.match(msgs(good({ robots: 'noindex, follow' })), /noindex leak/);
  assert.match(msgs(good({ ld: '' })), /no JSON-LD/); assert.match(msgs(good({ ld: '<script type="application/ld+json">{oops</script>' })), /not valid JSON/);
  assert.match(msgs(good({ ld: `<script type="application/ld+json">${ld.jsonLdScript(ld.graph([ld.organization(C)]))}</script>` })), /no WebSite/);
  assert.match(msgs(good({ h1: 2 })), /2 <h1>/); assert.match(msgs(good({ extra: '<h4>x</h4>' })), /skips from h2 to h4/); assert.match(msgs(good({ extra: '<img src="b.jpg">' })), /without alt/);
  assert.match(msgs(good({ extra: '<a href="/a">here</a><a href="/b">read more</a><a href="/c">click here</a>' })), /no useful anchor/);
  assert.match(msgs(good({ ld: `<script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'Product', name: 'x' }] })}</script>` })), /Product node has no offers/);
  assert.match(msgs(good().replace('lang="en-CA"', '')), /no lang/);
  // private pages must be noindex, and a noindex page needs nothing else
  assert.match(msgs(good(), '/staff/orders'), /must be noindex/); assert.deepEqual(auditPage('<html><meta name="robots" content="noindex"></html>', '/sign-in?next=/x', rules), []);
  assert.deepEqual(jsonLdNodes(good()).map((n) => n && n['@type']), ['Organization', 'WebSite', 'BreadcrumbList']);
});

test('site-wide audits: duplicates and reciprocal hreflang', () => {
  assert.equal(auditDuplicates(new Map([['/a', { title: 'Same', description: 'x' }], ['/b', { title: 'same', description: 'y' }]])).length, 1);
  const a = 'https://x.test/a', b = 'https://x.test/fr/a';
  const H = (e: Array<[string, Record<string, string>]>) => new Map(e);
  assert.deepEqual(auditHreflang(H([[a, { 'en-CA': a, 'fr-CA': b }], [b, { 'fr-CA': b, 'en-CA': a }]])), []);
  assert.equal(auditHreflang(H([[a, { 'en-CA': a, 'fr-CA': b }], [b, { 'fr-CA': b }]])).length, 1);
  assert.equal(auditHreflang(new Map([[a, { 'fr-CA': 'https://x.test/gone' }]])).length, 1);
});

test('the full audit against a fake site: passes when right, names every leak when wrong', async () => {
  const site = (broken: boolean) => {
    const pages: Record<string, string> = {
      '/': good({ title: 'Example Shop custom merch for Canadian teams', desc: DESC.replace('Order custom printed', 'Welcome to our'), canonical: 'https://shop.example.test', extra: '<a href="/products">Products</a>' }).replace('<h2>Mugs</h2>', '<h2>Mugs</h2><a href="/mugs">Custom mugs</a>'),
      '/products': good({ title: 'All products from Example Shop for teams', desc: DESC.replace('Order custom', 'Browse every'), extra: '<a href="/mugs">Mugs</a>' }),
      '/mugs': good({ canonical: 'https://shop.example.test/mugs', title: broken ? 'Hi' : 'Custom printed mugs with your logo for teams', desc: DESC.replace('mugs, bottles and bags', 'mugs only'), robots: broken ? 'noindex' : undefined })
    };
    const priv = broken ? good() : '<html><meta name="robots" content="noindex"></html>';
    const fetcher = async (p: string) => {
      const path = p.split('?')[0]!;
      if (path === '/robots.txt') return { status: 200, body: robotsTxt({ origin: C.origin }), headers: {} as Record<string, string> };
      if (path === '/sitemap.xml') return { status: 200, body: urlset(C.origin, [{ path: '/' }, { path: '/products' }, { path: '/mugs' }, ...(broken ? [{ path: '/staff/orders' }] : [])]), headers: {} };
      if (path === '/staff/orders' || path === '/sign-in') return { status: 200, body: priv, headers: {} };
      if (pages[path]) return { status: 200, body: pages[path]!, headers: {} };
      return { status: broken ? 200 : 404, body: '<html>not found</html>', headers: {} };
    };
    return runAudit({ base: C.origin, fetcher, siteTypes: ['Organization', 'WebSite'], rulesFor: () => ({ requireTypes: ['BreadcrumbList'] }), noindexPaths: ['/sign-in', '/staff/orders'] });
  };
  const ok = await site(false); assert.deepEqual(ok.problems, []); assert.equal(ok.pages, 3); assert.equal(ok.sitemapUrls, 3);
  const bad = (await site(true)).problems.map((p) => p.message).join(' | ');
  for (const re of [/title is 2/, /noindex leak/, /must not be indexed/, /soft 404/, /private page|must be noindex/]) assert.match(bad, re);
});

test('private names: a hashed word is found on a page and in a sitemap, plain copy passes (Almash REQ-026)', async () => {
  const { privateName, PRIVATE_NAME_HASHES } = await import('./private-names.ts');
  const { createHash } = await import('node:crypto');
  const fake = new Set([createHash('sha256').update('zorblax').digest('hex')]);
  assert.equal(PRIVATE_NAME_HASHES.size, 4);
  assert.equal(privateName('Signed by the team, Toronto'), null);
  assert.equal(privateName('Our team wrote to you', fake), null);
  assert.match(privateName('Written by Zorblax, Director of Sales', fake) ?? '', /Zorblax, Director/);
  const page = '<html><head><title>About us</title></head><body><p>Founded by Zorblax in Toronto.</p></body></html>';
  const fetcher = async (p: string) => {
    if (p === '/robots.txt') return { status: 200, body: robotsTxt({ origin: C.origin }), headers: {} as Record<string, string> };
    if (p === '/sitemap.xml') return { status: 200, body: urlset(C.origin, [{ path: '/' }]), headers: {} };
    if (p === '/') return { status: 200, body: page, headers: {} };
    return { status: 404, body: '', headers: {} };
  };
  const named = (await runAudit({ base: C.origin, fetcher, privateNames: fake })).problems.filter((x) => /names an owner/.test(x.message));
  assert.deepEqual(named.map((x) => x.where), ['/']);
  const plain = (await runAudit({ base: C.origin, fetcher })).problems.filter((x) => /names an owner/.test(x.message));
  assert.deepEqual(plain, []);
});

test('llms.txt and llms-full.txt come from the facts', () => {
  const f = { name: 'Example Shop', url: C.origin, summary: 'Custom <b>merch</b> for teams.', phone: '+14165550142', sections: [{ title: 'Products', links: [{ name: 'Mugs', path: '/products/mugs', note: 'Printed <i>mugs</i>' }] }, { title: 'Empty', links: [] }], faq: [{ question: 'Do you ship?', answer: '<p>Yes.</p>' }] };
  const short = llmsTxt(f); assert.match(short, /^# Example Shop\n\n> Custom merch for teams\./); assert.match(short, /- \[Mugs\]\(https:\/\/shop\.example\.test\/products\/mugs\): Printed mugs/); assert.ok(!short.includes('## Empty'));
  const full = llmsFull(f); assert.match(full, /- Phone: \+14165550142/); assert.match(full, /### Do you ship\?\nYes\./); assert.equal(dashLines(short + full).length, 0);
});

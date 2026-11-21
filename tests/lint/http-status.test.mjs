import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';

// HTTP status rule (docs/almash-port/design-rules-reels.md, "HTTP status"): a segment loading.tsx wraps every page
// below it in Suspense, so a notFound() or redirect() there streams in a 200 (a soft 404, a meta-refresh redirect).
// No loading.tsx may sit above a page or layout that can 404 or redirect. Staff and Admin portals are exempt: they are
// signed in, never indexed, and their sign-in gate is the portal layout, which sits above the boundary. A portal's
// require helper in a page is fine where the portal layout (GATES) already sends a visitor away above the boundary.
const APP = new URL('../../src/app', import.meta.url).pathname;
const EXEMPT = /^\/(staff|admin)(\/|$)/;
const CAN_404_OR_REDIRECT = /\b(notFound|redirect|permanentRedirect)\s*\(/;
const REQUIRE_HELPER = /\brequire[A-Z]\w*\s*\(/;
const GATES = ['(site)/account/layout.tsx'];
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const route = (dir) => '/' + relative(APP, dir).split('/').filter((s) => s && !/^\(.*\)$/.test(s)).join('/');

test('no segment loading.tsx sits above a page that can 404 or redirect', () => {
  const bad = [];
  for (const l of walk(APP).filter((p) => p.endsWith('/loading.tsx'))) {
    const dir = dirname(l);
    if (EXEMPT.test(route(dir))) continue;
    const gated = GATES.some((g) => (dir + '/').startsWith(dirname(join(APP, g)) + '/'));
    for (const f of walk(dir).filter((p) => /\/(page|layout)\.tsx$/.test(p) && p !== join(dir, 'layout.tsx'))) {
      const text = readFileSync(f, 'utf8');
      if (CAN_404_OR_REDIRECT.test(text) || (!gated && REQUIRE_HELPER.test(text))) bad.push(`${relative(APP, l)} wraps ${relative(APP, f)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('each portal with a skeleton gates sign-in in its layout, above the boundary', () => {
  for (const g of GATES) assert.match(readFileSync(join(APP, g), 'utf8'), /\bredirect\(/, g);
});

test('the public site has no catch-all loading.tsx', () => {
  assert.equal(existsSync(join(APP, 'loading.tsx')) || existsSync(join(APP, '(site)', 'loading.tsx')), false);
});

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// REQ-112: which routes of the sign-in service (/auth/v1) the public can reach. This app keeps its own accounts and sessions,
// so nothing outside the server signs in there. Code that starts to use it fails the second test until its routes are named in
// infra/site.caddy and here.
const root = new URL('../../', import.meta.url).pathname;
const caddy = readFileSync(join(root, 'infra/site.caddy'), 'utf8').replace(/^\s*#.*$/gm, '');

test('the sign-in service is never proxied whole: only its health check is public', () => {
  assert.doesNotMatch(caddy, /handle(_path)? \/auth/, 'no handle takes every /auth route');
  assert.deepEqual(caddy.match(/\/auth[^\s'",)]*/g), ['/auth/v1/health', '/auth/v1'], 'the one open route, and the prefix taken off it');
  assert.match(caddy, /@auth_open \{\s*method GET\s*path \/auth\/v1\/health\s*\}\s*handle @auth_open \{\s*uri strip_prefix \/auth\/v1\s*reverse_proxy \S+-auth:9999\s*\}/);
  assert.equal(caddy.match(/-auth:9999/g)?.length, 1, 'one proxy line reaches the service');
  assert.match(caddy, /handle \{\s*respond 404\s*\}/, 'everything else is a 404');
});

test('no page, route or app screen calls the sign-in service', () => {
  const files = (d) => readdirSync(join(root, d)).flatMap((f) => {
    if (f === 'node_modules') return [];
    const p = `${d}/${f}`;
    return statSync(join(root, p)).isDirectory() ? files(p) : /\.(tsx?|mjs|js)$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
  const uses = [...files('src'), ...files('apps')].filter((p) => /\/auth\/v1\b|@supabase\/|gotrue|SUPABASE_ANON_KEY/i.test(readFileSync(join(root, p), 'utf8')));
  assert.deepEqual(uses, [], 'name the routes these files need in infra/site.caddy, then here');
});

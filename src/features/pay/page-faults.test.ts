import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageFaults } from './page-faults.ts';
import { cspHeader } from '@almash/kit/src/security/csp.ts';

const headers = (csp: string) => new Headers({ 'content-security-policy': csp, 'strict-transport-security': 'max-age=1', 'x-content-type-options': 'nosniff' });
const good = cspHeader('abc', { turnstile: true, airwallex: true });
test('the card page as we send it has no fault', () => {
  assert.deepEqual(pageFaults(headers(good), '<script src="/_next/a.js" nonce="abc"></script><script src="https://static.airwallex.com/x.js"></script>', 'ajar.rent'), []);
});
test('an unknown script, a loose rule and a missing header are named', () => {
  assert.match(pageFaults(headers(good), '<script src="https://evil.example.test/x.js"></script>', 'ajar.rent').join(), /evil\.example\.test/);
  assert.match(pageFaults(headers(good.replace('script-src ', "script-src 'unsafe-inline' https://evil.example.test ")), '', 'ajar.rent').join(), /from anywhere.*evil\.example\.test/);
  assert.ok(pageFaults(new Headers(), '', 'ajar.rent').length >= 4);
});

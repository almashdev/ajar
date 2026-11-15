import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchVerification, verificationFile } from './verification.ts';

test('the verification meta: only the values set, cleaned', () => {
  assert.equal(searchVerification({}), undefined);
  assert.deepEqual(searchVerification({ GOOGLE_SITE_VERIFICATION: ' abc_DEF-1 ' }), { google: 'abc_DEF-1' });
  assert.deepEqual(searchVerification({ BING_SITE_VERIFICATION: '12AB"<x>' }), { other: { 'msvalidate.01': '12ABx' } });
});

test('the verification files answer only the configured name', async () => {
  const env = { GOOGLE_VERIFICATION_FILE: 'google1a2b3c.html', BING_SITE_AUTH: 'ABC123' };
  const g = verificationFile('/google1a2b3c.html', env)!;
  assert.equal(await g.text(), 'google-site-verification: google1a2b3c.html');
  assert.equal(verificationFile('/google999.html', env), null);
  assert.equal(verificationFile('/google1a2b3c.html', {}), null);
  assert.match(await verificationFile('/BingSiteAuth.xml', env)!.text(), /<user>ABC123<\/user>/);
  assert.equal(verificationFile('/x.html', { GOOGLE_VERIFICATION_FILE: '../etc.html' }), null);
});

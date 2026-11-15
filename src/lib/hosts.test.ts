import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStoreHost, storePath } from './hosts.ts';

test('Ajar\'s own hosts are never a store; any other name is a store candidate', () => {
  for (const h of ['ajar.rent', 'www.ajar.rent', 'localhost:3108', '127.0.0.1:3108']) assert.equal(isStoreHost(h), false, h);
  for (const h of ['sams-tables.ajar.rent', 'rentals.example.com']) assert.equal(isStoreHost(h), true, h);
  assert.equal(isStoreHost('bad host!'), false);
});
test('a store serves its own pages and the private pages to book, nothing else', () => {
  assert.equal(storePath('/'), '/st');
  assert.equal(storePath('/listing/folding-tables-abc123'), '/st/listing/folding-tables-abc123');
  assert.equal(storePath('/terms'), '/st/terms');
  assert.equal(storePath('/account'), '/st/account');
  for (const p of ['/pay/abc', '/sign-in', '/create-account', '/api/upload', '/media/x.jpg', '/account/requests/00000000-0000-4000-8000-000000000001']) assert.equal(storePath(p), null, p);
  for (const p of ['/rent', '/about', '/staff', '/admin', '/shop/x', '/account/payouts', '/internal/tls-allowed', '/blog']) assert.equal(storePath(p), '/st/missing', p);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openFile, sealFile, FILE_LINK_S } from './seal.ts';

const secret = 's'.repeat(32);
test('a file link opens to the same session and path, only with the secret and only for five minutes', async () => {
  const v = await sealFile('T'.repeat(43), '/account/labels/labels.pdf', secret, 1_000_000);
  assert.ok(!v.includes('TTTT'));
  assert.deepEqual(await openFile(v, secret, 1_000_000), { m: 'T'.repeat(43), p: '/account/labels/labels.pdf', x: 1000 + FILE_LINK_S });
  assert.equal(await openFile(v, 'o'.repeat(32), 1_000_000), null);
  assert.equal(await openFile(v, secret, 1_000_000 + (FILE_LINK_S + 1) * 1000), null);
  assert.equal(await openFile(v.slice(0, -2) + (v.endsWith('AA') ? 'BB' : 'AA'), secret, 1_000_000), null);
  assert.equal(await openFile(null, secret), null);
});
